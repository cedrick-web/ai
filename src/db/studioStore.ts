import { and, desc, eq, inArray, isNull, ne, or, sql } from 'drizzle-orm';
import { db } from './index.ts';
import {
  aiUsageEvents,
  appSettings,
  auditLogs,
  mediaAssets,
  projects,
  projectVersions,
  renderJobs,
  users,
} from './schema.ts';

function wrapDbError(context: string, error: unknown): Error {
  console.error(`${context}:`, error);
  return new Error('Database operation failed. Please try again later.', { cause: error });
}

export function isUuid(value: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
}

export async function getOrCreateUser(params: {
  uid: string;
  email: string;
  displayName?: string | null;
  avatarPath?: string | null;
}) {
  const { uid, email, displayName, avatarPath } = params;
  const fallbackName = displayName?.trim() || (email ? email.split('@')[0] : 'Creator');
  try {
    const result = await db
      .insert(users)
      .values({
        uid,
        email,
        displayName: fallbackName,
        avatarPath: avatarPath ?? null,
      })
      .onConflictDoUpdate({
        target: users.uid,
        set: {
          email,
          ...(avatarPath !== undefined ? { avatarPath } : {}),
          updatedAt: new Date(),
        },
      })
      .returning();
    return result[0];
  } catch (error) {
    throw wrapDbError('Database user upsert failed', error);
  }
}

export async function updateUserDisplayName(uid: string, displayName: string) {
  try {
    const result = await db
      .update(users)
      .set({ displayName, updatedAt: new Date() })
      .where(eq(users.uid, uid))
      .returning();
    return result[0] ?? null;
  } catch (error) {
    throw wrapDbError('Database update user profile failed', error);
  }
}

export async function listProjectsForUser(uid: string, statusFilter: string) {
  try {
    if (statusFilter === 'all') {
      return await db
        .select()
        .from(projects)
        .where(and(eq(projects.ownerUid, uid), ne(projects.status, 'deleted')))
        .orderBy(desc(projects.updatedAt));
    }
    return await db
      .select()
      .from(projects)
      .where(and(eq(projects.ownerUid, uid), eq(projects.status, statusFilter)))
      .orderBy(desc(projects.updatedAt));
  } catch (error) {
    throw wrapDbError('Database list projects failed', error);
  }
}

export async function getProjectForUser(projectId: string, uid: string) {
  if (!isUuid(projectId)) return null;
  try {
    const rows = await db
      .select()
      .from(projects)
      .where(and(eq(projects.id, projectId), eq(projects.ownerUid, uid), ne(projects.status, 'deleted')))
      .limit(1);
    return rows[0] ?? null;
  } catch (error) {
    throw wrapDbError('Database get project failed', error);
  }
}

export async function createProjectForUser(params: {
  ownerUid: string;
  name: string;
  description: string | null;
  width: number;
  height: number;
  frameRate: number;
  aspectRatio: string;
  timelineSchemaVersion?: number;
  timelineJson: Record<string, unknown>;
}) {
  try {
    const rows = await db
      .insert(projects)
      .values({
        ownerUid: params.ownerUid,
        name: params.name,
        description: params.description,
        status: 'active',
        width: params.width,
        height: params.height,
        frameRate: params.frameRate,
        aspectRatio: params.aspectRatio,
        timelineSchemaVersion: params.timelineSchemaVersion ?? 1,
        timelineJson: params.timelineJson,
      })
      .returning();
    return rows[0];
  } catch (error) {
    throw wrapDbError('Database create project failed', error);
  }
}

export async function updateProjectForUser(
  projectId: string,
  uid: string,
  patch: {
    name?: string;
    description?: string | null;
    status?: string;
    timelineJson?: Record<string, unknown>;
  },
) {
  if (!isUuid(projectId)) return null;
  try {
    const rows = await db
      .update(projects)
      .set({
        ...(patch.name !== undefined ? { name: patch.name } : {}),
        ...(patch.description !== undefined ? { description: patch.description } : {}),
        ...(patch.status !== undefined ? { status: patch.status } : {}),
        ...(patch.timelineJson !== undefined ? { timelineJson: patch.timelineJson } : {}),
        updatedAt: new Date(),
      })
      .where(and(eq(projects.id, projectId), eq(projects.ownerUid, uid), ne(projects.status, 'deleted')))
      .returning();
    return rows[0] ?? null;
  } catch (error) {
    throw wrapDbError('Database update project failed', error);
  }
}

