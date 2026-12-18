import test from 'node:test';
import assert from 'node:assert/strict';
import {
  appendAssetClipToTimeline,
  applyAiEditOperations,
  applyMotionPresetToClip,
  assembleShotPlanToTimeline,
  autoAssembleAssetsToTimeline,
  autoGradeAllClipsInTimeline,
  autoPolishClipPatch,
  buildAtempoFilters,
  buildSrtFromSegments,
  createDefaultClip,
  createDefaultTimeline,
  duplicateClipInTimeline,
  evaluateAudioVolumeAtFrame,
  evaluateClipAtFrame,
  evaluateMusicDuckingFactor,
  framesToSeconds,
  framesToTimecode,
  getClipDurationFrames,
  getSequenceDurationFrames,
  isVoiceClipOrTrack,
  migrateTimeline,
  moveClipToFrame,
  packTrackGaps,
  placeAssetOnTrackAtFrame,
  reframeTimelineAspectRatio,
  removeClipKeyframe,
  rippleDeleteClipFromTimeline,
  secondsToFrames,
  snapFrameToTargets,
  splitClipAtFrame,
  syncReviewMarkersToTimeline,
  TRANSITION_PRESETS,
  trimClipEdge,
  upsertClipKeyframe,
} from './timeline';

test('frame math converts frames, seconds, and SMPTE timecode accurately', () => {
  assert.equal(framesToSeconds(90, 30), 3);
  assert.equal(secondsToFrames(2.5, 30), 75);
  assert.equal(framesToTimecode(0, 30), '00:00:00:00');
  assert.equal(framesToTimecode(95, 30), '00:00:03:05');
  assert.equal(framesToTimecode(1800, 30), '00:01:00:00');
});

test('splitClipAtFrame splits a clip cleanly at playhead frame', () => {
  const tl = createDefaultTimeline(1280, 720, 30);
  const clip = createDefaultClip({
    id: 'clip-a',
    name: 'Intro',
    startFrame: 0,
    sourceInFrame: 0,
    sourceOutFrame: 89,
  });
  tl.tracks[0].clips.push(clip);

  const split = splitClipAtFrame(tl, 'clip-a', 30);
  assert.equal(split.tracks[0].clips.length, 2);
  const [left, right] = split.tracks[0].clips;
  assert.equal(left.startFrame, 0);
  assert.equal(left.sourceInFrame, 0);
  assert.equal(left.sourceOutFrame, 29);
  assert.equal(right.startFrame, 30);
  assert.equal(right.sourceInFrame, 30);
  assert.equal(right.sourceOutFrame, 89);
  assert.equal(getClipDurationFrames(left) + getClipDurationFrames(right), 90);
});

test('trimClipEdge clamps left and right bounds without negative frames', () => {
  const tl = createDefaultTimeline(1280, 720, 30);
  tl.tracks[0].clips.push(
    createDefaultClip({
      id: 'clip-trim',
      startFrame: 20,
      sourceInFrame: 10,
      sourceOutFrame: 59,
    }),
  );

  const trimmedLeft = trimClipEdge(tl, 'clip-trim', 'left', 10);
  assert.equal(trimmedLeft.tracks[0].clips[0].startFrame, 30);
  assert.equal(trimmedLeft.tracks[0].clips[0].sourceInFrame, 20);

  const clampedNegative = trimClipEdge(trimmedLeft, 'clip-trim', 'left', -100);
  assert.equal(clampedNegative.tracks[0].clips[0].sourceInFrame, 0);
  assert.equal(clampedNegative.tracks[0].clips[0].startFrame, 10);

  const trimmedRight = trimClipEdge(clampedNegative, 'clip-trim', 'right', -20);
  assert.equal(trimmedRight.tracks[0].clips[0].sourceOutFrame, 39);
});

test('moveClipToFrame moves clip across unlocked tracks and preserves duration', () => {
  const tl = createDefaultTimeline(1280, 720, 30);
  tl.tracks[0].clips.push(
    createDefaultClip({ id: 'clip-move', startFrame: 0, sourceInFrame: 0, sourceOutFrame: 59 }),
  );
  const moved = moveClipToFrame(tl, 'clip-move', tl.tracks[1].id, 45);
  assert.equal(moved.tracks[0].clips.length, 0);
  assert.equal(moved.tracks[1].clips.length, 1);
  assert.equal(moved.tracks[1].clips[0].startFrame, 45);
  assert.equal(getSequenceDurationFrames(moved), 105);
});

