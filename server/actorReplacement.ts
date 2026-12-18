import { createWriteStream } from 'node:fs';
import { openAsBlob } from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { promisify } from 'node:util';
import { execFile } from 'node:child_process';

const execFileAsync = promisify(execFile);

export const WAN_ACTOR_REPLACEMENT_MODEL = 'wan2.2-animate-mix';
export type WanActorReplacementMode = 'wan-std' | 'wan-pro';

const MAX_TARGET_BYTES = 200 * 1024 * 1024;
const MAX_IDENTITY_IMAGE_BYTES = 5 * 1024 * 1024;
const MAX_OUTPUT_BYTES = 250 * 1024 * 1024;
const MIN_DURATION_SECONDS = 2;
const MAX_DURATION_SECONDS = 30;

export interface WanMediaProbe {
  durationSeconds: number | null;
  width: number | null;
  height: number | null;
  hasVideo: boolean;
}

export function getDashScopeConfig() {
  const apiKey = (process.env.DASHSCOPE_API_KEY || '').trim();
  const region = (process.env.DASHSCOPE_REGION || 'singapore').trim().toLowerCase();
  const fallbackBase =
    region === 'beijing'
      ? 'https://dashscope.aliyuncs.com'
      : 'https://dashscope-intl.aliyuncs.com';
  const baseUrl = (process.env.DASHSCOPE_API_BASE_URL || fallbackBase).trim().replace(/\/$/, '');
  const uploadBaseUrl = (process.env.DASHSCOPE_UPLOAD_API_BASE_URL || fallbackBase).trim().replace(/\/$/, '');
  return { apiKey, region, baseUrl, uploadBaseUrl };
}

function assertTrustedDashScopeBase(baseUrl: string) {
  const url = new URL(baseUrl);
  if (url.protocol !== 'https:' || !url.hostname.endsWith('.aliyuncs.com')) {
    throw new Error('DashScope API base URL must be an HTTPS Alibaba Cloud endpoint.');
  }
}

export function isDashScopeConfigured(): boolean {
  try {
    const config = getDashScopeConfig();
    if (!config.apiKey) return false;
    assertTrustedDashScopeBase(config.baseUrl);
    assertTrustedDashScopeBase(config.uploadBaseUrl);
    return true;
  } catch {
    return false;
  }
}

export function validateWanTargetMedia(probe: WanMediaProbe, fileSizeBytes: number): void {
  if (!probe.hasVideo) throw new Error('The target upload must contain a video stream.');
  if (probe.durationSeconds == null || !Number.isFinite(probe.durationSeconds)) {
    throw new Error('The target video duration could not be read.');
  }
  if (probe.durationSeconds < MIN_DURATION_SECONDS || probe.durationSeconds > MAX_DURATION_SECONDS) {
    throw new Error('Actor replacement currently accepts target clips between 2 and 30 seconds.');
  }
  if (!probe.width || !probe.height || probe.width < 200 || probe.height < 200) {
    throw new Error('The target video must be at least 200 pixels wide and high.');
  }
  const ratio = probe.width / probe.height;
  if (ratio < 1 / 3 || ratio > 3) {
    throw new Error('The target video aspect ratio must be between 1:3 and 3:1.');
  }
  if (fileSizeBytes > MAX_TARGET_BYTES) {
    throw new Error('The normalized target video must be no larger than 200 MB.');
  }
}

export function buildWanActorReplacementPayload(
  identityImageUrl: string,
  targetVideoUrl: string,
  mode: WanActorReplacementMode,
) {
  if (!identityImageUrl.startsWith('oss://') || !targetVideoUrl.startsWith('oss://')) {
    throw new Error('Actor replacement inputs must be uploaded to temporary OSS storage first.');
  }
  return {
    model: WAN_ACTOR_REPLACEMENT_MODEL,
    input: {
      image_url: identityImageUrl,
      video_url: targetVideoUrl,
      watermark: false,
    },
    parameters: { mode },
  };
}

