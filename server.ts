import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import dotenv from 'dotenv';
import express from 'express';
import multer from 'multer';
import {
  generateAiCaptions,
  generateAiReferenceImage,
  generateAiStoryboard,
  generateCommercialDirectorPlan,
  generateMusicScoreWav,
  generateOmniVideoClip,
  generateStructuredEditPlan,
  generateVoiceoverWav,
  transcribeAssetToCaptions,
} from './server/ai.ts';
import { listProviderModels } from './server/aiProviders.ts';
import {
  generateFreeHydrogenMotionVideo,
  generateFreeHydrogenStill,
  synthesizeFreeMusicWav,
} from './server/freeEngines.ts';
import {
  buildBlenderPythonScript,
  checkBlenderAvailable,
  checkPythonAvailable,
  executeBlenderScript,
} from './server/blender.ts';
import { generateAi3DObjectBlueprint } from './server/ai3d.ts';
import {
  computeWaveformPeaksFromPcm16,
  enhanceMediaFileWithFfmpeg,
  extractAudioPeaksWithFfmpeg,
  generateThumbnail,
  probeMediaFile,
  prepareActorReplacementIdentityImage,
  prepareActorReplacementTargetVideo,
  preserveActorReplacementTargetAudio,
  type AssetLookupRow,
} from './server/ffmpeg.ts';
import {
  delay,
  downloadWanActorReplacementVideo,
  getWanActorReplacementTask,
  isDashScopeConfigured,
  submitWanActorReplacement,
  uploadDashScopeTemporaryFile,
  type WanActorReplacementMode,
} from './server/actorReplacement.ts';
import {
  createRenderWorker,
  loadStoredWorkerConfig,
  saveStoredWorkerConfig,
  toPublicWorkerConfig,
  type IRenderWorker,
} from './server/renderWorker.ts';
import { ensureDirectories, resolveStoragePath, STORAGE_ROOT } from './server/storage.ts';
import {
  cancelRenderJobForUser,
  checkDatabaseHealth,
  completeRenderJobFailure,
  completeRenderJobSuccess,
  createMediaAsset,
  createProjectForUser,
  createProjectVersionForUser,
  createRenderJob,
  deleteMediaAssetForUser,
  deleteProjectForUser,
  getActiveReviewTokenForProject,
  getAssetForUser,
  getAssetsByIdsForUser,
  getProjectForUser,
  getProjectVersionForUser,
  getRenderJobForUser,
  getReviewRecordByToken,
  getUserSettingJson,
  hasActiveExportJobForProject,
  listAssetsForUser,
  listAuditLogsForUser,
  listProjectsForUser,
  listProjectVersionsForUser,
  listRenderJobsForUser,
  listUsageEventsForUser,
  markRenderJobRunning,
  recordAiUsageEvent,
  recordAuditLog,
  recoverStaleRunningJobs,
  resetRenderJobQueued,
  saveReviewRecord,
  saveUserSettingJson,
  updateMediaAssetMetadata,
  updateMediaAssetProxy,
  updateProjectForUser,
  updateRenderJobProgress,
  updateUserDisplayName,
  type StoredReviewRecord,
} from './src/db/studioStore.ts';
import {
  createDefaultTimeline,
  migrateTimeline,
  reframeTimelineAspectRatio,
} from './src/lib/timeline.ts';
import {
  BUILTIN_WORKFLOW_TEMPLATES,
  DEFAULT_PRODUCTION_BIBLE,
  applyContinuityToPrompt,
  normalizeProductionBible,
  resolveWorkflowExecutionOrder,
  type ProductionBible,
  type WorkflowPipeline,
} from './src/lib/workflows.ts';
import {
  ai3DObjectRequestSchema,
  aiDirectorRequestSchema,
  aiGenerateImageSchema,
  aiGenerateMusicSchema,
  aiGenerateVoiceoverSchema,
  aiOmniVideoSchema,
  aiTranscribeAssetSchema,
  blenderSceneRequestSchema,
  createProjectSchema,
  mediaEnhancePresetSchema,
  productionBibleSchema,
  reviewCommentCreateSchema,
  timelineDocumentSchema,
  workerConfigUpdateSchema,
  workflowPipelinesSchema,
} from './src/lib/validation.ts';
import { requireAuth, requireMediaAuth, type AuthRequest } from './src/middleware/auth.ts';
import type { CapabilitiesStatus, MediaAssetRecord, ProjectRecord, RenderJobRecord } from './src/types/studio.ts';

dotenv.config();

const MAX_UPLOAD_BYTES = 200 * 1024 * 1024;
const ALLOWED_MIME_TYPES = new Set([
  'video/mp4',
  'video/quicktime',
  'video/webm',
  'video/x-matroska',
  'audio/mpeg',
  'audio/mp4',
  'audio/wav',
  'audio/x-wav',
  'audio/aac',
  'audio/ogg',
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
]);

let cachedCapabilities: { data: CapabilitiesStatus; expiresAt: number } | null = null;
let pendingCapabilitiesPromise: Promise<CapabilitiesStatus> | null = null;

async function getCapabilities(forceRefresh = false): Promise<CapabilitiesStatus> {
  const now = Date.now();
  if (!forceRefresh && cachedCapabilities && now < cachedCapabilities.expiresAt) {
    return cachedCapabilities.data;
  }
  if (!forceRefresh && pendingCapabilitiesPromise) {
    return pendingCapabilitiesPromise;
  }

  pendingCapabilitiesPromise = (async () => {
    const workerConfig = await loadStoredWorkerConfig();
    const worker = createRenderWorker(workerConfig);

    const [workerReport, py, hostBlender] = await Promise.all([
      worker.probeCapabilities(),
      checkPythonAvailable(),
      checkBlenderAvailable(),
    ]);

    const result: CapabilitiesStatus = {
      ffmpegAvailable: workerReport.ffmpegAvailable,
      ffprobeAvailable: workerReport.ffprobeAvailable,
      videoProcessingEnabled: workerReport.videoProcessingEnabled,
      ffmpegFilters: workerReport.ffmpegFilters,
      pythonAvailable: py.pythonAvailable,
      opencvAvailable: py.opencvAvailable || workerReport.opencvAvailable,
      blenderAvailable: workerReport.blenderAvailable || hostBlender,
      geminiConfigured: Boolean(process.env.GEMINI_API_KEY),
      openrouterConfigured: Boolean(process.env.OPENROUTER_API_KEY),
      cloudSqlConfigured: Boolean(process.env['SQL_HOST'] && process.env['SQL_DB_NAME']),
      firebaseAuthConfigured: true,
      maxUploadBytes: MAX_UPLOAD_BYTES,
      workerConfig: toPublicWorkerConfig(workerConfig),
      workerReport,
    };
    cachedCapabilities = { data: result, expiresAt: Date.now() + 30_000 };
    return result;
  })();

  try {
    return await pendingCapabilitiesPromise;
  } finally {
    pendingCapabilitiesPromise = null;
  }
}

