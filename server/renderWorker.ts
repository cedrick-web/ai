import os from 'node:os';
import { getAppSetting, setAppSetting } from '../src/db/studioStore.ts';
import { validateWorkerEndpointUrl } from '../src/lib/validation.ts';
import type {
  RenderWorkerMode,
  WorkerCapabilityReport,
  WorkerConfigPublic,
  WorkerPlatform,
} from '../src/types/studio.ts';
import { checkBlenderAvailable } from './blender.ts';
import {
  analyzeMediaComprehensive,
  checkFfmpegCapabilities,
  discoverSystemExecutable,
  extractStillFrame,
  generateProxyVideo,
  generateSampleTestClip,
  generateThumbnail,
  probeMediaFile,
  renderTimelineWithFfmpeg,
  validateExecutablePath,
  type AssetLookupRow,
  type DeepMediaAnalysisResult,
  type MediaProbeResult,
} from './ffmpeg.ts';

export interface StoredWorkerConfig {
  mode: RenderWorkerMode;
  workerUrl: string | null;
  workerName: string;
  authToken?: string | null;
}

export interface IRenderWorker {
  readonly mode: RenderWorkerMode;
  probeCapabilities(): Promise<WorkerCapabilityReport>;
  probeMedia(filePath: string): Promise<MediaProbeResult>;
  analyzeMedia(filePath: string): Promise<DeepMediaAnalysisResult>;
  generateThumbnail(inputPath: string, outputPath: string, seekSeconds?: number): Promise<void>;
  extractFrame(inputPath: string, outputPath: string, seekSeconds?: number): Promise<void>;
  generateProxy(inputPath: string, outputPath: string): Promise<void>;
  generateSample(outputPath: string, variant: 'cyber-grid' | 'color-bars' | 'green-screen'): Promise<void>;
  renderTimeline(options: {
    timeline: Parameters<typeof renderTimelineWithFfmpeg>[0]['timeline'];
    assetsById: Map<string, AssetLookupRow>;
    outputPath: string;
    qualityPreset: 'draft' | 'balanced' | 'high';
    format?: 'mp4' | 'webm' | 'hevc';
    burnInTimecode?: boolean;
    normalizeAudio?: boolean;
    onProgress: (pct: number) => void;
  }): Promise<{ durationSeconds: number; width: number; height: number }>;
}

const WORKER_SETTING_KEY = 'render_worker_config';

function resolveLocalWorkerId(platform: WorkerPlatform): string {
  if (process.env.K_SERVICE) return `cloud-run-${platform}`;
  const host = os.hostname().replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 32);
  return host ? `${host}-${platform}` : `studio-${platform}`;
}

export function detectDefaultWorkerConfig(probeOverride?: {
  ffmpegPath?: string | null;
  ffprobePath?: string | null;
  platform?: NodeJS.Platform;
}): StoredWorkerConfig {
  const ffmpegPath =
    probeOverride?.ffmpegPath !== undefined
      ? validateExecutablePath(probeOverride.ffmpegPath)
      : discoverSystemExecutable('ffmpeg');
  const ffprobePath =
    probeOverride?.ffprobePath !== undefined
      ? validateExecutablePath(probeOverride.ffprobePath)
      : discoverSystemExecutable('ffprobe');

  if (ffmpegPath && ffprobePath) {
    const platform = probeOverride?.platform ?? process.platform;
    const mode: RenderWorkerMode = platform === 'win32' ? 'local-windows' : 'cloud-linux';
    return {
      mode,
      workerUrl: null,
      workerName: mode === 'local-windows' ? 'Auto-Detected Windows Studio Worker' : 'Auto-Detected Cloud Studio Worker',
    };
  }

  return {
    mode: 'disabled',
    workerUrl: null,
    workerName: 'Frontend / Auth Only',
  };
}

export class DisabledRenderWorker implements IRenderWorker {
  readonly mode: RenderWorkerMode = 'disabled';

  async probeCapabilities(): Promise<WorkerCapabilityReport> {
    return {
      mode: 'disabled',
      platform: 'none',
      reachable: false,
      ffmpegAvailable: false,
      ffprobeAvailable: false,
      videoProcessingEnabled: false,
      ffmpegFilters: [],
      blenderAvailable: false,
      opencvAvailable: false,
      workerId: null,
      message: 'Rendering worker is disabled. Cloud Auth, Cloud SQL, and frontend timeline editing run independently.',
      checkedAt: new Date().toISOString(),
    };
  }

