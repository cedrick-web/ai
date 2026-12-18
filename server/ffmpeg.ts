import { execFile, spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import zlib from 'node:zlib';
import type { ClipKeyframe, TimelineClip, TimelineDocument } from '../src/types/studio.ts';
import { buildFfmpegColorFilters } from '../src/lib/colorGrading.ts';
import { buildAtempoFilters, framesToSeconds, getClipDurationFrames } from '../src/lib/timeline.ts';
import { resolveStoragePath, STORAGE_ROOT } from './storage.ts';

const execFileAsync = promisify(execFile);
const ffmpegFiltersCache = new Map<string, Promise<Set<string>>>();
const runtimeDownloadPromises = new Map<string, Promise<string | null>>();

const FFMPEG_RUNTIME_RELEASE = process.env.FFMPEG_BINARY_RELEASE || 'b6.1.1';
const FFMPEG_RUNTIME_BASE_URL =
  process.env.FFMPEG_BINARIES_URL || 'https://github.com/eugeneware/ffmpeg-static/releases/download';

export function validateExecutablePath(raw?: string | null): string | null {
  const cleaned = (raw ?? '').trim();
  if (!cleaned) return null;
  if (/[;&|`$<>!?\n\r]/.test(cleaned)) return null;
  if (cleaned.includes('/') || cleaned.includes('\\')) {
    if (!fs.existsSync(cleaned)) return null;
  }
  return cleaned;
}

export function getRuntimeBinaryPath(tool: 'ffmpeg' | 'ffprobe', baseDir?: string): string {
  const exeName = process.platform === 'win32' ? `${tool}.exe` : tool;
  const dir = baseDir || path.join(os.tmpdir(), 'ai-studio-bin');
  return path.join(dir, exeName);
}

export function buildRuntimeBinaryUrl(
  tool: 'ffmpeg' | 'ffprobe',
  platform: NodeJS.Platform = process.platform,
  arch: string = process.arch,
): string | null {
  const supportedPlatforms = new Set(['linux', 'darwin', 'win32']);
  const supportedArches = new Set(['x64', 'arm64', 'ia32']);
  if (!supportedPlatforms.has(platform) || !supportedArches.has(arch)) {
    return null;
  }
  return `${FFMPEG_RUNTIME_BASE_URL}/${FFMPEG_RUNTIME_RELEASE}/${tool}-${platform}-${arch}.gz`;
}

export function discoverSystemExecutable(
  tool: 'ffmpeg' | 'ffprobe',
  override?: string | null,
): string | null {
  if (override === null) return null;
  if (override !== undefined) {
    return validateExecutablePath(override);
  }

  const envVar = tool === 'ffmpeg' ? process.env.FFMPEG_PATH : process.env.FFPROBE_PATH;
  const validatedEnv = validateExecutablePath(envVar);
  if (validatedEnv) {
    return validatedEnv;
  }

  const exeName = process.platform === 'win32' ? `${tool}.exe` : tool;
  const standardDirs =
    process.platform === 'win32'
      ? ['C:\\ffmpeg\\bin', 'C:\\Program Files\\ffmpeg\\bin', 'C:\\ProgramData\\chocolatey\\bin']
      : ['/usr/bin', '/usr/local/bin', '/opt/homebrew/bin', '/bin'];

  const pathDirs = (process.env.PATH || '')
    .split(path.delimiter)
    .map((dir) => dir.trim())
    .filter(Boolean);

  for (const dir of [...standardDirs, ...pathDirs]) {
    const candidate = path.join(dir, exeName);
    try {
      if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
        return candidate;
      }
    } catch {
      // Ignore inaccessible path entries
    }
  }

  const runtimeCached = getRuntimeBinaryPath(tool);
  try {
    if (fs.existsSync(runtimeCached) && fs.statSync(runtimeCached).isFile()) {
      return runtimeCached;
    }
  } catch {
    // Ignore inaccessible tmp entries
  }

  return null;
}

export async function ensureRuntimeExecutable(
  tool: 'ffmpeg' | 'ffprobe',
  override?: string | null,
): Promise<string | null> {
  if (override === null) return null;
  if (override !== undefined) {
    return validateExecutablePath(override);
  }

  const discovered = discoverSystemExecutable(tool);
  if (discovered) {
    return discovered;
  }

  if (process.env.FFMPEG_DISABLE_RUNTIME_DOWNLOAD === '1') {
    return null;
  }

  const targetPath = getRuntimeBinaryPath(tool);
  const existing = runtimeDownloadPromises.get(targetPath);
  if (existing) {
    return existing;
  }

  const promise = (async (): Promise<string | null> => {
    const url = buildRuntimeBinaryUrl(tool);
    if (!url) return null;
    try {
      const response = await fetch(url, { redirect: 'follow', signal: AbortSignal.timeout(45_000) });
      if (!response.ok) return null;
      const gzBuffer = Buffer.from(await response.arrayBuffer());
      const binaryBuffer = zlib.gunzipSync(gzBuffer);
      fs.mkdirSync(path.dirname(targetPath), { recursive: true });
      const tmpPart = `${targetPath}.${process.pid}.tmp`;
      fs.writeFileSync(tmpPart, binaryBuffer);
      if (process.platform !== 'win32') {
        fs.chmodSync(tmpPart, 0o755);
      }
      fs.renameSync(tmpPart, targetPath);
      return targetPath;
    } catch {
      return null;
    } finally {
      runtimeDownloadPromises.delete(targetPath);
    }
  })();

  runtimeDownloadPromises.set(targetPath, promise);
  return promise;
}

export async function hasFfmpegFilter(ffmpegBin: string, filterName: string): Promise<boolean> {
  let cached = ffmpegFiltersCache.get(ffmpegBin);
  if (!cached) {
    cached = execFileAsync(ffmpegBin, ['-filters'], { timeout: 4000, maxBuffer: 4 * 1024 * 1024 })
      .then(({ stdout }) => {
        const set = new Set<string>();
        for (const line of stdout.split('\n')) {
          const match = line.match(/^\s*[T.][S.][C.]?\s+([a-zA-Z0-9_]+)\s+/);
          if (match?.[1]) set.add(match[1]);
        }
        return set;
      })
      .catch(() => new Set<string>());
    ffmpegFiltersCache.set(ffmpegBin, cached);
  }
  const filters = await cached;
  return filters.has(filterName);
}

const FONT_CANDIDATES = [
  '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf',
  '/usr/share/fonts/truetype/noto/NotoSans-Regular.ttf',
  '/usr/share/fonts/truetype/liberation/LiberationSans-Regular.ttf',
];

function findAvailableFont(): string | null {
  for (const candidate of FONT_CANDIDATES) {
    if (fs.existsSync(candidate)) return candidate;
  }
  return null;
}

export interface MediaProbeResult {
  durationSeconds: number | null;
  width: number | null;
  height: number | null;
  frameRate: number | null;
  hasAudio: boolean;
  hasVideo: boolean;
  formatName: string;
  videoCodec?: string | null;
  pixelFormat?: string | null;
  bitRateKbps?: number | null;
  frameCount?: number | null;
  aspectRatio?: string | null;
  colorSpace?: string | null;
  rotationDegrees?: number;
  audioCodec?: string | null;
  audioSampleRate?: number | null;
  audioChannels?: number | null;
}

export interface DeepMediaAnalysisResult {
  probe: MediaProbeResult;
  keyframesSeconds: number[];
  sceneCutsSeconds: number[];
  waveformPeaks: number[];
  meanVolumeDb: number | null;
  peakVolumeDb: number | null;
}

export async function checkFfmpegCapabilities(overrides?: {
  ffmpegPath?: string | null;
  ffprobePath?: string | null;
}): Promise<{
  ffmpegAvailable: boolean;
  ffprobeAvailable: boolean;
  ffmpegFilters: string[];
  videoEncoders: string[];
}> {
  const ffmpegBin = await ensureRuntimeExecutable('ffmpeg', overrides?.ffmpegPath);
  const ffprobeBin = await ensureRuntimeExecutable('ffprobe', overrides?.ffprobePath);

  let ffmpegAvailable = false;
  let ffprobeAvailable = false;
  const ffmpegFilters: string[] = [];
  const videoEncoders: string[] = [];

  if (ffmpegBin) {
    try {
      await execFileAsync(ffmpegBin, ['-version'], { timeout: 4000 });
      ffmpegAvailable = true;
      const [filtersRes, encodersRes] = await Promise.all([
        execFileAsync(ffmpegBin, ['-filters'], { timeout: 4000 }),
        execFileAsync(ffmpegBin, ['-encoders'], { timeout: 4000 }),
      ]);
      for (const f of [
        'overlay',
        'chromakey',
        'colorkey',
        'drawtext',
        'eq',
        'gblur',
        'xfade',
        'colorbalance',
        'curves',
        'loudnorm',
        'alimiter',
        'sidechaincompress',
        'minterpolate',
        'deshake',
        'unsharp',
        'hqdn3d',
        'select',
      ]) {
        if (new RegExp(`\\b${f}\\b`).test(filtersRes.stdout)) ffmpegFilters.push(f);
      }
      for (const enc of ['libx264', 'libx265', 'libvpx-vp9', 'libaom-av1']) {
        if (new RegExp(`\\b${enc}\\b`).test(encodersRes.stdout)) videoEncoders.push(enc);
      }
    } catch {
      ffmpegAvailable = false;
    }
  }

  if (ffprobeBin) {
    try {
      await execFileAsync(ffprobeBin, ['-version'], { timeout: 4000 });
      ffprobeAvailable = true;
    } catch {
      ffprobeAvailable = false;
    }
  }

  return { ffmpegAvailable, ffprobeAvailable, ffmpegFilters, videoEncoders };
}

async function requireFfmpegBin(override?: string | null): Promise<string> {
  const bin = await ensureRuntimeExecutable('ffmpeg', override);
  if (!bin) {
    throw new Error('FFmpeg binary not found on system PATH or standard container paths.');
  }
  return bin;
}

async function requireFfprobeBin(override?: string | null): Promise<string> {
  const bin = await ensureRuntimeExecutable('ffprobe', override);
  if (!bin) {
    throw new Error('FFprobe binary not found on system PATH or standard container paths.');
  }
  return bin;
}

function gcd(a: number, b: number): number {
  let x = Math.abs(Math.round(a));
  let y = Math.abs(Math.round(b));
  while (y !== 0) {
    const t = y;
    y = x % y;
    x = t;
  }
  return x || 1;
}

export function parseFfprobeJsonOutput(rawJson: string): MediaProbeResult {
  const parsed = JSON.parse(rawJson || '{}') as {
    format?: { duration?: string; format_name?: string; bit_rate?: string };
    streams?: Array<{
      codec_type?: string;
      codec_name?: string;
      pix_fmt?: string;
      width?: number;
      height?: number;
      r_frame_rate?: string;
      avg_frame_rate?: string;
      nb_frames?: string;
      bit_rate?: string;
      display_aspect_ratio?: string;
      color_space?: string;
      color_transfer?: string;
      sample_rate?: string;
      channels?: number;
      tags?: Record<string, string>;
      side_data_list?: Array<{ rotation?: number }>;
    }>;
  };

  const videoStream = parsed.streams?.find((s) => s.codec_type === 'video');
  const audioStream = parsed.streams?.find((s) => s.codec_type === 'audio');

  let fps: number | null = null;
  const rateStr =
    videoStream?.avg_frame_rate && videoStream.avg_frame_rate !== '0/0'
      ? videoStream.avg_frame_rate
      : videoStream?.r_frame_rate;
  if (rateStr) {
    const [num, den] = rateStr.split('/').map(Number);
    if (num > 0 && den > 0) fps = Number((num / den).toFixed(3));
  }

  const durationRaw = parsed.format?.duration ? Number(parsed.format.duration) : null;
  const durationSeconds =
    durationRaw && Number.isFinite(durationRaw) ? Number(durationRaw.toFixed(4)) : null;

  let rotationDegrees = 0;
  const sideRot = videoStream?.side_data_list?.find((d) => typeof d.rotation === 'number')?.rotation;
  const tagRot = videoStream?.tags?.rotate ? Number(videoStream.tags.rotate) : undefined;
  const rawRot = typeof sideRot === 'number' ? sideRot : typeof tagRot === 'number' ? tagRot : 0;
  if (Number.isFinite(rawRot)) {
    rotationDegrees = ((Math.round(rawRot) % 360) + 360) % 360;
  }

  let width = videoStream?.width ?? null;
  let height = videoStream?.height ?? null;
  if (width && height && (rotationDegrees === 90 || rotationDegrees === 270)) {
    [width, height] = [height, width];
  }

  let aspectRatio =
    videoStream?.display_aspect_ratio && videoStream.display_aspect_ratio !== '0:1'
      ? videoStream.display_aspect_ratio
      : null;
  if (!aspectRatio && width && height) {
    const d = gcd(width, height);
    aspectRatio = `${Math.round(width / d)}:${Math.round(height / d)}`;
  }

  const rawBitRate = Number(parsed.format?.bit_rate || videoStream?.bit_rate || 0);
  const bitRateKbps = rawBitRate > 0 && Number.isFinite(rawBitRate) ? Math.round(rawBitRate / 1000) : null;

  const parsedNbFrames = videoStream?.nb_frames ? Number(videoStream.nb_frames) : null;
  const frameCount =
    parsedNbFrames && Number.isFinite(parsedNbFrames)
      ? parsedNbFrames
      : durationSeconds && fps
        ? Math.max(1, Math.round(durationSeconds * fps))
        : null;

  const sampleRateRaw = audioStream?.sample_rate ? Number(audioStream.sample_rate) : null;

  return {
    durationSeconds,
    width,
    height,
    frameRate: fps,
    hasAudio: Boolean(audioStream),
    hasVideo: Boolean(videoStream),
    formatName: parsed.format?.format_name || 'unknown',
    videoCodec: videoStream?.codec_name ?? null,
    pixelFormat: videoStream?.pix_fmt ?? null,
    bitRateKbps,
    frameCount,
    aspectRatio,
    colorSpace: videoStream?.color_space || videoStream?.color_transfer || null,
    rotationDegrees,
    audioCodec: audioStream?.codec_name ?? null,
    audioSampleRate: sampleRateRaw && Number.isFinite(sampleRateRaw) ? sampleRateRaw : null,
    audioChannels: audioStream?.channels ?? null,
  };
}

export async function probeMediaFile(filePath: string, ffprobePathOverride?: string | null): Promise<MediaProbeResult> {
  const ffprobeBin = await requireFfprobeBin(ffprobePathOverride);
  const { stdout } = await execFileAsync(
    ffprobeBin,
    [
      '-v',
      'quiet',
      '-probesize',
      '10M',
      '-analyzeduration',
      '10M',
      '-print_format',
      'json',
      '-show_format',
      '-show_streams',
      filePath,
    ],
    { timeout: 15000, maxBuffer: 4 * 1024 * 1024 },
  );
  return parseFfprobeJsonOutput(stdout);
}

export async function probeMediaKeyframes(
  filePath: string,
  ffprobePathOverride?: string | null,
  maxFrames = 120,
): Promise<number[]> {
  const ffprobeBin = await requireFfprobeBin(ffprobePathOverride);
  try {
    const { stdout } = await execFileAsync(
      ffprobeBin,
      [
        '-v',
        'quiet',
        '-select_streams',
        'v:0',
        '-skip_frame',
        'nokey',
        '-show_entries',
        'frame=pkt_pts_time',
        '-of',
        'json',
        filePath,
      ],
      { timeout: 15000, maxBuffer: 4 * 1024 * 1024 },
    );
    const parsed = JSON.parse(stdout || '{}') as {
      frames?: Array<{ pkt_pts_time?: string }>;
    };
    const timestamps = (parsed.frames || [])
      .map((f) => Number(f.pkt_pts_time))
      .filter((t) => Number.isFinite(t) && t >= 0)
      .slice(0, maxFrames)
      .map((t) => Number(t.toFixed(3)));
    return timestamps;
  } catch {
    return [];
  }
}

export function parseSceneCutsStderr(stderr: string): number[] {
  const cuts: number[] = [];
  const regex = /pts_time:(\d+(?:\.\d+)?)/g;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(stderr)) !== null) {
    const t = Number(match[1]);
    if (Number.isFinite(t) && t >= 0) {
      cuts.push(Number(t.toFixed(3)));
    }
  }
  return cuts;
}

export async function detectSceneCutsWithFfmpeg(
  filePath: string,
  threshold = 0.32,
  ffmpegPathOverride?: string | null,
): Promise<number[]> {
  const ffmpegBin = await requireFfmpegBin(ffmpegPathOverride);
  const clamped = Math.max(0.08, Math.min(0.85, threshold));
  try {
    const { stderr } = await execFileAsync(
      ffmpegBin,
      [
        '-threads',
        '0',
        '-i',
        filePath,
        '-vf',
        `select='gt(scene,${clamped.toFixed(2)})',showinfo`,
        '-f',
        'null',
        '-',
      ],
      { timeout: 30000, maxBuffer: 8 * 1024 * 1024 },
    );
    return parseSceneCutsStderr(stderr);
  } catch (err) {
    const stderr = (err as { stderr?: string })?.stderr || '';
    return parseSceneCutsStderr(stderr);
  }
}

export function computeWaveformPeaksFromPcm16(pcmBuffer: Buffer, bucketCount = 72): {
  peaks: number[];
  meanVolumeDb: number | null;
  peakVolumeDb: number | null;
} {
  const totalSamples = Math.floor(pcmBuffer.length / 2);
  if (totalSamples <= 0 || bucketCount <= 0) {
    return { peaks: [], meanVolumeDb: null, peakVolumeDb: null };
  }

  const samplesPerBucket = Math.max(1, Math.floor(totalSamples / bucketCount));
  const peaks: number[] = [];
  let sumSq = 0;
  let globalMax = 0;

  for (let b = 0; b < bucketCount; b++) {
    const start = b * samplesPerBucket;
    const end = b === bucketCount - 1 ? totalSamples : Math.min(totalSamples, start + samplesPerBucket);
    let bucketMax = 0;
    for (let i = start; i < end; i++) {
      const sample = Math.abs(pcmBuffer.readInt16LE(i * 2)) / 32768;
      if (sample > bucketMax) bucketMax = sample;
      if (sample > globalMax) globalMax = sample;
      sumSq += sample * sample;
    }
    peaks.push(Number(bucketMax.toFixed(3)));
  }

  const rms = Math.sqrt(sumSq / Math.max(1, totalSamples));
  const meanVolumeDb = rms > 1e-6 ? Number((20 * Math.log10(rms)).toFixed(1)) : -96;
  const peakVolumeDb = globalMax > 1e-6 ? Number((20 * Math.log10(globalMax)).toFixed(1)) : -96;

  return { peaks, meanVolumeDb, peakVolumeDb };
}

export async function extractAudioPeaksWithFfmpeg(
  filePath: string,
  bucketCount = 72,
  ffmpegPathOverride?: string | null,
): Promise<{ peaks: number[]; meanVolumeDb: number | null; peakVolumeDb: number | null }> {
  const ffmpegBin = await requireFfmpegBin(ffmpegPathOverride);
  return new Promise((resolve) => {
    const chunks: Buffer[] = [];
    const child = spawn(
      ffmpegBin,
      ['-v', 'error', '-threads', '0', '-i', filePath, '-vn', '-ac', '1', '-ar', '4000', '-f', 's16le', 'pipe:1'],
      { shell: false },
    );
    const timer = setTimeout(() => {
      child.kill('SIGKILL');
      resolve({ peaks: [], meanVolumeDb: null, peakVolumeDb: null });
    }, 20000);

    child.stdout.on('data', (d: Buffer) => chunks.push(d));
    child.on('error', () => {
      clearTimeout(timer);
      resolve({ peaks: [], meanVolumeDb: null, peakVolumeDb: null });
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (code !== 0 || chunks.length === 0) {
        resolve({ peaks: [], meanVolumeDb: null, peakVolumeDb: null });
        return;
      }
      resolve(computeWaveformPeaksFromPcm16(Buffer.concat(chunks), bucketCount));
    });
  });
}

export async function analyzeMediaComprehensive(
  filePath: string,
  overrides?: { ffmpegPath?: string | null; ffprobePath?: string | null },
): Promise<DeepMediaAnalysisResult> {
  const probe = await probeMediaFile(filePath, overrides?.ffprobePath);
  const [keyframesSeconds, sceneCutsSeconds, audioStats] = await Promise.all([
    probe.hasVideo ? probeMediaKeyframes(filePath, overrides?.ffprobePath) : Promise.resolve([]),
    probe.hasVideo ? detectSceneCutsWithFfmpeg(filePath, 0.32, overrides?.ffmpegPath) : Promise.resolve([]),
    probe.hasAudio
      ? extractAudioPeaksWithFfmpeg(filePath, 72, overrides?.ffmpegPath)
      : Promise.resolve({ peaks: [], meanVolumeDb: null, peakVolumeDb: null }),
  ]);

  return {
    probe,
    keyframesSeconds,
    sceneCutsSeconds,
    waveformPeaks: audioStats.peaks,
    meanVolumeDb: audioStats.meanVolumeDb,
    peakVolumeDb: audioStats.peakVolumeDb,
  };
}

export async function generateThumbnail(
  inputPath: string,
  outputPath: string,
  seekSeconds = 0.25,
  ffmpegPathOverride?: string | null,
): Promise<void> {
  const ffmpegBin = await requireFfmpegBin(ffmpegPathOverride);
  fs.mkdirSync(path.dirname(outputPath), { recursive: true });
  await execFileAsync(
    ffmpegBin,
    [
      '-y',
      '-threads',
      '0',
      '-ss',
      Math.max(0, seekSeconds).toFixed(2),
      '-i',
      inputPath,
      '-frames:v',
      '1',
      '-vf',
      'scale=480:-2:flags=lanczos',
      '-q:v',
      '3',
      outputPath,
    ],
    { timeout: 20000 },
  );
}

export async function generateProxyVideo(
  inputPath: string,
  outputPath: string,
  ffmpegPathOverride?: string | null,
): Promise<void> {
  const ffmpegBin = await requireFfmpegBin(ffmpegPathOverride);
  fs.mkdirSync(path.dirname(outputPath), { recursive: true });
  await execFileAsync(
    ffmpegBin,
    [
      '-y',
      '-threads',
      '0',
      '-i',
      inputPath,
      '-map',
      '0:v:0',
      '-map',
      '0:a?',
      '-vf',
      'scale=-2:480:flags=bilinear,format=yuv420p',
      '-c:v',
      'libx264',
      '-preset',
      'veryfast',
      '-crf',
      '27',
      '-c:a',
      'aac',
      '-b:a',
      '96k',
      '-movflags',
      '+faststart',
      outputPath,
    ],
    { timeout: 120000 },
  );
}

export async function generateSampleTestClip(
  outputPath: string,
  variant: 'cyber-grid' | 'color-bars' | 'green-screen',
  ffmpegPathOverride?: string | null,
): Promise<void> {
  const ffmpegBin = await requireFfmpegBin(ffmpegPathOverride);
  fs.mkdirSync(path.dirname(outputPath), { recursive: true });
  let filter = 'testsrc2=size=1280x720:rate=30,format=yuv420p';
  if (variant === 'color-bars') {
    filter = 'smptebars=size=1280x720:rate=30,format=yuv420p';
  } else if (variant === 'green-screen') {
    filter =
      'color=c=#00C853:s=1280x720:r=30,drawbox=x=540:y=260:w=200:h=200:color=#38BDF8@0.95:t=fill,format=yuv420p';
  }

  await execFileAsync(
    ffmpegBin,
    [
      '-y',
      '-threads',
      '0',
      '-f',
      'lavfi',
      '-i',
      filter,
      '-f',
      'lavfi',
      '-i',
      'sine=frequency=440:sample_rate=44100',
      '-t',
      '5',
      '-c:v',
      'libx264',
      '-preset',
      'veryfast',
      '-pix_fmt',
      'yuv420p',
      '-c:a',
      'aac',
      '-b:a',
      '128k',
      '-shortest',
      '-movflags',
      '+faststart',
      outputPath,
    ],
    { timeout: 30000 },
  );
}

function escapeDrawtext(text: string): string {
  return text
    .replace(/\\/g, '\\\\')
    .replace(/:/g, '\\:')
    .replace(/'/g, "\\'")
    .replace(/%/g, '\\%')
    .replace(/\n/g, ' ');
}

export function buildPiecewiseKeyframeExpr(
  keyframes: ClipKeyframe[],
  baseOffset: number,
  startSec: number,
  fps: number,
): string | null {
  if (keyframes.length === 0) return null;
  const sorted = [...keyframes].sort((a, b) => a.frame - b.frame);
  if (sorted.length === 1) {
    return (baseOffset + sorted[0].value).toFixed(3);
  }

  const lastVal = (baseOffset + sorted[sorted.length - 1].value).toFixed(3);
  let expr = lastVal;

  for (let i = sorted.length - 2; i >= 0; i--) {
    const k0 = sorted[i];
    const k1 = sorted[i + 1];
    const t0 = startSec + framesToSeconds(k0.frame, fps);
    const t1 = startSec + framesToSeconds(k1.frame, fps);
    const v0 = baseOffset + k0.value;
    const v1 = baseOffset + k1.value;
    const dt = Math.max(0.001, t1 - t0);
    const segmentExpr =
      i === 0
        ? `${v0.toFixed(3)}+(${(v1 - v0).toFixed(3)})*min(1,max(0,(t-${t0.toFixed(3)})/${dt.toFixed(3)}))`
        : `${v0.toFixed(3)}+(${(v1 - v0).toFixed(3)})*((t-${t0.toFixed(3)})/${dt.toFixed(3)})`;
    expr = `if(lt(t,${t1.toFixed(3)}),${segmentExpr},${expr})`;
  }

  return `'${expr}'`;
}

function unwrapOuterSingleQuotes(expr: string): string {
  const trimmed = expr.trim();
  if (trimmed.length >= 2 && trimmed.startsWith("'") && trimmed.endsWith("'")) {
    return trimmed.slice(1, -1);
  }
  return trimmed;
}

export function buildTransitionOverlayPositionExpr(options: {
  transitionIn?: TimelineClip['transitionIn'] | null;
  baseX: number;
  baseY: number;
  rawPosXExpr: string;
  rawPosYExpr: string;
  startSec: number;
  fps: number;
  width: number;
  height: number;
}): { posXExpr: string; posYExpr: string } {
  const { transitionIn, baseX, baseY, rawPosXExpr, rawPosYExpr, startSec, fps, width, height } = options;
  let innerX = unwrapOuterSingleQuotes(rawPosXExpr);
  let innerY = unwrapOuterSingleQuotes(rawPosYExpr);

  if (
    transitionIn &&
    transitionIn.durationFrames > 0 &&
    (transitionIn.type === 'wipeleft' ||
      transitionIn.type === 'wiperight' ||
      transitionIn.type === 'slideup')
  ) {
    const transSec = Math.max(0.08, framesToSeconds(transitionIn.durationFrames, fps));
    const endTrans = (startSec + transSec).toFixed(3);
    const startStr = startSec.toFixed(3);
    const spanStr = transSec.toFixed(3);

    if (transitionIn.type === 'wipeleft') {
      innerX = `if(lt(t,${endTrans}),${baseX}+${Math.round(width * 0.25)}*(1-(t-${startStr})/${spanStr}),${innerX})`;
    } else if (transitionIn.type === 'wiperight') {
      innerX = `if(lt(t,${endTrans}),${baseX}-${Math.round(width * 0.25)}*(1-(t-${startStr})/${spanStr}),${innerX})`;
    } else if (transitionIn.type === 'slideup') {
      innerY = `if(lt(t,${endTrans}),${baseY}+${Math.round(height * 0.18)}*(1-(t-${startStr})/${spanStr}),${innerY})`;
    }
  }

  return {
    posXExpr: innerX.includes(',') ? `'${innerX}'` : innerX,
    posYExpr: innerY.includes(',') ? `'${innerY}'` : innerY,
  };
}

export function selectExportCodecArgs(
  format: 'mp4' | 'webm' | 'hevc',
  qualityPreset: 'draft' | 'balanced' | 'high',
): string[] {
  if (format === 'webm') {
    const crf = qualityPreset === 'high' ? '24' : qualityPreset === 'draft' ? '36' : '30';
    return [
      '-c:v',
      'libvpx-vp9',
      '-crf',
      crf,
      '-b:v',
      '0',
      '-row-mt',
      '1',
      '-tile-columns',
      '2',
      '-c:a',
      'libopus',
      '-b:a',
      '128k',
    ];
  }

  if (format === 'hevc') {
    const crf = qualityPreset === 'high' ? '20' : qualityPreset === 'draft' ? '30' : '24';
    const preset = qualityPreset === 'high' ? 'medium' : 'veryfast';
    return [
      '-c:v',
      'libx265',
      '-preset',
      preset,
      '-crf',
      crf,
      '-tag:v',
      'hvc1',
      '-c:a',
      'aac',
      '-b:a',
      '160k',
      '-movflags',
      '+faststart',
    ];
  }

  const crf = qualityPreset === 'high' ? '18' : qualityPreset === 'draft' ? '28' : '22';
  const preset = qualityPreset === 'high' ? 'medium' : 'veryfast';
  return [
    '-c:v',
    'libx264',
    '-preset',
    preset,
    '-crf',
    crf,
    '-tune',
    'film',
    '-c:a',
    'aac',
    '-b:a',
    qualityPreset === 'high' ? '192k' : '128k',
    '-movflags',
    '+faststart',
  ];
}

export interface AssetLookupRow {
  id: string;
  bucket_id: string;
  storage_path: string;
  asset_type: string;
  mime_type: string;
}

export async function extractStillFrame(
  inputPath: string,
  outputPath: string,
  seekSeconds = 1.0,
  ffmpegPathOverride?: string | null,
): Promise<void> {
  const ffmpegBin = await requireFfmpegBin(ffmpegPathOverride);
  fs.mkdirSync(path.dirname(outputPath), { recursive: true });
  await execFileAsync(
    ffmpegBin,
    ['-y', '-threads', '0', '-ss', Math.max(0, seekSeconds).toFixed(2), '-i', inputPath, '-frames:v', '1', '-q:v', '2', outputPath],
    { timeout: 25000 },
  );
}

export async function renderTimelineWithFfmpeg(options: {
  timeline: TimelineDocument;
  assetsById: Map<string, AssetLookupRow>;
  outputPath: string;
  qualityPreset: 'draft' | 'balanced' | 'high';
  format?: 'mp4' | 'webm' | 'hevc';
  burnInTimecode?: boolean;
  normalizeAudio?: boolean;
  onProgress: (pct: number) => void;
  ffmpegPath?: string | null;
  ffprobePath?: string | null;
}): Promise<{ durationSeconds: number; width: number; height: number }> {
  const {
    timeline,
    assetsById,
    outputPath,
    qualityPreset,
    format = 'mp4',
    burnInTimecode = false,
    normalizeAudio = false,
    onProgress,
    ffmpegPath,
    ffprobePath,
  } = options;
  const ffmpegBin = await requireFfmpegBin(ffmpegPath);
  const width = timeline.sequence.width;
  const height = timeline.sequence.height;
  const fps = Math.max(1, timeline.sequence.frameRate || 30);

  let maxEndFrame = 0;
  const videoClips: TimelineClip[] = [];
  const overlayClips: TimelineClip[] = [];
  const audioClips: TimelineClip[] = [];
  const mutedVisualAudioIds = new Set<string>();

  for (const track of timeline.tracks) {
    if (!track.visible && track.type !== 'audio') continue;
    for (const clip of track.clips) {
      const end = clip.startFrame + getClipDurationFrames(clip);
      if (end > maxEndFrame) maxEndFrame = end;
      if (track.type === 'video') {
        videoClips.push(clip);
        if (track.muted) mutedVisualAudioIds.add(clip.id);
      } else if (track.type === 'overlay') {
        overlayClips.push(clip);
      } else if (track.type === 'audio' && !track.muted) {
        audioClips.push(clip);
      }
    }
  }

  const totalSeconds = Math.max(1, Number(framesToSeconds(maxEndFrame || fps * 3, fps).toFixed(3)));
  fs.mkdirSync(path.dirname(outputPath), { recursive: true });

  const scratchDir = path.join(STORAGE_ROOT, 'tmp', `job-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`);
  fs.mkdirSync(scratchDir, { recursive: true });

  try {
    const inputArgs: string[] = [];
    // Input 0: solid sequence background canvas
    inputArgs.push(
      '-f',
      'lavfi',
      '-i',
      `color=c=${timeline.sequence.background}:s=${width}x${height}:r=${fps}:d=${totalSeconds}`,
    );

    const mediaInputIndexByClipId = new Map<string, { idx: number; isImage: boolean; hasAudio: boolean }>();
    let nextInputIdx = 1;

    const allMediaClips = [...videoClips, ...overlayClips, ...audioClips];
    const probeTasks: Array<{ clip: TimelineClip; filePath: string; mimeType: string }> = [];

    for (const clip of allMediaClips) {
      if (clip.kind !== 'media' || !clip.assetId) continue;
      const asset = assetsById.get(clip.assetId);
      if (!asset) {
        throw new Error(`Missing referenced asset ${clip.assetId}`);
      }
      const filePath = resolveStoragePath(asset.bucket_id, asset.storage_path);
      if (!fs.existsSync(filePath)) {
        throw new Error(`Source file not found for asset ${clip.name}`);
      }
      probeTasks.push({ clip, filePath, mimeType: asset.mime_type });
    }

    const probeResults = await Promise.all(
      probeTasks.map(async (item) => ({
        ...item,
        probe: await probeMediaFile(item.filePath, ffprobePath),
      })),
    );

    for (const item of probeResults) {
      const isImage = item.mimeType.startsWith('image/');
      if (isImage) {
        inputArgs.push('-loop', '1', '-t', String(totalSeconds), '-i', item.filePath);
      } else {
        inputArgs.push('-i', item.filePath);
      }
      mediaInputIndexByClipId.set(item.clip.id, {
        idx: nextInputIdx++,
        isImage,
        hasAudio: item.probe.hasAudio,
      });
    }

    const filterParts: string[] = [];
    let currentVideoLabel = '[0:v]';
    let step = 0;

    const orderedVisualClips = [...videoClips, ...overlayClips].sort((a, b) => a.startFrame - b.startFrame);
    const fontPath = findAvailableFont();
    const supportsDrawtext = await hasFfmpegFilter(ffmpegBin, 'drawtext');

    for (const clip of orderedVisualClips) {
      const startSec = framesToSeconds(clip.startFrame, fps);
      const durFrames = getClipDurationFrames(clip);
      const durSec = Math.max(0.04, framesToSeconds(durFrames, fps));
      const endSec = startSec + durSec;

      if (clip.kind === 'title' && clip.title) {
        if (!supportsDrawtext) {
          continue;
        }
        const nextLabel = `[v${++step}]`;
        const escapedText = escapeDrawtext(clip.title.text);
        const yExpr =
          clip.title.stylePreset === 'lower-third' ? `h*0.78-th/2` : `(h-th)/2`;
        const fontArg = fontPath ? `fontfile='${fontPath}':` : '';
        const boxArg =
          clip.title.stylePreset === 'lower-third'
            ? `:box=1:boxcolor=0x0F172ACC:boxborderw=14`
            : '';
        filterParts.push(
          `${currentVideoLabel}drawtext=${fontArg}text='${escapedText}':fontsize=${Math.round(
            clip.title.fontSize,
          )}:fontcolor=${clip.title.colorHex}:shadowcolor=0x00000099:shadowx=2:shadowy=2:x=(w-tw)/2:y=${yExpr}${boxArg}:enable='between(t,${startSec.toFixed(
            3,
          )},${endSec.toFixed(3)})'${nextLabel}`,
        );
        currentVideoLabel = nextLabel;
        continue;
      }

      const inputInfo = mediaInputIndexByClipId.get(clip.id);
      if (!inputInfo) continue;

      const srcInSec = framesToSeconds(clip.sourceInFrame, fps);
      const srcOutSec = framesToSeconds(clip.sourceOutFrame + 1, fps);
      const speed = Math.max(0.25, Math.min(4, clip.speed || 1));

      const prepLabel = `[cprep${++step}]`;
      const scaleKfs = (clip.keyframes || []).filter((k) => k.property === 'scaleX').sort((a, b) => a.frame - b.frame);
      const endScale = scaleKfs.length > 0 ? scaleKfs[scaleKfs.length - 1].value : clip.transform.scaleX;
      const effectiveScaleX = Math.max(0.1, (clip.transform.scaleX + endScale) / 2);
      const scaledW = Math.max(16, Math.round(width * effectiveScaleX));
      const scaledH = Math.max(16, Math.round(height * Math.max(0.1, clip.transform.scaleY)));
      const evenW = scaledW % 2 === 0 ? scaledW : scaledW + 1;
      const evenH = scaledH % 2 === 0 ? scaledH : scaledH + 1;

      const filters: string[] = [
        `trim=start=${srcInSec.toFixed(3)}:end=${srcOutSec.toFixed(3)}`,
        `setpts=(PTS-STARTPTS)/${speed.toFixed(3)}+${startSec.toFixed(3)}/TB`,
        `scale=${evenW}:${evenH}:force_original_aspect_ratio=decrease:flags=lanczos`,
        `format=rgba`,
      ];

      for (const cf of buildFfmpegColorFilters(clip.colorGrade)) {
        filters.push(cf);
      }

      if (clip.blurAmount > 0.1) {
        filters.push(`gblur=sigma=${clip.blurAmount.toFixed(2)}`);
      }

      if (clip.chromaKey.enabled) {
        const keyHex = clip.chromaKey.colorHex.replace('#', '0x');
        filters.push(
          `colorkey=${keyHex}:${clip.chromaKey.similarity.toFixed(2)}:${clip.chromaKey.blend.toFixed(2)}`,
        );
      }

      const rotKfs = (clip.keyframes || []).filter((k) => k.property === 'rotation');
      if (rotKfs.length >= 2) {
        const avgRot =
          rotKfs.reduce((sum, k) => sum + k.value, 0) / rotKfs.length;
        if (Math.abs(avgRot) > 0.5) {
          const rad = ((avgRot * Math.PI) / 180).toFixed(4);
          filters.push(`rotate=${rad}:c=none:ow=rotw(${rad}):oh=roth(${rad})`);
        }
      } else if (Math.abs(clip.transform.rotation) > 0.5) {
        const rad = ((clip.transform.rotation * Math.PI) / 180).toFixed(4);
        filters.push(`rotate=${rad}:c=none:ow=rotw(${rad}):oh=roth(${rad})`);
      }

      if (clip.fadeInFrames > 0) {
        const fadeInSec = Math.max(0.04, framesToSeconds(clip.fadeInFrames, fps));
        filters.push(`fade=t=in:st=${startSec.toFixed(3)}:d=${fadeInSec.toFixed(3)}:alpha=1`);
      } else if (
        clip.transitionIn &&
        clip.transitionIn.type !== 'cut' &&
        clip.transitionIn.durationFrames > 0
      ) {
        const transSec = Math.max(0.04, framesToSeconds(clip.transitionIn.durationFrames, fps));
        filters.push(`fade=t=in:st=${startSec.toFixed(3)}:d=${transSec.toFixed(3)}:alpha=1`);
      }

      if (clip.fadeOutFrames > 0) {
        const fadeOutSec = Math.max(0.04, framesToSeconds(clip.fadeOutFrames, fps));
        const fadeOutStart = Math.max(startSec, endSec - fadeOutSec);
        filters.push(`fade=t=out:st=${fadeOutStart.toFixed(3)}:d=${fadeOutSec.toFixed(3)}:alpha=1`);
      }

      const opacityKfs = (clip.keyframes || []).filter((k) => k.property === 'opacity');
      const targetOpacity =
        opacityKfs.length > 0
          ? opacityKfs.reduce((sum, k) => sum + k.value, 0) / opacityKfs.length
          : clip.transform.opacity;
      if (targetOpacity < 0.99) {
        filters.push(`colorchannelmixer=aa=${Math.max(0, Math.min(1, targetOpacity)).toFixed(2)}`);
      }

      filterParts.push(`[${inputInfo.idx}:v]${filters.join(',')}${prepLabel}`);

      const nextVideoLabel = `[v${++step}]`;
      const xKfs = (clip.keyframes || []).filter((k) => k.property === 'x');
      const yKfs = (clip.keyframes || []).filter((k) => k.property === 'y');

      const baseX = Math.round(width / 2 - evenW / 2 + clip.transform.x);
      const baseY = Math.round(height / 2 - evenH / 2 + clip.transform.y);

      const rawPosXExpr =
        buildPiecewiseKeyframeExpr(xKfs, Math.round(width / 2 - evenW / 2), startSec, fps) ??
        String(baseX);
      const rawPosYExpr =
        buildPiecewiseKeyframeExpr(yKfs, Math.round(height / 2 - evenH / 2), startSec, fps) ??
        String(baseY);

      const { posXExpr, posYExpr } = buildTransitionOverlayPositionExpr({
        transitionIn: clip.transitionIn,
        baseX,
        baseY,
        rawPosXExpr,
        rawPosYExpr,
        startSec,
        fps,
        width,
        height,
      });

      filterParts.push(
        `${currentVideoLabel}${prepLabel}overlay=x=${posXExpr}:y=${posYExpr}:eof_action=pass:enable='between(t,${startSec.toFixed(
          3,
        )},${endSec.toFixed(3)})'${nextVideoLabel}`,
      );
      currentVideoLabel = nextVideoLabel;
    }

    if (burnInTimecode && supportsDrawtext) {
      const tcLabel = `[vtc${++step}]`;
      const fontArg = fontPath ? `fontfile='${fontPath}':` : '';
      filterParts.push(
        `${currentVideoLabel}drawtext=${fontArg}text='%{pts\\:hms}':fontsize=20:fontcolor=white:box=1:boxcolor=0x00000099:boxborderw=8:x=w-tw-24:y=24${tcLabel}`,
      );
      currentVideoLabel = tcLabel;
    }

    // Audio assembly with sync resampling, track mutes, atempo speed sync, fades, Fairlight ducking, and anti-clipping limiter
    const audioTrackMeta = new Map<string, { trackName: string; isVoice: boolean }>();
    for (const track of timeline.tracks) {
      for (const clip of track.clips) {
        const lowerName = `${track.name} ${clip.name}`.toLowerCase();
        const isVoice = /voice|voiceover|dialogue|narration|vocal|speech|mic/.test(lowerName);
        audioTrackMeta.set(clip.id, { trackName: track.name, isVoice });
      }
    }

    const voiceLabels: string[] = [];
    const musicLabels: string[] = [];
    for (const clip of [...videoClips, ...audioClips]) {
      const inputInfo = mediaInputIndexByClipId.get(clip.id);
      if (!inputInfo || !inputInfo.hasAudio || clip.volume <= 0 || mutedVisualAudioIds.has(clip.id)) continue;
      const startMs = Math.round(framesToSeconds(clip.startFrame, fps) * 1000);
      const srcInSec = framesToSeconds(clip.sourceInFrame, fps);
      const srcOutSec = framesToSeconds(clip.sourceOutFrame + 1, fps);
      const clipDurSec = Math.max(0.05, framesToSeconds(getClipDurationFrames(clip), fps));
      const aLabel = `[a${++step}]`;

      const aFilters: string[] = [
        `aresample=async=1:first_pts=0`,
        `atrim=start=${srcInSec.toFixed(3)}:end=${srcOutSec.toFixed(3)}`,
        `asetpts=PTS-STARTPTS`,
        ...buildAtempoFilters(clip.speed || 1),
        `volume=${clip.volume.toFixed(2)}`,
      ];
      if (clip.fadeInFrames > 0) {
        const fin = Math.max(0.04, framesToSeconds(clip.fadeInFrames, fps));
        aFilters.push(`afade=t=in:st=0:d=${fin.toFixed(3)}`);
      }
      if (clip.fadeOutFrames > 0) {
        const fout = Math.max(0.04, framesToSeconds(clip.fadeOutFrames, fps));
        aFilters.push(`afade=t=out:st=${Math.max(0, clipDurSec - fout).toFixed(3)}:d=${fout.toFixed(3)}`);
      }
      aFilters.push(`adelay=${startMs}|${startMs}`);
      filterParts.push(`[${inputInfo.idx}:a]${aFilters.join(',')}${aLabel}`);
      if (audioTrackMeta.get(clip.id)?.isVoice) {
        voiceLabels.push(aLabel);
      } else {
        musicLabels.push(aLabel);
      }
    }

    const mixPlan = buildAudioMixFilterGraph({
      voiceLabels,
      musicLabels,
      normalizeAudio,
      duckMusicUnderVoice: Boolean(timeline.sequence.duckMusicUnderVoice),
    });

    let finalAudioLabel = mixPlan.outputLabel;
    for (const part of mixPlan.filterParts) {
      filterParts.push(part);
    }
    if (!finalAudioLabel) {
      inputArgs.push('-f', 'lavfi', '-t', String(totalSeconds), '-i', 'anullsrc=channel_layout=stereo:sample_rate=44100');
      filterParts.push(`[${nextInputIdx}:a]anull[anull_out]`);
      finalAudioLabel = '[anull_out]';
    }

    const finalVideoLabel = '[vfinal]';
    filterParts.push(`${currentVideoLabel}format=yuv420p${finalVideoLabel}`);

    const codecArgs = selectExportCodecArgs(format, qualityPreset);

    const args = [
      '-y',
      '-threads',
      '0',
      '-filter_complex_threads',
      '0',
      ...inputArgs,
      '-filter_complex',
      filterParts.join(';'),
      '-map',
      finalVideoLabel,
      '-map',
      finalAudioLabel,
      '-t',
      totalSeconds.toFixed(3),
      ...codecArgs,
      outputPath,
    ];

    await new Promise<void>((resolve, reject) => {
      const child = spawn(ffmpegBin, args, { shell: false });
      let stderrLog = '';
      const timer = setTimeout(() => {
        child.kill('SIGKILL');
        reject(new Error('FFmpeg render timed out'));
      }, 240000);

      child.stderr.on('data', (chunk: Buffer) => {
        const text = chunk.toString();
        stderrLog += text;
        const match = text.match(/time=(\d+):(\d+):(\d+\.\d+)/);
        if (match) {
          const secs = Number(match[1]) * 3600 + Number(match[2]) * 60 + Number(match[3]);
          const pct = Math.min(98, Math.max(5, Math.round((secs / totalSeconds) * 100)));
          onProgress(pct);
        }
      });

      child.on('error', (err) => {
        clearTimeout(timer);
        reject(err);
      });

      child.on('close', (code) => {
        clearTimeout(timer);
        if (code === 0) {
          onProgress(100);
          resolve();
        } else {
          reject(new Error(`FFmpeg exited with code ${code}: ${stderrLog.slice(-400)}`));
        }
      });
    });

    return { durationSeconds: totalSeconds, width, height };
  } finally {
    fs.rmSync(scratchDir, { recursive: true, force: true });
  }
}

