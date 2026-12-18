import { getFreshIdToken } from './firebase';
import type {
  AiCaptionsResponse,
  AiDirectorResponse,
  AiEditPlanResponse,
  AiProviderModelInfo,
  ActorMotionTransferCapabilities,
  ActorMotionTransferMode,
  AiStoryboardResponse,
  AuditLogRecord,
  CapabilitiesStatus,
  CommercialAdBrief,
  DeepMediaAnalysisSummary,
  MediaAssetRecord,
  ProjectRecord,
  ProjectVersionRecord,
  ReferencePreservationControls,
  RenderJobRecord,
  RenderWorkerMode,
  TimelineDocument,
  UserProfile,
  WorkerCapabilityReport,
  WorkerConfigPublic,
} from '../types/studio';
import type { ProductionBible, WorkflowPipeline } from './workflows';

export interface ReviewCommentItem {
  id: string;
  authorName: string;
  frame: number;
  timecode: string;
  note: string;
  createdAt: string;
}

export interface ProjectReviewSession {
  token: string;
  projectId: string;
  projectName: string;
  mediaUrl?: string | null;
  comments: ReviewCommentItem[];
  createdAt: string;
}

async function apiFetch<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  const token = await getFreshIdToken();
  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }
  if (!(init.body instanceof FormData) && !headers.has('Content-Type') && init.body) {
    headers.set('Content-Type', 'application/json');
  }

  const res = await fetch(path, {
    ...init,
    headers,
  });

  const text = await res.text();
  let json: Record<string, unknown> = {};
  if (text) {
    try {
      json = JSON.parse(text) as Record<string, unknown>;
    } catch {
      json = { error: text };
    }
  }

  if (!res.ok) {
    throw new Error(String(json.error || `Request failed (${res.status})`));
  }
  return json as T;
}