test('applyAiEditOperations adds titles, fades, motion presets, and adjusts transforms deterministically', () => {
  const tl = createDefaultTimeline(1280, 720, 30);
  tl.tracks[0].clips.push(createDefaultClip({ id: 'clip-1', startFrame: 0, sourceInFrame: 0, sourceOutFrame: 89 }));

  const updated = applyAiEditOperations(tl, [
    {
      type: 'add_title',
      text: 'Opening Scene',
      startFrame: 0,
      durationFrames: 60,
      stylePreset: 'cinematic-clean',
    },
    {
      type: 'set_clip_transform',
      clipId: 'clip-1',
      transform: { scaleX: 1.15, scaleY: 1.15 },
    },
    {
      type: 'set_clip_fades',
      clipId: 'clip-1',
      fadeInFrames: 12,
      fadeOutFrames: 15,
    },
    {
      type: 'apply_motion_preset',
      clipId: 'clip-1',
      presetId: 'ken-burns-in',
    },
  ]);

  assert.equal(updated.tracks[1].clips.length, 1);
  assert.equal(updated.tracks[1].clips[0].title?.text, 'Opening Scene');
  assert.equal(updated.tracks[0].clips[0].fadeInFrames, 12);
  assert.equal(updated.tracks[0].clips[0].keyframes.length, 4);

  const roundTrip = migrateTimeline(JSON.parse(JSON.stringify(updated)));
  assert.equal(roundTrip.tracks[1].clips[0].title?.text, 'Opening Scene');
});

test('evaluateClipAtFrame interpolates keyframes and fade envelopes accurately', () => {
  const clip = createDefaultClip({
    id: 'clip-anim',
    startFrame: 10,
    sourceInFrame: 0,
    sourceOutFrame: 99,
    fadeInFrames: 10,
    fadeOutFrames: 10,
    keyframes: [
      { id: 'k1', frame: 0, property: 'x', value: 0 },
      { id: 'k2', frame: 20, property: 'x', value: 100 },
      { id: 'k3', frame: 0, property: 'rotation', value: -10 },
      { id: 'k4', frame: 20, property: 'rotation', value: 10 },
    ],
  });

  // At timelineFrame 10 (local 0): fade in = 1/10 = 0.1, x = 0, rotation = -10
  const startEval = evaluateClipAtFrame(clip, 10);
  assert.equal(startEval.x, 0);
  assert.equal(startEval.rotation, -10);
  assert.equal(startEval.opacity, 0.1);

  // At timelineFrame 20 (local 10): fade complete = 1.0, midpoint x = 50, rotation = 0
  const midEval = evaluateClipAtFrame(clip, 20);
  assert.equal(midEval.x, 50);
  assert.equal(midEval.rotation, 0);
  assert.equal(midEval.opacity, 1);
});

test('upsertClipKeyframe, removeClipKeyframe, duplicateClipInTimeline, snapFrameToTargets, and SRT export work', () => {
  let tl = createDefaultTimeline(1280, 720, 30);
  tl.tracks[0].clips.push(createDefaultClip({ id: 'c1', startFrame: 0, sourceInFrame: 0, sourceOutFrame: 59 }));
  tl = { ...tl, playheadFrame: 30 };

  tl = upsertClipKeyframe(tl, 'c1', 15, 'scaleX', 1.4);
  assert.equal(tl.tracks[0].clips[0].keyframes.length, 1);

  // Upsert at same frame/property replaces instead of duplicating
  tl = upsertClipKeyframe(tl, 'c1', 15, 'scaleX', 1.6);
  assert.equal(tl.tracks[0].clips[0].keyframes.length, 1);
  assert.equal(tl.tracks[0].clips[0].keyframes[0].value, 1.6);

  const kfId = tl.tracks[0].clips[0].keyframes[0].id;
  tl = removeClipKeyframe(tl, 'c1', kfId);
  assert.equal(tl.tracks[0].clips[0].keyframes.length, 0);

  tl = applyMotionPresetToClip(tl, 'c1', 'pan-left');
  assert.equal(tl.tracks[0].clips[0].keyframes.length, 4);

  const dup = duplicateClipInTimeline(tl, 'c1');
  assert.ok(dup.duplicatedClipId);
  assert.equal(dup.timeline.tracks[0].clips.length, 2);
  assert.equal(dup.timeline.tracks[0].clips[1].startFrame, 60);

  // Snap near playhead (30) within threshold 8
  assert.equal(snapFrameToTargets(34, dup.timeline, 'c1', 8), 30);
  assert.equal(snapFrameToTargets(19, dup.timeline, 'c1', 5), 19);

  const srt = buildSrtFromSegments(
    [{ index: 1, startFrame: 0, durationFrames: 45, text: 'Hello World' }],
    30,
  );
  assert.match(srt, /00:00:00,000 --> 00:00:01,500/);
  assert.match(srt, /Hello World/);
});