export interface AudioMixGraphResult {
  filterParts: string[];
  outputLabel: string;
}

export function buildAudioMixFilterGraph(options: {
  voiceLabels: string[];
  musicLabels: string[];
  normalizeAudio: boolean;
  duckMusicUnderVoice: boolean;
}): AudioMixGraphResult {
  const { voiceLabels, musicLabels, normalizeAudio, duckMusicUnderVoice } = options;
  const totalCount = voiceLabels.length + musicLabels.length;
  if (totalCount === 0) {
    return { filterParts: [], outputLabel: '' };
  }

  const filterParts: string[] = [];
  const normSuffix = normalizeAudio ? ',loudnorm=I=-14:TP=-1.0:LRA=11' : '';

  if (duckMusicUnderVoice && voiceLabels.length > 0 && musicLabels.length > 0) {
    const rawVoiceLabel =
      voiceLabels.length === 1
        ? voiceLabels[0]
        : `[voraw]`;
    if (voiceLabels.length > 1) {
      filterParts.push(
        `${voiceLabels.join('')}amix=inputs=${voiceLabels.length}:duration=longest:normalize=0${rawVoiceLabel}`,
      );
    }

    const rawMusicLabel =
      musicLabels.length === 1
        ? musicLabels[0]
        : `[musraw]`;
    if (musicLabels.length > 1) {
      filterParts.push(
        `${musicLabels.join('')}amix=inputs=${musicLabels.length}:duration=longest:normalize=0${rawMusicLabel}`,
      );
    }

    filterParts.push(`${rawVoiceLabel}asplit=2[vo_main][vo_sc]`);
    filterParts.push(
      `${rawMusicLabel}[vo_sc]sidechaincompress=threshold=0.02:ratio=6:attack=80:release=450[mus_ducked]`,
    );
    filterParts.push(
      `[vo_main][mus_ducked]amix=inputs=2:duration=longest:normalize=0${normSuffix},alimiter=limit=0.95[aout]`,
    );
    return { filterParts, outputLabel: '[aout]' };
  }

  const allLabels = [...voiceLabels, ...musicLabels];
  if (allLabels.length === 1) {
    if (normalizeAudio) {
      filterParts.push(`${allLabels[0]}loudnorm=I=-14:TP=-1.0:LRA=11[anorm]`);
      return { filterParts, outputLabel: '[anorm]' };
    }
    return { filterParts, outputLabel: allLabels[0] };
  }

  filterParts.push(
    `${allLabels.join('')}amix=inputs=${allLabels.length}:duration=longest:normalize=0${normSuffix},alimiter=limit=0.95[aout]`,
  );
  return { filterParts, outputLabel: '[aout]' };
}

