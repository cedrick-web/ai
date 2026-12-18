import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import {
  discoverSystemExecutable,
  ensureRuntimeExecutable,
  probeMediaFile,
  type MediaProbeResult,
} from './ffmpeg.ts';

const execFileAsync = promisify(execFile);
const DEFAULT_MAX_CLIP_SECONDS = 20;
const DEFAULT_FPS = 30;
const PROCESS_TIMEOUT_MS = 30 * 60 * 1000;
const INFERENCE_TIMEOUT_MS = 3 * 60 * 60 * 1000;

export type WanActorMotionTransferMode = 'replace-target-actor' | 'transfer-reference-performance';

export interface WanAnimateCapabilities {
  configured: boolean;
  ready: boolean;
  busy: boolean;
  reason: string | null;
  repoReady: boolean;
  checkpointReady: boolean;
  preprocessCheckpointsReady: boolean;
  ffmpegAvailable: boolean;
  ffprobeAvailable: boolean;
  pythonAvailable: boolean;
  pythonVersion: string | null;
  requiredModulesReady: boolean;
  missingPythonModules: string[];
  cudaAvailable: boolean;
  cudaDeviceName: string | null;
  cudaMemoryGb: number | null;
  maxClipDurationSeconds: number;
  supportedSizes: string[];
}

interface WanRuntimeConfig {
  repoDir: string | null;
  checkpointDir: string | null;
  pythonExecutable: string;
  workspaceDir: string;
  maxClipDurationSeconds: number;
  fps: number;
  useRelighting: boolean;
}

export interface WanActorMotionTransferInput {
  identityVideoPath: string;
  targetVideoPath: string;
  outputPath: string;
  mode: WanActorMotionTransferMode;
  referenceTimeSeconds: number;
  identityStartSeconds: number;
  targetStartSeconds: number;
  durationSeconds: number;
  prompt: string;
  preserveTargetAudio: boolean;
  usePoseRetargeting?: boolean;
  reservationHeld?: boolean;
  useRelighting?: boolean;
  maskIterations?: number;
  maskKernelSize?: number;
  onProgress?: (progress: number, stage: string) => void;
}

interface WanFrameSize {
  width: 1280 | 720;
  height: 720 | 1280;
  size: '1280*720' | '720*1280';
}

interface WanClipWindow {
  durationSeconds: number;
  identityReferenceOffsetSeconds: number;
}

function runtimeConfig(): WanRuntimeConfig {
  const repoValue = process.env.WAN_ANIMATE_REPO_DIR?.trim();
  const checkpointValue = process.env.WAN_ANIMATE_CKPT_DIR?.trim();
  const maxClipSeconds = Number(process.env.WAN_ANIMATE_MAX_CLIP_SECONDS || DEFAULT_MAX_CLIP_SECONDS);
  const fps = Number(process.env.WAN_ANIMATE_FPS || DEFAULT_FPS);
  return {
    repoDir: repoValue ? path.resolve(repoValue) : null,
    checkpointDir: checkpointValue ? path.resolve(checkpointValue) : null,
    pythonExecutable:
      process.env.WAN_ANIMATE_PYTHON?.trim() ||
      (process.platform === 'win32' ? 'python' : 'python3'),
    workspaceDir: path.resolve(
      process.env.WAN_ANIMATE_WORKSPACE_DIR?.trim() ||
        path.join(os.tmpdir(), 'ai-video-studio-wan-animate'),
    ),
    maxClipDurationSeconds:
      Number.isFinite(maxClipSeconds) && maxClipSeconds >= 1
        ? Math.min(60, maxClipSeconds)
        : DEFAULT_MAX_CLIP_SECONDS,
    fps: Number.isFinite(fps) && fps >= 12 && fps <= 30 ? Math.round(fps) : DEFAULT_FPS,
    useRelighting: process.env.WAN_ANIMATE_USE_RELIGHTING !== '0',
  };
}