export async function deleteProjectForUser(projectId: string, uid: string): Promise<boolean> {
  if (!isUuid(projectId)) return false;
  try {
    const deleted = await db
      .delete(projects)
      .where(and(eq(projects.id, projectId), eq(projects.ownerUid, uid)))
      .returning({ id: projects.id });
    return deleted.length > 0;
  } catch (error) {
    throw wrapDbError('Database delete project failed', error);
  }
}

export async function listProjectVersionsForUser(projectId: string, uid: string) {
  if (!isUuid(projectId)) return [];
  try {
    return await db
      .select()
      .from(projectVersions)
      .where(and(eq(projectVersions.projectId, projectId), eq(projectVersions.ownerUid, uid)))
      .orderBy(desc(projectVersions.versionNumber))
      .limit(30);
  } catch (error) {
    throw wrapDbError('Database list project versions failed', error);
  }
}

export async function getProjectVersionForUser(versionId: string, projectId: string, uid: string) {
  if (!isUuid(versionId) || !isUuid(projectId)) return null;
  try {
    const rows = await db
      .select()
      .from(projectVersions)
      .where(
        and(
          eq(projectVersions.id, versionId),
          eq(projectVersions.projectId, projectId),
          eq(projectVersions.ownerUid, uid),
        ),
      )
      .limit(1);
    return rows[0] ?? null;
  } catch (error) {
    throw wrapDbError('Database get project version failed', error);
  }
}

export async function createProjectVersionForUser(params: {
  ownerUid: string;
  projectId: string;
  label: string;
  timelineSchemaVersion: number;
  timelineSnapshot: Record<string, unknown>;
}) {
  try {
    return await db.transaction(async (tx) => {
      const latest = await tx
        .select({ maxVer: sql<number>`coalesce(max(${projectVersions.versionNumber}), 0)` })
        .from(projectVersions)
        .where(eq(projectVersions.projectId, params.projectId));
      const nextVersion = Number(latest[0]?.maxVer ?? 0) + 1;

      const inserted = await tx
        .insert(projectVersions)
        .values({
          ownerUid: params.ownerUid,
          projectId: params.projectId,
          versionNumber: nextVersion,
          label: params.label.trim().slice(0, 100) || `Checkpoint v${nextVersion}`,
          timelineSchemaVersion: params.timelineSchemaVersion,
          timelineSnapshot: params.timelineSnapshot,
        })
        .returning();
      return inserted[0];
    });
  } catch (error) {
    throw wrapDbError('Database create project version failed', error);
  }
}

export async function listAssetsForUser(
  uid: string,
  projectId?: string | null,
  options?: { limit?: number; offset?: number },
) {
  try {
    const limit = Math.min(200, Math.max(1, options?.limit ?? 100));
    const offset = Math.max(0, options?.offset ?? 0);
    if (projectId && isUuid(projectId)) {
      return await db
        .select()
        .from(mediaAssets)
        .where(
          and(
            eq(mediaAssets.ownerUid, uid),
            or(eq(mediaAssets.projectId, projectId), isNull(mediaAssets.projectId)),
          ),
        )
        .orderBy(desc(mediaAssets.createdAt))
        .limit(limit)
        .offset(offset);
    }
    return await db
      .select()
      .from(mediaAssets)
      .where(eq(mediaAssets.ownerUid, uid))
      .orderBy(desc(mediaAssets.createdAt))
      .limit(limit)
      .offset(offset);
  } catch (error) {
    throw wrapDbError('Database list media assets failed', error);
  }
}