export type MediaEnhancePreset =
  | 'stabilize'
  | 'upscale-sharpen'
  | 'slowmo-optical'
  | 'denoise'
  | 'reverse';

export async function enhanceMediaFileWithFfmpeg(options: {
  inputPath: string;
  outputPath: string;
  preset: MediaEnhancePreset;
  hasAudio: boolean;
  ffmpegPath?: string | null;
}): Promise<void> {
  const { inputPath, outputPath, preset, hasAudio, ffmpegPath } = options;
  const ffmpegBin = await requireFfmpegBin(ffmpegPath);
  fs.mkdirSync(path.dirname(outputPath), { recursive: true });

  const vfMap: Record<MediaEnhancePreset, string> = {
    stabilize: 'deshake,format=yuv420p',
    'upscale-sharpen': 'scale=min(3840\\,iw*2):-2:flags=lanczos,unsharp=5:5:0.85:5:5:0.0,format=yuv420p',
    'slowmo-optical': 'minterpolate=fps=48:mi_mode=blend,setpts=2.0*PTS,format=yuv420p',
    denoise: 'hqdn3d=3:2:4:3,unsharp=3:3:0.35:3:3:0.0,format=yuv420p',
    reverse: 'scale=min(1280\\,iw):-2:flags=lanczos,reverse,format=yuv420p',
  };

  const args: string[] = ['-y', '-threads', '0', '-i', inputPath, '-vf', vfMap[preset]];

  if (hasAudio) {
    if (preset === 'slowmo-optical') {
      args.push('-af', 'atempo=0.5');
    } else if (preset === 'reverse') {
      args.push('-af', 'areverse');
    } else {
      args.push('-c:a', 'aac', '-b:a', '160k');
    }
  } else {
    args.push('-an');
  }

  args.push('-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20', '-movflags', '+faststart', outputPath);

  await execFileAsync(ffmpegBin, args, { timeout: 120_000, maxBuffer: 12 * 1024 * 1024 });
}