function hasModelWeightFiles(root: string): boolean {
  if (!fs.existsSync(root) || !fs.statSync(root).isDirectory()) return false;
  const stack = [{ dir: root, depth: 0 }];
  const allowedExtensions = new Set(['.safetensors', '.pth', '.pt', '.bin']);
  while (stack.length) {
    const current = stack.pop()!;
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(current.dir, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of entries) {
      if (entry.isFile() && allowedExtensions.has(path.extname(entry.name).toLowerCase())) {
        return true;
      }
      if (entry.isDirectory() && current.depth < 2 && !entry.name.startsWith('.')) {
        stack.push({ dir: path.join(current.dir, entry.name), depth: current.depth + 1 });
      }
    }
  }
  return false;
}

async function inspectPython(executable: string): Promise<{
  available: boolean;
  version: string | null;
  missingModules: string[];
  cudaAvailable: boolean;
  cudaDeviceName: string | null;
  cudaMemoryGb: number | null;
}> {
  const script = [
    'import importlib.util, json, platform, sys',
    "mods = ['torch', 'torchvision', 'cv2', 'onnxruntime', 'decord', 'diffusers', 'transformers', 'einops', 'imageio', 'PIL', 'numpy', 'scipy', 'tqdm']",
    'missing = [name for name in mods if importlib.util.find_spec(name) is None]',
    'cuda = False; device = None; memory = None; version = platform.python_version()',
    'try:',
    ' import torch',
    ' cuda = bool(torch.cuda.is_available())',
    ' if cuda:',
    '  props = torch.cuda.get_device_properties(0)',
    '  device = str(props.name)',
    '  memory = round(float(props.total_memory) / (1024 ** 3), 2)',
    ' version = str(torch.__version__) + " / Python " + version',
    'except Exception:',
    ' pass',
    'print(json.dumps({"version": version, "missing": missing, "cuda": cuda, "device": device, "memory": memory}))',
  ].join('\n');

  try {
    const { stdout } = await execFileAsync(executable, ['-c', script], {
      timeout: 20_000,
      maxBuffer: 1024 * 1024,
      windowsHide: true,
    });
    const parsed = JSON.parse(stdout.trim()) as {
      version?: string;
      missing?: string[];
      cuda?: boolean;
      device?: string | null;
      memory?: number | null;
    };
    return {
      available: true,
      version: parsed.version || null,
      missingModules: Array.isArray(parsed.missing) ? parsed.missing : [],
      cudaAvailable: Boolean(parsed.cuda),
      cudaDeviceName: parsed.device || null,
      cudaMemoryGb: typeof parsed.memory === 'number' ? parsed.memory : null,
    };
  } catch {
    return {
      available: false,
      version: null,
      missingModules: ['python environment / Wan dependencies'],
      cudaAvailable: false,
      cudaDeviceName: null,
      cudaMemoryGb: null,
    };
  }
}