export async function getAssetsByIdsForUser(assetIds: string[], uid: string) {
  const validIds = assetIds.filter((id) => isUuid(id));
  if (validIds.length === 0) return [];
  try {
    return await db
      .select()
      .from(mediaAssets)
      .where(and(eq(mediaAssets.ownerUid, uid), inArray(mediaAssets.id, validIds)));
  } catch (error) {
    throw wrapDbError('Database fetch reference assets failed', error);
  }
}

export async function getAssetForUser(assetId: string, uid: string) {
  if (!isUuid(assetId)) return null;
  try {
    const rows = await db
      .select()
      .from(mediaAssets)
      .where(and(eq(mediaAssets.id, assetId), eq(mediaAssets.ownerUid, uid)))
      .limit(1);
    return rows[0] ?? null;
  } catch (error) {
    throw wrapDbError('Database get media asset failed', error);
  }
}

export async function createMediaAsset(params: {
  id?: string;
  ownerUid: string;
  projectId: string | null;
  assetType: string;
  bucketId: string;
  storagePath: string;
  originalFilename: string;
  mimeType: string;
  fileSizeBytes: number;
  durationSeconds: number | null;
  width: number | null;
  height: number | null;
  frameRate: number | null;
  processingStatus: string;
  thumbnailPath: string | null;
  proxyPath?: string | null;
  metadata: Record<string, unknown>;
}) {
  try {
    const rows = await db
      .insert(mediaAssets)
      .values({
        ...(params.id ? { id: params.id } : {}),
        ownerUid: params.ownerUid,
        projectId: params.projectId,
        assetType: params.assetType,
        bucketId: params.bucketId,
        storagePath: params.storagePath,
        originalFilename: params.originalFilename,
        mimeType: params.mimeType,
        fileSizeBytes: params.fileSizeBytes,
        durationSeconds: params.durationSeconds,
        width: params.width,
        height: params.height,
        frameRate: params.frameRate,
        processingStatus: params.processingStatus,
        thumbnailPath: params.thumbnailPath,
        proxyPath: params.proxyPath ?? null,
        metadata: params.metadata,
      })
      .returning();
    return rows[0];
  } catch (error) {
    throw wrapDbError('Database insert media asset failed', error);
  }
}

export async function updateMediaAssetProxy(assetId: string, proxyPath: string) {
  try {
    await db
      .update(mediaAssets)
      .set({ proxyPath, updatedAt: new Date() })
      .where(eq(mediaAssets.id, assetId));
  } catch (error) {
    throw wrapDbError('Database update media asset proxy failed', error);
  }
}

export async function updateMediaAssetMetadata(
  assetId: string,
  metadata: Record<string, unknown>,
  probePatch?: {
    durationSeconds?: number | null;
    width?: number | null;
    height?: number | null;
    frameRate?: number | null;
  },
) {
  try {
    const rows = await db
      .update(mediaAssets)
      .set({
        metadata,
        ...(probePatch?.durationSeconds !== undefined ? { durationSeconds: probePatch.durationSeconds } : {}),
        ...(probePatch?.width !== undefined ? { width: probePatch.width } : {}),
        ...(probePatch?.height !== undefined ? { height: probePatch.height } : {}),
        ...(probePatch?.frameRate !== undefined ? { frameRate: probePatch.frameRate } : {}),
        updatedAt: new Date(),
      })
      .where(eq(mediaAssets.id, assetId))
      .returning();
    return rows[0] ?? null;
  } catch (error) {
    throw wrapDbError('Database update media asset metadata failed', error);
  }
}

export async function deleteMediaAssetForUser(assetId: string, uid: string) {
  if (!isUuid(assetId)) return null;
  try {
    const deleted = await db
      .delete(mediaAssets)
      .where(and(eq(mediaAssets.id, assetId), eq(mediaAssets.ownerUid, uid)))
      .returning();
    return deleted[0] ?? null;
  } catch (error) {
    throw wrapDbError('Database delete media asset failed', error);
  }
}