function requireDashScopeCredentials() {
  const config = getDashScopeConfig();
  if (!config.apiKey) {
    throw new Error('Actor replacement is not configured. Add DASHSCOPE_API_KEY to the server environment.');
  }
  assertTrustedDashScopeBase(config.baseUrl);
  assertTrustedDashScopeBase(config.uploadBaseUrl);
  return config;
}

async function readJsonResponse(response: Response, action: string): Promise<Record<string, any>> {
  const raw = await response.text();
  let parsed: Record<string, any>;
  try {
    parsed = raw ? JSON.parse(raw) as Record<string, any> : {};
  } catch {
    throw new Error(`${action} returned an invalid response (HTTP ${response.status}).`);
  }
  if (!response.ok) {
    const detail =
      parsed.message ||
      parsed.code ||
      parsed.error?.message ||
      parsed.error ||
      `${response.status} ${response.statusText}`;
    throw new Error(`${action} failed: ${String(detail).slice(0, 500)}`);
  }
  return parsed;
}

export async function uploadDashScopeTemporaryFile(filePath: string): Promise<string> {
  const config = requireDashScopeCredentials();
  const policyUrl = new URL('/api/v1/uploads', config.uploadBaseUrl);
  policyUrl.searchParams.set('action', 'getPolicy');
  policyUrl.searchParams.set('model', WAN_ACTOR_REPLACEMENT_MODEL);

  const policyResponse = await fetch(policyUrl, {
    method: 'GET',
    headers: { Authorization: `Bearer ${config.apiKey}` },
    signal: AbortSignal.timeout(30_000),
  });
  const policyBody = await readJsonResponse(policyResponse, 'Requesting temporary media upload credentials');
  const data = policyBody.data as Record<string, any> | undefined;
  if (
    !data?.upload_host ||
    !data?.upload_dir ||
    !data?.policy ||
    !data?.signature ||
    !data?.oss_access_key_id ||
    !data?.x_oss_object_acl ||
    data?.x_oss_forbid_overwrite == null
  ) {
    throw new Error('DashScope returned incomplete temporary upload credentials.');
  }

  const uploadUrl = new URL(String(data.upload_host));
  if (uploadUrl.protocol !== 'https:' || !uploadUrl.hostname.endsWith('.aliyuncs.com')) {
    throw new Error('DashScope returned an untrusted temporary upload host.');
  }

  const key = `${String(data.upload_dir).replace(/^\/+|\/+$/g, '')}/${path.basename(filePath)}`;
  const form = new FormData();
  form.append('OSSAccessKeyId', String(data.oss_access_key_id));
  form.append('Signature', String(data.signature));
  form.append('policy', String(data.policy));
  if (data.x_oss_object_acl) form.append('x-oss-object-acl', String(data.x_oss_object_acl));
  if (data.x_oss_forbid_overwrite != null) {
    form.append('x-oss-forbid-overwrite', String(data.x_oss_forbid_overwrite));
  }
  form.append('key', key);
  form.append('success_action_status', '200');
  form.append('file', await openAsBlob(filePath), path.basename(filePath));

  const uploadResponse = await fetch(uploadUrl, {
    method: 'POST',
    body: form,
    signal: AbortSignal.timeout(180_000),
  });
  if (!uploadResponse.ok) {
    const detail = (await uploadResponse.text()).slice(0, 300);
    throw new Error(`Uploading temporary media to Alibaba Cloud failed (HTTP ${uploadResponse.status}): ${detail}`);
  }
  return `oss://${key}`;
}