test('buildAtempoFilters handles slow motion and high speed cleanly within FFmpeg [0.5, 2.0] limits', () => {
  assert.deepEqual(buildAtempoFilters(1), []);
  assert.deepEqual(buildAtempoFilters(0.5), ['atempo=0.5000']);
  assert.deepEqual(buildAtempoFilters(0.25), ['atempo=0.5', 'atempo=0.5000']);
  assert.deepEqual(buildAtempoFilters(2), ['atempo=2.0000']);
  assert.deepEqual(buildAtempoFilters(4), ['atempo=2.0', 'atempo=2.0000']);
});

test('evaluateAudioVolumeAtFrame respects mute flags and fade envelopes', () => {
  const clip = createDefaultClip({
    startFrame: 10,
    sourceInFrame: 0,
    sourceOutFrame: 59,
    volume: 0.8,
    fadeInFrames: 10,
    fadeOutFrames: 10,
  });

  assert.equal(evaluateAudioVolumeAtFrame(clip, 5, false), 0);
  assert.equal(evaluateAudioVolumeAtFrame(clip, 25, true), 0);
  assert.equal(evaluateAudioVolumeAtFrame(clip, 10, false), 0.08);
  assert.equal(evaluateAudioVolumeAtFrame(clip, 25, false), 0.8);
  assert.equal(evaluateAudioVolumeAtFrame(clip, 69, false), 0.08);
});

test('appendAssetClipToTimeline routes audio, image, and video assets to matching tracks sequentially', () => {
  let tl = createDefaultTimeline(1280, 720, 30);
  const vidRes = appendAssetClipToTimeline(tl, {
    id: 'vid-1',
    originalFilename: 'hero.mp4',
    mimeType: 'video/mp4',
    durationSeconds: 5,
  });
  tl = vidRes.timeline;
  assert.equal(tl.tracks[0].clips.length, 1);
  assert.equal(tl.tracks[0].clips[0].sourceOutFrame, 149);

  const voRes = appendAssetClipToTimeline(tl, {
    id: 'aud-1',
    originalFilename: 'voiceover.wav',
    mimeType: 'audio/wav',
    durationSeconds: 3,
  });
  tl = voRes.timeline;
  assert.equal(tl.tracks[2].clips.length, 1);
  assert.equal(tl.tracks[2].clips[0].startFrame, 0);
  assert.equal(tl.tracks[2].clips[0].sourceOutFrame, 89);

  const musicRes = appendAssetClipToTimeline(tl, {
    id: 'aud-2',
    originalFilename: 'score.wav',
    mimeType: 'audio/wav',
    durationSeconds: 4,
  });
  tl = musicRes.timeline;
  assert.equal(tl.tracks[2].clips.length, 2);
  assert.equal(tl.tracks[2].clips[1].startFrame, 90);
});