export async function getWanAnimateCapabilities(): Promise<WanAnimateCapabilities> {
  const cfg = runtimeConfig();
  const preprocessPath = cfg.repoDir
    ? path.join(cfg.repoDir, 'wan', 'modules', 'animate', 'preprocess', 'preprocess_data.py')
    : '';
  const generatePath = cfg.repoDir ? path.join(cfg.repoDir, 'generate.py') : '';
  const processCheckpoint = cfg.checkpointDir
    ? path.join(cfg.checkpointDir, 'process_checkpoint')
    : '';
  const repoReady = Boolean(
    cfg.repoDir && fs.existsSync(preprocessPath) && fs.existsSync(generatePath),
  );
  const checkpointReady = Boolean(cfg.checkpointDir && hasModelWeightFiles(cfg.checkpointDir));
  const preprocessCheckpointsReady = Boolean(
    processCheckpoint &&
      fs.existsSync(path.join(processCheckpoint, 'det', 'yolov10m.onnx')) &&
      fs.existsSync(path.join(processCheckpoint, 'pose2d', 'vitpose_h_wholebody.onnx')) &&
      fs.existsSync(path.join(processCheckpoint, 'sam2', 'sam2_hiera_large.pt')),
  );

  const [ffmpegPath, ffprobePath, python] = await Promise.all([
    Promise.resolve(discoverSystemExecutable('ffmpeg')),
    Promise.resolve(discoverSystemExecutable('ffprobe')),
    inspectPython(cfg.pythonExecutable),
  ]);

  const configured = Boolean(cfg.repoDir && cfg.checkpointDir);
  const requiredModulesReady = python.missingModules.length === 0;
  const checks = [
    { ok: configured, reason: 'Set WAN_ANIMATE_REPO_DIR and WAN_ANIMATE_CKPT_DIR.' },
    { ok: repoReady, reason: 'Wan2.2 repository files were not found at WAN_ANIMATE_REPO_DIR.' },
    { ok: checkpointReady, reason: 'Wan2.2-Animate-14B model weights were not found at WAN_ANIMATE_CKPT_DIR.' },
    {
      ok: preprocessCheckpointsReady,
      reason: 'Wan preprocessing checkpoints are missing: det/yolov10m.onnx, pose2d/vitpose_h_wholebody.onnx, and sam2/sam2_hiera_large.pt.',
    },
    { ok: ffmpegPath !== null && ffprobePath !== null, reason: 'FFmpeg and FFprobe must be installed and available on PATH.' },
    { ok: python.available, reason: 'The configured Python executable could not start.' },
    {
      ok: requiredModulesReady,
      reason: `Install the Wan2.2 Python dependencies. Missing: ${python.missingModules.join(', ')}.`,
    },
    { ok: python.cudaAvailable, reason: 'Wan2.2 Animate requires a compatible NVIDIA CUDA GPU. CPU-only rendering is not enabled.' },
  ];
  const failed = checks.find((check) => !check.ok);

  return {
    configured,
    ready: failed === undefined,
    busy: activeWanJob,
    reason: failed?.reason ?? null,
    repoReady,
    checkpointReady,
    preprocessCheckpointsReady,
    ffmpegAvailable: ffmpegPath !== null,
    ffprobeAvailable: ffprobePath !== null,
    pythonAvailable: python.available,
    pythonVersion: python.version,
    requiredModulesReady,
    missingPythonModules: python.missingModules,
    cudaAvailable: python.cudaAvailable,
    cudaDeviceName: python.cudaDeviceName,
    cudaMemoryGb: python.cudaMemoryGb,
    maxClipDurationSeconds: cfg.maxClipDurationSeconds,
    supportedSizes: ['1280*720', '720*1280'],
  };
}

export interface CenterCropRect {
  width: number;
  height: number;
  x: number;
  y: number;
}

export function calculateCenterCrop(
  sourceWidth: number,
  sourceHeight: number,
  targetWidth: number,
  targetHeight: number,
): CenterCropRect {
  if (
    ![sourceWidth, sourceHeight, targetWidth, targetHeight].every(
      (value) => Number.isFinite(value) && value >= 2,
    )
  ) {
    throw new Error('Video dimensions must be positive and at least 2 pixels.');
  }
  const sourceRatio = sourceWidth / sourceHeight;
  const targetRatio = targetWidth / targetHeight;
  let width = sourceWidth;
  let height = sourceHeight;

  if (sourceRatio > targetRatio) {
    width = Math.floor((sourceHeight * targetRatio) / 2) * 2;
  } else if (sourceRatio < targetRatio) {
    height = Math.floor((sourceWidth / targetRatio) / 2) * 2;
  }

  width = Math.max(2, Math.min(sourceWidth, width));
  height = Math.max(2, Math.min(sourceHeight, height));
  return {
    width,
    height,
    x: Math.floor((sourceWidth - width) / 4) * 2,
    y: Math.floor((sourceHeight - height) / 4) * 2,
  };
}

export function chooseWanFrameSize(width: number, height: number, rotationDegrees = 0): WanFrameSize {
  const rotated = Math.abs(rotationDegrees % 180) === 90;
  const normalizedWidth = rotated ? height : width;
  const normalizedHeight = rotated ? width : height;
  return normalizedWidth >= normalizedHeight
    ? { width: 1280, height: 720, size: '1280*720' }
    : { width: 720, height: 1280, size: '720*1280' };
}

