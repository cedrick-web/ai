import { relations } from 'drizzle-orm';
import {
  bigint,
  index,
  integer,
  jsonb,
  pgTable,
  real,
  serial,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';

export const users = pgTable('users', {
  id: serial('id').primaryKey(),
  uid: text('uid').notNull().unique(),
  email: text('email').notNull(),
  displayName: text('display_name'),
  avatarPath: text('avatar_path'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

export const projects = pgTable(
  'projects',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    ownerUid: text('owner_uid')
      .notNull()
      .references(() => users.uid, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    description: text('description'),
    status: text('status').notNull().default('active'),
    width: integer('width').notNull().default(1280),
    height: integer('height').notNull().default(720),
    frameRate: real('frame_rate').notNull().default(30),
    aspectRatio: text('aspect_ratio').notNull().default('16:9'),
    timelineSchemaVersion: integer('timeline_schema_version').notNull().default(1),
    timelineJson: jsonb('timeline_json').$type<Record<string, unknown>>().notNull(),
    projectSettings: jsonb('project_settings').$type<Record<string, unknown>>().notNull().default({}),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index('projects_owner_updated_idx').on(table.ownerUid, table.updatedAt)],
);

export const mediaAssets = pgTable(
  'media_assets',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    ownerUid: text('owner_uid')
      .notNull()
      .references(() => users.uid, { onDelete: 'cascade' }),
    projectId: uuid('project_id').references(() => projects.id, { onDelete: 'cascade' }),
    assetType: text('asset_type').notNull(),
    bucketId: text('bucket_id').notNull(),
    storagePath: text('storage_path').notNull(),
    originalFilename: text('original_filename').notNull(),
    mimeType: text('mime_type').notNull(),
    fileSizeBytes: bigint('file_size_bytes', { mode: 'number' }).notNull().default(0),
    durationSeconds: real('duration_seconds'),
    width: integer('width'),
    height: integer('height'),
    frameRate: real('frame_rate'),
    processingStatus: text('processing_status').notNull().default('uploaded'),
    thumbnailPath: text('thumbnail_path'),
    proxyPath: text('proxy_path'),
    metadata: jsonb('metadata').$type<Record<string, unknown>>().notNull().default({}),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('media_assets_bucket_path_uniq').on(table.bucketId, table.storagePath),
    index('media_assets_owner_created_idx').on(table.ownerUid, table.createdAt),
  ],
);

export const renderJobs = pgTable(
  'render_jobs',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    ownerUid: text('owner_uid')
      .notNull()
      .references(() => users.uid, { onDelete: 'cascade' }),
    projectId: uuid('project_id').references(() => projects.id, { onDelete: 'set null' }),
    inputAssetId: uuid('input_asset_id').references(() => mediaAssets.id, { onDelete: 'set null' }),
    outputAssetId: uuid('output_asset_id').references(() => mediaAssets.id, { onDelete: 'set null' }),
    jobType: text('job_type').notNull(),
    status: text('status').notNull().default('queued'),
    progress: integer('progress').notNull().default(0),
    attempts: integer('attempts').notNull().default(0),
    provider: text('provider'),
    model: text('model'),
    providerJobId: text('provider_job_id'),
    requestConfig: jsonb('request_config').$type<Record<string, unknown>>().notNull().default({}),
    resultMetadata: jsonb('result_metadata').$type<Record<string, unknown>>().notNull().default({}),
    errorCode: text('error_code'),
    errorMessage: text('error_message'),
    estimatedCostUsd: real('estimated_cost_usd'),
    actualCostUsd: real('actual_cost_usd'),
    workerId: text('worker_id'),
    heartbeatAt: timestamp('heartbeat_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    startedAt: timestamp('started_at', { withTimezone: true }),
    completedAt: timestamp('completed_at', { withTimezone: true }),
  },
  (table) => [index('render_jobs_owner_created_idx').on(table.ownerUid, table.createdAt)],
);

export const projectVersions = pgTable(
  'project_versions',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    ownerUid: text('owner_uid')
      .notNull()
      .references(() => users.uid, { onDelete: 'cascade' }),
    projectId: uuid('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    versionNumber: integer('version_number').notNull(),
    label: text('label'),
    timelineSchemaVersion: integer('timeline_schema_version').notNull().default(1),
    timelineSnapshot: jsonb('timeline_snapshot').$type<Record<string, unknown>>().notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [uniqueIndex('project_versions_proj_ver_uniq').on(table.projectId, table.versionNumber)],
);

export const aiUsageEvents = pgTable('ai_usage_events', {
  id: uuid('id').defaultRandom().primaryKey(),
  ownerUid: text('owner_uid')
    .notNull()
    .references(() => users.uid, { onDelete: 'cascade' }),
  jobId: uuid('job_id').references(() => renderJobs.id, { onDelete: 'set null' }),
  provider: text('provider').notNull(),
  model: text('model'),
  feature: text('feature').notNull(),
  inputUnits: bigint('input_units', { mode: 'number' }),
  outputUnits: bigint('output_units', { mode: 'number' }),
  costUsd: real('cost_usd'),
  status: text('status').notNull().default('recorded'),
  metadata: jsonb('metadata').$type<Record<string, unknown>>().notNull().default({}),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export const appSettings = pgTable('app_settings', {
  key: text('key').primaryKey(),
  value: jsonb('value').$type<Record<string, unknown>>().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

export const auditLogs = pgTable(
  'audit_logs',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    ownerUid: text('owner_uid')
      .notNull()
      .references(() => users.uid, { onDelete: 'cascade' }),
    action: text('action').notNull(),
    resourceType: text('resource_type').notNull(),
    resourceId: text('resource_id'),
    status: text('status').notNull().default('success'),
    details: jsonb('details').$type<Record<string, unknown>>().notNull().default({}),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index('audit_logs_owner_created_idx').on(table.ownerUid, table.createdAt)],
);

export const usersRelations = relations(users, ({ many }) => ({
  projects: many(projects),
  mediaAssets: many(mediaAssets),
  renderJobs: many(renderJobs),
  aiUsageEvents: many(aiUsageEvents),
}));

export const projectsRelations = relations(projects, ({ one, many }) => ({
  owner: one(users, {
    fields: [projects.ownerUid],
    references: [users.uid],
  }),
  mediaAssets: many(mediaAssets),
  renderJobs: many(renderJobs),
  versions: many(projectVersions),
}));

export const mediaAssetsRelations = relations(mediaAssets, ({ one }) => ({
  owner: one(users, {
    fields: [mediaAssets.ownerUid],
    references: [users.uid],
  }),
  project: one(projects, {
    fields: [mediaAssets.projectId],
    references: [projects.id],
  }),
}));

export const renderJobsRelations = relations(renderJobs, ({ one }) => ({
  owner: one(users, {
    fields: [renderJobs.ownerUid],
    references: [users.uid],
  }),
  project: one(projects, {
    fields: [renderJobs.projectId],
    references: [projects.id],
  }),
}));