export async function listRenderJobsForUser(
  uid: string,
  options?: { limit?: number; offset?: number },
) {
  try {
    const limit = Math.min(200, Math.max(1, options?.limit ?? 100));
    const offset = Math.max(0, options?.offset ?? 0);
    const jobs = await db
      .select()
      .from(renderJobs)
      .where(eq(renderJobs.ownerUid, uid))
      .orderBy(desc(renderJobs.createdAt))
      .limit(limit)
      .offset(offset);

    const outputAssetIds = jobs
      .map((j) => j.outputAssetId)
      .filter((id): id is string => Boolean(id));

    const outputMap = new Map<string, { bucketId: string; storagePath: string }>();
    if (outputAssetIds.length > 0) {
      const assets = await db
        .select({
          id: mediaAssets.id,
          bucketId: mediaAssets.bucketId,
          storagePath: mediaAssets.storagePath,
        })
        .from(mediaAssets)
        .where(and(eq(mediaAssets.ownerUid, uid), inArray(mediaAssets.id, outputAssetIds)));
      for (const a of assets) {
        outputMap.set(a.id, { bucketId: a.bucketId, storagePath: a.storagePath });
      }
    }

    return jobs.map((job) => ({
      job,
      outputAsset: job.outputAssetId ? outputMap.get(job.outputAssetId) ?? null : null,
    }));
  } catch (error) {
    throw wrapDbError('Database list render jobs failed', error);
  }
}

export async function getRenderJobForUser(jobId: string, uid: string) {
  if (!isUuid(jobId)) return null;
  try {
    const rows = await db
      .select()
      .from(renderJobs)
      .where(and(eq(renderJobs.id, jobId), eq(renderJobs.ownerUid, uid)))
      .limit(1);
    return rows[0] ?? null;
  } catch (error) {
    throw wrapDbError('Database get render job failed', error);
  }
}

export async function createRenderJob(params: {
  id?: string;
  ownerUid: string;
  projectId: string | null;
  inputAssetId?: string | null;
  jobType: string;
  status?: string;
  progress?: number;
  attempts?: number;
  provider?: string | null;
  model?: string | null;
  providerJobId?: string | null;
  requestConfig?: Record<string, unknown>;
  resultMetadata?: Record<string, unknown>;
  errorCode?: string | null;
  errorMessage?: string | null;
  workerId?: string | null;
  startedAt?: Date | null;
  completedAt?: Date | null;
}) {
  try {
    const rows = await db
      .insert(renderJobs)
      .values({
        ...(params.id ? { id: params.id } : {}),
        ownerUid: params.ownerUid,
        projectId: params.projectId,
        inputAssetId: params.inputAssetId ?? null,
        jobType: params.jobType,
        status: params.status ?? 'queued',
        progress: params.progress ?? 0,
        attempts: params.attempts ?? 0,
        provider: params.provider ?? null,
        model: params.model ?? null,
        providerJobId: params.providerJobId ?? null,
        requestConfig: params.requestConfig ?? {},
        resultMetadata: params.resultMetadata ?? {},
        errorCode: params.errorCode ?? null,
        errorMessage: params.errorMessage ?? null,
        workerId: params.workerId ?? null,
        startedAt: params.startedAt ?? null,
        completedAt: params.completedAt ?? null,
      })
      .returning();
    return rows[0];
  } catch (error) {
    throw wrapDbError('Database create render job failed', error);
  }
}

export async function markRenderJobRunning(jobId: string, workerId: string) {
  try {
    const now = new Date();
    await db
      .update(renderJobs)
      .set({
        status: 'running',
        progress: 5,
        attempts: sql`${renderJobs.attempts} + 1`,
        workerId,
        startedAt: now,
        heartbeatAt: now,
      })
      .where(eq(renderJobs.id, jobId));
  } catch (error) {
    throw wrapDbError('Database update render job running failed', error);
  }
}

export async function updateRenderJobProgress(jobId: string, progress: number) {
  try {
    await db
      .update(renderJobs)
      .set({ progress, heartbeatAt: new Date() })
      .where(eq(renderJobs.id, jobId));
  } catch (error) {
    throw wrapDbError('Database update render job progress failed', error);
  }
}