function mapProjectRow(row: NonNullable<Awaited<ReturnType<typeof getProjectForUser>>>): ProjectRecord {
  const width = Number(row.width || 1280);
  const height = Number(row.height || 720);
  const frameRate = Number(row.frameRate || 30);
  return {
    id: row.id,
    ownerId: row.ownerUid,
    name: row.name,
    description: row.description ?? null,
    status: row.status as ProjectRecord['status'],
    width,
    height,
    frameRate,
    aspectRatio: row.aspectRatio as ProjectRecord['aspectRatio'],
    timelineSchemaVersion: Number(row.timelineSchemaVersion || 1),
    timelineJson: migrateTimeline(row.timelineJson, width, height, frameRate),
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

function mapAssetRow(
  row: NonNullable<Awaited<ReturnType<typeof getAssetForUser>>>,
  token?: string,
): MediaAssetRecord {
  const tokenQuery = token ? `?token=${encodeURIComponent(token)}` : '';
  return {
    id: row.id,
    ownerId: row.ownerUid,
    projectId: row.projectId ?? null,
    assetType: row.assetType as MediaAssetRecord['assetType'],
    bucketId: row.bucketId as MediaAssetRecord['bucketId'],
    storagePath: row.storagePath,
    originalFilename: row.originalFilename,
    mimeType: row.mimeType,
    fileSizeBytes: Number(row.fileSizeBytes || 0),
    durationSeconds: row.durationSeconds != null ? Number(row.durationSeconds) : null,
    width: row.width != null ? Number(row.width) : null,
    height: row.height != null ? Number(row.height) : null,
    frameRate: row.frameRate != null ? Number(row.frameRate) : null,
    processingStatus: row.processingStatus as MediaAssetRecord['processingStatus'],
    thumbnailUrl: row.thumbnailPath ? `/api/files/proxy-media/${row.thumbnailPath}${tokenQuery}` : null,
    mediaUrl: `/api/files/${row.bucketId}/${row.storagePath}${tokenQuery}`,
    proxyUrl: row.proxyPath ? `/api/files/proxy-media/${row.proxyPath}${tokenQuery}` : null,
    metadata: row.metadata ?? {},
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

function mapJobRow(
  row: NonNullable<Awaited<ReturnType<typeof getRenderJobForUser>>>,
  outputAsset?: { bucketId: string; storagePath: string } | null,
  token?: string,
): RenderJobRecord {
  const tokenQuery = token ? `?token=${encodeURIComponent(token)}` : '';
  const outputUrl = outputAsset
    ? `/api/files/${outputAsset.bucketId}/${outputAsset.storagePath}${tokenQuery}`
    : null;

  return {
    id: row.id,
    ownerId: row.ownerUid,
    projectId: row.projectId ?? null,
    inputAssetId: row.inputAssetId ?? null,
    outputAssetId: row.outputAssetId ?? null,
    jobType: row.jobType as RenderJobRecord['jobType'],
    status: row.status as RenderJobRecord['status'],
    progress: Number(row.progress || 0),
    attempts: Number(row.attempts || 0),
    provider: row.provider ?? null,
    model: row.model ?? null,
    providerJobId: row.providerJobId ?? null,
    requestConfig: row.requestConfig ?? {},
    resultMetadata: row.resultMetadata ?? {},
    errorCode: row.errorCode ?? null,
    errorMessage: row.errorMessage ?? null,
    estimatedCostUsd: row.estimatedCostUsd ?? null,
    actualCostUsd: row.actualCostUsd ?? null,
    outputUrl,
    createdAt: row.createdAt.toISOString(),
    startedAt: row.startedAt ? row.startedAt.toISOString() : null,
    completedAt: row.completedAt ? row.completedAt.toISOString() : null,
  };
}

function classifyAssetType(mimeType: string): MediaAssetRecord['assetType'] {
  if (mimeType.startsWith('video/')) return 'source_video';
  if (mimeType.startsWith('audio/')) return 'source_audio';
  return 'image';
}

function runExportJobAsync(
  jobId: string,
  ownerUid: string,
  projectId: string,
  qualityPreset: 'draft' | 'balanced' | 'high',
  timelineJsonObj: Record<string, unknown>,
  worker: IRenderWorker,
  workerIdLabel: string,
  format: 'mp4' | 'webm' | 'hevc' = 'mp4',
  burnInTimecode = false,
  normalizeAudio = false,
) {
  setImmediate(async () => {
    try {
      await markRenderJobRunning(jobId, workerIdLabel);
      const timeline = migrateTimeline(timelineJsonObj);
      const assetRows = await listAssetsForUser(ownerUid);
      const assetsById = new Map<string, AssetLookupRow>();
      for (const a of assetRows) {
        assetsById.set(a.id, {
          id: a.id,
          bucket_id: a.bucketId,
          storage_path: a.storagePath,
          asset_type: a.assetType,
          mime_type: a.mimeType,
        });
      }

      const outputAssetId = crypto.randomUUID();
      const ext = format === 'webm' ? 'webm' : 'mp4';
      const mimeType = format === 'webm' ? 'video/webm' : 'video/mp4';
      const relStoragePath = `${ownerUid}/${projectId}/${outputAssetId}/export.${ext}`;
      const outputPath = resolveStoragePath('renders', relStoragePath);

      const result = await worker.renderTimeline({
        timeline,
        assetsById,
        outputPath,
        qualityPreset,
        format,
        burnInTimecode,
        normalizeAudio,
        onProgress: (pct) => {
          void updateRenderJobProgress(jobId, pct).catch(() => {});
        },
      });

      const stat = fs.statSync(outputPath);
      const thumbRelPath = `${ownerUid}/${outputAssetId}_thumb.jpg`;
      let storedThumbPath: string | null = null;
      try {
        await worker.generateThumbnail(outputPath, resolveStoragePath('proxy-media', thumbRelPath));
        storedThumbPath = thumbRelPath;
      } catch {
        storedThumbPath = null;
      }

      await createMediaAsset({
        id: outputAssetId,
        ownerUid,
        projectId,
        assetType: 'render',
        bucketId: 'renders',
        storagePath: relStoragePath,
        originalFilename: `export-${jobId.slice(0, 8)}.${ext}`,
        mimeType,
        fileSizeBytes: stat.size,
        durationSeconds: result.durationSeconds,
        width: result.width,
        height: result.height,
        frameRate: timeline.sequence.frameRate,
        processingStatus: 'ready',
        thumbnailPath: storedThumbPath,
        metadata: { jobId, qualityPreset, format, burnInTimecode, normalizeAudio },
      });

      await completeRenderJobSuccess(jobId, outputAssetId, {
        ...result,
        format,
        normalizeAudio,
        fileSizeBytes: stat.size,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Export render failed';
      await completeRenderJobFailure(jobId, 'FFMPEG_EXPORT_FAILED', msg).catch(() => {});
    }
  });
}

function createRateLimiter(options: { windowMs: number; max: number; label: string }) {
  const hits = new Map<string, number[]>();
  return (req: AuthRequest, res: express.Response, next: express.NextFunction) => {
    const key = req.user?.uid || req.ip || 'anonymous';
    const now = Date.now();
    const cutoff = now - options.windowMs;
    const recent = (hits.get(key) || []).filter((ts) => ts > cutoff);
    if (recent.length >= options.max) {
      res.status(429).json({
        error: `Rate limit exceeded for ${options.label}. Please wait a moment and try again.`,
      });
      return;
    }
    recent.push(now);
    hits.set(key, recent);
    if (hits.size > 2000) {
      for (const [k, v] of hits.entries()) {
        if (v.every((ts) => ts <= cutoff)) hits.delete(k);
      }
    }
    next();
  };
}


async function runActorReplacementJob(params: {
  jobId: string;
  ownerUid: string;
  projectId: string | null;
  identityVideoAssetId: string;
  identityImageAssetId: string;
  targetVideoAssetId: string;
  mode: WanActorReplacementMode;
  preserveOriginalAudio: boolean;
}) {
  const { jobId, ownerUid, projectId } = params;
  const tempDir = path.join(STORAGE_ROOT, 'tmp', `actor-replacement-${jobId}`);
  try {
    await markRenderJobRunning(jobId, 'dashscope-actor-replacement');
    fs.mkdirSync(tempDir, { recursive: true });

    const [identityImageAsset, targetVideoAsset] = await Promise.all([
      getAssetForUser(params.identityImageAssetId, ownerUid),
      getAssetForUser(params.targetVideoAssetId, ownerUid),
    ]);
    if (!identityImageAsset || !identityImageAsset.mimeType.startsWith('image/')) {
      throw new Error('The identity reference frame is missing or is not an image.');
    }
    if (!targetVideoAsset || !targetVideoAsset.mimeType.startsWith('video/')) {
      throw new Error('The target video is missing or is not a video.');
    }

    const identityImagePath = resolveStoragePath(identityImageAsset.bucketId, identityImageAsset.storagePath);
    const targetVideoPath = resolveStoragePath(targetVideoAsset.bucketId, targetVideoAsset.storagePath);
    if (!fs.existsSync(identityImagePath) || !fs.existsSync(targetVideoPath)) {
      throw new Error('One of the selected source media files is no longer available.');
    }

    const preparedIdentityPath = path.join(tempDir, 'identity-reference.jpg');
    const preparedTargetPath = path.join(tempDir, 'target-normalized.mp4');
    await Promise.all([
      prepareActorReplacementIdentityImage(identityImagePath, preparedIdentityPath),
      prepareActorReplacementTargetVideo(targetVideoPath, preparedTargetPath),
    ]);
    await updateRenderJobProgress(jobId, 18);

    const [identityImageUrl, targetVideoUrl] = await Promise.all([
      uploadDashScopeTemporaryFile(preparedIdentityPath),
      uploadDashScopeTemporaryFile(preparedTargetPath),
    ]);
    await updateRenderJobProgress(jobId, 28);

    const providerTaskId = await submitWanActorReplacement({
      identityImageUrl,
      targetVideoUrl,
      mode: params.mode,
    });
    await updateRenderJobProgress(jobId, 32);

    let providerResult: Awaited<ReturnType<typeof getWanActorReplacementTask>> | null = null;
    const maxPolls = 120;
    for (let attempt = 0; attempt < maxPolls; attempt += 1) {
      await delay(15_000);
      providerResult = await getWanActorReplacementTask(providerTaskId);
      const progress = Math.min(88, 34 + Math.floor((attempt / maxPolls) * 54));
      await updateRenderJobProgress(jobId, progress);
      if (providerResult.status === 'SUCCEEDED') break;
      if (providerResult.status === 'FAILED' || providerResult.status === 'CANCELED') {
        throw new Error(providerResult.message || `The actor-replacement provider task ended with status ${providerResult.status}.`);
      }
    }

    if (!providerResult || providerResult.status !== 'SUCCEEDED' || !providerResult.videoUrl) {
      throw new Error('Actor replacement timed out or the provider did not return a generated video.');
    }

    const generatedPath = path.join(tempDir, 'generated-video.mp4');
    await downloadWanActorReplacementVideo(providerResult.videoUrl, generatedPath);
    await updateRenderJobProgress(jobId, 92);

    const finalPath = path.join(tempDir, 'actor-replacement-final.mp4');
    const targetProbe = await probeMediaFile(preparedTargetPath);
    if (params.preserveOriginalAudio && targetProbe.hasAudio) {
      await preserveActorReplacementTargetAudio(generatedPath, preparedTargetPath, finalPath);
    } else {
      fs.copyFileSync(generatedPath, finalPath);
    }

    const finalProbe = await probeMediaFile(finalPath);
    if (!finalProbe.hasVideo || !finalProbe.durationSeconds) {
      throw new Error('The generated replacement file failed its final video validation.');
    }

    const outputAssetId = crypto.randomUUID();
    const filename = `actor-replacement-${outputAssetId.slice(0, 8)}.mp4`;
    const relStoragePath = `${ownerUid}/${projectId || 'library'}/${outputAssetId}/${filename}`;
    const outputPath = resolveStoragePath('renders', relStoragePath);
    fs.mkdirSync(path.dirname(outputPath), { recursive: true });
    fs.copyFileSync(finalPath, outputPath);

    const thumbnailRelPath = `${ownerUid}/${projectId || 'library'}/${outputAssetId}/thumb.jpg`;
    const thumbnailPath = resolveStoragePath('proxy-media', thumbnailRelPath);
    await generateThumbnail(outputPath, thumbnailPath, 0.25);

    const stat = fs.statSync(outputPath);
    const createdAsset = await createMediaAsset({
      id: outputAssetId,
      ownerUid,
      projectId,
      assetType: 'generated_video',
      bucketId: 'renders',
      storagePath: relStoragePath,
      originalFilename: filename,
      mimeType: 'video/mp4',
      fileSizeBytes: stat.size,
      durationSeconds: finalProbe.durationSeconds,
      width: finalProbe.width,
      height: finalProbe.height,
      frameRate: finalProbe.frameRate,
      processingStatus: 'ready',
      thumbnailPath: thumbnailRelPath,
      metadata: {
        jobId,
        provider: 'alibaba-model-studio',
        model: 'wan2.2-animate-mix',
        mode: params.mode,
        identityVideoAssetId: params.identityVideoAssetId,
        identityImageAssetId: params.identityImageAssetId,
        targetVideoAssetId: params.targetVideoAssetId,
        preserveOriginalAudio: params.preserveOriginalAudio,
        targetAudioRestored: params.preserveOriginalAudio && targetProbe.hasAudio,
        note: 'Identity is supplied from a selected still frame extracted from the identity video; movement and scene come from the target video.',
      },
    });

    await completeRenderJobSuccess(jobId, outputAssetId, {
      outputAssetId,
      durationSeconds: finalProbe.durationSeconds,
      width: finalProbe.width,
      height: finalProbe.height,
      fileSizeBytes: stat.size,
      provider: 'alibaba-model-studio',
      model: 'wan2.2-animate-mix',
    });
    console.info('Actor replacement job completed:', jobId, createdAsset.id);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Actor replacement failed unexpectedly.';
    console.error('Actor replacement job failed:', jobId, message);
    await completeRenderJobFailure(jobId, 'ACTOR_REPLACEMENT_FAILED', message).catch(() => {});
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
}

async function startServer() {
  ensureDirectories();
  const recoveredCount = await recoverStaleRunningJobs();
  if (recoveredCount > 0) {
    console.log(`Recovered ${recoveredCount} stale render job(s) from previous server session.`);
  }

  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    res.setHeader('Cross-Origin-Opener-Policy', 'same-origin-allow-popups');
    next();
  });
  app.use(express.json({ limit: '5mb' }));

  const aiRateLimit = createRateLimiter({ windowMs: 60_000, max: 30, label: 'AI studio requests' });
  const uploadRateLimit = createRateLimiter({ windowMs: 60_000, max: 25, label: 'media uploads' });
  const jobRateLimit = createRateLimiter({ windowMs: 60_000, max: 20, label: 'render jobs' });

  const upload = multer({
    dest: path.join(STORAGE_ROOT, 'tmp'),
    limits: { fileSize: MAX_UPLOAD_BYTES },
    fileFilter: (_req, file, cb) => {
      if (ALLOWED_MIME_TYPES.has(file.mimetype)) {
        cb(null, true);
      } else {
        cb(new Error(`Unsupported file type: ${file.mimetype}`));
      }
    },
  });

  app.get('/api/health', async (_req, res) => {
    try {
      const [capabilities, database] = await Promise.all([
        getCapabilities(),
        checkDatabaseHealth(),
      ]);
      const healthy = database.ok || !capabilities.cloudSqlConfigured;
      res.status(healthy ? 200 : 503).json({
        ok: healthy,
        databaseConnected: database.ok,
        databaseLatencyMs: database.latencyMs,
        capabilities,
      });
    } catch (error) {
      console.error('Health check failed:', error);
      res.status(500).json({ ok: false, error: 'Health check failed' });
    }
  });

  app.get('/api/capabilities', async (_req, res) => {
    try {
      const capabilities = await getCapabilities();
      res.json({ capabilities });
    } catch (error) {
      console.error('Capabilities check failed:', error);
      res.status(500).json({ error: 'Failed to inspect capabilities' });
    }
  });

  app.get('/api/worker/config', requireAuth, async (_req, res) => {
    try {
      const cfg = await loadStoredWorkerConfig();
      const report = await createRenderWorker(cfg).probeCapabilities();
      res.json({ config: toPublicWorkerConfig(cfg), report });
    } catch (error) {
      console.error('Worker config fetch failed:', error);
      res.status(500).json({ error: 'Failed to load worker configuration' });
    }
  });

  app.put('/api/worker/config', requireAuth, async (req, res) => {
    const parsed = workerConfigUpdateSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid rendering worker configuration' });
      return;
    }
    try {
      await saveStoredWorkerConfig({
        mode: parsed.data.mode,
        workerUrl: parsed.data.workerUrl ?? null,
        workerName: parsed.data.workerName,
      });
      const capabilities = await getCapabilities(true);
      res.json({
        config: capabilities.workerConfig,
        report: capabilities.workerReport,
        capabilities,
      });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to update rendering worker configuration' });
    }
  });

  app.post('/api/worker/probe', requireAuth, async (_req, res) => {
    try {
      const capabilities = await getCapabilities(true);
      res.json({ report: capabilities.workerReport, capabilities });
    } catch (error) {
      console.error('Worker probe failed:', error);
      res.status(500).json({ error: 'Failed to probe rendering worker' });
    }
  });

  // Firebase-authenticated user profile endpoints
  app.get('/api/auth/me', requireAuth, (req: AuthRequest, res) => {
    res.json({ user: req.user });
  });

  app.patch('/api/auth/profile', requireAuth, async (req: AuthRequest, res) => {
    const displayName = String(req.body?.displayName || '').trim().slice(0, 100);
    if (!displayName) {
      res.status(400).json({ error: 'Display name is required' });
      return;
    }
    try {
      const updated = await updateUserDisplayName(req.user!.uid, displayName);
      if (!updated) {
        res.status(404).json({ error: 'User profile not found' });
        return;
      }
      res.json({
        user: {
          id: updated.uid,
          email: updated.email,
          displayName: updated.displayName || displayName,
          avatarPath: updated.avatarPath ?? null,
          createdAt: updated.createdAt.toISOString(),
          updatedAt: updated.updatedAt.toISOString(),
        },
      });
    } catch (error) {
      console.error('Profile update failed:', error);
      res.status(500).json({ error: 'Failed to update profile' });
    }
  });

  // Projects CRUD (strictly owner-scoped in Cloud SQL PostgreSQL)
  app.get('/api/projects', requireAuth, async (req: AuthRequest, res) => {
    try {
      const statusFilter = typeof req.query.status === 'string' ? req.query.status : 'all';
      const rows = await listProjectsForUser(req.user!.uid, statusFilter);
      res.json({ projects: rows.map(mapProjectRow) });
    } catch (error) {
      console.error('List projects failed:', error);
      res.status(500).json({ error: 'Failed to load projects' });
    }
  });

  app.get('/api/projects/:id', requireAuth, async (req: AuthRequest, res) => {
    try {
      const row = await getProjectForUser(req.params.id, req.user!.uid);
      if (!row) {
        res.status(404).json({ error: 'Project not found' });
        return;
      }
      res.json({ project: mapProjectRow(row) });
    } catch (error) {
      console.error('Get project failed:', error);
      res.status(500).json({ error: 'Failed to load project' });
    }
  });

  app.post('/api/projects', requireAuth, async (req: AuthRequest, res) => {
    const parsed = createProjectSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid project settings' });
      return;
    }
    try {
      const storedBible = await getUserSettingJson<ProductionBible>('bible', req.user!.uid);
      const bible = normalizeProductionBible(storedBible ?? DEFAULT_PRODUCTION_BIBLE);
      const timeline = createDefaultTimeline(parsed.data.width, parsed.data.height, parsed.data.frameRate);
      if (bible.systemRules?.autoEnableVoDucking) {
        timeline.sequence.duckMusicUnderVoice = true;
      }
      const created = await createProjectForUser({
        ownerUid: req.user!.uid,
        name: parsed.data.name,
        description: parsed.data.description ?? null,
        width: parsed.data.width,
        height: parsed.data.height,
        frameRate: parsed.data.frameRate,
        aspectRatio: parsed.data.aspectRatio,
        timelineSchemaVersion: 1,
        timelineJson: timeline as unknown as Record<string, unknown>,
      });
      res.status(201).json({ project: mapProjectRow(created) });
    } catch (error) {
      console.error('Create project failed:', error);
      res.status(500).json({ error: 'Failed to create project' });
    }
  });

  app.patch('/api/projects/:id', requireAuth, async (req: AuthRequest, res) => {
    try {
      const existing = await getProjectForUser(req.params.id, req.user!.uid);
      if (!existing) {
        res.status(404).json({ error: 'Project not found' });
        return;
      }

      const nextName =
        typeof req.body?.name === 'string' && req.body.name.trim()
          ? req.body.name.trim().slice(0, 120)
          : undefined;
      const nextDescription =
        req.body?.description !== undefined
          ? req.body.description === null
            ? null
            : String(req.body.description).slice(0, 2000)
          : undefined;
      const nextStatus =
        req.body?.status && ['active', 'archived'].includes(String(req.body.status))
          ? String(req.body.status)
          : undefined;

      let nextTimeline: Record<string, unknown> | undefined;
      if (req.body?.timelineJson !== undefined) {
        const validated = timelineDocumentSchema.safeParse(req.body.timelineJson);
        if (!validated.success) {
          res.status(400).json({ error: 'Invalid timeline payload: ' + validated.error.issues[0]?.message });
          return;
        }
        nextTimeline = validated.data as unknown as Record<string, unknown>;
      }

      const updated = await updateProjectForUser(req.params.id, req.user!.uid, {
        name: nextName,
        description: nextDescription,
        status: nextStatus,
        timelineJson: nextTimeline,
      });
      if (!updated) {
        res.status(404).json({ error: 'Project not found' });
        return;
      }
      res.json({ project: mapProjectRow(updated) });
    } catch (error) {
      console.error('Update project failed:', error);
      res.status(500).json({ error: 'Failed to update project' });
    }
  });

  app.post('/api/projects/:id/duplicate', requireAuth, async (req: AuthRequest, res) => {
    try {
      const existing = await getProjectForUser(req.params.id, req.user!.uid);
      if (!existing) {
        res.status(404).json({ error: 'Project not found' });
        return;
      }

      const created = await createProjectForUser({
        ownerUid: req.user!.uid,
        name: `${existing.name} (Copy)`.slice(0, 120),
        description: existing.description ?? null,
        width: existing.width,
        height: existing.height,
        frameRate: existing.frameRate,
        aspectRatio: existing.aspectRatio,
        timelineSchemaVersion: existing.timelineSchemaVersion,
        timelineJson: existing.timelineJson,
      });
      res.status(201).json({ project: mapProjectRow(created) });
    } catch (error) {
      console.error('Duplicate project failed:', error);
      res.status(500).json({ error: 'Failed to duplicate project' });
    }
  });

  app.delete('/api/projects/:id', requireAuth, async (req: AuthRequest, res) => {
    try {
      const deleted = await deleteProjectForUser(req.params.id, req.user!.uid);
      if (!deleted) {
        res.status(404).json({ error: 'Project not found' });
        return;
      }
      res.json({ deleted: true });
    } catch (error) {
      console.error('Delete project failed:', error);
      res.status(500).json({ error: 'Failed to delete project' });
    }
  });

  // Project Version Snapshots (Cloud SQL project_versions)
  app.get('/api/projects/:id/versions', requireAuth, async (req: AuthRequest, res) => {
    try {
      const proj = await getProjectForUser(req.params.id, req.user!.uid);
      if (!proj) {
        res.status(404).json({ error: 'Project not found' });
        return;
      }
      const rows = await listProjectVersionsForUser(proj.id, req.user!.uid);
      res.json({
        versions: rows.map((v) => ({
          id: v.id,
          projectId: v.projectId,
          versionNumber: v.versionNumber,
          label: v.label || `Checkpoint v${v.versionNumber}`,
          timelineSchemaVersion: v.timelineSchemaVersion,
          timelineSnapshot: migrateTimeline(v.timelineSnapshot, proj.width, proj.height, proj.frameRate),
          createdAt: v.createdAt.toISOString(),
        })),
      });
    } catch (error) {
      console.error('List project versions failed:', error);
      res.status(500).json({ error: 'Failed to load version checkpoints' });
    }
  });

  app.post('/api/projects/:id/versions', requireAuth, async (req: AuthRequest, res) => {
    try {
      const proj = await getProjectForUser(req.params.id, req.user!.uid);
      if (!proj) {
        res.status(404).json({ error: 'Project not found' });
        return;
      }
      const label = String(req.body?.label || '').trim().slice(0, 100) || 'Manual Checkpoint';
      let snapshotObj = proj.timelineJson;
      if (req.body?.timelineJson !== undefined) {
        const validated = timelineDocumentSchema.safeParse(req.body.timelineJson);
        if (!validated.success) {
          res.status(400).json({ error: 'Invalid timeline snapshot' });
          return;
        }
        snapshotObj = validated.data as unknown as Record<string, unknown>;
      }
      const created = await createProjectVersionForUser({
        ownerUid: req.user!.uid,
        projectId: proj.id,
        label,
        timelineSchemaVersion: proj.timelineSchemaVersion,
        timelineSnapshot: snapshotObj,
      });
      res.status(201).json({
        version: {
          id: created.id,
          projectId: created.projectId,
          versionNumber: created.versionNumber,
          label: created.label || `Checkpoint v${created.versionNumber}`,
          timelineSchemaVersion: created.timelineSchemaVersion,
          timelineSnapshot: migrateTimeline(created.timelineSnapshot, proj.width, proj.height, proj.frameRate),
          createdAt: created.createdAt.toISOString(),
        },
      });
    } catch (error) {
      console.error('Create project version failed:', error);
      res.status(500).json({ error: 'Failed to save version checkpoint' });
    }
  });

  app.post('/api/projects/:id/versions/:versionId/restore', requireAuth, async (req: AuthRequest, res) => {
    try {
      const proj = await getProjectForUser(req.params.id, req.user!.uid);
      if (!proj) {
        res.status(404).json({ error: 'Project not found' });
        return;
      }
      const version = await getProjectVersionForUser(req.params.versionId, proj.id, req.user!.uid);
      if (!version) {
        res.status(404).json({ error: 'Version checkpoint not found' });
        return;
      }
      const updated = await updateProjectForUser(proj.id, req.user!.uid, {
        timelineJson: version.timelineSnapshot,
      });
      if (!updated) {
        res.status(404).json({ error: 'Project not found' });
        return;
      }
      res.json({ project: mapProjectRow(updated) });
    } catch (error) {
      console.error('Restore project version failed:', error);
      res.status(500).json({ error: 'Failed to restore version checkpoint' });
    }
  });

  // Assets CRUD + Upload + FFmpeg sample generator
  app.get('/api/assets', requireAuth, async (req: AuthRequest, res) => {
    try {
      const projectId = typeof req.query.projectId === 'string' ? req.query.projectId : null;
      const limit = Number(req.query.limit || 100);
      const offset = Number(req.query.offset || 0);
      const rows = await listAssetsForUser(req.user!.uid, projectId, { limit, offset });
      res.json({ assets: rows.map((r) => mapAssetRow(r, req.authToken)) });
    } catch (error) {
      console.error('List assets failed:', error);
      res.status(500).json({ error: 'Failed to load media library' });
    }
  });

  app.post('/api/assets/upload', requireAuth, uploadRateLimit, (req: AuthRequest, res) => {
    upload.single('file')(req, res, async (uploadErr) => {
      if (uploadErr) {
        res.status(400).json({ error: uploadErr.message || 'Upload rejected' });
        return;
      }
      if (!req.file) {
        res.status(400).json({ error: 'No file uploaded' });
        return;
      }

      const tempFilePath = req.file.path;
      try {
        const projectId = typeof req.body?.projectId === 'string' && req.body.projectId ? req.body.projectId : null;
        if (projectId) {
          const proj = await getProjectForUser(projectId, req.user!.uid);
          if (!proj) {
            fs.rmSync(tempFilePath, { force: true });
            res.status(404).json({ error: 'Target project not found' });
            return;
          }
        }

        const assetId = crypto.randomUUID();
        const safeName =
          path.basename(req.file.originalname).replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 100) || 'media.bin';
        const bucketId = req.file.mimetype.startsWith('image/') ? 'project-files' : 'source-media';
        const relStoragePath = `${req.user!.uid}/${projectId || 'library'}/${assetId}/${safeName}`;
        const destPath = resolveStoragePath(bucketId, relStoragePath);
        fs.mkdirSync(path.dirname(destPath), { recursive: true });
        fs.renameSync(tempFilePath, destPath);

        let durationSeconds: number | null = null;
        let width: number | null = null;
        let height: number | null = null;
        let frameRate: number | null = null;
        let thumbnailPath: string | null = null;
        let processingStatus: MediaAssetRecord['processingStatus'] = 'uploaded';
        const metadata: Record<string, unknown> = {};

        const worker = createRenderWorker(await loadStoredWorkerConfig());
        const workerReport = await worker.probeCapabilities();

        if (workerReport.ffprobeAvailable) {
          try {
            const probe = await worker.probeMedia(destPath);
            durationSeconds = probe.durationSeconds;
            width = probe.width;
            height = probe.height;
            frameRate = probe.frameRate;
            metadata.hasAudio = probe.hasAudio;
            metadata.hasVideo = probe.hasVideo;
            metadata.formatName = probe.formatName;
            metadata.videoCodec = probe.videoCodec ?? null;
            metadata.pixelFormat = probe.pixelFormat ?? null;
            metadata.bitRateKbps = probe.bitRateKbps ?? null;
            metadata.frameCount = probe.frameCount ?? null;
            metadata.aspectRatio = probe.aspectRatio ?? null;
            metadata.colorSpace = probe.colorSpace ?? null;
            metadata.rotationDegrees = probe.rotationDegrees ?? 0;
            metadata.audioCodec = probe.audioCodec ?? null;
            metadata.audioSampleRate = probe.audioSampleRate ?? null;
            metadata.audioChannels = probe.audioChannels ?? null;
            processingStatus = 'ready';

            if ((probe.hasVideo || req.file.mimetype.startsWith('image/')) && workerReport.ffmpegAvailable) {
              const thumbRel = `${req.user!.uid}/${projectId || 'library'}/${assetId}/thumb.jpg`;
              const thumbFull = resolveStoragePath('proxy-media', thumbRel);
              await worker.generateThumbnail(destPath, thumbFull, req.file.mimetype.startsWith('image/') ? 0 : 0.25);
              thumbnailPath = thumbRel;
            }
            if (probe.hasAudio && workerReport.ffmpegAvailable) {
              try {
                const audioMetrics = await extractAudioPeaksWithFfmpeg(destPath, 72);
                metadata.waveformPeaks = audioMetrics.peaks;
                metadata.meanVolumeDb = audioMetrics.meanVolumeDb;
                metadata.peakVolumeDb = audioMetrics.peakVolumeDb;
              } catch {
                // Non-fatal waveform extraction skip
              }
            }
          } catch (probeErr) {
            processingStatus = 'failed';
            metadata.probeError = probeErr instanceof Error ? probeErr.message : 'Probe failed';
          }
        } else {
          processingStatus = 'uploaded';
          metadata.probeSkipped = true;
          metadata.reason = workerReport.message;
        }

        const assetType = classifyAssetType(req.file.mimetype);
        const created = await createMediaAsset({
          id: assetId,
          ownerUid: req.user!.uid,
          projectId,
          assetType,
          bucketId,
          storagePath: relStoragePath,
          originalFilename: req.file.originalname.slice(0, 255),
          mimeType: req.file.mimetype,
          fileSizeBytes: req.file.size,
          durationSeconds,
          width,
          height,
          frameRate,
          processingStatus,
          thumbnailPath,
          metadata,
        });

        res.status(201).json({ asset: mapAssetRow(created, req.authToken) });
      } catch (err) {
        fs.rmSync(tempFilePath, { force: true });
        res.status(500).json({ error: err instanceof Error ? err.message : 'Upload processing failed' });
      }
    });
  });

  app.post('/api/assets/sample', requireAuth, async (req: AuthRequest, res) => {
    try {
      const worker = createRenderWorker(await loadStoredWorkerConfig());
      const report = await worker.probeCapabilities();
      if (!report.videoProcessingEnabled) {
        res.status(503).json({
          error: report.message,
          code: 'VIDEO_PROCESSING_UNAVAILABLE',
        });
        return;
      }

      const variant = ['cyber-grid', 'color-bars', 'green-screen'].includes(String(req.body?.variant))
        ? (String(req.body.variant) as 'cyber-grid' | 'color-bars' | 'green-screen')
        : 'cyber-grid';
      const projectId = typeof req.body?.projectId === 'string' && req.body.projectId ? req.body.projectId : null;
      if (projectId) {
        const proj = await getProjectForUser(projectId, req.user!.uid);
        if (!proj) {
          res.status(404).json({ error: 'Project not found' });
          return;
        }
      }

      const assetId = crypto.randomUUID();
      const filename = `sample-${variant}.mp4`;
      const relStoragePath = `${req.user!.uid}/${projectId || 'library'}/${assetId}/${filename}`;
      const destPath = resolveStoragePath('source-media', relStoragePath);
      await worker.generateSample(destPath, variant);

      const probe = await worker.probeMedia(destPath);
      const audioMetrics = probe.hasAudio
        ? await extractAudioPeaksWithFfmpeg(destPath, 72).catch(() => null)
        : null;
      const thumbRel = `${req.user!.uid}/${projectId || 'library'}/${assetId}/thumb.jpg`;
      await worker.generateThumbnail(destPath, resolveStoragePath('proxy-media', thumbRel), 0.5);
      const stat = fs.statSync(destPath);

      const created = await createMediaAsset({
        id: assetId,
        ownerUid: req.user!.uid,
        projectId,
        assetType: 'source_video',
        bucketId: 'source-media',
        storagePath: relStoragePath,
        originalFilename: filename,
        mimeType: 'video/mp4',
        fileSizeBytes: stat.size,
        durationSeconds: probe.durationSeconds,
        width: probe.width,
        height: probe.height,
        frameRate: probe.frameRate,
        processingStatus: 'ready',
        thumbnailPath: thumbRel,
        metadata: {
          generatedSample: variant,
          hasAudio: probe.hasAudio,
          hasVideo: probe.hasVideo,
          formatName: probe.formatName,
          videoCodec: probe.videoCodec ?? null,
          pixelFormat: probe.pixelFormat ?? null,
          bitRateKbps: probe.bitRateKbps ?? null,
          frameCount: probe.frameCount ?? null,
          aspectRatio: probe.aspectRatio ?? null,
          colorSpace: probe.colorSpace ?? null,
          audioCodec: probe.audioCodec ?? null,
          audioSampleRate: probe.audioSampleRate ?? null,
          audioChannels: probe.audioChannels ?? null,
          ...(audioMetrics
            ? {
                waveformPeaks: audioMetrics.peaks,
                meanVolumeDb: audioMetrics.meanVolumeDb,
                peakVolumeDb: audioMetrics.peakVolumeDb,
              }
            : {}),
        },
      });

      res.status(201).json({ asset: mapAssetRow(created, req.authToken) });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to generate sample clip' });
    }
  });

  app.post('/api/assets/:id/proxy', requireAuth, async (req: AuthRequest, res) => {
    try {
      const worker = createRenderWorker(await loadStoredWorkerConfig());
      const report = await worker.probeCapabilities();
      if (!report.videoProcessingEnabled) {
        res.status(503).json({
          error: report.message,
          code: 'VIDEO_PROCESSING_UNAVAILABLE',
        });
        return;
      }

      const asset = await getAssetForUser(req.params.id, req.user!.uid);
      if (!asset) {
        res.status(404).json({ error: 'Asset not found' });
        return;
      }

      const jobId = crypto.randomUUID();
      const workerLabel = report.workerId || worker.mode;
      const createdJob = await createRenderJob({
        id: jobId,
        ownerUid: req.user!.uid,
        projectId: asset.projectId,
        inputAssetId: asset.id,
        jobType: 'create_proxy',
        status: 'running',
        progress: 10,
        attempts: 1,
        workerId: workerLabel,
        startedAt: new Date(),
      });

      const ownerUid = req.user!.uid;
      setImmediate(async () => {
        try {
          const srcPath = resolveStoragePath(asset.bucketId, asset.storagePath);
          const proxyRel = `${ownerUid}/${asset.projectId || 'library'}/${asset.id}/proxy.mp4`;
          const proxyFull = resolveStoragePath('proxy-media', proxyRel);
          await worker.generateProxy(srcPath, proxyFull);
          await updateMediaAssetProxy(asset.id, proxyRel);
          await completeRenderJobSuccess(jobId, null, { proxyPath: proxyRel });
        } catch (err) {
          await completeRenderJobFailure(
            jobId,
            'PROXY_FAILED',
            err instanceof Error ? err.message.slice(0, 500) : 'Proxy error',
          ).catch(() => {});
        }
      });

      res.status(201).json({ job: mapJobRow(createdJob, null, req.authToken) });
    } catch (error) {
      console.error('Create proxy failed:', error);
      res.status(500).json({ error: 'Failed to queue proxy generation' });
    }
  });

  app.post('/api/assets/:id/extract-frame', requireAuth, async (req: AuthRequest, res) => {
    try {
      const worker = createRenderWorker(await loadStoredWorkerConfig());
      const report = await worker.probeCapabilities();
      if (!report.videoProcessingEnabled) {
        res.status(503).json({ error: report.message, code: 'VIDEO_PROCESSING_UNAVAILABLE' });
        return;
      }

      const asset = await getAssetForUser(req.params.id, req.user!.uid);
      if (!asset) {
        res.status(404).json({ error: 'Asset not found' });
        return;
      }

      const seekSeconds = Math.max(0, Number(req.body?.seekSeconds ?? 0.5) || 0.5);
      const srcPath = resolveStoragePath(asset.bucketId, asset.storagePath);
      const stillId = crypto.randomUUID();
      const baseName = path.parse(asset.originalFilename).name;
      const filename = `${baseName}-frame-${seekSeconds.toFixed(1)}s.jpg`;
      const relStoragePath = `${req.user!.uid}/${asset.projectId || 'library'}/${stillId}/${filename}`;
      const destPath = resolveStoragePath('project-files', relStoragePath);

      await worker.extractFrame(srcPath, destPath, seekSeconds);
      const thumbRel = `${req.user!.uid}/${asset.projectId || 'library'}/${stillId}/thumb.jpg`;
      await worker.generateThumbnail(destPath, resolveStoragePath('proxy-media', thumbRel), 0);
      const stat = fs.statSync(destPath);
      const probe = await worker.probeMedia(destPath);

      const created = await createMediaAsset({
        id: stillId,
        ownerUid: req.user!.uid,
        projectId: asset.projectId,
        assetType: 'image',
        bucketId: 'project-files',
        storagePath: relStoragePath,
        originalFilename: filename.slice(0, 255),
        mimeType: 'image/jpeg',
        fileSizeBytes: stat.size,
        durationSeconds: null,
        width: probe.width ?? asset.width,
        height: probe.height ?? asset.height,
        frameRate: null,
        processingStatus: 'ready',
        thumbnailPath: thumbRel,
        metadata: { extractedFromAssetId: asset.id, seekSeconds },
      });

      res.status(201).json({ asset: mapAssetRow(created, req.authToken) });
    } catch (error) {
      console.error('Extract frame failed:', error);
      res.status(500).json({ error: error instanceof Error ? error.message : 'Frame extraction failed' });
    }
  });

  app.post('/api/assets/:id/analyze', requireAuth, async (req: AuthRequest, res) => {
    try {
      const worker = createRenderWorker(await loadStoredWorkerConfig());
      const report = await worker.probeCapabilities();
      if (!report.videoProcessingEnabled) {
        res.status(503).json({
          error: report.message,
          code: 'VIDEO_PROCESSING_UNAVAILABLE',
        });
        return;
      }

      const asset = await getAssetForUser(req.params.id, req.user!.uid);
      if (!asset) {
        res.status(404).json({ error: 'Asset not found' });
        return;
      }

      const srcPath = resolveStoragePath(asset.bucketId, asset.storagePath);
      const analysis = await worker.analyzeMedia(srcPath);
      const existingMetadata = (asset.metadata && typeof asset.metadata === 'object' ? asset.metadata : {}) as Record<
        string,
        unknown
      >;
      const mergedMetadata: Record<string, unknown> = {
        ...existingMetadata,
        hasAudio: analysis.probe.hasAudio,
        hasVideo: analysis.probe.hasVideo,
        formatName: analysis.probe.formatName,
        videoCodec: analysis.probe.videoCodec ?? null,
        pixelFormat: analysis.probe.pixelFormat ?? null,
        bitRateKbps: analysis.probe.bitRateKbps ?? null,
        frameCount: analysis.probe.frameCount ?? null,
        aspectRatio: analysis.probe.aspectRatio ?? null,
        colorSpace: analysis.probe.colorSpace ?? null,
        rotationDegrees: analysis.probe.rotationDegrees ?? 0,
        audioCodec: analysis.probe.audioCodec ?? null,
        audioSampleRate: analysis.probe.audioSampleRate ?? null,
        audioChannels: analysis.probe.audioChannels ?? null,
        keyframesSeconds: analysis.keyframesSeconds,
        sceneCutsSeconds: analysis.sceneCutsSeconds,
        waveformPeaks: analysis.waveformPeaks,
        meanVolumeDb: analysis.meanVolumeDb,
        peakVolumeDb: analysis.peakVolumeDb,
        lastAnalyzedAt: new Date().toISOString(),
      };

      const updated = await updateMediaAssetMetadata(asset.id, mergedMetadata, {
        durationSeconds: analysis.probe.durationSeconds,
        width: analysis.probe.width,
        height: analysis.probe.height,
        frameRate: analysis.probe.frameRate,
      });

      res.json({
        analysis,
        asset: mapAssetRow(updated ?? { ...asset, metadata: mergedMetadata }, req.authToken),
      });
    } catch (error) {
      console.error('Analyze asset failed:', error);
      res.status(500).json({ error: error instanceof Error ? error.message : 'Media analysis failed' });
    }
  });

  app.post('/api/assets/:id/enhance', requireAuth, jobRateLimit, async (req: AuthRequest, res) => {
    try {
      const parsed = mediaEnhancePresetSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid enhancement preset' });
        return;
      }

      const worker = createRenderWorker(await loadStoredWorkerConfig());
      const report = await worker.probeCapabilities();
      if (!report.videoProcessingEnabled) {
        res.status(503).json({
          error: report.message,
          code: 'VIDEO_PROCESSING_UNAVAILABLE',
        });
        return;
      }

      const asset = await getAssetForUser(req.params.id, req.user!.uid);
      if (!asset) {
        res.status(404).json({ error: 'Asset not found' });
        return;
      }
      if (!asset.mimeType.startsWith('video/')) {
        res.status(400).json({ error: 'FFmpeg Post-FX enhancements apply to video assets' });
        return;
      }

      const srcPath = resolveStoragePath(asset.bucketId, asset.storagePath);
      if (!fs.existsSync(srcPath)) {
        res.status(404).json({ error: 'Source file not found' });
        return;
      }

      const probe = await worker.probeMedia(srcPath);
      const outAssetId = crypto.randomUUID();
      const baseName = path.parse(asset.originalFilename).name;
      const outFilename = `${baseName}-${parsed.data.preset}.mp4`;
      const relStoragePath = `${req.user!.uid}/${asset.projectId || 'library'}/${outAssetId}/${outFilename}`;
      const destPath = resolveStoragePath('source-media', relStoragePath);

      await enhanceMediaFileWithFfmpeg({
        inputPath: srcPath,
        outputPath: destPath,
        preset: parsed.data.preset,
        hasAudio: probe.hasAudio,
      });

      const outProbe = await worker.probeMedia(destPath);
      const thumbRel = `${req.user!.uid}/${asset.projectId || 'library'}/${outAssetId}/thumb.jpg`;
      await worker.generateThumbnail(destPath, resolveStoragePath('proxy-media', thumbRel), 0.25);
      const stat = fs.statSync(destPath);

      const created = await createMediaAsset({
        id: outAssetId,
        ownerUid: req.user!.uid,
        projectId: asset.projectId,
        assetType: 'source_video',
        bucketId: 'source-media',
        storagePath: relStoragePath,
        originalFilename: outFilename.slice(0, 255),
        mimeType: 'video/mp4',
        fileSizeBytes: stat.size,
        durationSeconds: outProbe.durationSeconds,
        width: outProbe.width,
        height: outProbe.height,
        frameRate: outProbe.frameRate,
        processingStatus: 'ready',
        thumbnailPath: thumbRel,
        metadata: {
          enhancedFromAssetId: asset.id,
          enhancePreset: parsed.data.preset,
          videoCodec: outProbe.videoCodec ?? null,
          hasAudio: outProbe.hasAudio,
        },
      });

      await recordAuditLog({
        ownerUid: req.user!.uid,
        action: 'asset.enhance',
        resourceType: 'media_asset',
        resourceId: created.id,
        details: { sourceAssetId: asset.id, preset: parsed.data.preset },
      });

      res.status(201).json({ asset: mapAssetRow(created, req.authToken) });
    } catch (error) {
      console.error('Enhance asset failed:', error);
      res.status(500).json({ error: error instanceof Error ? error.message : 'FFmpeg enhancement failed' });
    }
  });

  app.delete('/api/assets/:id', requireAuth, async (req: AuthRequest, res) => {
    try {
      const asset = await deleteMediaAssetForUser(req.params.id, req.user!.uid);
      if (!asset) {
        res.status(404).json({ error: 'Asset not found' });
        return;
      }
      try {
        fs.rmSync(resolveStoragePath(asset.bucketId, asset.storagePath), { force: true });
        if (asset.thumbnailPath) {
          fs.rmSync(resolveStoragePath('proxy-media', asset.thumbnailPath), { force: true });
        }
        if (asset.proxyPath) {
          fs.rmSync(resolveStoragePath('proxy-media', asset.proxyPath), { force: true });
        }
      } catch {
        // ignore missing file on disk
      }
      res.json({ deleted: true });
    } catch (error) {
      console.error('Delete asset failed:', error);
      res.status(500).json({ error: 'Failed to delete asset' });
    }
  });

  // Private file streaming (owner-checked, Range-enabled for HTML5 video seeking)
  app.get('/api/files/:bucket/:ownerId/*', requireMediaAuth, (req: AuthRequest, res) => {
    if (req.params.ownerId !== req.user!.uid) {
      res.status(403).json({ error: 'Forbidden' });
      return;
    }
    const wildcard = (req.params as Record<string, string>)[0] || '';
    const relPath = `${req.params.ownerId}/${wildcard}`;
    try {
      const fullPath = resolveStoragePath(req.params.bucket, relPath);
      if (!fs.existsSync(fullPath)) {
        res.status(404).json({ error: 'File not found' });
        return;
      }
      res.setHeader('Cache-Control', 'private, max-age=3600');
      res.sendFile(fullPath);
    } catch {
      res.status(400).json({ error: 'Invalid file path' });
    }
  });

  // Render Jobs
  app.get('/api/jobs', requireAuth, async (req: AuthRequest, res) => {
    try {
      const limit = Number(req.query.limit || 100);
      const offset = Number(req.query.offset || 0);
      const rows = await listRenderJobsForUser(req.user!.uid, { limit, offset });
      const jobs = rows.map(({ job, outputAsset }) => mapJobRow(job, outputAsset, req.authToken));
      res.json({ jobs });
    } catch (error) {
      console.error('List jobs failed:', error);
      res.status(500).json({ error: 'Failed to load render jobs' });
    }
  });

  app.post('/api/jobs/export', requireAuth, jobRateLimit, async (req: AuthRequest, res) => {
    try {
      const worker = createRenderWorker(await loadStoredWorkerConfig());
      const report = await worker.probeCapabilities();
      if (!report.videoProcessingEnabled) {
        res.status(503).json({
          error: report.message,
          code: 'VIDEO_PROCESSING_UNAVAILABLE',
        });
        return;
      }

      const projectId = String(req.body?.projectId || '');
      const qualityPreset = ['draft', 'balanced', 'high'].includes(String(req.body?.qualityPreset))
        ? (String(req.body.qualityPreset) as 'draft' | 'balanced' | 'high')
        : 'balanced';
      const rawFormat = String(req.body?.format || 'mp4');
      const format: 'mp4' | 'webm' | 'hevc' =
        rawFormat === 'webm' || rawFormat === 'hevc' ? rawFormat : 'mp4';
      const burnInTimecode = Boolean(req.body?.burnInTimecode);
      const normalizeAudio = Boolean(req.body?.normalizeAudio);

      const proj = await getProjectForUser(projectId, req.user!.uid);
      if (!proj) {
        res.status(404).json({ error: 'Project not found' });
        return;
      }

      const duplicateRunning = await hasActiveExportJobForProject(projectId, req.user!.uid);
      if (duplicateRunning) {
        res.status(409).json({
          error: 'An export render for this project is already queued or running. Cancel it in Render Queue or wait for completion.',
        });
        return;
      }

      const timelineParsed = timelineDocumentSchema.safeParse(req.body?.timelineJson);
      if (!timelineParsed.success) {
        res.status(400).json({ error: 'Invalid timeline data for export' });
        return;
      }

      const rawReframe = String(req.body?.reframeTarget || 'sequence');
      const reframeDims: Record<string, [number, number]> = {
        '16:9': [1920, 1080],
        '9:16': [1080, 1920],
        '1:1': [1080, 1080],
        '21:9': [1920, 820],
      };
      const exportTimeline = reframeDims[rawReframe]
        ? reframeTimelineAspectRatio(
            migrateTimeline(timelineParsed.data),
            reframeDims[rawReframe][0],
            reframeDims[rawReframe][1],
            true,
          )
        : timelineParsed.data;

      const jobId = crypto.randomUUID();
      const created = await createRenderJob({
        id: jobId,
        ownerUid: req.user!.uid,
        projectId,
        jobType: 'ffmpeg_export',
        status: 'queued',
        progress: 0,
        attempts: 0,
        requestConfig: {
          qualityPreset,
          format,
          burnInTimecode,
          normalizeAudio,
          reframeTarget: rawReframe,
          timelineJson: exportTimeline,
        },
      });

      runExportJobAsync(
        jobId,
        req.user!.uid,
        projectId,
        qualityPreset,
        exportTimeline as unknown as Record<string, unknown>,
        worker,
        report.workerId || worker.mode,
        format,
        burnInTimecode,
        normalizeAudio,
      );

      res.status(201).json({ job: mapJobRow(created, null, req.authToken) });
    } catch (error) {
      console.error('Create export job failed:', error);
      res.status(500).json({ error: 'Failed to queue export job' });
    }
  });

  app.post('/api/jobs/blender', requireAuth, async (req: AuthRequest, res) => {
    const parsed = blenderSceneRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid CGI parameters' });
      return;
    }

    try {
      const proj = await getProjectForUser(parsed.data.projectId, req.user!.uid);
      if (!proj) {
        res.status(404).json({ error: 'Project not found' });
        return;
      }

      const scriptPreview = buildBlenderPythonScript(parsed.data);
      const caps = await getCapabilities();
      const jobId = crypto.randomUUID();

      if (!caps.blenderAvailable) {
        const failedJob = await createRenderJob({
          id: jobId,
          ownerUid: req.user!.uid,
          projectId: parsed.data.projectId,
          jobType: 'blender_render',
          status: 'failed',
          progress: 0,
          attempts: 1,
          provider: 'blender',
          model: parsed.data.templateId,
          requestConfig: parsed.data as unknown as Record<string, unknown>,
          resultMetadata: { scriptGenerated: true },
          errorCode: 'BLENDER_NOT_INSTALLED',
          errorMessage:
            'Blender executable is not installed on this host. Download the generated Python script and run it on your local/cloud Blender worker.',
          completedAt: new Date(),
        });
        res.status(201).json({ job: mapJobRow(failedJob, null, req.authToken), scriptPreview });
        return;
      }

      const queuedJob = await createRenderJob({
        id: jobId,
        ownerUid: req.user!.uid,
        projectId: parsed.data.projectId,
        jobType: 'blender_render',
        status: 'queued',
        progress: 5,
        attempts: 0,
        provider: 'blender',
        model: parsed.data.templateId,
        requestConfig: parsed.data as unknown as Record<string, unknown>,
      });

      setImmediate(async () => {
        try {
          await markRenderJobRunning(jobId, 'local-blender-cycles');
          const workDir = resolveStoragePath('tmp', `${req.user!.uid}/${jobId}`);
          fs.mkdirSync(workDir, { recursive: true });
          const scriptPath = path.join(workDir, 'scene.py');
          const framesDir = path.join(workDir, 'frames');
          fs.mkdirSync(framesDir, { recursive: true });
          fs.writeFileSync(scriptPath, scriptPreview, 'utf-8');
          const outputPattern = path.join(framesDir, 'frame_####.png');

          await updateRenderJobProgress(jobId, 20);
          await executeBlenderScript({ scriptPath, outputPattern });
          await updateRenderJobProgress(jobId, 75);

          const ffmpegBin = await import('./server/ffmpeg.ts').then((m) =>
            m.ensureRuntimeExecutable('ffmpeg'),
          );
          if (!ffmpegBin) {
            throw new Error('FFmpeg binary missing to mux Blender rendered frames.');
          }
          const { execFile } = await import('node:child_process');
          const { promisify } = await import('node:util');
          const execFileAsync = promisify(execFile);

          const outputAssetId = crypto.randomUUID();
          const relStoragePath = `${req.user!.uid}/${parsed.data.projectId}/${outputAssetId}/blender.mp4`;
          const outputPath = resolveStoragePath('renders', relStoragePath);
          fs.mkdirSync(path.dirname(outputPath), { recursive: true });

          await execFileAsync(
            ffmpegBin,
            [
              '-y',
              '-framerate',
              '30',
              '-i',
              path.join(framesDir, 'frame_%04d.png'),
              '-c:v',
              'libx264',
              '-pix_fmt',
              'yuv420p',
              outputPath,
            ],
            { timeout: 120_000 },
          );

          const stat = fs.statSync(outputPath);
          await createMediaAsset({
            id: outputAssetId,
            ownerUid: req.user!.uid,
            projectId: parsed.data.projectId,
            assetType: 'render',
            bucketId: 'renders',
            storagePath: relStoragePath,
            originalFilename: `blender-${parsed.data.templateId}-${jobId.slice(0, 6)}.mp4`,
            mimeType: 'video/mp4',
            fileSizeBytes: stat.size,
            durationSeconds: parsed.data.frameCount / 30,
            width: parsed.data.width,
            height: parsed.data.height,
            frameRate: 30,
            thumbnailPath: null,
            processingStatus: 'ready',
            metadata: { jobId, engine: parsed.data.renderEngine, samples: parsed.data.samples },
          });

          await completeRenderJobSuccess(jobId, outputAssetId, {
            engine: parsed.data.renderEngine,
            samples: parsed.data.samples,
            fileSizeBytes: stat.size,
          });
        } catch (err) {
          const msg = err instanceof Error ? err.message : 'Blender execution failed';
          await completeRenderJobFailure(jobId, 'BLENDER_EXECUTION_FAILED', msg).catch(() => {});
        }
      });

      res.status(201).json({ job: mapJobRow(queuedJob, null, req.authToken), scriptPreview });
    } catch (error) {
      console.error('Create blender job failed:', error);
      res.status(500).json({ error: 'Failed to create Blender CGI job' });
    }
  });

  app.post('/api/jobs/:id/retry', requireAuth, async (req: AuthRequest, res) => {
    try {
      const worker = createRenderWorker(await loadStoredWorkerConfig());
      const report = await worker.probeCapabilities();
      if (!report.videoProcessingEnabled) {
        res.status(503).json({
          error: report.message,
          code: 'VIDEO_PROCESSING_UNAVAILABLE',
        });
        return;
      }

      const job = await getRenderJobForUser(req.params.id, req.user!.uid);
      if (!job) {
        res.status(404).json({ error: 'Job not found' });
        return;
      }
      if (job.jobType !== 'ffmpeg_export') {
        res.status(400).json({ error: 'Only ffmpeg_export jobs can be retried in this host' });
        return;
      }

      const cfg = (job.requestConfig || {}) as {
        qualityPreset?: 'draft' | 'balanced' | 'high';
        format?: 'mp4' | 'webm' | 'hevc';
        burnInTimecode?: boolean;
        normalizeAudio?: boolean;
        timelineJson?: Record<string, unknown>;
      };
      if (!cfg.timelineJson || !job.projectId) {
        res.status(400).json({ error: 'Missing timeline snapshot on job' });
        return;
      }

      const updated = await resetRenderJobQueued(job.id);
      runExportJobAsync(
        job.id,
        req.user!.uid,
        job.projectId,
        cfg.qualityPreset || 'balanced',
        cfg.timelineJson,
        worker,
        report.workerId || worker.mode,
        cfg.format || 'mp4',
        Boolean(cfg.burnInTimecode),
        Boolean(cfg.normalizeAudio),
      );

      res.json({ job: mapJobRow(updated || job, null, req.authToken) });
    } catch (error) {
      console.error('Retry job failed:', error);
      res.status(500).json({ error: 'Failed to retry render job' });
    }
  });

  app.post('/api/jobs/:id/cancel', requireAuth, async (req: AuthRequest, res) => {
    try {
      const updated = await cancelRenderJobForUser(req.params.id, req.user!.uid);
      if (!updated) {
        res.status(404).json({ error: 'Job not found' });
        return;
      }
      res.json({ job: mapJobRow(updated, null, req.authToken) });
    } catch (error) {
      console.error('Cancel job failed:', error);
      res.status(500).json({ error: 'Failed to cancel job' });
    }
  });

  // AI Endpoints
  app.post('/api/ai/edit-plan', requireAuth, async (req: AuthRequest, res) => {
    try {
      const prompt = String(req.body?.prompt || '').trim().slice(0, 1500);
      if (!prompt) {
        res.status(400).json({ error: 'Prompt is required' });
        return;
      }
      const timelineParsed = timelineDocumentSchema.safeParse(req.body?.timelineJson);
      if (!timelineParsed.success) {
        res.status(400).json({ error: 'Invalid timeline payload' });
        return;
      }

      const storedBible = await getUserSettingJson<ProductionBible>('bible', req.user!.uid);
      const bible = normalizeProductionBible(storedBible ?? DEFAULT_PRODUCTION_BIBLE);
      const enrichedPrompt = applyContinuityToPrompt(prompt, bible).prompt;
      const plan = await generateStructuredEditPlan(enrichedPrompt, timelineParsed.data);

      await recordAiUsageEvent({
        ownerUid: req.user!.uid,
        provider: plan.provider,
        model: plan.model,
        feature: 'ai_edit_plan',
        metadata: { operationCount: plan.operations.length },
      });

      res.json({ plan });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to generate AI edit plan';
      const status = /configured|503|429|UNAVAILABLE|high demand|overloaded/i.test(msg) ? 503 : 500;
      res.status(status).json({ error: msg });
    }
  });

  app.post('/api/ai/3d-object', aiRateLimit, async (req: AuthRequest, res) => {
    const parsed = ai3DObjectRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Describe the 3D object or scene to generate' });
      return;
    }

    try {
      const result = await generateAi3DObjectBlueprint(parsed.data);
      if (req.user?.uid) {
        await recordAiUsageEvent({
          ownerUid: req.user.uid,
          provider: result.provider,
          model: result.provider === 'gemini' ? 'gemini-4-hydrogen' : 'parametric-3d-v1',
          feature: 'ai_3d_object',
          metadata: { partCount: result.blueprint.parts.length, category: result.blueprint.category },
        }).catch(() => {});
      }
      res.json(result);
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to synthesize 3D object' });
    }
  });

  app.post('/api/ai/storyboard', requireAuth, async (req: AuthRequest, res) => {
    try {
      const concept = String(req.body?.concept || '').trim().slice(0, 1200);
      const durationSeconds = Math.max(5, Math.min(120, Number(req.body?.durationSeconds || 15)));
      if (!concept) {
        res.status(400).json({ error: 'Concept description is required' });
        return;
      }
      const timelineParsed = timelineDocumentSchema.safeParse(req.body?.timelineJson);
      if (!timelineParsed.success) {
        res.status(400).json({ error: 'Invalid timeline payload' });
        return;
      }
      const storedBible = await getUserSettingJson<ProductionBible>('bible', req.user!.uid);
      const bible = normalizeProductionBible(storedBible ?? DEFAULT_PRODUCTION_BIBLE);
      const enrichedConcept = applyContinuityToPrompt(concept, bible).prompt;
      const storyboard = await generateAiStoryboard(enrichedConcept, durationSeconds, timelineParsed.data);
      await recordAiUsageEvent({
        ownerUid: req.user!.uid,
        provider: storyboard.provider,
        model: storyboard.model,
        feature: 'ai_storyboard',
        metadata: { sceneCount: storyboard.scenes.length },
      });
      res.json({ storyboard });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to generate AI storyboard';
      const status = /configured|503|429|UNAVAILABLE|high demand|overloaded/i.test(msg) ? 503 : 500;
      res.status(status).json({ error: msg });
    }
  });

  app.post('/api/ai/captions', requireAuth, async (req: AuthRequest, res) => {
    try {
      const script = String(req.body?.script || '').trim().slice(0, 3000);
      if (!script) {
        res.status(400).json({ error: 'Script or caption topic is required' });
        return;
      }
      const timelineParsed = timelineDocumentSchema.safeParse(req.body?.timelineJson);
      if (!timelineParsed.success) {
        res.status(400).json({ error: 'Invalid timeline payload' });
        return;
      }
      const captions = await generateAiCaptions(script, timelineParsed.data);
      await recordAiUsageEvent({
        ownerUid: req.user!.uid,
        provider: captions.provider,
        model: captions.model,
        feature: 'ai_captions',
        metadata: { segmentCount: captions.segments.length },
      });
      res.json({ captions });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to generate AI captions';
      const status = /configured|503|429|UNAVAILABLE|high demand|overloaded/i.test(msg) ? 503 : 500;
      res.status(status).json({ error: msg });
    }
  });

  app.get('/api/ai/video-models', requireAuth, async (_req, res) => {
    const openrouterKey = process.env.OPENROUTER_API_KEY;
    if (!openrouterKey) {
      res.json({ configured: false, models: [] });
      return;
    }
    try {
      const upstream = await fetch('https://openrouter.ai/api/v1/videos/models', {
        headers: { Authorization: `Bearer ${openrouterKey}` },
      });
      if (!upstream.ok) {
        res.json({ configured: true, models: [] });
        return;
      }
      const data = (await upstream.json()) as { data?: Array<{ id: string; name?: string }> };
      const models = (data.data || []).slice(0, 20).map((m) => ({
        id: m.id,
        name: m.name || m.id,
        modes: ['text-to-video'],
        pricingNote: 'Usage-priced per OpenRouter model tariff',
      }));
      res.json({ configured: true, models });
    } catch {
      res.json({ configured: true, models: [] });
    }
  });

  app.post('/api/ai/video-generation', requireAuth, async (req: AuthRequest, res) => {
    const model = String(req.body?.model || 'free-hydrogen-motion').trim();
    const prompt = String(req.body?.prompt || '').trim();
    if (!prompt) {
      res.status(400).json({ error: 'Prompt is required' });
      return;
    }

    const openrouterKey = process.env.OPENROUTER_API_KEY;
    const projectId =
      typeof req.body?.projectId === 'string' && req.body.projectId.trim() ? req.body.projectId.trim() : null;
    const ownerUid = req.user!.uid;
    const aspectRatio = req.body?.aspectRatio === '9:16' ? '9:16' : '16:9';
    const durationSeconds = Math.max(3, Math.min(15, Number(req.body?.durationSeconds || 5)));
    const storedBible = await getUserSettingJson<ProductionBible>('bible', ownerUid).catch(() => null);
    const bible = normalizeProductionBible(storedBible ?? DEFAULT_PRODUCTION_BIBLE);
    const effectivePrompt = applyContinuityToPrompt(prompt, bible).prompt;

    const dispatchCloudVideoJob = async () => {
      const jobId = crypto.randomUUID();
      const created = await createRenderJob({
        id: jobId,
        ownerUid,
        projectId,
        jobType: 'ai_video_generation',
        status: 'queued',
        progress: 10,
        provider: 'cloud-studio',
        model: 'free-hydrogen-motion',
        requestConfig: { prompt: effectivePrompt, aspectRatio, durationSeconds },
      });

      setImmediate(async () => {
        try {
          await markRenderJobRunning(jobId, 'cloud-studio-motion');
          const result = await generateFreeHydrogenMotionVideo({
            mode: 'text-to-video',
            prompt: effectivePrompt,
            aspectRatio,
            durationSeconds,
            resolution: '720p',
            referenceAssets: [],
          });
          const assetId = crypto.randomUUID();
          const filename = `cloud-video-${assetId.slice(0, 6)}.mp4`;
          const relStoragePath = `${ownerUid}/${projectId || 'library'}/${assetId}/${filename}`;
          const destPath = resolveStoragePath('renders', relStoragePath);
          fs.mkdirSync(path.dirname(destPath), { recursive: true });
          fs.writeFileSync(destPath, result.videoBuffer);

          const thumbRel = `${ownerUid}/${projectId || 'library'}/${assetId}/thumb.jpg`;
          let thumbnailPath: string | null = null;
          try {
            await generateThumbnail(destPath, resolveStoragePath('proxy-media', thumbRel), 0.25);
            thumbnailPath = thumbRel;
          } catch {
            thumbnailPath = null;
          }
          const audioStats = await extractAudioPeaksWithFfmpeg(destPath, 72).catch(() => ({
            peaks: [] as number[],
            meanVolumeDb: null as number | null,
            peakVolumeDb: null as number | null,
          }));

          const createdAsset = await createMediaAsset({
            id: assetId,
            ownerUid,
            projectId,
            assetType: 'generated_video',
            bucketId: 'renders',
            storagePath: relStoragePath,
            originalFilename: filename,
            mimeType: result.mimeType,
            fileSizeBytes: result.videoBuffer.length,
            durationSeconds,
            width: aspectRatio === '9:16' ? 720 : 1280,
            height: aspectRatio === '9:16' ? 1280 : 720,
            frameRate: 24,
            processingStatus: 'ready',
            thumbnailPath,
            metadata: {
              generatedBy: result.model,
              mode: 'text-to-video',
              waveformPeaks: audioStats.peaks,
              meanVolumeDb: audioStats.meanVolumeDb,
              peakVolumeDb: audioStats.peakVolumeDb,
            },
          });
          await completeRenderJobSuccess(jobId, createdAsset.id, {
            model: result.model,
            fileSizeBytes: result.videoBuffer.length,
          });
        } catch (err) {
          await completeRenderJobFailure(
            jobId,
            'AI_VIDEO_FAILED',
            err instanceof Error ? err.message : 'Cloud video render failed',
          ).catch(() => {});
        }
      });

      return mapJobRow(created, null, req.authToken);
    };

    if (!openrouterKey || model === 'free-hydrogen-motion') {
      const job = await dispatchCloudVideoJob();
      res.status(202).json({ job });
      return;
    }

    try {
      const upstream = await fetch('https://openrouter.ai/api/v1/videos', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${openrouterKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          model,
          prompt,
          aspect_ratio: aspectRatio,
          duration: durationSeconds,
        }),
      });
      const data = (await upstream.json()) as { id?: string; error?: { message?: string } };
      if (!upstream.ok) {
        const job = await dispatchCloudVideoJob();
        res.status(202).json({ job });
        return;
      }
      const created = await createRenderJob({
        ownerUid,
        projectId,
        jobType: 'ai_video_generation',
        status: 'queued',
        progress: 0,
        provider: 'openrouter',
        model,
        providerJobId: data.id || null,
        requestConfig: { prompt, aspectRatio },
      });
      res.status(201).json({ job: mapJobRow(created, null, req.authToken) });
    } catch {
      const job = await dispatchCloudVideoJob();
      res.status(202).json({ job });
    }
  });

  app.get('/api/ai/providers', requireAuth, (_req, res) => {
    const models = listProviderModels({
      geminiConfigured: Boolean(process.env.GEMINI_API_KEY),
      openrouterConfigured: Boolean(process.env.OPENROUTER_API_KEY),
    });
    res.json({ models });
  });

  app.post('/api/ai/director', requireAuth, aiRateLimit, async (req: AuthRequest, res) => {
    const parsed = aiDirectorRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid director request' });
      return;
    }

    const { preservation, adBrief, concept, productionType, durationSeconds, aspectRatio, modelOverride, timelineJson } =
      parsed.data;

    if (preservation.referenceAssetIds.length > 0 && !preservation.rightsConfirmed) {
      res.status(400).json({
        error: 'Confirm authorization & rights before using reference media containing people, products, or brands.',
      });
      return;
    }

    try {
      const storedBible = await getUserSettingJson<ProductionBible>('bible', req.user!.uid).catch(() => null);
      const bible = normalizeProductionBible(storedBible ?? DEFAULT_PRODUCTION_BIBLE);
      const continuityApplied = applyContinuityToPrompt(concept, bible);
      const effectiveConcept = continuityApplied.prompt;
      const effectiveAdBrief =
        bible.systemRules?.autoApplyToAi && bible.brandKit.brandName
          ? {
              ...adBrief,
              brandName: adBrief.brandName || bible.brandKit.brandName,
              callToAction: adBrief.callToAction || bible.brandKit.defaultCta,
              keySellingPoints: adBrief.keySellingPoints || bible.brandKit.tagline,
            }
          : adBrief;
      const effectiveRefIds =
        preservation.rightsConfirmed && preservation.referenceAssetIds.length === 0
          ? continuityApplied.referenceAssetIds
          : preservation.referenceAssetIds;
      const refRows = await getAssetsByIdsForUser(effectiveRefIds, req.user!.uid);
      const directorPlan = await generateCommercialDirectorPlan({
        concept: effectiveConcept,
        productionType,
        durationSeconds,
        aspectRatio,
        preservation: { ...preservation, referenceAssetIds: effectiveRefIds },
        adBrief: effectiveAdBrief,
        referenceAssets: refRows.map((a) => ({
          id: a.id,
          originalFilename: a.originalFilename,
          mimeType: a.mimeType,
          bucketId: a.bucketId,
          storagePath: a.storagePath,
          thumbnailPath: a.thumbnailPath,
        })),
        timeline: timelineJson,
        modelOverride,
      });

      await recordAiUsageEvent({
        ownerUid: req.user!.uid,
        provider: directorPlan.provider,
        model: directorPlan.model,
        feature: adBrief.enabled ? 'ai_commercial_director' : 'ai_director_plan',
        metadata: {
          sceneCount: directorPlan.scenes.length,
          referenceCount: refRows.length,
          productionType,
        },
      });
      await recordAuditLog({
        ownerUid: req.user!.uid,
        action: 'ai.director',
        resourceType: 'ai_plan',
        resourceId: parsed.data.projectId || null,
        details: { model: directorPlan.model, scenes: directorPlan.scenes.length, referenceCount: refRows.length },
      });

      res.json({ directorPlan });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Director plan generation failed';
      const status = /403|400|permission|API_KEY_INVALID/i.test(msg)
        ? 403
        : /configured|503|429|UNAVAILABLE|overloaded|quota/i.test(msg)
          ? 503
          : 500;
      res.status(status).json({ error: msg });
    }
  });

  app.post('/api/ai/transcribe', requireAuth, aiRateLimit, async (req: AuthRequest, res) => {
    const parsed = aiTranscribeAssetSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Asset ID is required' });
      return;
    }

    try {
      const asset = await getAssetForUser(parsed.data.assetId, req.user!.uid);
      if (!asset) {
        res.status(404).json({ error: 'Media asset not found' });
        return;
      }
      const timeline = parsed.data.timelineJson || createDefaultTimeline();
      const captions = await transcribeAssetToCaptions(
        {
          id: asset.id,
          originalFilename: asset.originalFilename,
          mimeType: asset.mimeType,
          bucketId: asset.bucketId,
          storagePath: asset.storagePath,
          thumbnailPath: asset.thumbnailPath,
        },
        timeline,
      );

      await recordAiUsageEvent({
        ownerUid: req.user!.uid,
        provider: captions.provider,
        model: captions.model,
        feature: 'ai_transcription',
        metadata: { assetId: asset.id, segmentCount: captions.segments.length },
      });
      await recordAuditLog({
        ownerUid: req.user!.uid,
        action: 'ai.transcribe',
        resourceType: 'media_asset',
        resourceId: asset.id,
        details: { segmentCount: captions.segments.length },
      });

      res.json({ captions });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Audio transcription failed';
      const status = /403|permission|API_KEY_INVALID/i.test(msg) ? 403 : /configured|503|429|quota/i.test(msg) ? 503 : 500;
      res.status(status).json({ error: msg });
    }
  });

  app.post('/api/ai/voiceover', requireAuth, aiRateLimit, async (req: AuthRequest, res) => {
    const parsed = aiGenerateVoiceoverSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid voiceover payload' });
      return;
    }
    const projectId = parsed.data.projectId?.trim() || null;
    if (projectId) {
      const proj = await getProjectForUser(projectId, req.user!.uid);
      if (!proj) {
        res.status(404).json({ error: 'Target project not found' });
        return;
      }
    }

    const jobId = crypto.randomUUID();
    try {
      const createdJob = await createRenderJob({
        id: jobId,
        ownerUid: req.user!.uid,
        projectId,
        jobType: 'ai_voiceover_generation',
        status: 'running',
        progress: 25,
        attempts: 1,
        provider: 'gemini',
        model: parsed.data.model,
        requestConfig: { voiceName: parsed.data.voiceName, style: parsed.data.style },
        startedAt: new Date(),
      });

      const { wavBuffer, model } = await generateVoiceoverWav({
        script: parsed.data.script,
        model: parsed.data.model,
        voiceName: parsed.data.voiceName,
        style: parsed.data.style,
      });

      const assetId = crypto.randomUUID();
      const filename = `voiceover-${parsed.data.voiceName.toLowerCase()}-${assetId.slice(0, 6)}.wav`;
      const relStoragePath = `${req.user!.uid}/${projectId || 'library'}/${assetId}/${filename}`;
      const destPath = resolveStoragePath('source-media', relStoragePath);
      fs.mkdirSync(path.dirname(destPath), { recursive: true });
      fs.writeFileSync(destPath, wavBuffer);

      // Estimate WAV duration (24kHz * 16-bit mono = 48,000 bytes/sec after 44-byte RIFF header)
      const approxDuration = Math.max(0.5, Number(((wavBuffer.length - 44) / 48000).toFixed(2)));
      const audioStats =
        wavBuffer.length > 44 && wavBuffer.subarray(0, 4).toString('ascii') === 'RIFF'
          ? computeWaveformPeaksFromPcm16(wavBuffer.subarray(44), 72)
          : await extractAudioPeaksWithFfmpeg(destPath, 72).catch(() => ({
              peaks: [] as number[],
              meanVolumeDb: null as number | null,
              peakVolumeDb: null as number | null,
            }));

      const asset = await createMediaAsset({
        id: assetId,
        ownerUid: req.user!.uid,
        projectId,
        assetType: 'source_audio',
        bucketId: 'source-media',
        storagePath: relStoragePath,
        originalFilename: filename,
        mimeType: 'audio/wav',
        fileSizeBytes: wavBuffer.length,
        durationSeconds: approxDuration,
        width: null,
        height: null,
        frameRate: null,
        processingStatus: 'ready',
        thumbnailPath: null,
        metadata: {
          generatedBy: model,
          voiceName: parsed.data.voiceName,
          style: parsed.data.style,
          waveformPeaks: audioStats.peaks,
          meanVolumeDb: audioStats.meanVolumeDb,
          peakVolumeDb: audioStats.peakVolumeDb,
        },
      });

      await completeRenderJobSuccess(jobId, asset.id, { durationSeconds: approxDuration, model });
      await recordAiUsageEvent({
        ownerUid: req.user!.uid,
        provider: 'gemini',
        model,
        feature: 'ai_voiceover_tts',
        metadata: { voiceName: parsed.data.voiceName, fileSizeBytes: wavBuffer.length },
      });
      await recordAuditLog({
        ownerUid: req.user!.uid,
        action: 'ai.voiceover',
        resourceType: 'media_asset',
        resourceId: asset.id,
        details: { model, voiceName: parsed.data.voiceName },
      });

      const refreshedJob = await getRenderJobForUser(createdJob.id, req.user!.uid);
      res.status(201).json({
        asset: mapAssetRow(asset, req.authToken),
        job: mapJobRow(refreshedJob || createdJob, { bucketId: asset.bucketId, storagePath: asset.storagePath }, req.authToken),
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Voiceover generation failed';
      await completeRenderJobFailure(jobId, 'AI_VOICEOVER_FAILED', msg).catch(() => {});
      const status = /403|permission|API_KEY_INVALID/i.test(msg) ? 403 : /configured|503|429|quota/i.test(msg) ? 503 : 500;
      res.status(status).json({ error: msg });
    }
  });

  app.post('/api/ai/generate-image', requireAuth, aiRateLimit, async (req: AuthRequest, res) => {
    const parsed = aiGenerateImageSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid image generation request' });
      return;
    }

    const refIds = parsed.data.preservation?.referenceAssetIds ?? [];
    if (refIds.length > 0 && !parsed.data.preservation?.rightsConfirmed) {
      res.status(400).json({
        error: 'Confirm authorization & rights before generating with reference images.',
      });
      return;
    }

    const projectId = parsed.data.projectId?.trim() || null;
    if (projectId) {
      const proj = await getProjectForUser(projectId, req.user!.uid);
      if (!proj) {
        res.status(404).json({ error: 'Target project not found' });
        return;
      }
    }

    const jobId = crypto.randomUUID();
    const createdJob = await createRenderJob({
      id: jobId,
      ownerUid: req.user!.uid,
      projectId,
      jobType: 'ai_image_generation',
      status: 'running',
      progress: 25,
      attempts: 1,
      provider: 'gemini',
      model: parsed.data.model,
      requestConfig: { aspectRatio: parsed.data.aspectRatio, imageSize: parsed.data.imageSize, referenceCount: refIds.length },
      startedAt: new Date(),
    });

    try {
      const storedBible = await getUserSettingJson<ProductionBible>('bible', req.user!.uid).catch(() => null);
      const bible = normalizeProductionBible(storedBible ?? DEFAULT_PRODUCTION_BIBLE);
      const continuity = applyContinuityToPrompt(parsed.data.prompt, bible);
      const effectiveRefIds =
        refIds.length > 0
          ? refIds
          : parsed.data.preservation?.rightsConfirmed
            ? continuity.referenceAssetIds
            : [];
      const refRows = await getAssetsByIdsForUser(effectiveRefIds, req.user!.uid);
      const refInputs = refRows.map((a) => ({
        id: a.id,
        originalFilename: a.originalFilename,
        mimeType: a.mimeType,
        bucketId: a.bucketId,
        storagePath: a.storagePath,
        thumbnailPath: a.thumbnailPath,
      }));
      const { imageBuffer, mimeType, model } =
        parsed.data.model === 'free-hydrogen-still'
          ? await generateFreeHydrogenStill({
              prompt: continuity.prompt,
              aspectRatio: parsed.data.aspectRatio,
              imageSize: parsed.data.imageSize,
              preservation: parsed.data.preservation,
              referenceAssets: refInputs,
            })
          : await generateAiReferenceImage({
              prompt: continuity.prompt,
              model: parsed.data.model,
              aspectRatio: parsed.data.aspectRatio,
              imageSize: parsed.data.imageSize,
              preservation: parsed.data.preservation,
              referenceAssets: refInputs,
            });

      const ext = mimeType.includes('jpeg') ? 'jpg' : 'png';
      const assetId = crypto.randomUUID();
      const filename = `ai-still-${assetId.slice(0, 6)}.${ext}`;
      const relStoragePath = `${req.user!.uid}/${projectId || 'library'}/${assetId}/${filename}`;
      const destPath = resolveStoragePath('project-files', relStoragePath);
      fs.mkdirSync(path.dirname(destPath), { recursive: true });
      fs.writeFileSync(destPath, imageBuffer);

      const asset = await createMediaAsset({
        id: assetId,
        ownerUid: req.user!.uid,
        projectId,
        assetType: 'image',
        bucketId: 'project-files',
        storagePath: relStoragePath,
        originalFilename: filename,
        mimeType,
        fileSizeBytes: imageBuffer.length,
        durationSeconds: null,
        width: null,
        height: null,
        frameRate: null,
        processingStatus: 'ready',
        thumbnailPath: null,
        metadata: { generatedBy: model, aspectRatio: parsed.data.aspectRatio, referenceCount: refRows.length },
      });

      await completeRenderJobSuccess(jobId, asset.id, { model, fileSizeBytes: imageBuffer.length });
      await recordAiUsageEvent({
        ownerUid: req.user!.uid,
        provider: 'gemini',
        model,
        feature: 'ai_image_generation',
        metadata: { aspectRatio: parsed.data.aspectRatio, referenceCount: refRows.length },
      });
      await recordAuditLog({
        ownerUid: req.user!.uid,
        action: 'ai.generate_image',
        resourceType: 'media_asset',
        resourceId: asset.id,
        details: { model, referenceCount: refRows.length },
      });

      const refreshedJob = await getRenderJobForUser(createdJob.id, req.user!.uid);
      res.status(201).json({
        asset: mapAssetRow(asset, req.authToken),
        job: mapJobRow(refreshedJob || createdJob, { bucketId: asset.bucketId, storagePath: asset.storagePath }, req.authToken),
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'AI image generation failed';
      await completeRenderJobFailure(jobId, 'AI_IMAGE_FAILED', msg).catch(() => {});
      const status = /403|permission|API_KEY_INVALID/i.test(msg) ? 403 : /configured|503|429|quota/i.test(msg) ? 503 : 500;
      res.status(status).json({ error: msg });
    }
  });

  app.post('/api/ai/generate-music', requireAuth, aiRateLimit, async (req: AuthRequest, res) => {
    const parsed = aiGenerateMusicSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid music generation request' });
      return;
    }

    const projectId = parsed.data.projectId?.trim() || null;
    if (projectId) {
      const proj = await getProjectForUser(projectId, req.user!.uid);
      if (!proj) {
        res.status(404).json({ error: 'Target project not found' });
        return;
      }
    }

    const jobId = crypto.randomUUID();
    const createdJob = await createRenderJob({
      id: jobId,
      ownerUid: req.user!.uid,
      projectId,
      jobType: 'ai_music_generation',
      status: 'running',
      progress: 20,
      attempts: 1,
      provider: 'gemini',
      model: parsed.data.model,
      requestConfig: { prompt: parsed.data.prompt },
      startedAt: new Date(),
    });

    try {
      const storedBible = await getUserSettingJson<ProductionBible>('bible', req.user!.uid).catch(() => null);
      const bible = normalizeProductionBible(storedBible ?? DEFAULT_PRODUCTION_BIBLE);
      const effectiveMusicPrompt =
        bible.systemRules?.autoApplyToAi && bible.brandKit.visualTone
          ? `${parsed.data.prompt.trim()} (Brand Tone: ${bible.brandKit.brandName} — ${bible.brandKit.visualTone})`
          : parsed.data.prompt;
      const refAsset = parsed.data.referenceAssetId
        ? await getAssetForUser(parsed.data.referenceAssetId, req.user!.uid)
        : null;

      const { audioBuffer, mimeType, lyrics, model } =
        parsed.data.model === 'free-hydrogen-synth'
          ? await synthesizeFreeMusicWav(effectiveMusicPrompt)
          : await generateMusicScoreWav({
              prompt: effectiveMusicPrompt,
              model: parsed.data.model,
              referenceAsset: refAsset
                ? {
                    id: refAsset.id,
                    originalFilename: refAsset.originalFilename,
                    mimeType: refAsset.mimeType,
                    bucketId: refAsset.bucketId,
                    storagePath: refAsset.storagePath,
                    thumbnailPath: refAsset.thumbnailPath,
                  }
                : null,
            });

      const ext = mimeType.includes('mpeg') ? 'mp3' : 'wav';
      const assetId = crypto.randomUUID();
      const filename = `ai-score-${assetId.slice(0, 6)}.${ext}`;
      const relStoragePath = `${req.user!.uid}/${projectId || 'library'}/${assetId}/${filename}`;
      const destPath = resolveStoragePath('source-media', relStoragePath);
      fs.mkdirSync(path.dirname(destPath), { recursive: true });
      fs.writeFileSync(destPath, audioBuffer);

      const audioStats =
        !mimeType.includes('mpeg') && audioBuffer.length > 44 && audioBuffer.subarray(0, 4).toString('ascii') === 'RIFF'
          ? computeWaveformPeaksFromPcm16(audioBuffer.subarray(44), 72)
          : await extractAudioPeaksWithFfmpeg(destPath, 72).catch(() => ({
              peaks: [] as number[],
              meanVolumeDb: null as number | null,
              peakVolumeDb: null as number | null,
            }));

      const asset = await createMediaAsset({
        id: assetId,
        ownerUid: req.user!.uid,
        projectId,
        assetType: 'source_audio',
        bucketId: 'source-media',
        storagePath: relStoragePath,
        originalFilename: filename,
        mimeType,
        fileSizeBytes: audioBuffer.length,
        durationSeconds: 30,
        width: null,
        height: null,
        frameRate: null,
        processingStatus: 'ready',
        thumbnailPath: null,
        metadata: {
          generatedBy: model,
          lyrics,
          waveformPeaks: audioStats.peaks,
          meanVolumeDb: audioStats.meanVolumeDb,
          peakVolumeDb: audioStats.peakVolumeDb,
        },
      });

      await completeRenderJobSuccess(jobId, asset.id, { model, lyrics });
      await recordAiUsageEvent({
        ownerUid: req.user!.uid,
        provider: 'gemini',
        model,
        feature: 'ai_music_generation',
        metadata: { fileSizeBytes: audioBuffer.length },
      });
      await recordAuditLog({
        ownerUid: req.user!.uid,
        action: 'ai.generate_music',
        resourceType: 'media_asset',
        resourceId: asset.id,
        details: { model },
      });

      const refreshedJob = await getRenderJobForUser(createdJob.id, req.user!.uid);
      res.status(201).json({
        asset: mapAssetRow(asset, req.authToken),
        job: mapJobRow(refreshedJob || createdJob, { bucketId: asset.bucketId, storagePath: asset.storagePath }, req.authToken),
        lyrics,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Music score generation failed';
      await completeRenderJobFailure(jobId, 'AI_MUSIC_FAILED', msg).catch(() => {});
      const status = /403|permission|API_KEY_INVALID/i.test(msg) ? 403 : /configured|503|429|quota/i.test(msg) ? 503 : 500;
      res.status(status).json({ error: msg });
    }
  });

  app.post('/api/ai/generate-video', requireAuth, aiRateLimit, async (req: AuthRequest, res) => {
    const parsed = aiOmniVideoSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid video generation request' });
      return;
    }

    const refIds = parsed.data.preservation?.referenceAssetIds ?? [];
    if ((refIds.length > 0 || parsed.data.sourceVideoAssetId) && !parsed.data.preservation?.rightsConfirmed) {
      res.status(400).json({
        error: 'Confirm authorization & rights before generating video from reference images or source video.',
      });
      return;
    }

    const projectId = parsed.data.projectId?.trim() || null;
    if (projectId) {
      const proj = await getProjectForUser(projectId, req.user!.uid);
      if (!proj) {
        res.status(404).json({ error: 'Target project not found' });
        return;
      }
    }

    const ownerUid = req.user!.uid;
    const requestedModel = parsed.data.model;
    const jobId = crypto.randomUUID();
    const createdJob = await createRenderJob({
      id: jobId,
      ownerUid,
      projectId,
      inputAssetId: parsed.data.sourceVideoAssetId || null,
      jobType: 'ai_video_generation',
      status: 'queued',
      progress: 5,
      attempts: 0,
      provider: 'gemini',
      model: requestedModel,
      requestConfig: {
        model: requestedModel,
        mode: parsed.data.mode,
        aspectRatio: parsed.data.aspectRatio,
        durationSeconds: parsed.data.durationSeconds,
        resolution: parsed.data.resolution,
        referenceCount: refIds.length,
      },
    });

    await recordAuditLog({
      ownerUid,
      action: 'ai.generate_video',
      resourceType: 'render_job',
      resourceId: jobId,
      details: { model: requestedModel, mode: parsed.data.mode },
    });

    setImmediate(async () => {
      try {
        await markRenderJobRunning(
          jobId,
          requestedModel === 'free-hydrogen-motion' ? 'free-hydrogen-ffmpeg' : 'gemini-omni-adapter',
        );
        const storedBible = await getUserSettingJson<ProductionBible>('bible', ownerUid).catch(() => null);
        const bible = normalizeProductionBible(storedBible ?? DEFAULT_PRODUCTION_BIBLE);
        const continuity = applyContinuityToPrompt(parsed.data.prompt, bible);
        const effectiveRefIds =
          refIds.length > 0
            ? refIds
            : parsed.data.preservation?.rightsConfirmed
              ? continuity.referenceAssetIds
              : [];
        const refRows = await getAssetsByIdsForUser(effectiveRefIds, ownerUid);
        const sourceVideo = parsed.data.sourceVideoAssetId
          ? await getAssetForUser(parsed.data.sourceVideoAssetId, ownerUid)
          : null;

        const refInputs = refRows.map((a) => ({
          id: a.id,
          originalFilename: a.originalFilename,
          mimeType: a.mimeType,
          bucketId: a.bucketId,
          storagePath: a.storagePath,
          thumbnailPath: a.thumbnailPath,
        }));
        const sourceInput = sourceVideo
          ? {
              id: sourceVideo.id,
              originalFilename: sourceVideo.originalFilename,
              mimeType: sourceVideo.mimeType,
              bucketId: sourceVideo.bucketId,
              storagePath: sourceVideo.storagePath,
              thumbnailPath: sourceVideo.thumbnailPath,
            }
          : null;

        const { videoBuffer, mimeType, interactionId, model } =
          requestedModel === 'free-hydrogen-motion'
            ? await generateFreeHydrogenMotionVideo({
                mode: parsed.data.mode,
                prompt: continuity.prompt,
                aspectRatio: parsed.data.aspectRatio,
                durationSeconds: parsed.data.durationSeconds,
                resolution: parsed.data.resolution,
                preservation: parsed.data.preservation,
                referenceAssets: refInputs,
                sourceVideoAsset: sourceInput,
              })
            : await generateOmniVideoClip({
                mode: parsed.data.mode,
                prompt: continuity.prompt,
                aspectRatio: parsed.data.aspectRatio,
                durationSeconds: parsed.data.durationSeconds,
                resolution: parsed.data.resolution,
                preservation: parsed.data.preservation,
                referenceAssets: refInputs,
                sourceVideoAsset: sourceInput,
              });

        const assetId = crypto.randomUUID();
        const filename = `omni-${parsed.data.mode}-${assetId.slice(0, 6)}.mp4`;
        const relStoragePath = `${ownerUid}/${projectId || 'library'}/${assetId}/${filename}`;
        const destPath = resolveStoragePath('renders', relStoragePath);
        fs.mkdirSync(path.dirname(destPath), { recursive: true });
        fs.writeFileSync(destPath, videoBuffer);

        const thumbRel = `${ownerUid}/${projectId || 'library'}/${assetId}/thumb.jpg`;
        let thumbnailPath: string | null = null;
        try {
          await generateThumbnail(destPath, resolveStoragePath('proxy-media', thumbRel), 0.25);
          thumbnailPath = thumbRel;
        } catch {
          thumbnailPath = null;
        }
        const audioStats = await extractAudioPeaksWithFfmpeg(destPath, 72).catch(() => ({
          peaks: [] as number[],
          meanVolumeDb: null as number | null,
          peakVolumeDb: null as number | null,
        }));

        const createdAsset = await createMediaAsset({
          id: assetId,
          ownerUid,
          projectId,
          assetType: 'generated_video',
          bucketId: 'renders',
          storagePath: relStoragePath,
          originalFilename: filename,
          mimeType,
          fileSizeBytes: videoBuffer.length,
          durationSeconds: parsed.data.durationSeconds,
          width: parsed.data.resolution === '1080p' ? 1920 : parsed.data.resolution === '720p' ? 1280 : 640,
          height: parsed.data.resolution === '1080p' ? 1080 : parsed.data.resolution === '720p' ? 720 : 360,
          frameRate: 24,
          processingStatus: 'ready',
          thumbnailPath,
          metadata: {
            generatedBy: model,
            interactionId,
            mode: parsed.data.mode,
            waveformPeaks: audioStats.peaks,
            meanVolumeDb: audioStats.meanVolumeDb,
            peakVolumeDb: audioStats.peakVolumeDb,
          },
        });

        await completeRenderJobSuccess(jobId, createdAsset.id, {
          model,
          interactionId,
          fileSizeBytes: videoBuffer.length,
        });
        await recordAiUsageEvent({
          ownerUid,
          provider: 'gemini',
          model,
          feature: 'ai_omni_video',
          metadata: { mode: parsed.data.mode, durationSeconds: parsed.data.durationSeconds },
        });
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Omni video generation failed';
        await completeRenderJobFailure(jobId, 'AI_VIDEO_FAILED', msg).catch(() => {});
      }
    });

    res.status(202).json({ job: mapJobRow(createdJob, null, req.authToken) });
  });

  app.get('/api/usage', requireAuth, async (req: AuthRequest, res) => {
    try {
      const rows = await listUsageEventsForUser(req.user!.uid);
      res.json({
        events: rows.map((r) => ({
          id: r.id,
          provider: r.provider,
          model: r.model ?? null,
          feature: r.feature,
          status: r.status,
          createdAt: r.createdAt.toISOString(),
        })),
      });
    } catch (error) {
      console.error('List usage failed:', error);
      res.status(500).json({ error: 'Failed to load AI usage history' });
    }
  });

  app.get('/api/audit-logs', requireAuth, async (req: AuthRequest, res) => {
    try {
      const rows = await listAuditLogsForUser(req.user!.uid, Number(req.query.limit || 50));
      res.json({
        logs: rows.map((r) => ({
          id: r.id,
          action: r.action,
          resourceType: r.resourceType,
          resourceId: r.resourceId ?? null,
          status: r.status,
          details: r.details ?? {},
          createdAt: r.createdAt.toISOString(),
        })),
      });
    } catch (error) {
      console.error('List audit logs failed:', error);
      res.status(500).json({ error: 'Failed to load audit logs' });
    }
  });

  // Production Continuity Bible (Characters, Products, Locations, Brand Kit & System Rules)
  app.get('/api/bible', requireAuth, async (req: AuthRequest, res) => {
    try {
      const stored = await getUserSettingJson<ProductionBible>('bible', req.user!.uid);
      res.json({ bible: normalizeProductionBible(stored ?? DEFAULT_PRODUCTION_BIBLE) });
    } catch (error) {
      console.error('Load bible failed:', error);
      res.status(500).json({ error: 'Failed to load Continuity Bible' });
    }
  });

  app.put('/api/bible', requireAuth, async (req: AuthRequest, res) => {
    const parsed = productionBibleSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid Bible configuration' });
      return;
    }
    try {
      const nextBible = normalizeProductionBible({
        ...parsed.data,
        updatedAt: new Date().toISOString(),
      });
      await saveUserSettingJson('bible', req.user!.uid, nextBible as unknown as Record<string, unknown>);
      res.json({ bible: nextBible });
    } catch (error) {
      console.error('Save bible failed:', error);
      res.status(500).json({ error: 'Failed to save Continuity Bible' });
    }
  });

  // Reusable ComfyUI/Firefly-style Workflow Pipelines
  app.get('/api/workflows', requireAuth, async (req: AuthRequest, res) => {
    try {
      const stored = await getUserSettingJson<{ pipelines: WorkflowPipeline[] }>('workflows', req.user!.uid);
      const pipelines =
        stored && Array.isArray(stored.pipelines) && stored.pipelines.length > 0
          ? stored.pipelines
          : BUILTIN_WORKFLOW_TEMPLATES;
      res.json({ pipelines });
    } catch (error) {
      console.error('Load workflows failed:', error);
      res.status(500).json({ error: 'Failed to load workflows' });
    }
  });

  app.put('/api/workflows', requireAuth, async (req: AuthRequest, res) => {
    const parsed = workflowPipelinesSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid workflow configuration' });
      return;
    }
    for (const p of parsed.data.pipelines) {
      const check = resolveWorkflowExecutionOrder(p);
      if (!check.valid) {
        res.status(400).json({ error: `${p.name}: ${check.error}` });
        return;
      }
    }
    try {
      await saveUserSettingJson('workflows', req.user!.uid, { pipelines: parsed.data.pipelines });
      res.json({ pipelines: parsed.data.pipelines });
    } catch (error) {
      console.error('Save workflows failed:', error);
      res.status(500).json({ error: 'Failed to save workflows' });
    }
  });

  // Shareable Project Review Links & Timecoded Studio Notes
  app.get('/api/projects/:id/review-link', requireAuth, async (req: AuthRequest, res) => {
    try {
      const project = await getProjectForUser(req.params.id, req.user!.uid);
      if (!project) {
        res.status(404).json({ error: 'Project not found' });
        return;
      }
      const token = await getActiveReviewTokenForProject(project.id, req.user!.uid);
      if (!token) {
        res.json({ review: null });
        return;
      }
      const record = await getReviewRecordByToken(token);
      if (!record || record.revoked || record.ownerUid !== req.user!.uid) {
        res.json({ review: null });
        return;
      }
      res.json({
        review: {
          token: record.token,
          projectId: record.projectId,
          projectName: record.projectName,
          comments: record.comments,
          createdAt: record.createdAt,
        },
      });
    } catch (error) {
      console.error('Get review link failed:', error);
      res.status(500).json({ error: 'Failed to inspect review link' });
    }
  });

  app.post('/api/projects/:id/review-link', requireAuth, async (req: AuthRequest, res) => {
    try {
      const project = await getProjectForUser(req.params.id, req.user!.uid);
      if (!project) {
        res.status(404).json({ error: 'Project not found' });
        return;
      }

      const jobs = await listRenderJobsForUser(req.user!.uid, { limit: 40, offset: 0 });
      const latestSucceeded = jobs.find(
        (j) =>
          j.job.projectId === project.id &&
          j.job.status === 'succeeded' &&
          j.job.outputAssetId &&
          (j.job.jobType === 'ffmpeg_export' || j.job.jobType === 'ai_video_generation'),
      );

      const existingToken = await getActiveReviewTokenForProject(project.id, req.user!.uid);
      const existingRecord = existingToken ? await getReviewRecordByToken(existingToken) : null;
      const token =
        existingRecord && !existingRecord.revoked
          ? existingRecord.token
          : crypto.randomBytes(16).toString('hex');

      const record: StoredReviewRecord = {
        token,
        projectId: project.id,
        projectName: project.name,
        ownerUid: req.user!.uid,
        renderJobId: latestSucceeded?.job.id ?? existingRecord?.renderJobId ?? null,
        outputAssetId: latestSucceeded?.job.outputAssetId ?? existingRecord?.outputAssetId ?? null,
        comments: existingRecord?.comments ?? [],
        revoked: false,
        createdAt: existingRecord?.createdAt ?? new Date().toISOString(),
      };
      await saveReviewRecord(record);

      res.status(201).json({
        review: {
          token: record.token,
          projectId: record.projectId,
          projectName: record.projectName,
          comments: record.comments,
          createdAt: record.createdAt,
        },
      });
    } catch (error) {
      console.error('Create review link failed:', error);
      res.status(500).json({ error: 'Failed to generate review link' });
    }
  });

  app.delete('/api/projects/:id/review-link', requireAuth, async (req: AuthRequest, res) => {
    try {
      const project = await getProjectForUser(req.params.id, req.user!.uid);
      if (!project) {
        res.status(404).json({ error: 'Project not found' });
        return;
      }
      const existingToken = await getActiveReviewTokenForProject(project.id, req.user!.uid);
      if (existingToken) {
        const record = await getReviewRecordByToken(existingToken);
        if (record && record.ownerUid === req.user!.uid) {
          await saveReviewRecord({ ...record, revoked: true });
        }
      }
      res.json({ revoked: true });
    } catch (error) {
      console.error('Revoke review link failed:', error);
      res.status(500).json({ error: 'Failed to revoke review link' });
    }
  });

  app.get('/api/review/:token', async (req, res) => {
    try {
      const record = await getReviewRecordByToken(req.params.token);
      if (!record || record.revoked) {
        res.status(404).json({ error: 'Review session not found or revoked' });
        return;
      }
      res.json({
        review: {
          token: record.token,
          projectId: record.projectId,
          projectName: record.projectName,
          mediaUrl: record.outputAssetId ? `/api/review/${encodeURIComponent(record.token)}/media` : null,
          comments: record.comments,
          createdAt: record.createdAt,
        },
      });
    } catch (error) {
      console.error('Load public review failed:', error);
      res.status(500).json({ error: 'Failed to load review room' });
    }
  });

  app.get('/api/review/:token/media', async (req, res) => {
    try {
      const record = await getReviewRecordByToken(req.params.token);
      if (!record || record.revoked || !record.outputAssetId) {
        res.status(404).json({ error: 'Review video unavailable' });
        return;
      }
      const asset = await getAssetForUser(record.outputAssetId, record.ownerUid);
      if (!asset) {
        res.status(404).json({ error: 'Export file unavailable' });
        return;
      }
      const fullPath = resolveStoragePath(asset.bucketId, asset.storagePath);
      if (!fs.existsSync(fullPath)) {
        res.status(404).json({ error: 'Render file not found on disk' });
        return;
      }
      res.setHeader('Cache-Control', 'private, max-age=600');
      res.sendFile(fullPath);
    } catch {
      res.status(400).json({ error: 'Invalid review media request' });
    }
  });

  app.post('/api/review/:token/comments', aiRateLimit, async (req, res) => {
    const parsed = reviewCommentCreateSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid review comment' });
      return;
    }
    try {
      const record = await getReviewRecordByToken(req.params.token);
      if (!record || record.revoked) {
        res.status(404).json({ error: 'Review session not found or revoked' });
        return;
      }
      const nextComment = {
        id: crypto.randomUUID(),
        authorName: parsed.data.authorName,
        frame: parsed.data.frame,
        timecode: parsed.data.timecode,
        note: parsed.data.note,
        createdAt: new Date().toISOString(),
      };
      const updatedRecord: StoredReviewRecord = {
        ...record,
        comments: [...record.comments.slice(-199), nextComment],
      };
      await saveReviewRecord(updatedRecord);
      res.status(201).json({ comment: nextComment, comments: updatedRecord.comments });
    } catch (error) {
      console.error('Add review comment failed:', error);
      res.status(500).json({ error: 'Failed to save review comment' });
    }
  });


  // Two-video actor replacement: still identity frame from clip A + target performance clip B.
  app.get('/api/actor-replacement/capabilities', requireAuth, (_req: AuthRequest, res) => {
    res.json({
      configured: isDashScopeConfigured(),
      provider: 'Alibaba Cloud Model Studio',
      model: 'wan2.2-animate-mix',
      maximumTargetDurationSeconds: 30,
      minimumTargetDurationSeconds: 2,
      maximumTargetFileBytes: 200 * 1024 * 1024,
      modes: ['wan-std', 'wan-pro'],
      message: isDashScopeConfigured()
        ? 'Actor replacement provider is configured.'
        : 'Add DASHSCOPE_API_KEY to the server environment to enable real actor replacement.',
    });
  });

  app.post('/api/actor-replacement', requireAuth, aiRateLimit, async (req: AuthRequest, res) => {
    try {
      if (!isDashScopeConfigured()) {
        res.status(503).json({
          error: 'Actor replacement is not configured. Add DASHSCOPE_API_KEY to the server environment.',
          code: 'ACTOR_REPLACEMENT_NOT_CONFIGURED',
        });
        return;
      }

      const identityVideoAssetId = String(req.body?.identityVideoAssetId || '').trim();
      const identityImageAssetId = String(req.body?.identityImageAssetId || '').trim();
      const targetVideoAssetId = String(req.body?.targetVideoAssetId || '').trim();
      const projectId =
        typeof req.body?.projectId === 'string' && req.body.projectId.trim()
          ? req.body.projectId.trim()
          : null;
      const mode = req.body?.mode === 'wan-pro' ? 'wan-pro' : 'wan-std';
      const preserveOriginalAudio = req.body?.preserveOriginalAudio !== false;
      const rightsConfirmed = req.body?.rightsConfirmed === true;

      if (!identityVideoAssetId || !identityImageAssetId || !targetVideoAssetId) {
        res.status(400).json({ error: 'Upload the identity video, extract its reference frame, and upload the target video.' });
        return;
      }
      if (!rightsConfirmed) {
        res.status(400).json({
          error: 'Confirm that you have permission to use the people and footage, and consent to processing by Alibaba Cloud Model Studio.',
        });
        return;
      }

      if (projectId && !(await getProjectForUser(projectId, req.user!.uid))) {
        res.status(404).json({ error: 'Target project not found.' });
        return;
      }

      const [identityVideo, identityImage, targetVideo] = await Promise.all([
        getAssetForUser(identityVideoAssetId, req.user!.uid),
        getAssetForUser(identityImageAssetId, req.user!.uid),
        getAssetForUser(targetVideoAssetId, req.user!.uid),
      ]);
      if (!identityVideo || !identityVideo.mimeType.startsWith('video/')) {
        res.status(404).json({ error: 'Identity source video not found in your media library.' });
        return;
      }
      if (!identityImage || !identityImage.mimeType.startsWith('image/')) {
        res.status(404).json({ error: 'Extracted identity frame not found in your media library.' });
        return;
      }
      if (!targetVideo || !targetVideo.mimeType.startsWith('video/')) {
        res.status(404).json({ error: 'Target video not found in your media library.' });
        return;
      }

      const targetPath = resolveStoragePath(targetVideo.bucketId, targetVideo.storagePath);
      if (!fs.existsSync(targetPath)) {
        res.status(404).json({ error: 'Target video file is missing from storage.' });
        return;
      }
      const targetProbe = await probeMediaFile(targetPath);
      if (
        !targetProbe.hasVideo ||
        targetProbe.durationSeconds == null ||
        targetProbe.durationSeconds < 2 ||
        targetProbe.durationSeconds > 30
      ) {
        res.status(400).json({ error: 'The target clip must be a valid video between 2 and 30 seconds.' });
        return;
      }
      if (!targetProbe.width || !targetProbe.height || targetProbe.width < 200 || targetProbe.height < 200) {
        res.status(400).json({ error: 'The target clip must be at least 200 pixels wide and high.' });
        return;
      }
      const targetRatio = targetProbe.width / targetProbe.height;
      if (targetRatio < 1 / 3 || targetRatio > 3) {
        res.status(400).json({ error: 'The target clip aspect ratio must be between 1:3 and 3:1.' });
        return;
      }

      const jobId = crypto.randomUUID();
      const created = await createRenderJob({
        id: jobId,
        ownerUid: req.user!.uid,
        projectId,
        inputAssetId: targetVideo.id,
        jobType: 'actor_replacement',
        status: 'queued',
        progress: 0,
        provider: 'alibaba-model-studio',
        model: 'wan2.2-animate-mix',
        requestConfig: {
          identityVideoAssetId,
          identityImageAssetId,
          targetVideoAssetId,
          mode,
          preserveOriginalAudio,
          targetDurationSeconds: targetProbe.durationSeconds,
        },
      });

      setImmediate(() => {
        void runActorReplacementJob({
          jobId,
          ownerUid: req.user!.uid,
          projectId,
          identityVideoAssetId,
          identityImageAssetId,
          targetVideoAssetId,
          mode,
          preserveOriginalAudio,
        });
      });

      res.status(202).json({ job: mapJobRow(created, null, req.authToken) });
    } catch (error) {
      console.error('Create actor replacement job failed:', error);
      const message = error instanceof Error ? error.message : 'Could not create actor replacement job.';
      res.status(500).json({ error: message });
    }
  });

  // Never serve SPA HTML for unknown /api/* endpoints
  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'API route not found' });
  });

  // Frontend serving (Vite middleware in dev, static dist in production)
  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd) {
    // Serve a clean no-WebSocket @vite/client shim because HMR/WebSockets are disabled in Cloud Run preview
    app.get('/@vite/client', (_req, res) => {
      res.type('application/javascript').send(`
const sheetsMap = new Map();
let lastInsertedStyle;
export function updateStyle(id, content) {
  let style = sheetsMap.get(id);
  if (!style) {
    style = document.createElement('style');
    style.setAttribute('type', 'text/css');
    style.setAttribute('data-vite-dev-id', id);
    style.textContent = content;
    if (!lastInsertedStyle) {
      document.head.appendChild(style);
      setTimeout(() => { lastInsertedStyle = undefined; }, 0);
    } else {
      lastInsertedStyle.insertAdjacentElement('afterend', style);
    }
    lastInsertedStyle = style;
  } else if (style.textContent !== content) {
    style.textContent = content;
  }
  sheetsMap.set(id, style);
}
export function removeStyle(id) {
  const style = sheetsMap.get(id);
  if (style && style.parentNode) {
    style.parentNode.removeChild(style);
    sheetsMap.delete(id);
  }
}
export function createHotContext() {
  return {
    data: {},
    accept() {},
    acceptExports() {},
    dispose() {},
    prune() {},
    decline() {},
    invalidate() {},
    on() {},
    off() {},
    send() {},
  };
}
export function injectQuery(url) {
  return url;
}
export class ErrorOverlay {}
`);
    });

    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
        ws: false,
        watch: null,
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir, { maxAge: '1d' }));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const port = Number(process.env.PORT || 3000);
  const httpServer = app.listen(port, '0.0.0.0', () => {
    console.log(`AI Video Studio server listening on http://localhost:${port}`);
  });

  const shutdown = (signal: string) => {
    console.log(`Received ${signal}; closing HTTP server gracefully...`);
    httpServer.close(() => {
      process.exit(0);
    });
    setTimeout(() => process.exit(0), 8000).unref();
  };
  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
}

startServer().catch((err) => {
  console.error('Failed to start AI Video Studio server:', err);
  process.exit(1);
});