  private disabledError(): Error {
    return new Error('Video processing is disabled because no active rendering worker reports FFmpeg and FFprobe available.');
  }

  async probeMedia(_filePath: string): Promise<MediaProbeResult> {
    throw this.disabledError();
  }
  async analyzeMedia(_filePath: string): Promise<DeepMediaAnalysisResult> {
    throw this.disabledError();
  }
  async generateThumbnail(_inputPath: string, _outputPath: string, _seekSeconds?: number): Promise<void> {
    throw this.disabledError();
  }
  async extractFrame(_inputPath: string, _outputPath: string, _seekSeconds?: number): Promise<void> {
    throw this.disabledError();
  }
  async generateProxy(_inputPath: string, _outputPath: string): Promise<void> {
    throw this.disabledError();
  }
  async generateSample(_outputPath: string, _variant: 'cyber-grid' | 'color-bars' | 'green-screen'): Promise<void> {
    throw this.disabledError();
  }
  async renderTimeline(
    _options: Parameters<IRenderWorker['renderTimeline']>[0],
  ): Promise<{ durationSeconds: number; width: number; height: number }> {
    throw this.disabledError();
  }
}

export class LocalHostRenderWorker implements IRenderWorker {
  readonly mode: RenderWorkerMode;
  private readonly ffmpegPath: string | null;
  private readonly ffprobePath: string | null;
  private readonly targetPlatform: WorkerPlatform;

  constructor(
    mode: 'local-windows' | 'cloud-linux',
    options?: { ffmpegPath?: string | null; ffprobePath?: string | null },
  ) {
    this.mode = mode;
    this.ffmpegPath =
      options?.ffmpegPath !== undefined
        ? validateExecutablePath(options.ffmpegPath)
        : discoverSystemExecutable('ffmpeg');
    this.ffprobePath =
      options?.ffprobePath !== undefined
        ? validateExecutablePath(options.ffprobePath)
        : discoverSystemExecutable('ffprobe');
    this.targetPlatform = mode === 'local-windows' ? 'windows' : 'linux';
  }

  async probeCapabilities(): Promise<WorkerCapabilityReport> {
    const [ff, blenderAvailable] = await Promise.all([
      checkFfmpegCapabilities({ ffmpegPath: this.ffmpegPath, ffprobePath: this.ffprobePath }),
      checkBlenderAvailable(),
    ]);
    const videoProcessingEnabled = ff.ffmpegAvailable && ff.ffprobeAvailable;

    let message =
      this.mode === 'cloud-linux'
        ? 'FFmpeg and FFprobe auto-detected on Cloud Linux worker.'
        : 'FFmpeg and FFprobe auto-detected on Windows host worker.';
    if (!this.ffmpegPath && !this.ffprobePath) {
      message =
        'No local FFmpeg / FFprobe binaries detected yet. Connect a remote worker URL in Settings or install FFmpeg to enable video processing.';
    } else if (!videoProcessingEnabled) {
      message = `Executable check incomplete (FFmpeg: ${ff.ffmpegAvailable ? 'ready' : 'missing'}, FFprobe: ${ff.ffprobeAvailable ? 'ready' : 'missing'}).`;
    }

    return {
      mode: this.mode,
      platform: this.targetPlatform,
      reachable: videoProcessingEnabled,
      ffmpegAvailable: ff.ffmpegAvailable,
      ffprobeAvailable: ff.ffprobeAvailable,
      videoProcessingEnabled,
      ffmpegFilters: ff.ffmpegFilters,
      videoEncoders: ff.videoEncoders,
      blenderAvailable,
      opencvAvailable: false,
      workerId: resolveLocalWorkerId(this.targetPlatform),
      message,
      checkedAt: new Date().toISOString(),
    };
  }

  async probeMedia(filePath: string): Promise<MediaProbeResult> {
    return probeMediaFile(filePath, this.ffprobePath);
  }

  async analyzeMedia(filePath: string): Promise<DeepMediaAnalysisResult> {
    return analyzeMediaComprehensive(filePath, {
      ffmpegPath: this.ffmpegPath,
      ffprobePath: this.ffprobePath,
    });
  }