/**
 * Prepare a still reference image for the Wan actor-replacement API.
 * The provider accepts JPEG/PNG images up to 5 MB and 4096 px per side.
 */
export async function prepareActorReplacementIdentityImage(
  inputPath: string,
  outputPath: string,
): Promise<void> {
  const ffmpegBin = await requireFfmpegBin();
  fs.mkdirSync(path.dirname(outputPath), { recursive: true });
  await execFileAsync(
    ffmpegBin,
    [
      '-y',
      '-threads',
      '0',
      '-i',
      inputPath,
      '-frames:v',
      '1',
      '-vf',
      "scale=w='min(1024,iw)':h='min(1024,ih)':force_original_aspect_ratio=decrease",
      '-q:v',
      '2',
      '-f',
      'image2',
      outputPath,
    ],
    { timeout: 45_000, maxBuffer: 4 * 1024 * 1024 },
  );
  const stat = fs.statSync(outputPath);
  if (!stat.size || stat.size > 5 * 1024 * 1024) {
    throw new Error('The selected identity frame could not be prepared below the provider 5 MB image limit.');
  }
  const imageProbe = await probeMediaFile(outputPath);
  if (!imageProbe.width || !imageProbe.height || imageProbe.width < 200 || imageProbe.height < 200) {
    throw new Error('The selected identity frame must be at least 200 pixels wide and high.');
  }
  const ratio = imageProbe.width / imageProbe.height;
  if (ratio < 1 / 3 || ratio > 3) {
    throw new Error('The identity frame aspect ratio must be between 1:3 and 3:1.');
  }
}

