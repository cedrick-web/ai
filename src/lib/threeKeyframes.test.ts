import assert from 'node:assert/strict';
import test from 'node:test';
import {
  evaluateCameraRigPose,
  evaluateThreeKeyframes,
  removeThreeKeyframe,
  upsertThreeKeyframe,
} from './threeKeyframes.ts';

test('upsertThreeKeyframe replaces duplicate frame and keeps ascending order', () => {
  const kf1 = upsertThreeKeyframe([], {
    frame: 60,
    position: { x: 2, y: 1, z: 0 },
    rotation: { x: 0, y: 1.5, z: 0 },
    scale: 1.4,
  });
  const kf2 = upsertThreeKeyframe(kf1, {
    frame: 0,
    position: { x: 0, y: 0, z: 0 },
    rotation: { x: 0, y: 0, z: 0 },
    scale: 1,
  });
  const kf3 = upsertThreeKeyframe(kf2, {
    frame: 60,
    position: { x: 4, y: 2, z: -1 },
    rotation: { x: 0, y: 3, z: 0 },
    scale: 2,
  });

  assert.equal(kf3.length, 2);
  assert.equal(kf3[0].frame, 0);
  assert.equal(kf3[1].frame, 60);
  assert.equal(kf3[1].position.x, 4);

  const removed = removeThreeKeyframe(kf3, 0);
  assert.equal(removed.length, 1);
  assert.equal(removed[0].frame, 60);
});

test('evaluateThreeKeyframes interpolates smoothly between endpoints and clamps outside bounds', () => {
  const keyframes = [
    {
      frame: 0,
      position: { x: 0, y: 0, z: 0 },
      rotation: { x: 0, y: 0, z: 0 },
      scale: 1,
    },
    {
      frame: 60,
      position: { x: 10, y: 4, z: -2 },
      rotation: { x: 0, y: Math.PI, z: 0 },
      scale: 2,
    },
  ];
  const fallback = keyframes[0];

  const atMid = evaluateThreeKeyframes(keyframes, 30, fallback);
  assert.ok(Math.abs(atMid.position.x - 5) < 1e-6);
  assert.ok(Math.abs(atMid.position.y - 2) < 1e-6);
  assert.ok(Math.abs(atMid.scale - 1.5) < 1e-6);

  const pastEnd = evaluateThreeKeyframes(keyframes, 120, fallback);
  assert.equal(pastEnd.position.x, 10);
  assert.equal(pastEnd.scale, 2);
});

test('evaluateCameraRigPose computes turntable, crane reveal, and dolly poses accurately', () => {
  assert.equal(evaluateCameraRigPose('manual', 10, 180), null);

  const turntable0 = evaluateCameraRigPose('turntable_360', 0, 180);
  const turntable180 = evaluateCameraRigPose('turntable_360', 180, 180);
  assert.ok(turntable0 && turntable180);
  assert.ok(Math.abs(turntable0.pos[0] - turntable180.pos[0]) < 1e-5);
  assert.ok(Math.abs(turntable0.pos[2] - turntable180.pos[2]) < 1e-5);

  const craneStart = evaluateCameraRigPose('crane_reveal', 0, 180);
  const craneEnd = evaluateCameraRigPose('crane_reveal', 180, 180);
  assert.ok(craneStart && craneEnd);
  assert.ok(craneEnd.pos[1] > craneStart.pos[1]);

  const dollyStart = evaluateCameraRigPose('dolly_push', 0, 180);
  const dollyEnd = evaluateCameraRigPose('dolly_push', 180, 180);
  assert.ok(dollyStart && dollyEnd);
  assert.ok(dollyEnd.pos[2] < dollyStart.pos[2]);
});