export function resolveWanClipWindow(params: {
  identityDuration: number;
  targetDuration: number;
  identityStartSeconds: number;
  targetStartSeconds: number;
  requestedDurationSeconds: number;
  referenceTimeSeconds: number;
  maxDurationSeconds?: number;
}): WanClipWindow {
  const identityStart = Math.max(0, params.identityStartSeconds);
  const targetStart = Math.max(0, params.targetStartSeconds);
  const identityRemaining = params.identityDuration - identityStart;
  const targetRemaining = params.targetDuration - targetStart;
  const maxDuration = Math.min(
    params.maxDurationSeconds ?? DEFAULT_MAX_CLIP_SECONDS,
    identityRemaining,
    targetRemaining,
  );
  const durationSeconds = Math.min(params.requestedDurationSeconds, maxDuration);
  if (
    !Number.isFinite(durationSeconds) ||
    durationSeconds < 1 ||
    !Number.isFinite(params.referenceTimeSeconds) ||
    params.referenceTimeSeconds < identityStart ||
    params.referenceTimeSeconds >= identityStart + durationSeconds
  ) {
    throw new Error('Choose a valid clip range of at least 1 second and a reference frame inside Video A’s selected range.');
  }
  return {
    durationSeconds: Number(durationSeconds.toFixed(3)),
    identityReferenceOffsetSeconds: Number((params.referenceTimeSeconds - identityStart).toFixed(3)),
  };
}

export function buildWanPreprocessArgs(params: {
  scriptPath: string;
  checkpointPath: string;
  videoPath: string;
  referenceImagePath: string;
  outputDirectory: string;
  width: number;
  height: number;
  fps: number;
  replacement: boolean;
  maskIterations?: number;
  maskKernelSize?: number;
  usePoseRetargeting?: boolean;
}): string[] {
  const args = [
    params.scriptPath,
    '--ckpt_path',
    params.checkpointPath,
    '--video_path',
    params.videoPath,
    '--refer_path',
    params.referenceImagePath,
    '--save_path',
    params.outputDirectory,
    '--resolution_area',
    String(params.width),
    String(params.height),
    '--fps',
    String(params.fps),
  ];
  if (params.replacement) {
    args.push(
      '--iterations',
      String(params.maskIterations ?? 3),
      '--k',
      String(params.maskKernelSize ?? 7),
      '--w_len',
      '1',
      '--h_len',
      '1',
      '--replace_flag',
    );
  } else if (params.usePoseRetargeting !== false) {
    args.push('--retarget_flag');
  }
  return args;
}

export function buildWanInferenceArgs(params: {
  generateScript: string;
  checkpointDirectory: string;
  sourceDirectory: string;
  outputPath: string;
  prompt: string;
  size: WanFrameSize['size'];
  useRelighting: boolean;
}): string[] {
  const args = [
    params.generateScript,
    '--task',
    'animate-14B',
    '--size',
    params.size,
    '--ckpt_dir',
    params.checkpointDirectory,
    '--src_root_path',
    params.sourceDirectory,
    '--frame_num',
    '77',
    '--refert_num',
    '1',
    '--replace_flag',
    '--offload_model',
    'True',
    '--convert_model_dtype',
    '--t5_cpu',
    '--sample_solver',
    'dpm++',
    '--sample_steps',
    '20',
    '--save_file',
    params.outputPath,
    '--prompt',
    params.prompt,
  ];
  if (params.useRelighting) args.push('--use_relighting_lora');
  return args;
}

