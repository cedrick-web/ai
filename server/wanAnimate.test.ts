import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildWanInferenceArgs,
  buildWanPreprocessArgs,
  calculateCenterCrop,
  chooseWanFrameSize,
  resolveWanClipWindow,
  releaseWanActorMotionTransferReservation,
  reserveWanActorMotionTransfer,
} from './wanAnimate.ts';

test('local Wan GPU reservation allows only one actor-transfer job at a time', () => {
  releaseWanActorMotionTransferReservation();
  try {
    assert.equal(reserveWanActorMotionTransfer(), true);
    assert.equal(reserveWanActorMotionTransfer(), false);
  } finally {
    releaseWanActorMotionTransferReservation();
  }
  assert.equal(reserveWanActorMotionTransfer(), true);
  releaseWanActorMotionTransferReservation();
});

test('Wan frame size follows the target scene orientation', () => {
  assert.deepEqual(chooseWanFrameSize(1920, 1080), {
    width: 1280,
    height: 720,
    size: '1280*720',
  });
  assert.deepEqual(chooseWanFrameSize(1080, 1920), {
    width: 720,
    height: 1280,
    size: '720*1280',
  });
  assert.equal(chooseWanFrameSize(1920, 1080, 90).size, '720*1280');
});

test('final output crops model padding to preserve the target video aspect ratio', () => {
  assert.deepEqual(calculateCenterCrop(1280, 720, 4, 3), {
    width: 960,
    height: 720,
    x: 160,
    y: 0,
  });
  assert.deepEqual(calculateCenterCrop(1280, 720, 1080, 1080), {
    width: 720,
    height: 720,
    x: 280,
    y: 0,
  });
  assert.deepEqual(calculateCenterCrop(1280, 720, 2100, 900), {
    width: 1280,
    height: 548,
    x: 0,
    y: 86,
  });
});

test('clip window uses the shorter available source and a reference frame inside Video A', () => {
  const window = resolveWanClipWindow({
    identityDuration: 12,
    targetDuration: 9,
    identityStartSeconds: 2,
    targetStartSeconds: 1,
    requestedDurationSeconds: 10,
    referenceTimeSeconds: 3.5,
    maxDurationSeconds: 8,
  });
  assert.deepEqual(window, {
    durationSeconds: 8,
    identityReferenceOffsetSeconds: 1.5,
  });
});

test('clip window rejects a still outside the selected identity-video segment', () => {
  assert.throws(
    () =>
      resolveWanClipWindow({
        identityDuration: 12,
        targetDuration: 12,
        identityStartSeconds: 2,
        targetStartSeconds: 0,
        requestedDurationSeconds: 5,
        referenceTimeSeconds: 8,
      }),
    /reference frame inside Video A/,
  );
});

test('preprocessor args enable actor segmentation only for the target-scene pass', () => {
  const shared = {
    scriptPath: 'Wan2.2/wan/modules/animate/preprocess/preprocess_data.py',
    checkpointPath: 'Wan2.2-Animate-14B/process_checkpoint',
    videoPath: 'target-scene.mp4',
    referenceImagePath: 'identity.jpg',
    outputDirectory: 'target-processed',
    width: 1280,
    height: 720,
    fps: 30,
  };
  const driverArgs = buildWanPreprocessArgs({ ...shared, replacement: false, usePoseRetargeting: true });
  const noRetargetArgs = buildWanPreprocessArgs({ ...shared, replacement: false, usePoseRetargeting: false });
  const targetArgs = buildWanPreprocessArgs({ ...shared, replacement: true });
  assert.equal(driverArgs.includes('--replace_flag'), false);
  assert.equal(driverArgs.includes('--retarget_flag'), true);
  assert.equal(noRetargetArgs.includes('--retarget_flag'), false);
  assert.equal(driverArgs.includes('--iterations'), false);
  assert.equal(targetArgs.includes('--replace_flag'), true);
  assert.equal(targetArgs.includes('--retarget_flag'), false);
  assert.ok(targetArgs.includes('--resolution_area'));
  assert.ok(targetArgs.includes('1280'));
  assert.ok(targetArgs.includes('720'));
  assert.ok(targetArgs.includes('3'));
  assert.ok(targetArgs.includes('7'));
});

test('Wan inference uses the local open-source replacement pipeline with optional relighting', () => {
  const args = buildWanInferenceArgs({
    generateScript: 'Wan2.2/generate.py',
    checkpointDirectory: 'Wan2.2-Animate-14B',
    sourceDirectory: 'combined-inputs',
    outputPath: 'result.mp4',
    prompt: 'Preserve the scene and match the existing light.',
    size: '1280*720',
    useRelighting: true,
  });
  assert.ok(args.includes('--task'));
  assert.ok(args.includes('animate-14B'));
  assert.ok(args.includes('--replace_flag'));
  assert.ok(args.includes('--use_relighting_lora'));
  assert.ok(args.includes('--save_file'));
  assert.ok(args.includes('result.mp4'));
  assert.ok(args.includes('Preserve the scene and match the existing light.'));
  assert.equal(args.some((value) => /dashscope|openrouter|gemini|api[_-]?key/i.test(value)), false);
});