test('packTrackGaps, autoPolishClipPatch, autoAssembleAssetsToTimeline, and autoGradeAllClipsInTimeline automate timeline prep', () => {
  const tl = createDefaultTimeline(1280, 720, 30);
  tl.tracks[0].clips.push(
    createDefaultClip({ id: 'c1', assetId: 'v1', startFrame: 20, sourceInFrame: 0, sourceOutFrame: 59 }),
    createDefaultClip({ id: 'c2', assetId: 'v2', startFrame: 120, sourceInFrame: 0, sourceOutFrame: 29 }),
  );

  const packed = packTrackGaps(tl);
  assert.equal(packed.tracks[0].clips[0].startFrame, 0);
  assert.equal(packed.tracks[0].clips[1].startFrame, 60);

  const patch = autoPolishClipPatch(packed.tracks[0].clips[0], 30);
  assert.ok((patch.fadeInFrames ?? 0) > 0);
  assert.equal(patch.colorGrade?.lutId, 'auto-balance');

  // Auto-assemble adds missing image + audio assets (skipping already placed v1/v2)
  const assembled = autoAssembleAssetsToTimeline(packed, [
    { id: 'v1', originalFilename: 'already.mp4', mimeType: 'video/mp4', durationSeconds: 2 },
    { id: 'img-1', originalFilename: 'still.png', mimeType: 'image/png', durationSeconds: null },
    { id: 'aud-1', originalFilename: 'beat.wav', mimeType: 'audio/wav', durationSeconds: 3 },
  ]);
  assert.equal(assembled.addedCount, 2);
  assert.equal(assembled.timeline.tracks[1].clips[0].keyframes.length, 4); // Ken Burns on image
  assert.equal(assembled.timeline.tracks[2].clips[0].startFrame, 0);

  const graded = autoGradeAllClipsInTimeline(assembled.timeline);
  assert.equal(graded.tracks[0].clips[0].colorGrade.lutId, 'auto-balance');
  assert.equal(graded.tracks[1].clips[0].colorGrade.lutId, 'auto-balance');
});

test('TRANSITION_PRESETS, transitionIn evaluation, migrateTimeline persistence, and assembleShotPlanToTimeline work together', () => {
  assert.ok(TRANSITION_PRESETS.some((t) => t.id === 'crossfade'));
  assert.ok(TRANSITION_PRESETS.some((t) => t.id === 'zoomin'));

  const wipeClip = createDefaultClip({
    startFrame: 0,
    sourceInFrame: 0,
    sourceOutFrame: 89,
    transitionIn: { type: 'wipeleft', durationFrames: 12 },
  });
  const startPose = evaluateClipAtFrame(wipeClip, 0);
  const settledPose = evaluateClipAtFrame(wipeClip, 20);
  assert.ok(startPose.x > 0);
  assert.equal(settledPose.x, 0);
  assert.equal(settledPose.opacity, 1);

  const zoomClip = createDefaultClip({
    startFrame: 0,
    sourceInFrame: 0,
    sourceOutFrame: 89,
    transitionIn: { type: 'zoomin', durationFrames: 10 },
  });
  assert.ok(evaluateClipAtFrame(zoomClip, 0).scaleX > 1);

  const base = createDefaultTimeline(1280, 720, 30);
  const assembled = assembleShotPlanToTimeline(
    base,
    [
      {
        title: 'Shot 1 Hero',
        durationSeconds: 3,
        assetId: 'asset-hero-1',
        motionPreset: 'ken-burns-in',
        lowerThirdText: 'STUDIO LAUNCH',
        transitionType: 'crossfade',
        transitionFrames: 12,
      },
      {
        title: 'Shot 2 Detail',
        durationSeconds: 2,
        assetId: 'asset-detail-2',
        transitionType: 'wipeleft',
        transitionFrames: 10,
      },
    ],
    { duckMusicUnderVoice: true },
  );

  assert.equal(assembled.sequence.duckMusicUnderVoice, true);
  assert.equal(assembled.tracks[0].clips.length, 2);
  assert.equal(assembled.tracks[0].clips[1].startFrame, 90);
  assert.equal(assembled.tracks[0].clips[1].transitionIn?.type, 'wipeleft');
  assert.equal(assembled.tracks[1].clips[0].title?.text, 'STUDIO LAUNCH');

  const roundTrip = migrateTimeline(JSON.parse(JSON.stringify(assembled)));
  assert.equal(roundTrip.sequence.duckMusicUnderVoice, true);
  assert.equal(roundTrip.tracks[0].clips[1].transitionIn?.type, 'wipeleft');
});

