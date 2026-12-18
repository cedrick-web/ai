import fs from 'node:fs';
import path from 'node:path';

export const STORAGE_ROOT = process.env.STORAGE_ROOT
  ? path.resolve(process.env.STORAGE_ROOT)
  : path.resolve(process.cwd(), 'storage');

export function ensureDirectories(): void {
  for (const bucket of ['source-media', 'project-files', 'proxy-media', 'renders', 'tmp']) {
    fs.mkdirSync(path.join(STORAGE_ROOT, bucket), { recursive: true });
  }
}

export function resolveStoragePath(bucketId: string, storagePath: string): string {
  const allowedBuckets = new Set(['source-media', 'project-files', 'proxy-media', 'renders']);
  if (!allowedBuckets.has(bucketId)) {
    throw new Error('Invalid storage bucket');
  }
  const bucketRoot = path.resolve(STORAGE_ROOT, bucketId);
  const resolved = path.resolve(bucketRoot, storagePath);
  if (!resolved.startsWith(bucketRoot + path.sep)) {
    throw new Error('Invalid storage path traversal');
  }
  return resolved;
}