function runProcess(
  command: string,
  args: string[],
  options: { cwd?: string; timeoutMs: number; stage: string },
): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, {
      cwd: options.cwd,
      windowsHide: true,
      stdio: ['ignore', 'ignore', 'pipe'],
      env: {
        ...process.env,
        TOKENIZERS_PARALLELISM: 'false',
        ...(options.cwd
          ? {
              PYTHONPATH: [options.cwd, process.env.PYTHONPATH].filter(Boolean).join(path.delimiter),
            }
          : {}),
      },
    });
    let stderr = '';
    let finished = false;
    const timeout = setTimeout(() => {
      if (finished) return;
      finished = true;
      child.kill();
      reject(new Error(`${options.stage} exceeded its time limit.`));
    }, options.timeoutMs);

    child.stderr?.on('data', (chunk: Buffer | string) => {
      stderr = (stderr + chunk.toString()).slice(-12_000);
    });
    child.once('error', (error) => {
      if (finished) return;
      finished = true;
      clearTimeout(timeout);
      reject(new Error(`Could not start ${options.stage}: ${error.message}`));
    });
    child.once('close', (code, signal) => {
      if (finished) return;
      finished = true;
      clearTimeout(timeout);
      if (code === 0) {
        resolve();
      } else {
        const detail = stderr.trim().slice(-4_000);
        reject(
          new Error(
            `${options.stage} failed (exit code ${String(code)}, signal ${String(signal)}).${detail ? `\n${detail}` : ''}`,
          ),
        );
      }
    });
  });
}

async function normalizeVideo(
  ffmpegPath: string,
  inputPath: string,
  outputPath: string,
  params: { startSeconds: number; durationSeconds: number; size: WanFrameSize; fps: number },
): Promise<void> {
  const { width, height } = params.size;
  const videoFilter = [
    `fps=${params.fps}`,
    `scale=${width}:${height}:force_original_aspect_ratio=decrease:flags=lanczos`,
    `pad=${width}:${height}:(ow-iw)/2:(oh-ih)/2:color=black`,
    'setsar=1',
  ].join(',');
  await runProcess(
    ffmpegPath,
    [
      '-y',
      '-ss',
      params.startSeconds.toFixed(3),
      '-i',
      inputPath,
      '-t',
      params.durationSeconds.toFixed(3),
      '-map',
      '0:v:0',
      '-vf',
      videoFilter,
      '-an',
      '-c:v',
      'libx264',
      '-preset',
      'fast',
      '-crf',
      '18',
      '-pix_fmt',
      'yuv420p',
      '-r',
      String(params.fps),
      '-movflags',
      '+faststart',
      outputPath,
    ],
    { timeoutMs: 10 * 60 * 1000, stage: 'Preparing input video' },
  );
}

async function extractIdentityFrame(
  ffmpegPath: string,
  normalizedIdentityVideo: string,
  outputPath: string,
  seekSeconds: number,
): Promise<void> {
  await runProcess(
    ffmpegPath,
    [
      '-y',
      '-ss',
      Math.max(0, seekSeconds).toFixed(3),
      '-i',
      normalizedIdentityVideo,
      '-frames:v',
      '1',
      outputPath,
    ],
    { timeoutMs: 60_000, stage: 'Extracting the identity reference frame' },
  );
}

function requireFile(filePath: string, label: string): void {
  if (!fs.existsSync(filePath) || !fs.statSync(filePath).isFile() || fs.statSync(filePath).size === 0) {
    throw new Error(`Wan2.2 did not create the expected ${label} file.`);
  }
}

async function remuxTargetAudio(params: {
  ffmpegPath: string;
  generatedVideoPath: string;
  targetVideoPath: string;
  outputPath: string;
  targetStartSeconds: number;
  durationSeconds: number;
  targetHasAudio: boolean;
  crop: CenterCropRect;
}): Promise<void> {
  const videoFilter = `crop=${params.crop.width}:${params.crop.height}:${params.crop.x}:${params.crop.y},setsar=1`;
  const args = [
    '-y',
    '-i',
    params.generatedVideoPath,
  ];
  if (params.targetHasAudio) {
    args.push(
      '-ss',
      params.targetStartSeconds.toFixed(3),
      '-t',
      params.durationSeconds.toFixed(3),
      '-i',
      params.targetVideoPath,
    );
  }
  args.push(
    '-t',
    params.durationSeconds.toFixed(3),
    '-map',
    '0:v:0',
  );
  if (params.targetHasAudio) args.push('-map', '1:a:0?');
  args.push(
    '-vf',
    videoFilter,
    '-c:v',
    'libx264',
    '-preset',
    'fast',
    '-crf',
    '18',
    '-pix_fmt',
    'yuv420p',
  );
  if (params.targetHasAudio) {
    args.push('-c:a', 'aac', '-b:a', '192k', '-shortest');
  } else {
    args.push('-an');
  }
  args.push('-movflags', '+faststart', params.outputPath);

  await runProcess(params.ffmpegPath, args, {
    timeoutMs: 10 * 60 * 1000,
    stage: params.targetHasAudio
      ? 'Cropping to the target aspect ratio and restoring target-video audio'
      : 'Cropping the generated video to the target aspect ratio',
  });
}