  async generateThumbnail(inputPath: string, outputPath: string, seekSeconds = 0.25): Promise<void> {
    return generateThumbnail(inputPath, outputPath, seekSeconds, this.ffmpegPath);
  }

  async extractFrame(inputPath: string, outputPath: string, seekSeconds = 1.0): Promise<void> {
    return extractStillFrame(inputPath, outputPath, seekSeconds, this.ffmpegPath);
  }

  async generateProxy(inputPath: string, outputPath: string): Promise<void> {
    return generateProxyVideo(inputPath, outputPath, this.ffmpegPath);
  }

  async generateSample(outputPath: string, variant: 'cyber-grid' | 'color-bars' | 'green-screen'): Promise<void> {
    return generateSampleTestClip(outputPath, variant, this.ffmpegPath);
  }

  async renderTimeline(options: {
    timeline: Parameters<typeof renderTimelineWithFfmpeg>[0]['timeline'];
    assetsById: Map<string, AssetLookupRow>;
    outputPath: string;
    qualityPreset: 'draft' | 'balanced' | 'high';
    format?: 'mp4' | 'webm' | 'hevc';
    burnInTimecode?: boolean;
    normalizeAudio?: boolean;
    onProgress: (pct: number) => void;
  }): Promise<{ durationSeconds: number; width: number; height: number }> {
    return renderTimelineWithFfmpeg({
      ...options,
      ffmpegPath: this.ffmpegPath,
      ffprobePath: this.ffprobePath,
    });
  }
}

export class HttpRenderWorker implements IRenderWorker {
  readonly mode: 'local-windows' | 'cloud-linux';
  private readonly workerUrl: string;
  private readonly authToken: string | null;

  constructor(mode: 'local-windows' | 'cloud-linux', workerUrl: string, authToken?: string | null) {
    this.mode = mode;
    this.workerUrl = workerUrl.replace(/\/+$/, '');
    this.authToken = authToken?.trim() || null;
  }

  private headers(): Record<string, string> {
    const h: Record<string, string> = { Accept: 'application/json' };
    if (this.authToken) {
      h.Authorization = `Bearer ${this.authToken}`;
    }
    return h;
  }

  async probeCapabilities(): Promise<WorkerCapabilityReport> {
    const defaultPlatform: WorkerPlatform = this.mode === 'local-windows' ? 'windows' : 'linux';
    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 3500);
      const res = await fetch(`${this.workerUrl}/health`, {
        method: 'GET',
        headers: this.headers(),
        signal: controller.signal,
      }).finally(() => clearTimeout(timeout));

      if (!res.ok) {
        return {
          mode: this.mode,
          platform: defaultPlatform,
          reachable: false,
          ffmpegAvailable: false,
          ffprobeAvailable: false,
          videoProcessingEnabled: false,
          ffmpegFilters: [],
          blenderAvailable: false,
          opencvAvailable: false,
          workerId: null,
          message: `Worker responded with HTTP ${res.status} at ${this.workerUrl}. Video processing disabled.`,
          checkedAt: new Date().toISOString(),
        };
      }

      const data = (await res.json()) as {
        workerId?: string;
        platform?: string;
        ffmpegAvailable?: boolean;
        ffprobeAvailable?: boolean;
        ffmpegFilters?: string[];
        blenderAvailable?: boolean;
        opencvAvailable?: boolean;
        message?: string;
      };

      const ffmpegAvailable = Boolean(data.ffmpegAvailable);
      const ffprobeAvailable = Boolean(data.ffprobeAvailable);
      const videoProcessingEnabled = ffmpegAvailable && ffprobeAvailable;
      const platform: WorkerPlatform =
        data.platform === 'windows' || data.platform === 'linux' ? data.platform : defaultPlatform;