export const api = {
  getHealth: () => apiFetch<{ ok: boolean; capabilities: CapabilitiesStatus }>('/api/health'),
  getCapabilities: () => apiFetch<{ capabilities: CapabilitiesStatus }>('/api/capabilities'),
  getWorkerConfig: () =>
    apiFetch<{ config: WorkerConfigPublic; report: WorkerCapabilityReport }>('/api/worker/config'),
  updateWorkerConfig: (payload: {
    mode: RenderWorkerMode;
    workerUrl?: string | null;
    workerName: string;
  }) =>
    apiFetch<{
      config: WorkerConfigPublic;
      report: WorkerCapabilityReport;
      capabilities: CapabilitiesStatus;
    }>('/api/worker/config', {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),
  probeWorker: () =>
    apiFetch<{ report: WorkerCapabilityReport; capabilities: CapabilitiesStatus }>('/api/worker/probe', {
      method: 'POST',
    }),

  // Auth
  me: () => apiFetch<{ user: UserProfile }>('/api/auth/me'),
  updateProfile: (payload: { displayName: string }) =>
    apiFetch<{ user: UserProfile }>('/api/auth/profile', {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),

  // Projects & Version Snapshots
  listProjects: (status?: string) =>
    apiFetch<{ projects: ProjectRecord[] }>(
      `/api/projects${status ? `?status=${encodeURIComponent(status)}` : ''}`,
    ),
  getProject: (projectId: string) =>
    apiFetch<{ project: ProjectRecord }>(`/api/projects/${encodeURIComponent(projectId)}`),
  createProject: (payload: {
    name: string;
    description?: string;
    width: number;
    height: number;
    frameRate: number;
    aspectRatio: string;
  }) =>
    apiFetch<{ project: ProjectRecord }>('/api/projects', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  updateProject: (
    projectId: string,
    payload: Partial<{
      name: string;
      description: string | null;
      status: string;
      timelineJson: TimelineDocument;
    }>,
  ) =>
    apiFetch<{ project: ProjectRecord }>(`/api/projects/${encodeURIComponent(projectId)}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),
  duplicateProject: (projectId: string) =>
    apiFetch<{ project: ProjectRecord }>(`/api/projects/${encodeURIComponent(projectId)}/duplicate`, {
      method: 'POST',
    }),
  deleteProject: (projectId: string) =>
    apiFetch<{ deleted: boolean }>(`/api/projects/${encodeURIComponent(projectId)}`, {
      method: 'DELETE',
    }),
  listProjectVersions: (projectId: string) =>
    apiFetch<{ versions: ProjectVersionRecord[] }>(
      `/api/projects/${encodeURIComponent(projectId)}/versions`,
    ),
  createProjectVersion: (projectId: string, payload: { label: string; timelineJson?: TimelineDocument }) =>
    apiFetch<{ version: ProjectVersionRecord }>(
      `/api/projects/${encodeURIComponent(projectId)}/versions`,
      {
        method: 'POST',
        body: JSON.stringify(payload),
      },
    ),
  restoreProjectVersion: (projectId: string, versionId: string) =>
    apiFetch<{ project: ProjectRecord }>(
      `/api/projects/${encodeURIComponent(projectId)}/versions/${encodeURIComponent(versionId)}/restore`,
      {
        method: 'POST',
      },
    ),

  // Media Assets
  listAssets: (projectId?: string, options?: { limit?: number; offset?: number }) => {
    const params = new URLSearchParams();
    if (projectId) params.set('projectId', projectId);
    if (options?.limit) params.set('limit', String(options.limit));
    if (options?.offset) params.set('offset', String(options.offset));
    const qs = params.toString();
    return apiFetch<{ assets: MediaAssetRecord[] }>(`/api/assets${qs ? `?${qs}` : ''}`);
  },
  uploadAsset: async (
    file: File,
    projectId: string | null,
    onProgress?: (pct: number) => void,
    signal?: AbortSignal,
  ): Promise<{ asset: MediaAssetRecord }> => {
    const token = await getFreshIdToken();
    return new Promise((resolve, reject) => {
      const formData = new FormData();
      formData.append('file', file);
      if (projectId) formData.append('projectId', projectId);

      const xhr = new XMLHttpRequest();
      xhr.open('POST', '/api/assets/upload');
      if (token) xhr.setRequestHeader('Authorization', `Bearer ${token}`);

      if (signal) {
        signal.addEventListener('abort', () => xhr.abort(), { once: true });
      }
      xhr.upload.onprogress = (evt) => {
        if (evt.lengthComputable && onProgress) {
          onProgress(Math.round((evt.loaded / evt.total) * 100));
        }
      };
      xhr.onload = () => {
        try {
          const parsed = JSON.parse(xhr.responseText || '{}');
          if (xhr.status >= 200 && xhr.status < 300) {
            resolve(parsed as { asset: MediaAssetRecord });
          } else {
            reject(new Error(parsed.error || `Upload failed (${xhr.status})`));
          }
        } catch {
          reject(new Error(`Upload failed (${xhr.status})`));
        }
      };
      xhr.onerror = () => reject(new Error('Network error during upload'));
      xhr.onabort = () => reject(new Error('Upload cancelled'));
      xhr.send(formData);
    });
  },
  createSampleVideo: (payload: { projectId?: string | null; variant: 'cyber-grid' | 'color-bars' | 'green-screen' }) =>
    apiFetch<{ asset: MediaAssetRecord }>('/api/assets/sample', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  createProxy: (assetId: string) =>
    apiFetch<{ job: RenderJobRecord }>(`/api/assets/${encodeURIComponent(assetId)}/proxy`, {
      method: 'POST',
    }),
  extractFrame: (assetId: string, seekSeconds = 0.5) =>
    apiFetch<{ asset: MediaAssetRecord }>(`/api/assets/${encodeURIComponent(assetId)}/extract-frame`, {
      method: 'POST',
      body: JSON.stringify({ seekSeconds }),
    }),
  analyzeAsset: (assetId: string) =>
    apiFetch<{ analysis: DeepMediaAnalysisSummary; asset: MediaAssetRecord }>(
      `/api/assets/${encodeURIComponent(assetId)}/analyze`,
      {
        method: 'POST',
      },
    ),
  enhanceAsset: (
    assetId: string,
    preset: 'stabilize' | 'upscale-sharpen' | 'slowmo-optical' | 'denoise' | 'reverse',
  ) =>
    apiFetch<{ asset: MediaAssetRecord }>(`/api/assets/${encodeURIComponent(assetId)}/enhance`, {
      method: 'POST',
      body: JSON.stringify({ preset }),
    }),
  deleteAsset: (assetId: string) =>
    apiFetch<{ deleted: boolean }>(`/api/assets/${encodeURIComponent(assetId)}`, {
      method: 'DELETE',
    }),

  // Render & CGI Jobs
  listJobs: (options?: { limit?: number; offset?: number }) => {
    const params = new URLSearchParams();
    if (options?.limit) params.set('limit', String(options.limit));
    if (options?.offset) params.set('offset', String(options.offset));
    const qs = params.toString();
    return apiFetch<{ jobs: RenderJobRecord[] }>(`/api/jobs${qs ? `?${qs}` : ''}`);
  },
  createExportJob: (payload: {
    projectId: string;
    qualityPreset: 'draft' | 'balanced' | 'high';
    format?: 'mp4' | 'webm' | 'hevc';
    burnInTimecode?: boolean;
    normalizeAudio?: boolean;
    reframeTarget?: 'sequence' | '16:9' | '9:16' | '1:1' | '21:9';
    timelineJson: TimelineDocument;
  }) =>
    apiFetch<{ job: RenderJobRecord }>('/api/jobs/export', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  createBlenderJob: (payload: {
    projectId: string;
    templateId:
      | 'studio_turntable'
      | 'neon_logo_extrude'
      | 'product_pedestal'
      | 'orbital_hologram'
      | 'cyber_mech_core'
      | 'aurora_portal';
    titleText: string;
    width: number;
    height: number;
    frameCount: number;
    samples: number;
    primaryColorHex: string;
    cameraOrbitDegrees: number;
    finish?: 'titanium' | 'gold' | 'crimson' | 'sapphire' | 'carbon';
    bloomStrength?: number;
    renderEngine?: 'CYCLES' | 'BLENDER_EEVEE_NEXT';
    transparentFilm?: boolean;
    objects?: unknown[];
  }) =>
    apiFetch<{ job: RenderJobRecord; scriptPreview: string }>('/api/jobs/blender', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  retryJob: (jobId: string) =>
    apiFetch<{ job: RenderJobRecord }>(`/api/jobs/${encodeURIComponent(jobId)}/retry`, {
      method: 'POST',
    }),
  cancelJob: (jobId: string) =>
    apiFetch<{ job: RenderJobRecord }>(`/api/jobs/${encodeURIComponent(jobId)}/cancel`, {
      method: 'POST',
    }),

  // AI Endpoints
  generateAi3DObject: (payload: { prompt: string; accentHex?: string; mode?: 'object' | 'scene' }) =>
    apiFetch<{ blueprint: import('./threeBuilder').AiGenerated3DBlueprint; provider: 'gemini' | 'parametric-cloud' }>(
      '/api/ai/3d-object',
      {
        method: 'POST',
        body: JSON.stringify(payload),
      },
    ),
  generateAiEditPlan: (payload: { projectId: string; prompt: string; timelineJson: TimelineDocument }) =>
    apiFetch<{ plan: AiEditPlanResponse }>('/api/ai/edit-plan', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  generateAiStoryboard: (payload: { concept: string; durationSeconds: number; timelineJson: TimelineDocument }) =>
    apiFetch<{ storyboard: AiStoryboardResponse }>('/api/ai/storyboard', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  generateAiCaptions: (payload: { script: string; timelineJson: TimelineDocument }) =>
    apiFetch<{ captions: AiCaptionsResponse }>('/api/ai/captions', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  getVideoModels: () =>
    apiFetch<{ configured: boolean; models: Array<{ id: string; name: string; modes: string[]; pricingNote: string }> }>('/api/ai/video-models'),
  createVideoGeneration: (payload: {
    projectId: string;
    model: string;
    prompt: string;
    aspectRatio: string;
    durationSeconds: number;
  }) =>
    apiFetch<{ job: RenderJobRecord }>('/api/ai/video-generation', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  getAiProviders: () => apiFetch<{ models: AiProviderModelInfo[] }>('/api/ai/providers'),
  generateAiDirectorPlan: (payload: {
    projectId?: string | null;
    concept: string;
    productionType:
      | 'commercial'
      | 'human-realism'
      | 'music-video'
      | 'short-film'
      | 'cgi-vfx'
      | 'anime'
      | 'social-media'
      | 'documentary'
      | 'corporate';
    durationSeconds: number;
    aspectRatio: '16:9' | '9:16' | '1:1' | '4:3' | '21:9';
    modelOverride?: string;
    preservation: ReferencePreservationControls;
    adBrief: CommercialAdBrief;
    timelineJson?: TimelineDocument;
  }) =>
    apiFetch<{ directorPlan: AiDirectorResponse }>('/api/ai/director', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  transcribeMediaAsset: (payload: { assetId: string; timelineJson?: TimelineDocument }) =>
    apiFetch<{ captions: AiCaptionsResponse & { transcript: string } }>('/api/ai/transcribe', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  generateAiVoiceover: (payload: {
    projectId?: string | null;
    script: string;
    model: 'gemini-3.8-flash-lite-tts' | 'gemini-3.8-flash-tts';
    voiceName: 'Kore' | 'Puck' | 'Charon' | 'Fenrir' | 'Zephyr';
    style: string;
  }) =>
    apiFetch<{ asset: MediaAssetRecord; job: RenderJobRecord }>('/api/ai/voiceover', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  generateAiImage: (payload: {
    projectId?: string | null;
    prompt: string;
    model: 'free-hydrogen-still' | 'gemini-3.1-flash-lite-image' | 'gemini-nano-banana-3';
    aspectRatio: '16:9' | '9:16' | '1:1' | '4:3' | '3:4';
    imageSize: '1K' | '2K';
    preservation?: ReferencePreservationControls;
  }) =>
    apiFetch<{ asset: MediaAssetRecord; job: RenderJobRecord }>('/api/ai/generate-image', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  generateAiMusic: (payload: {
    projectId?: string | null;
    prompt: string;
    model: 'free-hydrogen-synth' | 'lyria-3-clip-preview' | 'lyria-3-pro-preview';
    referenceAssetId?: string | null;
  }) =>
    apiFetch<{ asset: MediaAssetRecord; job: RenderJobRecord; lyrics: string }>('/api/ai/generate-music', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  generateOmniVideo: (payload: {
    projectId?: string | null;
    model?: 'free-hydrogen-motion' | 'gemini-omni-1.2-flash';
    mode: 'text-to-video' | 'image-to-video' | 'video-to-video' | 'video-extension';
    prompt: string;
    aspectRatio: '16:9' | '9:16';
    durationSeconds: number;
    resolution: '360p' | '720p' | '1080p';
    preservation?: ReferencePreservationControls;
    sourceVideoAssetId?: string | null;
  }) =>
    apiFetch<{ job: RenderJobRecord }>('/api/ai/generate-video', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  getActorMotionTransferCapabilities: () =>
    apiFetch<{ capabilities: ActorMotionTransferCapabilities }>('/api/ai/actor-motion-transfer/capabilities'),
  createActorMotionTransfer: (payload: {
    projectId?: string | null;
    identityVideoAssetId: string;
    targetVideoAssetId: string;
    mode: ActorMotionTransferMode;
    identityStartSeconds: number;
    targetStartSeconds: number;
    referenceTimeSeconds: number;
    durationSeconds: number;
    prompt: string;
    preserveTargetAudio: boolean;
    usePoseRetargeting: boolean;
    useRelighting: boolean;
    maskIterations: number;
    maskKernelSize: number;
    rightsConfirmed: boolean;
  }) =>
    apiFetch<{ job: RenderJobRecord }>('/api/ai/actor-motion-transfer', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  getUsageEvents: () =>
    apiFetch<{ events: Array<{ id: string; provider: string; model: string | null; feature: string; status: string; createdAt: string }> }>('/api/usage'),
  getAuditLogs: (limit = 40) =>
    apiFetch<{ logs: AuditLogRecord[] }>(`/api/audit-logs?limit=${limit}`),

  // Continuity Bible & Node Workflows
  getBible: () => apiFetch<{ bible: ProductionBible }>('/api/bible'),
  saveBible: (bible: ProductionBible) =>
    apiFetch<{ bible: ProductionBible }>('/api/bible', {
      method: 'PUT',
      body: JSON.stringify(bible),
    }),
  getWorkflows: () => apiFetch<{ pipelines: WorkflowPipeline[] }>('/api/workflows'),
  saveWorkflows: (pipelines: WorkflowPipeline[]) =>
    apiFetch<{ pipelines: WorkflowPipeline[] }>('/api/workflows', {
      method: 'PUT',
      body: JSON.stringify({ pipelines }),
    }),

  // Shareable Client Review Rooms
  getProjectReviewLink: (projectId: string) =>
    apiFetch<{ review: ProjectReviewSession | null }>(
      `/api/projects/${encodeURIComponent(projectId)}/review-link`,
    ),
  createProjectReviewLink: (projectId: string) =>
    apiFetch<{ review: ProjectReviewSession }>(
      `/api/projects/${encodeURIComponent(projectId)}/review-link`,
      { method: 'POST' },
    ),
  revokeProjectReviewLink: (projectId: string) =>
    apiFetch<{ revoked: boolean }>(
      `/api/projects/${encodeURIComponent(projectId)}/review-link`,
      { method: 'DELETE' },
    ),
  getPublicReview: (token: string) =>
    apiFetch<{ review: ProjectReviewSession }>(`/api/review/${encodeURIComponent(token)}`),
  postReviewComment: (
    token: string,
    payload: { authorName: string; frame: number; timecode: string; note: string },
  ) =>
    apiFetch<{ comment: ReviewCommentItem; comments: ReviewCommentItem[] }>(
      `/api/review/${encodeURIComponent(token)}/comments`,
      {
        method: 'POST',
        body: JSON.stringify(payload),
      },
    ),
};