async function runPreprocessor(params: {
  pythonExecutable: string;
  repoDir: string;
  checkpointDir: string;
  videoPath: string;
  referenceImagePath: string;
  outputDirectory: string;
  size: WanFrameSize;
  fps: number;
  replacement: boolean;
  maskIterations?: number;
  maskKernelSize?: number;
  usePoseRetargeting?: boolean;
}): Promise<void> {
  const scriptPath = path.join(
    params.repoDir,
    'wan',
    'modules',
    'animate',
    'preprocess',
    'preprocess_data.py',
  );
  fs.mkdirSync(params.outputDirectory, { recursive: true });
  const args = buildWanPreprocessArgs({
    scriptPath,
    checkpointPath: path.join(params.checkpointDir, 'process_checkpoint'),
    videoPath: params.videoPath,
    referenceImagePath: params.referenceImagePath,
    outputDirectory: params.outputDirectory,
    width: params.size.width,
    height: params.size.height,
    fps: params.fps,
    replacement: params.replacement,
    maskIterations: params.maskIterations,
    maskKernelSize: params.maskKernelSize,
    usePoseRetargeting: params.usePoseRetargeting,
  });
  await runProcess(params.pythonExecutable, args, {
    cwd: params.repoDir,
    timeoutMs: Number(process.env.WAN_ANIMATE_PREPROCESS_TIMEOUT_MS) || PROCESS_TIMEOUT_MS,
    stage: params.replacement ? 'Target-video segmentation and preprocessing' : 'Reference-motion preprocessing',
  });
}

let activeWanJob = false;

export function reserveWanActorMotionTransfer(): boolean {
  if (activeWanJob) return false;
  activeWanJob = true;
  return true;
}

export function releaseWanActorMotionTransferReservation(): void {
  activeWanJob = false;
}