      return {
        mode: this.mode,
        platform,
        reachable: true,
        ffmpegAvailable,
        ffprobeAvailable,
        videoProcessingEnabled,
        ffmpegFilters: Array.isArray(data.ffmpegFilters) ? data.ffmpegFilters.map(String) : [],
        blenderAvailable: Boolean(data.blenderAvailable),
        opencvAvailable: Boolean(data.opencvAvailable),
        workerId: data.workerId ? String(data.workerId) : null,
        message:
          data.message ||
          (videoProcessingEnabled
            ? `Connected to ${platform} worker (${data.workerId || this.workerUrl}) with FFmpeg & FFprobe active.`
            : `Connected to ${platform} worker, but FFmpeg/FFprobe are not both available yet.`),
        checkedAt: new Date().toISOString(),
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Connection failed';
      return {
        mode: this.mode,
        platform: defaultPlatform,
        reachable: false,
        ffmpegAvailable: false,
        ffprobeAvailable: false,
        videoProcessingEnabled: false,
        ffmpegFilters: [],
        blenderAvailable: false,
        opencvAvailable: false,
        workerId: null,
        message: `Worker unreachable at ${this.workerUrl} (${msg}). Start your ${this.mode === 'local-windows' ? 'local Windows' : 'cloud Linux'} worker to enable video processing.`,
        checkedAt: new Date().toISOString(),
      };
    }
  }

  private async dispatchNotReady(): Promise<never> {
    const report = await this.probeCapabilities();
    if (!report.videoProcessingEnabled) {
      throw new Error(report.message);
    }
    throw new Error(
      `Remote worker at ${this.workerUrl} reported FFmpeg ready; configure cloud object storage dispatch or run jobs against the worker queue.`,
    );
  }

  async probeMedia(): Promise<MediaProbeResult> {
    return this.dispatchNotReady();
  }
  async analyzeMedia(): Promise<DeepMediaAnalysisResult> {
    return this.dispatchNotReady();
  }
  async generateThumbnail(): Promise<void> {
    return this.dispatchNotReady();
  }
  async extractFrame(): Promise<void> {
    return this.dispatchNotReady();
  }
  async generateProxy(): Promise<void> {
    return this.dispatchNotReady();
  }
  async generateSample(): Promise<void> {
    return this.dispatchNotReady();
  }
  async renderTimeline(): Promise<{ durationSeconds: number; width: number; height: number }> {
    return this.dispatchNotReady();
  }
}

export function createRenderWorker(config: StoredWorkerConfig): IRenderWorker {
  if (config.mode === 'disabled') {
    return new DisabledRenderWorker();
  }
  if (config.workerUrl) {
    return new HttpRenderWorker(config.mode, config.workerUrl, config.authToken);
  }
  return new LocalHostRenderWorker(config.mode);
}

export async function loadStoredWorkerConfig(): Promise<StoredWorkerConfig> {
  try {
    const stored = await getAppSetting(WORKER_SETTING_KEY);
    if (stored) {
      const parsed = stored as Partial<StoredWorkerConfig>;
      const mode: RenderWorkerMode =
        parsed.mode === 'local-windows' || parsed.mode === 'cloud-linux' || parsed.mode === 'disabled'
          ? parsed.mode
          : 'disabled';
      const urlCheck = validateWorkerEndpointUrl(mode, parsed.workerUrl ?? null);
      return {
        mode,
        workerUrl: urlCheck.valid ? urlCheck.normalized : null,
        workerName: String(parsed.workerName || 'Default Worker').slice(0, 80),
        authToken: parsed.authToken ? String(parsed.authToken) : null,
      };
    }
  } catch {
    // Fallback to auto-detected host capabilities
  }
  return detectDefaultWorkerConfig();
}

export async function saveStoredWorkerConfig(config: StoredWorkerConfig): Promise<StoredWorkerConfig> {
  const urlCheck = validateWorkerEndpointUrl(config.mode, config.workerUrl);
  if (!urlCheck.valid) {
    throw new Error(urlCheck.error || 'Invalid worker endpoint URL');
  }
  const normalized: StoredWorkerConfig = {
    mode: config.mode,
    workerUrl: urlCheck.normalized,
    workerName: config.workerName.trim().slice(0, 80) || 'Default Worker',
    authToken: config.authToken ? config.authToken.trim() : null,
  };
  await setAppSetting(WORKER_SETTING_KEY, normalized as unknown as Record<string, unknown>);
  return normalized;
}

export function toPublicWorkerConfig(config: StoredWorkerConfig): WorkerConfigPublic {
  const effectiveFfmpeg = Boolean(discoverSystemExecutable('ffmpeg'));
  const effectiveFfprobe = Boolean(discoverSystemExecutable('ffprobe'));

  return {
    mode: config.mode,
    workerUrl: config.workerUrl,
    workerName: config.workerName,
    ffmpegPathConfigured: effectiveFfmpeg,
    ffprobePathConfigured: effectiveFfprobe,
  };
}