export async function completeRenderJobSuccess(
  jobId: string,
  outputAssetId: string | null,
  resultMetadata: Record<string, unknown>,
) {
  try {
    await db
      .update(renderJobs)
      .set({
        status: 'succeeded',
        progress: 100,
        outputAssetId,
        resultMetadata,
        completedAt: new Date(),
      })
      .where(eq(renderJobs.id, jobId));
  } catch (error) {
    throw wrapDbError('Database complete render job failed', error);
  }
}

export async function completeRenderJobFailure(
  jobId: string,
  errorCode: string,
  errorMessage: string,
) {
  try {
    await db
      .update(renderJobs)
      .set({
        status: 'failed',
        errorCode,
        errorMessage: errorMessage.slice(0, 900),
        completedAt: new Date(),
      })
      .where(eq(renderJobs.id, jobId));
  } catch (error) {
    throw wrapDbError('Database fail render job failed', error);
  }
}

export async function resetRenderJobQueued(jobId: string) {
  try {
    const rows = await db
      .update(renderJobs)
      .set({
        status: 'queued',
        progress: 0,
        errorCode: null,
        errorMessage: null,
      })
      .where(eq(renderJobs.id, jobId))
      .returning();
    return rows[0] ?? null;
  } catch (error) {
    throw wrapDbError('Database reset render job failed', error);
  }
}

export async function cancelRenderJobForUser(jobId: string, uid: string) {
  if (!isUuid(jobId)) return null;
  try {
    await db
      .update(renderJobs)
      .set({ status: 'cancelled', completedAt: new Date() })
      .where(
        and(
          eq(renderJobs.id, jobId),
          eq(renderJobs.ownerUid, uid),
          inArray(renderJobs.status, ['queued', 'running']),
        ),
      );
    return await getRenderJobForUser(jobId, uid);
  } catch (error) {
    throw wrapDbError('Database cancel render job failed', error);
  }
}

export async function recordAiUsageEvent(params: {
  ownerUid: string;
  provider: string;
  model: string | null;
  feature: string;
  metadata: Record<string, unknown>;
}) {
  try {
    await db.insert(aiUsageEvents).values({
      ownerUid: params.ownerUid,
      provider: params.provider,
      model: params.model,
      feature: params.feature,
      status: 'recorded',
      metadata: params.metadata,
    });
  } catch (error) {
    throw wrapDbError('Database insert usage event failed', error);
  }
}

export async function listUsageEventsForUser(uid: string) {
  try {
    return await db
      .select({
        id: aiUsageEvents.id,
        provider: aiUsageEvents.provider,
        model: aiUsageEvents.model,
        feature: aiUsageEvents.feature,
        status: aiUsageEvents.status,
        createdAt: aiUsageEvents.createdAt,
      })
      .from(aiUsageEvents)
      .where(eq(aiUsageEvents.ownerUid, uid))
      .orderBy(desc(aiUsageEvents.createdAt))
      .limit(50);
  } catch (error) {
    throw wrapDbError('Database list usage events failed', error);
  }
}

export async function getAppSetting(key: string): Promise<Record<string, unknown> | null> {
  try {
    const rows = await db.select().from(appSettings).where(eq(appSettings.key, key)).limit(1);
    return rows[0]?.value ?? null;
  } catch (error) {
    console.warn('Database getAppSetting failed (falling back to env defaults):', error);
    return null;
  }
}

export async function setAppSetting(key: string, value: Record<string, unknown>): Promise<void> {
  try {
    await db
      .insert(appSettings)
      .values({ key, value, updatedAt: new Date() })
      .onConflictDoUpdate({
        target: appSettings.key,
        set: { value, updatedAt: new Date() },
      });
  } catch (error) {
    throw wrapDbError('Database save app setting failed', error);
  }
}

export async function recoverStaleRunningJobs(): Promise<number> {
  try {
    const updated = await db
      .update(renderJobs)
      .set({
        status: 'failed',
        errorCode: 'WORKER_INTERRUPTED',
        errorMessage: 'Server restarted while render job was running. Use Retry or resubmit.',
        completedAt: new Date(),
      })
      .where(inArray(renderJobs.status, ['running', 'queued']))
      .returning({ id: renderJobs.id });
    return updated.length;
  } catch (error) {
    console.warn('Recover stale jobs skipped:', error);
    return 0;
  }
}