export async function executeWanActorMotionTransfer(
  input: WanActorMotionTransferInput,
): Promise<{
  durationSeconds: number;
  width: number;
  height: number;
  frameRate: number | null;
  fileSizeBytes: number;
  mode: WanActorMotionTransferMode;
  cudaDeviceName: string | null;
  cudaMemoryGb: number | null;
}> {
  if (input.reservationHeld) {
    if (!activeWanJob) {
      throw new Error('The local Wan2.2 GPU reservation expired before the job started. Submit the render again.');
    }
  } else {
    if (activeWanJob) {
      throw new Error('The local Wan2.2 GPU is already processing another actor-transfer job. Wait for it to finish before starting another.');
    }
    activeWanJob = true;
  }
  const cfg = runtimeConfig();
  let jobDirectory = '';
  try {
    const capabilities = await getWanAnimateCapabilities();
    if (!capabilities.ready || !cfg.repoDir || !cfg.checkpointDir) {
      throw new Error(capabilities.reason || 'Wan2.2 Animate is not ready on this machine.');
    }
    const ffmpegPath = await ensureRuntimeExecutable('ffmpeg');
    const ffprobePath = await ensureRuntimeExecutable('ffprobe');
    if (!ffmpegPath || !ffprobePath) {
      throw new Error('FFmpeg and FFprobe are required to prepare and finish the videos.');
    }

    const [identityProbe, targetProbe] = await Promise.all([
      probeMediaFile(input.identityVideoPath, ffprobePath),
      probeMediaFile(input.targetVideoPath, ffprobePath),
    ]);
    validateVideoProbe(identityProbe, 'Video A');
    validateVideoProbe(targetProbe, 'Video B');

    const identityDuration = identityProbe.durationSeconds ?? 0;
    const targetDuration = targetProbe.durationSeconds ?? 0;
    const window = resolveWanClipWindow({
      identityDuration,
      targetDuration,
      identityStartSeconds: input.identityStartSeconds,
      targetStartSeconds: input.targetStartSeconds,
      requestedDurationSeconds: input.durationSeconds,
      referenceTimeSeconds: input.referenceTimeSeconds,
      maxDurationSeconds: cfg.maxClipDurationSeconds,
    });
    // probeMediaFile already swaps width/height for 90/270 degree rotation metadata.
    // Use its display dimensions directly, otherwise the frame would be rotated twice.
    const displayTargetWidth = targetProbe.width ?? 1280;
    const displayTargetHeight = targetProbe.height ?? 720;
    const size = chooseWanFrameSize(displayTargetWidth, displayTargetHeight);
    const finalCrop = calculateCenterCrop(
      size.width,
      size.height,
      displayTargetWidth,
      displayTargetHeight,
    );

    fs.mkdirSync(cfg.workspaceDir, { recursive: true });
    jobDirectory = fs.mkdtempSync(path.join(cfg.workspaceDir, 'actor-transfer-'));
    const normalizedIdentity = path.join(jobDirectory, 'identity-driver.mp4');
    const normalizedTarget = path.join(jobDirectory, 'target-scene.mp4');
    const referenceImage = path.join(jobDirectory, 'identity-reference.png');
    const identityProcessed = path.join(jobDirectory, 'identity-processed');
    const targetProcessed = path.join(jobDirectory, 'target-processed');
    const combinedInputs = path.join(jobDirectory, 'wan-inputs');
    const generatedVideo = path.join(jobDirectory, 'wan-generated.mp4');
    fs.mkdirSync(combinedInputs, { recursive: true });

    input.onProgress?.(8, 'Preparing and aligning both videos');
    await Promise.all([
      normalizeVideo(ffmpegPath, input.identityVideoPath, normalizedIdentity, {
        startSeconds: input.identityStartSeconds,
        durationSeconds: window.durationSeconds,
        size,
        fps: cfg.fps,
      }),
      normalizeVideo(ffmpegPath, input.targetVideoPath, normalizedTarget, {
        startSeconds: input.targetStartSeconds,
        durationSeconds: window.durationSeconds,
        size,
        fps: cfg.fps,
      }),
    ]);

    input.onProgress?.(18, 'Extracting the actor identity reference');
    await extractIdentityFrame(
      ffmpegPath,
      normalizedIdentity,
      referenceImage,
      window.identityReferenceOffsetSeconds,
    );
    requireFile(referenceImage, 'identity reference');

    input.onProgress?.(24, 'Detecting the reference performance and actor movement');
    let driverPoseDirectory = targetProcessed;
    if (input.mode === 'transfer-reference-performance') {
      await runPreprocessor({
        pythonExecutable: cfg.pythonExecutable,
        repoDir: cfg.repoDir,
        checkpointDir: cfg.checkpointDir,
        videoPath: normalizedIdentity,
        referenceImagePath: referenceImage,
        outputDirectory: identityProcessed,
        size,
        fps: cfg.fps,
        replacement: false,
        usePoseRetargeting: input.usePoseRetargeting,
      });
      requireFile(path.join(identityProcessed, 'src_pose.mp4'), 'reference pose video');
      requireFile(path.join(identityProcessed, 'src_face.mp4'), 'reference face video');
      driverPoseDirectory = identityProcessed;
    }

    input.onProgress?.(48, 'Segmenting the target actor and preserving the scene');
    await runPreprocessor({
      pythonExecutable: cfg.pythonExecutable,
      repoDir: cfg.repoDir,
      checkpointDir: cfg.checkpointDir,
      videoPath: normalizedTarget,
      referenceImagePath: referenceImage,
      outputDirectory: targetProcessed,
      size,
      fps: cfg.fps,
      replacement: true,
      maskIterations: input.maskIterations,
      maskKernelSize: input.maskKernelSize,
    });
    requireFile(path.join(targetProcessed, 'src_pose.mp4'), 'target pose video');
    requireFile(path.join(targetProcessed, 'src_face.mp4'), 'target face video');
    requireFile(path.join(targetProcessed, 'src_bg.mp4'), 'target background video');
    requireFile(path.join(targetProcessed, 'src_mask.mp4'), 'target actor mask video');

    input.onProgress?.(65, 'Combining identity, motion, mask, and target background');
    const selectedDriverDirectory =
      input.mode === 'transfer-reference-performance' ? driverPoseDirectory : targetProcessed;
    for (const fileName of ['src_pose.mp4', 'src_face.mp4']) {
      fs.copyFileSync(
        path.join(selectedDriverDirectory, fileName),
        path.join(combinedInputs, fileName),
      );
    }
    for (const fileName of ['src_bg.mp4', 'src_mask.mp4']) {
      fs.copyFileSync(
        path.join(targetProcessed, fileName),
        path.join(combinedInputs, fileName),
      );
    }
    fs.copyFileSync(referenceImage, path.join(combinedInputs, 'src_ref.png'));

    input.onProgress?.(72, 'Rendering the actor with target-scene lighting and colour');
    const inferenceArgs = buildWanInferenceArgs({
      generateScript: path.join(cfg.repoDir, 'generate.py'),
      checkpointDirectory: cfg.checkpointDir,
      sourceDirectory: combinedInputs,
      outputPath: generatedVideo,
      prompt:
        input.prompt.trim() ||
        'A natural photorealistic live-action performance. Preserve the target scene, camera perspective, background, occlusion, and composition. Match lighting direction, exposure, colour temperature, shadows, skin tones, edge detail, and motion blur. Keep the subject consistent and anatomically plausible.',
      size: size.size,
      useRelighting: input.useRelighting ?? cfg.useRelighting,
    });
    await runProcess(cfg.pythonExecutable, inferenceArgs, {
      cwd: cfg.repoDir,
      timeoutMs: Number(process.env.WAN_ANIMATE_INFERENCE_TIMEOUT_MS) || INFERENCE_TIMEOUT_MS,
      stage: 'Wan2.2 Animate inference',
    });
    requireFile(generatedVideo, 'generated actor-transfer video');

    input.onProgress?.(92, 'Restoring the original target-video audio');
    fs.mkdirSync(path.dirname(input.outputPath), { recursive: true });
    await remuxTargetAudio({
      ffmpegPath,
      generatedVideoPath: generatedVideo,
      targetVideoPath: input.targetVideoPath,
      outputPath: input.outputPath,
      targetStartSeconds: input.targetStartSeconds,
      durationSeconds: window.durationSeconds,
      targetHasAudio: input.preserveTargetAudio && targetProbe.hasAudio,
      crop: finalCrop,
    });

    const outputProbe = await probeMediaFile(input.outputPath, ffprobePath);
    validateVideoProbe(outputProbe, 'Generated output');
    const stat = fs.statSync(input.outputPath);
    input.onProgress?.(100, 'Actor transfer completed');
    return {
      durationSeconds: outputProbe.durationSeconds ?? window.durationSeconds,
      width: outputProbe.width ?? size.width,
      height: outputProbe.height ?? size.height,
      frameRate: outputProbe.frameRate ?? null,
      fileSizeBytes: stat.size,
      mode: input.mode,
      cudaDeviceName: capabilities.cudaDeviceName,
      cudaMemoryGb: capabilities.cudaMemoryGb,
    };
  } finally {
    if (jobDirectory && fs.existsSync(jobDirectory)) {
      fs.rmSync(jobDirectory, { recursive: true, force: true });
    }
    activeWanJob = false;
  }
}

function validateVideoProbe(probe: MediaProbeResult, label: string): void {
  if (!probe.hasVideo || !probe.width || !probe.height || !probe.durationSeconds) {
    throw new Error(`${label} must be a valid video with a detectable duration and frame size.`);
  }
}
