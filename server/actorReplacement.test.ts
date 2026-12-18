import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildWanActorReplacementPayload,
  validateWanTargetMedia,
} from './actorReplacement.ts';

test('builds the Wan actor replacement request with the selected quality mode', () => {
  const payload = buildWanActorReplacementPayload(
    'oss://studio/identity.jpg',
    'oss://studio/target.mp4',
    'wan-pro',
  );
  assert.equal(payload.model, 'wan2.2-animate-mix');
  assert.equal(payload.input.image_url, 'oss://studio/identity.jpg');
  assert.equal(payload.input.video_url, 'oss://studio/target.mp4');
  assert.equal(payload.input.watermark, false);
  assert.deepEqual(payload.parameters, { mode: 'wan-pro' });
});

test('rejects public URLs rather than temporary provider OSS assets', () => {
  assert.throws(
    () => buildWanActorReplacementPayload(
      'https://example.com/identity.jpg',
      'oss://studio/target.mp4',
      'wan-std',
    ),
    /temporary OSS storage/,
  );
});

test('accepts a valid target clip within provider limits', () => {
  assert.doesNotThrow(() =>
    validateWanTargetMedia(
      { durationSeconds: 12, width: 1920, height: 1080, hasVideo: true },
      25 * 1024 * 1024,
    ),
  );
});

test('rejects target clips shorter than two seconds or longer than thirty seconds', () => {
  assert.throws(
    () => validateWanTargetMedia(
      { durationSeconds: 1.5, width: 1280, height: 720, hasVideo: true },
      1_000_000,
    ),
    /between 2 and 30 seconds/,
  );
  assert.throws(
    () => validateWanTargetMedia(
      { durationSeconds: 31, width: 1280, height: 720, hasVideo: true },
      1_000_000,
    ),
    /between 2 and 30 seconds/,
  );
});

test('rejects videos outside accepted aspect ratio and file size', () => {
  assert.throws(
    () => validateWanTargetMedia(
      { durationSeconds: 8, width: 2000, height: 500, hasVideo: true },
      1_000_000,
    ),
    /aspect ratio/,
  );
  assert.throws(
    () => validateWanTargetMedia(
      { durationSeconds: 8, width: 1280, height: 720, hasVideo: true },
      201 * 1024 * 1024,
    ),
    /200 MB/,
  );
});

test('rejects files without a video stream', () => {
  assert.throws(
    () => validateWanTargetMedia(
      { durationSeconds: 8, width: 1280, height: 720, hasVideo: false },
      1_000_000,
    ),
    /video stream/,
  );
});