/**
 * Normalize the target clip to a provider-compatible MP4 while preserving
 * its original frame cadence and optional audio stream.
 */
export async function prepareActorReplacementTargetVideo(
  inputPath: string,
  outputPath: string,
): Promise<MediaProbeResult> {
  const inputProbe = await probeMediaFile(inputPath);
  if (!inputProbe.hasVideo || inputProbe.durationSeconds == null) {
    throw new Error('The target asset must contain a readable video stream.');
  }
  if (inputProbe.durationSeconds < 2 || inputProbe.durationSeconds > 30) {
    throw new Error('Actor replacement accepts target clips between 2 and 30 seconds.');
  }
  if (!inputProbe.width || !inputProbe.height || inputProbe.width < 200 || inputProbe.height < 200) {
    throw new Error('The target video must be at least 200 pixels wide and high.');
  }
  const ratio = inputProbe.width / inputProbe.height;
  if (ratio < 1 / 3 || ratio > 3) {
    throw new Error('The target video aspect ratio must be between 1:3 and 3:1.');
  }

  const ffmpegBin = await requireFfmpegBin();
  fs.mkdirSync(path.dirname(outputPath), { recursive: true });
  await execFileAsync(
    ffmpegBin,
    [
      '-y',
      '-threads',
      '0',
      '-i',
      inputPath,
      '-map',
      '0:v:0',
      '-map',
      '0:a?',
      '-vf',
      "scale=w='min(1920,iw)':h='min(1920,ih)':force_original_aspect_ratio=decrease:force_divisible_by=2,format=yuv420p",
      '-c:v',
      'libx264',
      '-preset',
      'veryfast',
      '-crf',
      '22',
      '-pix_fmt',
      'yuv420p',
      '-c:a',
      'aac',
      '-b:a',
      '160k',
      '-movflags',
      '+faststart',
      outputPath,
    ],
    { timeout: 240_000, maxBuffer: 8 * 1024 * 1024 },
  );

  const stat = fs.statSync(outputPath);
  if (stat.size > 200 * 1024 * 1024) {
    throw new Error('The normalized target video exceeds the provider 200 MB limit. Use a shorter or smaller clip.');
  }
  const outputProbe = await probeMediaFile(outputPath);
  if (!outputProbe.hasVideo || outputProbe.durationSeconds == null) {
    throw new Error('FFmpeg could not validate the normalized target video.');
  }
  return outputProbe;
}

/**
 * Keep the target clip's original soundtrack while retaining the generated
 * replacement video. Called only when the target clip has an audio stream.
 */
export async function preserveActorReplacementTargetAudio(
  generatedVideoPath: string,
  targetVideoPath: string,
  outputPath: string,
): Promise<void> {
  const ffmpegBin = await requireFfmpegBin();
  fs.mkdirSync(path.dirname(outputPath), { recursive: true });
  await execFileAsync(
    ffmpegBin,
    [
      '-y',
      '-threads',
      '0',
      '-i',
      generatedVideoPath,
      '-i',
      targetVideoPath,
      '-map',
      '0:v:0',
      '-map',
      '1:a:0',
      '-c:v',
      'copy',
      '-c:a',
      'aac',
      '-b:a',
      '192k',
      '-shortest',
      '-movflags',
      '+faststart',
      outputPath,
    ],
    { timeout: 180_000, maxBuffer: 8 * 1024 * 1024 },
  );
}