export async function hasActiveExportJobForProject(projectId: string, uid: string): Promise<boolean> {
  if (!isUuid(projectId)) return false;
  try {
    const rows = await db
      .select({ id: renderJobs.id })
      .from(renderJobs)
      .where(
        and(
          eq(renderJobs.ownerUid, uid),
          eq(renderJobs.projectId, projectId),
          eq(renderJobs.jobType, 'ffmpeg_export'),
          inArray(renderJobs.status, ['queued', 'running']),
        ),
      )
      .limit(1);
    return rows.length > 0;
  } catch {
    return false;
  }
}

export async function recordAuditLog(params: {
  ownerUid: string;
  action: string;
  resourceType: string;
  resourceId?: string | null;
  status?: 'success' | 'denied' | 'failed';
  details?: Record<string, unknown>;
}): Promise<void> {
  try {
    await db.insert(auditLogs).values({
      ownerUid: params.ownerUid,
      action: params.action,
      resourceType: params.resourceType,
      resourceId: params.resourceId ?? null,
      status: params.status ?? 'success',
      details: params.details ?? {},
    });
  } catch (error) {
    console.warn('Audit log write failed:', error);
  }
}

export async function listAuditLogsForUser(uid: string, limit = 50) {
  try {
    return await db
      .select()
      .from(auditLogs)
      .where(eq(auditLogs.ownerUid, uid))
      .orderBy(desc(auditLogs.createdAt))
      .limit(Math.min(200, Math.max(1, limit)));
  } catch (error) {
    throw wrapDbError('Database list audit logs failed', error);
  }
}

export async function checkDatabaseHealth(): Promise<{ ok: boolean; latencyMs: number }> {
  const startedAt = Date.now();
  try {
    await db.execute(sql`SELECT 1`);
    return { ok: true, latencyMs: Date.now() - startedAt };
  } catch (error) {
    console.warn('Database health check failed:', error);
    return { ok: false, latencyMs: Date.now() - startedAt };
  }
}

export async function getUserSettingJson<T>(prefix: string, uid: string): Promise<T | null> {
  const val = await getAppSetting(`${prefix}:${uid}`);
  return val ? (val as unknown as T) : null;
}

export async function saveUserSettingJson<T extends Record<string, unknown>>(
  prefix: string,
  uid: string,
  value: T,
): Promise<void> {
  await setAppSetting(`${prefix}:${uid}`, value);
}

export interface StoredReviewRecord {
  token: string;
  projectId: string;
  projectName: string;
  ownerUid: string;
  renderJobId: string | null;
  outputAssetId: string | null;
  comments: Array<{
    id: string;
    authorName: string;
    frame: number;
    timecode: string;
    note: string;
    createdAt: string;
  }>;
  revoked: boolean;
  createdAt: string;
}

export async function saveReviewRecord(record: StoredReviewRecord): Promise<void> {
  await setAppSetting(`review:${record.token}`, record as unknown as Record<string, unknown>);
  await setAppSetting(`review_proj:${record.projectId}`, {
    token: record.token,
    ownerUid: record.ownerUid,
    revoked: record.revoked,
  });
}

export async function getReviewRecordByToken(token: string): Promise<StoredReviewRecord | null> {
  if (!/^[a-zA-Z0-9_-]{8,80}$/.test(token)) return null;
  const val = await getAppSetting(`review:${token}`);
  if (!val) return null;
  return val as unknown as StoredReviewRecord;
}

export async function getActiveReviewTokenForProject(projectId: string, ownerUid: string): Promise<string | null> {
  const ref = await getAppSetting(`review_proj:${projectId}`);
  if (!ref || ref.ownerUid !== ownerUid || ref.revoked === true) return null;
  return typeof ref.token === 'string' ? ref.token : null;
}