export async function submitWanActorReplacement(params: {
  identityImageUrl: string;
  targetVideoUrl: string;
  mode: WanActorReplacementMode;
}): Promise<string> {
  const config = requireDashScopeCredentials();
  const response = await fetch(
    new URL('/api/v1/services/aigc/image2video/video-synthesis', config.baseUrl),
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${config.apiKey}`,
        'Content-Type': 'application/json',
        'X-DashScope-Async': 'enable',
        'X-DashScope-OssResourceResolve': 'enable',
      },
      body: JSON.stringify(
        buildWanActorReplacementPayload(params.identityImageUrl, params.targetVideoUrl, params.mode),
      ),
      signal: AbortSignal.timeout(60_000),
    },
  );
  const body = await readJsonResponse(response, 'Submitting actor replacement');
  const taskId = body.output?.task_id || body.task_id;
  if (typeof taskId !== 'string' || !taskId.trim()) {
    throw new Error('DashScope did not return an actor-replacement task ID.');
  }
  return taskId;
}

export interface WanTaskSnapshot {
  status: 'PENDING' | 'RUNNING' | 'SUCCEEDED' | 'FAILED' | 'CANCELED' | 'UNKNOWN';
  videoUrl?: string;
  message?: string;
}

export async function getWanActorReplacementTask(taskId: string): Promise<WanTaskSnapshot> {
  const config = requireDashScopeCredentials();
  const url = new URL(`/api/v1/tasks/${encodeURIComponent(taskId)}`, config.baseUrl);
  const response = await fetch(url, {
    headers: { Authorization: `Bearer ${config.apiKey}` },
    signal: AbortSignal.timeout(30_000),
  });
  const body = await readJsonResponse(response, 'Checking actor-replacement task');
  const output = body.output || {};
  const rawStatus = String(output.task_status || body.task_status || 'UNKNOWN').toUpperCase();
  const status = ['PENDING', 'RUNNING', 'SUCCEEDED', 'FAILED', 'CANCELED'].includes(rawStatus)
    ? rawStatus as WanTaskSnapshot['status']
    : 'UNKNOWN';
  const videoUrl =
    output.results?.video_url ||
    output.video_url ||
    output.result?.video_url ||
    body.video_url;
  return {
    status,
    ...(typeof videoUrl === 'string' ? { videoUrl } : {}),
    ...(output.message || body.message ? { message: String(output.message || body.message) } : {}),
  };
}

export async function downloadWanActorReplacementVideo(videoUrl: string, destinationPath: string): Promise<number> {
  const parsedUrl = new URL(videoUrl);
  if (
    !['https:', 'http:'].includes(parsedUrl.protocol) ||
    !parsedUrl.hostname.endsWith('.aliyuncs.com')
  ) {
    throw new Error('DashScope returned an output URL outside the trusted Alibaba Cloud domains.');
  }
  // The provider's API examples may return an HTTP OSS URL. Upgrade it to HTTPS
  // before fetching; OSS supports TLS and the signed path/query remains intact.
  parsedUrl.protocol = 'https:';
  const response = await fetch(parsedUrl, { signal: AbortSignal.timeout(180_000) });
  if (!response.ok || !response.body) {
    throw new Error(`Downloading the generated video failed (HTTP ${response.status}).`);
  }
  const contentLength = Number(response.headers.get('content-length') || 0);
  if (contentLength > MAX_OUTPUT_BYTES) {
    throw new Error('The generated video exceeds the 250 MB output safety limit.');
  }

  await fs.mkdir(path.dirname(destinationPath), { recursive: true });
  let bytes = 0;
  const sizeGuard = new Transform({
    transform(chunk: Buffer, _encoding, callback) {
      bytes += chunk.length;
      if (bytes > MAX_OUTPUT_BYTES) {
        callback(new Error('The generated video exceeds the 250 MB output safety limit.'));
      } else {
        callback(null, chunk);
      }
    },
  });
  await pipeline(
    Readable.fromWeb(response.body as import('node:stream/web').ReadableStream),
    sizeGuard,
    createWriteStream(destinationPath),
  );
  return bytes;
}

export async function delay(milliseconds: number): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, milliseconds));
}