test('rippleDeleteClipFromTimeline deletes clip and closes gap by shifting subsequent clips left', () => {
  const tl = createDefaultTimeline(1280, 720, 30);
  tl.tracks[0].clips.push(
    createDefaultClip({ id: 'c1', startFrame: 0, sourceInFrame: 0, sourceOutFrame: 29 }),
    createDefaultClip({ id: 'c2', startFrame: 30, sourceInFrame: 0, sourceOutFrame: 44 }),
    createDefaultClip({ id: 'c3', startFrame: 90, sourceInFrame: 0, sourceOutFrame: 29 }),
  );
  const rippled = rippleDeleteClipFromTimeline(tl, 'c2');
  assert.equal(rippled.tracks[0].clips.length, 2);
  assert.equal(rippled.tracks[0].clips[0].id, 'c1');
  assert.equal(rippled.tracks[0].clips[0].startFrame, 0);
  assert.equal(rippled.tracks[0].clips[1].id, 'c3');
  assert.equal(rippled.tracks[0].clips[1].startFrame, 45);
});

test('placeAssetOnTrackAtFrame places dropped asset onto target track at exact frame and respects locked tracks', () => {
  const tl = createDefaultTimeline(1280, 720, 30);
  const placed = placeAssetOnTrackAtFrame(
    tl,
    { id: 'asset-99', originalFilename: 'drop-shot.mp4', mimeType: 'video/mp4', durationSeconds: 2 },
    tl.tracks[0].id,
    75,
  );
  assert.ok(placed.clipId);
  assert.equal(placed.timeline.tracks[0].clips.length, 1);
  assert.equal(placed.timeline.tracks[0].clips[0].startFrame, 75);
  assert.equal(getClipDurationFrames(placed.timeline.tracks[0].clips[0]), 60);

  const lockedTl = {
    ...placed.timeline,
    tracks: placed.timeline.tracks.map((t, i) => (i === 0 ? { ...t, locked: true } : t)),
  };
  const blocked = placeAssetOnTrackAtFrame(
    lockedTl,
    { id: 'asset-100', originalFilename: 'blocked.mp4', mimeType: 'video/mp4', durationSeconds: 2 },
    lockedTl.tracks[0].id,
    10,
  );
  assert.equal(blocked.clipId, null);
  assert.equal(blocked.timeline.tracks[0].clips.length, 1);
});

test('reframeTimelineAspectRatio updates sequence dimensions and auto-reframes clip scale & offsets', () => {
  let tl = createDefaultTimeline(1280, 720, 30);
  tl.tracks[0].clips.push(
    createDefaultClip({
      id: 'c1',
      kind: 'media',
      transform: { x: 100, y: 0, scaleX: 1, scaleY: 1, rotation: 0, opacity: 1 },
    }),
  );
  tl = reframeTimelineAspectRatio(tl, 1080, 1920, true);
  assert.equal(tl.sequence.width, 1080);
  assert.equal(tl.sequence.height, 1920);
  assert.ok(tl.tracks[0].clips[0].transform.scaleX > 1.2);
});

test('syncReviewMarkersToTimeline preserves markers across migrateTimeline and VO ducking attenuates music track', () => {
  let tl = createDefaultTimeline(1280, 720, 30);
  tl = { ...tl, sequence: { ...tl.sequence, duckMusicUnderVoice: true } };
  tl.tracks[2].clips.push(
    createDefaultClip({ id: 'music-1', name: 'Ambient Bed.wav', startFrame: 0, sourceInFrame: 0, sourceOutFrame: 119 }),
    createDefaultClip({ id: 'vo-1', name: 'Host Voiceover.wav', startFrame: 30, sourceInFrame: 0, sourceOutFrame: 59 }),
  );

  assert.equal(isVoiceClipOrTrack('Audio 1', 'Host Voiceover.wav'), true);
  assert.equal(evaluateMusicDuckingFactor(tl, 10, 'music-1'), 1);
  assert.equal(evaluateMusicDuckingFactor(tl, 45, 'music-1'), 0.42);
  assert.equal(evaluateMusicDuckingFactor(tl, 45, 'vo-1'), 1);

  const synced = syncReviewMarkersToTimeline(tl, [
    { id: 'rev-1', authorName: 'Producer', frame: 60, note: 'Tighten transition here' },
  ]);
  assert.equal(synced.markers?.length, 1);
  assert.equal(synced.markers?.[0].frame, 60);

  const migrated = migrateTimeline(JSON.parse(JSON.stringify(synced)));
  assert.equal(migrated.markers?.length, 1);
  assert.equal(migrated.markers?.[0].label, 'Tighten transition here');
});


