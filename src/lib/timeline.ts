import {
  CINEMATIC_LUT_PRESETS,
  DEFAULT_COLOR_GRADE,
  autoBalanceColorGrade,
  normalizeColorGrade,
} from './colorGrading.ts';
import type {
  AiCaptionSegment,
  AiEditOperation,
  ClipColorGrade,
  ClipKeyframe,
  ClipTransform,
  ClipTransitionType,
  KeyframeProperty,
  MotionPresetId,
  TimelineClip,
  TimelineDocument,
  TimelineMarker,
  TimelineTrack,
  TrackType,
} from '../types/studio.ts';

export const TRANSITION_PRESETS: Array<{
  id: ClipTransitionType;
  name: string;
  description: string;
}> = [
  { id: 'cut', name: 'Hard Cut', description: 'Direct frame-accurate edit' },
  { id: 'crossfade', name: 'Crossfade', description: 'Smooth alpha blend fade-in' },
  { id: 'dissolve', name: 'Cinema Dissolve', description: 'Dreamy soft-shoulder optical dissolve' },
  { id: 'wipeleft', name: 'Wipe Left', description: 'Directional horizontal slide reveal from right' },
  { id: 'wiperight', name: 'Wipe Right', description: 'Directional horizontal slide reveal from left' },
  { id: 'slideup', name: 'Slide Up', description: 'Dynamic upward entrance with alpha envelope' },
  { id: 'zoomin', name: 'Zoom Reveal', description: 'Crisp scale punch settle into hero framing' },
];

export const COLOR_LUT_PRESETS = CINEMATIC_LUT_PRESETS;

export const MOTION_PRESETS: Array<{
  id: MotionPresetId;
  name: string;
  description: string;
}> = [
  { id: 'ken-burns-in', name: 'Ken Burns Push In', description: 'Slow 100% -> 118% zoom over clip duration' },
  { id: 'ken-burns-out', name: 'Ken Burns Pull Out', description: 'Reveal 120% -> 100% over clip duration' },
  { id: 'pan-left', name: 'Dolly Pan Left', description: 'Smooth horizontal drift across frame' },
  { id: 'slide-up-fade', name: 'Rise & Dissolve In', description: 'Subtle upward entrance with fade envelope' },
  { id: 'spin-reveal', name: 'Dynamic Tilt Reveal', description: 'Subtle 6deg rotation settle + zoom' },
  { id: 'whip-zoom', name: 'Whip Zoom Punch', description: 'Fast snap-in impact zoom at clip start' },
  { id: 'float-breathe', name: 'Float & Breathe', description: 'Organic vertical drift & subtle pulse' },
  { id: 'glitch-shake', name: 'Impact Shake Cut', description: 'Micro camera jitter pulse for beat drops' },
];

export const EDITOR_SCENE_TEMPLATES: Array<{
  id: string;
  name: string;
  description: string;
  operations: AiEditOperation[];
}> = [
  {
    id: 'trailer-impact-opener',
    name: 'Trailer Impact Opener',
    description: 'Bold center hook + lower-third tagline with fast fades',
    operations: [
      {
        type: 'add_title',
        text: 'NEXT-GEN 3D PRODUCTION',
        startFrame: 0,
        durationFrames: 90,
        stylePreset: 'bold-center',
      },
      {
        type: 'add_title',
        text: 'BUILT IN REAL TIME · 4K READY',
        startFrame: 90,
        durationFrames: 90,
        stylePreset: 'lower-third',
      },
    ],
  },
  {
    id: 'youtube-hook-callout',
    name: 'Creator Hook & Lower-Third',
    description: 'Clean opening title + lower-third speaker card',
    operations: [
      {
        type: 'add_title',
        text: 'WATCH THIS WORKFLOW',
        startFrame: 0,
        durationFrames: 75,
        stylePreset: 'cinematic-clean',
      },
      {
        type: 'add_title',
        text: 'AI VIDEO STUDIO · FREE SUITE',
        startFrame: 80,
        durationFrames: 110,
        stylePreset: 'lower-third',
      },
    ],
  },
  {
    id: 'product-launch-reveal',
    name: 'Product Showcase Reveal',
    description: 'Clean minimal opener + high-impact finale card',
    operations: [
      {
        type: 'add_title',
        text: 'PRECISION ENGINEERED',
        startFrame: 0,
        durationFrames: 85,
        stylePreset: 'cinematic-clean',
      },
      {
        type: 'add_title',
        text: 'AVAILABLE NOW',
        startFrame: 120,
        durationFrames: 90,
        stylePreset: 'bold-center',
      },
    ],
  },
];

export function createId(prefix = 'id'): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}-${crypto.randomUUID()}`;
  }
  return `${prefix}-${Math.random().toString(36).slice(2, 10)}`;
}

export function createDefaultClip(overrides: Partial<TimelineClip> = {}): TimelineClip {
  return {
    id: createId('clip'),
    name: 'Untitled Clip',
    kind: 'media',
    assetId: null,
    startFrame: 0,
    sourceInFrame: 0,
    sourceOutFrame: 149,
    speed: 1,
    volume: 1,
    fadeInFrames: 0,
    fadeOutFrames: 0,
    blurAmount: 0,
    transform: {
      x: 0,
      y: 0,
      scaleX: 1,
      scaleY: 1,
      rotation: 0,
      opacity: 1,
    },
    colorGrade: normalizeColorGrade(overrides.colorGrade ?? DEFAULT_COLOR_GRADE),
    chromaKey: {
      enabled: false,
      colorHex: '#00FF00',
      similarity: 0.15,
      blend: 0.05,
    },
    keyframes: [],
    ...overrides,
    ...(overrides.colorGrade ? { colorGrade: normalizeColorGrade(overrides.colorGrade) } : {}),
  };
}

export function createDefaultTimeline(
  width = 1280,
  height = 720,
  frameRate = 30,
): TimelineDocument {
  return {
    schemaVersion: 1,
    sequence: {
      width,
      height,
      frameRate,
      background: '#000000',
    },
    tracks: [
      {
        id: 'track-video-1',
        name: 'Video 1',
        type: 'video',
        order: 0,
        muted: false,
        locked: false,
        visible: true,
        clips: [],
      },
      {
        id: 'track-overlay-1',
        name: 'VFX & Titles',
        type: 'overlay',
        order: 1,
        muted: false,
        locked: false,
        visible: true,
        clips: [],
      },
      {
        id: 'track-audio-1',
        name: 'Audio 1',
        type: 'audio',
        order: 2,
        muted: false,
        locked: false,
        visible: true,
        clips: [],
      },
    ],
    playheadFrame: 0,
  };
}

export function migrateTimeline(raw: unknown, fallbackWidth = 1280, fallbackHeight = 720, fallbackFps = 30): TimelineDocument {
  if (!raw || typeof raw !== 'object') {
    return createDefaultTimeline(fallbackWidth, fallbackHeight, fallbackFps);
  }
  const obj = raw as Partial<TimelineDocument>;
  const defaults = createDefaultTimeline(fallbackWidth, fallbackHeight, fallbackFps);
  return {
    schemaVersion: typeof obj.schemaVersion === 'number' && obj.schemaVersion >= 1 ? obj.schemaVersion : 1,
    sequence: {
      width: obj.sequence?.width ?? defaults.sequence.width,
      height: obj.sequence?.height ?? defaults.sequence.height,
      frameRate: obj.sequence?.frameRate ?? defaults.sequence.frameRate,
      background: obj.sequence?.background ?? '#000000',
      ...(obj.sequence?.duckMusicUnderVoice ? { duckMusicUnderVoice: true } : {}),
    },
    tracks: Array.isArray(obj.tracks) && obj.tracks.length > 0
      ? obj.tracks.map((track, idx) => ({
          id: track.id || `track-${idx + 1}`,
          name: track.name || `Track ${idx + 1}`,
          type: (track.type as TrackType) || 'video',
          order: typeof track.order === 'number' ? track.order : idx,
          muted: Boolean(track.muted),
          locked: Boolean(track.locked),
          visible: track.visible !== false,
          clips: Array.isArray(track.clips)
            ? track.clips.map((c) =>
                createDefaultClip({
                  ...c,
                  keyframes: Array.isArray(c.keyframes) ? c.keyframes : [],
                  ...(c.transitionIn ? { transitionIn: c.transitionIn } : {}),
                }),
              )
            : [],
        }))
      : defaults.tracks,
    playheadFrame: Math.max(0, Math.round(obj.playheadFrame ?? 0)),
    ...(Array.isArray(obj.markers) && obj.markers.length > 0
      ? {
          markers: obj.markers
            .filter(
              (m): m is TimelineMarker =>
                Boolean(m && typeof m === 'object' && typeof m.id === 'string' && typeof m.frame === 'number' && typeof m.label === 'string'),
            )
            .map((m) => ({
              id: m.id,
              frame: Math.max(0, Math.round(m.frame)),
              label: m.label,
              ...(m.author ? { author: m.author } : {}),
              ...(m.colorHex ? { colorHex: m.colorHex } : {}),
            })),
        }
      : {}),
  };
}

export function getClipDurationFrames(clip: Pick<TimelineClip, 'sourceInFrame' | 'sourceOutFrame' | 'speed'>): number {
  const rawFrames = Math.max(1, clip.sourceOutFrame - clip.sourceInFrame + 1);
  const speed = Math.max(0.25, Math.min(4, clip.speed || 1));
  return Math.max(1, Math.round(rawFrames / speed));
}

export function getClipEndFrame(clip: Pick<TimelineClip, 'startFrame' | 'sourceInFrame' | 'sourceOutFrame' | 'speed'>): number {
  return clip.startFrame + getClipDurationFrames(clip) - 1;
}

export function getSequenceDurationFrames(timeline: TimelineDocument): number {
  let maxFrame = 0;
  for (const track of timeline.tracks) {
    for (const clip of track.clips) {
      const end = getClipEndFrame(clip) + 1;
      if (end > maxFrame) maxFrame = end;
    }
  }
  return maxFrame;
}

export function framesToSeconds(frames: number, frameRate: number): number {
  const safeFps = frameRate > 0 ? frameRate : 30;
  return Math.max(0, frames) / safeFps;
}

export function secondsToFrames(seconds: number, frameRate: number): number {
  const safeFps = frameRate > 0 ? frameRate : 30;
  return Math.max(0, Math.round(seconds * safeFps));
}

export function framesToTimecode(frames: number, frameRate: number): string {
  const safeFps = Math.max(1, Math.round(frameRate || 30));
  const safeFrames = Math.max(0, Math.round(frames));
  const f = safeFrames % safeFps;
  const totalSeconds = Math.floor(safeFrames / safeFps);
  const s = totalSeconds % 60;
  const m = Math.floor(totalSeconds / 60) % 60;
  const h = Math.floor(totalSeconds / 3600);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(h)}:${pad(m)}:${pad(s)}:${pad(f)}`;
}

export function evaluateKeyframeProperty(
  keyframes: ClipKeyframe[],
  property: KeyframeProperty,
  localFrame: number,
  fallbackValue: number,
): number {
  const matching = keyframes
    .filter((k) => k.property === property)
    .sort((a, b) => a.frame - b.frame);

  if (matching.length === 0) return fallbackValue;
  if (localFrame <= matching[0].frame) return matching[0].value;
  if (localFrame >= matching[matching.length - 1].frame) {
    return matching[matching.length - 1].value;
  }

  for (let i = 0; i < matching.length - 1; i += 1) {
    const prev = matching[i];
    const next = matching[i + 1];
    if (localFrame >= prev.frame && localFrame <= next.frame) {
      const span = next.frame - prev.frame;
      if (span <= 0) return next.value;
      const t = (localFrame - prev.frame) / span;
      return prev.value + (next.value - prev.value) * t;
    }
  }
  return fallbackValue;
}

export function evaluateClipAtFrame(clip: TimelineClip, timelineFrame: number): ClipTransform {
  const dur = getClipDurationFrames(clip);
  const localFrame = Math.max(0, Math.min(dur - 1, timelineFrame - clip.startFrame));
  const kfs = Array.isArray(clip.keyframes) ? clip.keyframes : [];

  let x = evaluateKeyframeProperty(kfs, 'x', localFrame, clip.transform.x);
  let y = evaluateKeyframeProperty(kfs, 'y', localFrame, clip.transform.y);
  let scaleX = evaluateKeyframeProperty(kfs, 'scaleX', localFrame, clip.transform.scaleX);
  let scaleY = evaluateKeyframeProperty(kfs, 'scaleY', localFrame, clip.transform.scaleY);
  const rotation = evaluateKeyframeProperty(kfs, 'rotation', localFrame, clip.transform.rotation);
  let opacity = evaluateKeyframeProperty(kfs, 'opacity', localFrame, clip.transform.opacity);

  if (clip.transitionIn && clip.transitionIn.type !== 'cut' && clip.transitionIn.durationFrames > 0) {
    const tDur = Math.min(dur, clip.transitionIn.durationFrames);
    if (localFrame < tDur) {
      const p = (localFrame + 1) / tDur;
      const eased = 1 - Math.pow(1 - p, 2);
      if (clip.transitionIn.type === 'crossfade' || clip.transitionIn.type === 'dissolve') {
        opacity *= eased;
      } else if (clip.transitionIn.type === 'wipeleft') {
        x += (1 - eased) * 180;
        opacity *= Math.min(1, eased * 1.4);
      } else if (clip.transitionIn.type === 'wiperight') {
        x -= (1 - eased) * 180;
        opacity *= Math.min(1, eased * 1.4);
      } else if (clip.transitionIn.type === 'slideup') {
        y += (1 - eased) * 110;
        opacity *= eased;
      } else if (clip.transitionIn.type === 'zoomin') {
        const boost = 1 + (1 - eased) * 0.25;
        scaleX *= boost;
        scaleY *= boost;
        opacity *= eased;
      }
    }
  }

  if (clip.fadeInFrames > 0 && localFrame < clip.fadeInFrames) {
    opacity *= Math.max(0, (localFrame + 1) / clip.fadeInFrames);
  }
  const framesFromEnd = dur - 1 - localFrame;
  if (clip.fadeOutFrames > 0 && framesFromEnd < clip.fadeOutFrames) {
    opacity *= Math.max(0, (framesFromEnd + 1) / clip.fadeOutFrames);
  }

  return {
    x: Number(x.toFixed(2)),
    y: Number(y.toFixed(2)),
    scaleX: Number(Math.max(0.05, scaleX).toFixed(3)),
    scaleY: Number(Math.max(0.05, scaleY).toFixed(3)),
    rotation: Number(rotation.toFixed(2)),
    opacity: Number(Math.max(0, Math.min(1, opacity)).toFixed(3)),
  };
}

export function upsertClipKeyframe(
  timeline: TimelineDocument,
  clipId: string,
  localFrame: number,
  property: KeyframeProperty,
  value: number,
): TimelineDocument {
  const safeFrame = Math.max(0, Math.round(localFrame));
  return {
    ...timeline,
    tracks: timeline.tracks.map((track) => {
      if (track.locked) return track;
      return {
        ...track,
        clips: track.clips.map((clip) => {
          if (clip.id !== clipId) return clip;
          const existing = (clip.keyframes || []).filter(
            (k) => !(k.property === property && k.frame === safeFrame),
          );
          const nextKfs: ClipKeyframe[] = [
            ...existing,
            { id: createId('kf'), frame: safeFrame, property, value },
          ].sort((a, b) => a.frame - b.frame);
          return { ...clip, keyframes: nextKfs };
        }),
      };
    }),
  };
}

export function removeClipKeyframe(
  timeline: TimelineDocument,
  clipId: string,
  keyframeId: string,
): TimelineDocument {
  return {
    ...timeline,
    tracks: timeline.tracks.map((track) => {
      if (track.locked) return track;
      return {
        ...track,
        clips: track.clips.map((clip) =>
          clip.id === clipId
            ? { ...clip, keyframes: (clip.keyframes || []).filter((k) => k.id !== keyframeId) }
            : clip,
        ),
      };
    }),
  };
}

export function applyMotionPresetToClip(
  timeline: TimelineDocument,
  clipId: string,
  presetId: MotionPresetId,
): TimelineDocument {
  return {
    ...timeline,
    tracks: timeline.tracks.map((track) => {
      if (track.locked) return track;
      return {
        ...track,
        clips: track.clips.map((clip) => {
          if (clip.id !== clipId) return clip;
          const endLocal = Math.max(1, getClipDurationFrames(clip) - 1);
          const kfs: ClipKeyframe[] = [];
          let fadeInFrames = clip.fadeInFrames;
          let fadeOutFrames = clip.fadeOutFrames;

          if (presetId === 'ken-burns-in') {
            kfs.push(
              { id: createId('kf'), frame: 0, property: 'scaleX', value: 1 },
              { id: createId('kf'), frame: endLocal, property: 'scaleX', value: 1.18 },
              { id: createId('kf'), frame: 0, property: 'scaleY', value: 1 },
              { id: createId('kf'), frame: endLocal, property: 'scaleY', value: 1.18 },
            );
          } else if (presetId === 'ken-burns-out') {
            kfs.push(
              { id: createId('kf'), frame: 0, property: 'scaleX', value: 1.2 },
              { id: createId('kf'), frame: endLocal, property: 'scaleX', value: 1 },
              { id: createId('kf'), frame: 0, property: 'scaleY', value: 1.2 },
              { id: createId('kf'), frame: endLocal, property: 'scaleY', value: 1 },
            );
          } else if (presetId === 'pan-left') {
            kfs.push(
              { id: createId('kf'), frame: 0, property: 'scaleX', value: 1.12 },
              { id: createId('kf'), frame: 0, property: 'scaleY', value: 1.12 },
              { id: createId('kf'), frame: 0, property: 'x', value: 48 },
              { id: createId('kf'), frame: endLocal, property: 'x', value: -48 },
            );
          } else if (presetId === 'slide-up-fade') {
            const settle = Math.min(20, endLocal);
            kfs.push(
              { id: createId('kf'), frame: 0, property: 'y', value: 40 },
              { id: createId('kf'), frame: settle, property: 'y', value: 0 },
            );
            fadeInFrames = Math.max(fadeInFrames, Math.min(18, Math.floor(endLocal / 3)));
          } else if (presetId === 'spin-reveal') {
            const settle = Math.min(24, endLocal);
            kfs.push(
              { id: createId('kf'), frame: 0, property: 'rotation', value: -6 },
              { id: createId('kf'), frame: settle, property: 'rotation', value: 0 },
              { id: createId('kf'), frame: 0, property: 'scaleX', value: 1.15 },
              { id: createId('kf'), frame: settle, property: 'scaleX', value: 1 },
              { id: createId('kf'), frame: 0, property: 'scaleY', value: 1.15 },
              { id: createId('kf'), frame: settle, property: 'scaleY', value: 1 },
            );
            fadeInFrames = Math.max(fadeInFrames, 10);
          } else if (presetId === 'whip-zoom') {
            const snap = Math.min(12, endLocal);
            kfs.push(
              { id: createId('kf'), frame: 0, property: 'scaleX', value: 1.55 },
              { id: createId('kf'), frame: snap, property: 'scaleX', value: 1.04 },
              { id: createId('kf'), frame: endLocal, property: 'scaleX', value: 1 },
              { id: createId('kf'), frame: 0, property: 'scaleY', value: 1.55 },
              { id: createId('kf'), frame: snap, property: 'scaleY', value: 1.04 },
              { id: createId('kf'), frame: endLocal, property: 'scaleY', value: 1 },
            );
            fadeInFrames = Math.max(fadeInFrames, 4);
          } else if (presetId === 'float-breathe') {
            const mid = Math.max(1, Math.floor(endLocal / 2));
            kfs.push(
              { id: createId('kf'), frame: 0, property: 'y', value: 0 },
              { id: createId('kf'), frame: mid, property: 'y', value: -14 },
              { id: createId('kf'), frame: endLocal, property: 'y', value: 0 },
              { id: createId('kf'), frame: 0, property: 'scaleX', value: 1.02 },
              { id: createId('kf'), frame: mid, property: 'scaleX', value: 1.06 },
              { id: createId('kf'), frame: endLocal, property: 'scaleX', value: 1.02 },
              { id: createId('kf'), frame: 0, property: 'scaleY', value: 1.02 },
              { id: createId('kf'), frame: mid, property: 'scaleY', value: 1.06 },
              { id: createId('kf'), frame: endLocal, property: 'scaleY', value: 1.02 },
            );
          } else if (presetId === 'glitch-shake') {
            const f1 = Math.min(3, endLocal);
            const f2 = Math.min(6, endLocal);
            const f3 = Math.min(9, endLocal);
            const f4 = Math.min(13, endLocal);
            kfs.push(
              { id: createId('kf'), frame: 0, property: 'x', value: -16 },
              { id: createId('kf'), frame: f1, property: 'x', value: 18 },
              { id: createId('kf'), frame: f2, property: 'x', value: -10 },
              { id: createId('kf'), frame: f3, property: 'x', value: 8 },
              { id: createId('kf'), frame: f4, property: 'x', value: 0 },
              { id: createId('kf'), frame: 0, property: 'scaleX', value: 1.08 },
              { id: createId('kf'), frame: f4, property: 'scaleX', value: 1 },
              { id: createId('kf'), frame: 0, property: 'scaleY', value: 1.08 },
              { id: createId('kf'), frame: f4, property: 'scaleY', value: 1 },
            );
          }

          return {
            ...clip,
            fadeInFrames,
            fadeOutFrames,
            keyframes: kfs,
          };
        }),
      };
    }),
  };
}

export function duplicateClipInTimeline(
  timeline: TimelineDocument,
  clipId: string,
): { timeline: TimelineDocument; duplicatedClipId: string | null } {
  let duplicatedId: string | null = null;
  const nextTimeline: TimelineDocument = {
    ...timeline,
    tracks: timeline.tracks.map((track) => {
      if (track.locked) return track;
      const found = track.clips.find((c) => c.id === clipId);
      if (!found) return track;
      const dur = getClipDurationFrames(found);
      const copy: TimelineClip = {
        ...found,
        id: createId('clip'),
        name: `${found.name} (Copy)`,
        startFrame: found.startFrame + dur,
        transform: { ...found.transform },
        colorGrade: { ...found.colorGrade },
        chromaKey: { ...found.chromaKey },
        title: found.title ? { ...found.title } : undefined,
        keyframes: (found.keyframes || []).map((k) => ({ ...k, id: createId('kf') })),
      };
      duplicatedId = copy.id;
      return {
        ...track,
        clips: [...track.clips, copy].sort((a, b) => a.startFrame - b.startFrame),
      };
    }),
  };
  return { timeline: nextTimeline, duplicatedClipId: duplicatedId };
}

export function snapFrameToTargets(
  candidateFrame: number,
  timeline: TimelineDocument,
  excludeClipId?: string,
  thresholdFrames = 8,
): number {
  const safeCandidate = Math.max(0, Math.round(candidateFrame));
  const targets = new Set<number>([0, Math.max(0, Math.round(timeline.playheadFrame))]);

  for (const track of timeline.tracks) {
    for (const clip of track.clips) {
      if (clip.id === excludeClipId) continue;
      targets.add(clip.startFrame);
      targets.add(clip.startFrame + getClipDurationFrames(clip));
    }
  }

  let best = safeCandidate;
  let bestDist = thresholdFrames + 1;
  for (const t of targets) {
    const dist = Math.abs(safeCandidate - t);
    if (dist < bestDist) {
      bestDist = dist;
      best = t;
    }
  }
  return best;
}

export function moveClipToFrame(
  timeline: TimelineDocument,
  clipId: string,
  targetTrackId: string,
  targetStartFrame: number,
): TimelineDocument {
  const clampedStart = Math.max(0, Math.round(targetStartFrame));
  let movingClip: TimelineClip | null = null;

  for (const track of timeline.tracks) {
    const found = track.clips.find((c) => c.id === clipId);
    if (found) {
      if (track.locked) return timeline;
      movingClip = found;
      break;
    }
  }
  if (!movingClip) return timeline;

  const destinationTrack = timeline.tracks.find((t) => t.id === targetTrackId);
  if (!destinationTrack || destinationTrack.locked) return timeline;

  const updatedClip: TimelineClip = { ...movingClip, startFrame: clampedStart };

  return {
    ...timeline,
    tracks: timeline.tracks.map((track) => {
      const without = track.clips.filter((c) => c.id !== clipId);
      if (track.id === targetTrackId) {
        return {
          ...track,
          clips: [...without, updatedClip].sort((a, b) => a.startFrame - b.startFrame),
        };
      }
      return { ...track, clips: without };
    }),
  };
}

export function splitClipAtFrame(
  timeline: TimelineDocument,
  clipId: string,
  splitFrame: number,
): TimelineDocument {
  const roundedSplit = Math.round(splitFrame);
  return {
    ...timeline,
    tracks: timeline.tracks.map((track) => {
      if (track.locked) return track;
      const idx = track.clips.findIndex((c) => c.id === clipId);
      if (idx === -1) return track;

      const clip = track.clips[idx];
      const clipEnd = getClipEndFrame(clip);
      if (roundedSplit <= clip.startFrame || roundedSplit > clipEnd) {
        return track;
      }

      const timelineOffset = roundedSplit - clip.startFrame;
      const speed = Math.max(0.25, Math.min(4, clip.speed || 1));
      const sourceSplitDelta = Math.max(1, Math.round(timelineOffset * speed));
      const firstOut = Math.min(clip.sourceOutFrame - 1, clip.sourceInFrame + sourceSplitDelta - 1);
      if (firstOut < clip.sourceInFrame || firstOut >= clip.sourceOutFrame) {
        return track;
      }

      const leftClip: TimelineClip = {
        ...clip,
        sourceOutFrame: firstOut,
      };
      const rightClip: TimelineClip = {
        ...clip,
        id: createId('clip'),
        name: `${clip.name} (2)`,
        startFrame: roundedSplit,
        sourceInFrame: firstOut + 1,
        keyframes: [],
      };

      const nextClips = [...track.clips];
      nextClips.splice(idx, 1, leftClip, rightClip);
      return { ...track, clips: nextClips };
    }),
  };
}

export function trimClipEdge(
  timeline: TimelineDocument,
  clipId: string,
  edge: 'left' | 'right',
  deltaFrames: number,
  maxSourceFrames?: number,
): TimelineDocument {
  const delta = Math.round(deltaFrames);
  if (delta === 0) return timeline;

  return {
    ...timeline,
    tracks: timeline.tracks.map((track) => {
      if (track.locked) return track;
      return {
        ...track,
        clips: track.clips.map((clip) => {
          if (clip.id !== clipId) return clip;
          if (edge === 'left') {
            const maxAdvance = clip.sourceOutFrame - clip.sourceInFrame;
            const minRetreat = -Math.min(clip.startFrame, clip.sourceInFrame);
            const clampedDelta = Math.max(minRetreat, Math.min(maxAdvance, delta));
            return {
              ...clip,
              startFrame: Math.max(0, clip.startFrame + clampedDelta),
              sourceInFrame: Math.max(0, clip.sourceInFrame + clampedDelta),
            };
          } else {
            const minOut = clip.sourceInFrame;
            const maxOut = maxSourceFrames ? Math.max(minOut, maxSourceFrames - 1) : clip.sourceOutFrame + 36000;
            const nextOut = Math.max(minOut, Math.min(maxOut, clip.sourceOutFrame + delta));
            return {
              ...clip,
              sourceOutFrame: nextOut,
            };
          }
        }),
      };
    }),
  };
}

export function updateClipProperties(
  timeline: TimelineDocument,
  clipId: string,
  patch: Omit<Partial<TimelineClip>, 'transform' | 'colorGrade' | 'chromaKey'> & {
    transform?: Partial<ClipTransform>;
    colorGrade?: Partial<ClipColorGrade>;
    chromaKey?: Partial<TimelineClip['chromaKey']>;
  },
): TimelineDocument {
  return {
    ...timeline,
    tracks: timeline.tracks.map((track) => ({
      ...track,
      clips: track.clips.map((clip) => {
        if (clip.id !== clipId) return clip;
        return {
          ...clip,
          ...patch,
          transform: patch.transform ? { ...clip.transform, ...patch.transform } : clip.transform,
          colorGrade: patch.colorGrade
            ? normalizeColorGrade({ ...clip.colorGrade, ...patch.colorGrade })
            : clip.colorGrade,
          chromaKey: patch.chromaKey ? { ...clip.chromaKey, ...patch.chromaKey } : clip.chromaKey,
        };
      }),
    })),
  };
}

export function addTrackToTimeline(timeline: TimelineDocument, type: TrackType): TimelineDocument {
  const countOfType = timeline.tracks.filter((t) => t.type === type).length + 1;
  const label = type === 'video' ? `Video ${countOfType}` : type === 'overlay' ? `Overlay ${countOfType}` : `Audio ${countOfType}`;
  const newTrack: TimelineTrack = {
    id: createId(`track-${type}`),
    name: label,
    type,
    order: timeline.tracks.length,
    muted: false,
    locked: false,
    visible: true,
    clips: [],
  };
  return {
    ...timeline,
    tracks: [...timeline.tracks, newTrack],
  };
}

export function formatSrtTimestamp(seconds: number): string {
  const safeMs = Math.max(0, Math.round(seconds * 1000));
  const ms = safeMs % 1000;
  const totalSec = Math.floor(safeMs / 1000);
  const s = totalSec % 60;
  const m = Math.floor(totalSec / 60) % 60;
  const h = Math.floor(totalSec / 3600);
  const pad2 = (n: number) => String(n).padStart(2, '0');
  const pad3 = (n: number) => String(n).padStart(3, '0');
  return `${pad2(h)}:${pad2(m)}:${pad2(s)},${pad3(ms)}`;
}

export function buildSrtFromSegments(segments: AiCaptionSegment[], frameRate: number): string {
  return segments
    .map((seg, idx) => {
      const startSec = framesToSeconds(seg.startFrame, frameRate);
      const endSec = framesToSeconds(seg.startFrame + Math.max(1, seg.durationFrames), frameRate);
      return `${idx + 1}\n${formatSrtTimestamp(startSec)} --> ${formatSrtTimestamp(endSec)}\n${seg.text.trim()}\n`;
    })
    .join('\n');
}

export function applyAiEditOperations(
  timeline: TimelineDocument,
  operations: AiEditOperation[],
): TimelineDocument {
  let next = timeline;
  for (const op of operations) {
    if (op.type === 'add_title') {
      let overlayTrack = next.tracks.find((t) => t.type === 'overlay' && !t.locked);
      if (!overlayTrack) {
        next = addTrackToTimeline(next, 'overlay');
        overlayTrack = next.tracks[next.tracks.length - 1];
      }
      const titleClip = createDefaultClip({
        name: op.text.slice(0, 32) || 'Title',
        kind: 'title',
        assetId: null,
        startFrame: Math.max(0, Math.round(op.startFrame)),
        sourceInFrame: 0,
        sourceOutFrame: Math.max(1, Math.round(op.durationFrames) - 1),
        fadeInFrames: 6,
        fadeOutFrames: 6,
        title: {
          text: op.text,
          fontSize: op.stylePreset === 'bold-center' ? 56 : op.stylePreset === 'lower-third' ? 32 : 44,
          colorHex: '#FFFFFF',
          backgroundHex: op.stylePreset === 'lower-third' ? '#0F172ACC' : '#00000000',
          stylePreset: op.stylePreset,
        },
      });
      next = {
        ...next,
        tracks: next.tracks.map((t) =>
          t.id === overlayTrack!.id ? { ...t, clips: [...t.clips, titleClip] } : t,
        ),
      };
    } else if (op.type === 'set_clip_transform') {
      next = updateClipProperties(next, op.clipId, { transform: op.transform });
    } else if (op.type === 'set_clip_color') {
      next = updateClipProperties(next, op.clipId, { colorGrade: op.colorGrade });
    } else if (op.type === 'set_clip_fades') {
      next = updateClipProperties(next, op.clipId, {
        fadeInFrames: Math.max(0, Math.round(op.fadeInFrames)),
        fadeOutFrames: Math.max(0, Math.round(op.fadeOutFrames)),
      });
    } else if (op.type === 'apply_motion_preset') {
      next = applyMotionPresetToClip(next, op.clipId, op.presetId);
    } else if (op.type === 'trim_clip') {
      next = {
        ...next,
        tracks: next.tracks.map((t) => ({
          ...t,
          clips: t.clips.map((c) =>
            c.id === op.clipId && op.sourceOutFrame >= op.sourceInFrame && op.sourceInFrame >= 0
              ? { ...c, sourceInFrame: Math.round(op.sourceInFrame), sourceOutFrame: Math.round(op.sourceOutFrame) }
              : c,
          ),
        })),
      };
    } else if (op.type === 'split_clip') {
      next = splitClipAtFrame(next, op.clipId, op.frame);
    }
  }
  return next;
}

export function buildAtempoFilters(speed: number): string[] {
  const clamped = Math.max(0.25, Math.min(4, Number.isFinite(speed) ? speed : 1));
  if (Math.abs(clamped - 1) <= 0.01) return [];
  const filters: string[] = [];
  let remaining = clamped;
  while (remaining < 0.5) {
    filters.push('atempo=0.5');
    remaining /= 0.5;
  }
  while (remaining > 2.0) {
    filters.push('atempo=2.0');
    remaining /= 2.0;
  }
  if (Math.abs(remaining - 1) > 0.005) {
    filters.push(`atempo=${remaining.toFixed(4)}`);
  }
  return filters;
}

export function evaluateAudioVolumeAtFrame(
  clip: Pick<TimelineClip, 'startFrame' | 'sourceInFrame' | 'sourceOutFrame' | 'speed' | 'volume' | 'fadeInFrames' | 'fadeOutFrames'>,
  timelineFrame: number,
  trackMuted = false,
): number {
  if (trackMuted) return 0;
  const baseVol = Math.max(0, Math.min(1, Number.isFinite(clip.volume) ? clip.volume : 1));
  if (baseVol <= 0) return 0;
  const dur = getClipDurationFrames(clip);
  if (timelineFrame < clip.startFrame || timelineFrame >= clip.startFrame + dur) {
    return 0;
  }
  const localFrame = timelineFrame - clip.startFrame;
  let gain = baseVol;
  if (clip.fadeInFrames > 0 && localFrame < clip.fadeInFrames) {
    gain *= Math.max(0, (localFrame + 1) / clip.fadeInFrames);
  }
  const framesFromEnd = dur - 1 - localFrame;
  if (clip.fadeOutFrames > 0 && framesFromEnd < clip.fadeOutFrames) {
    gain *= Math.max(0, (framesFromEnd + 1) / clip.fadeOutFrames);
  }
  return Number(Math.max(0, Math.min(1, gain)).toFixed(3));
}

export function appendAssetClipToTimeline(
  timeline: TimelineDocument,
  asset: {
    id: string;
    originalFilename: string;
    mimeType: string;
    durationSeconds?: number | null;
  },
  preferredType?: TrackType,
): { timeline: TimelineDocument; clipId: string } {
  const targetType: TrackType =
    preferredType ||
    (asset.mimeType.startsWith('audio/')
      ? 'audio'
      : asset.mimeType.startsWith('image/')
        ? 'overlay'
        : 'video');

  const fps = timeline.sequence.frameRate || 30;
  const durationFrames =
    asset.durationSeconds && asset.durationSeconds > 0
      ? Math.max(15, Math.round(asset.durationSeconds * fps))
      : Math.round(fps * 4);

  let nextTimeline = timeline;
  let track = nextTimeline.tracks.find((t) => t.type === targetType && !t.locked);
  if (!track) {
    nextTimeline = addTrackToTimeline(nextTimeline, targetType);
    track = nextTimeline.tracks[nextTimeline.tracks.length - 1];
  }

  const lastEnd = track.clips.reduce(
    (max, c) => Math.max(max, c.startFrame + getClipDurationFrames(c)),
    0,
  );

  const clip = createDefaultClip({
    name: asset.originalFilename,
    kind: 'media',
    assetId: asset.id,
    startFrame: lastEnd,
    sourceInFrame: 0,
    sourceOutFrame: durationFrames - 1,
  });

  return {
    clipId: clip.id,
    timeline: {
      ...nextTimeline,
      tracks: nextTimeline.tracks.map((t) =>
        t.id === track!.id ? { ...t, clips: [...t.clips, clip] } : t,
      ),
    },
  };
}

export function packTrackGaps(timeline: TimelineDocument): TimelineDocument {
  return {
    ...timeline,
    tracks: timeline.tracks.map((track) => {
      if (track.locked || track.clips.length === 0) return track;
      const ordered = [...track.clips].sort((a, b) => a.startFrame - b.startFrame);
      let cursor = 0;
      const packed = ordered.map((clip) => {
        const nextClip = clip.startFrame === cursor ? clip : { ...clip, startFrame: cursor };
        cursor += getClipDurationFrames(clip);
        return nextClip;
      });
      return { ...track, clips: packed };
    }),
  };
}

export function autoPolishClipPatch(clip: TimelineClip, fps = 30): Partial<TimelineClip> {
  const dur = getClipDurationFrames(clip);
  const idealFade = Math.max(2, Math.min(Math.round(fps * 0.4), Math.floor(dur / 4)));
  const fadeInFrames = clip.fadeInFrames > 0 ? clip.fadeInFrames : dur >= 12 ? idealFade : 0;
  const fadeOutFrames = clip.fadeOutFrames > 0 ? clip.fadeOutFrames : dur >= 12 ? idealFade : 0;
  const isNeutralColor =
    clip.colorGrade.brightness === 0 &&
    clip.colorGrade.contrast === 1 &&
    clip.colorGrade.saturation === 1 &&
    !clip.colorGrade.lutId;

  return {
    fadeInFrames,
    fadeOutFrames,
    volume: clip.volume > 1 ? 0.95 : clip.volume === 0 ? 0 : Math.min(1, clip.volume),
    ...(clip.kind === 'media' && isNeutralColor ? { colorGrade: autoBalanceColorGrade(null) } : {}),
  };
}

export function autoAssembleAssetsToTimeline(
  timeline: TimelineDocument,
  assets: Array<{
    id: string;
    originalFilename: string;
    mimeType: string;
    durationSeconds?: number | null;
  }>,
): { timeline: TimelineDocument; addedCount: number } {
  const existingIds = new Set<string>();
  for (const track of timeline.tracks) {
    for (const clip of track.clips) {
      if (clip.assetId) existingIds.add(clip.assetId);
    }
  }

  const missing = assets.filter((a) => !existingIds.has(a.id));
  if (missing.length === 0) {
    return { timeline: packTrackGaps(timeline), addedCount: 0 };
  }

  // Place visuals first, then audio layers
  const sorted = [...missing].sort((a, b) => {
    const aAudio = a.mimeType.startsWith('audio/') ? 1 : 0;
    const bAudio = b.mimeType.startsWith('audio/') ? 1 : 0;
    return aAudio - bAudio;
  });

  let next = timeline;
  const fps = timeline.sequence.frameRate || 30;
  for (const asset of sorted) {
    const res = appendAssetClipToTimeline(next, asset);
    next = res.timeline;
    const isVisual = !asset.mimeType.startsWith('audio/');
    const targetClip = next.tracks.flatMap((t) => t.clips).find((c) => c.id === res.clipId);
    if (targetClip) {
      next = updateClipProperties(next, res.clipId, autoPolishClipPatch(targetClip, fps));
      if (isVisual && asset.mimeType.startsWith('image/')) {
        next = applyMotionPresetToClip(next, res.clipId, 'ken-burns-in');
      }
    }
  }

  return {
    timeline: packTrackGaps(next),
    addedCount: sorted.length,
  };
}

export function autoGradeAllClipsInTimeline(timeline: TimelineDocument): TimelineDocument {
  const balanced = autoBalanceColorGrade(null);
  return {
    ...timeline,
    tracks: timeline.tracks.map((track) => {
      if (track.locked || track.type === 'audio') return track;
      return {
        ...track,
        clips: track.clips.map((clip) =>
          clip.kind === 'media'
            ? { ...clip, colorGrade: normalizeColorGrade(balanced) }
            : clip,
        ),
      };
    }),
  };
}

export function assembleShotPlanToTimeline(
  timeline: TimelineDocument,
  shots: Array<{
    title: string;
    durationSeconds: number;
    assetId?: string | null;
    mimeType?: string;
    motionPreset?: MotionPresetId;
    lowerThirdText?: string;
    transitionType?: ClipTransitionType;
    transitionFrames?: number;
  }>,
  options?: { duckMusicUnderVoice?: boolean },
): TimelineDocument {
  const fps = timeline.sequence.frameRate || 30;
  let next: TimelineDocument = {
    ...timeline,
    sequence: {
      ...timeline.sequence,
      ...(options?.duckMusicUnderVoice !== undefined
        ? { duckMusicUnderVoice: options.duckMusicUnderVoice }
        : {}),
    },
  };

  let videoTrack = next.tracks.find((t) => t.type === 'video' && !t.locked);
  if (!videoTrack) {
    next = addTrackToTimeline(next, 'video');
    videoTrack = next.tracks[next.tracks.length - 1];
  }
  let overlayTrack = next.tracks.find((t) => t.type === 'overlay' && !t.locked);
  if (!overlayTrack) {
    next = addTrackToTimeline(next, 'overlay');
    overlayTrack = next.tracks[next.tracks.length - 1];
  }

  let cursor = videoTrack.clips.reduce(
    (max, c) => Math.max(max, c.startFrame + getClipDurationFrames(c)),
    0,
  );

  for (const shot of shots) {
    const durFrames = Math.max(Math.round(fps * 1.5), Math.round(shot.durationSeconds * fps));
    const transType = shot.transitionType ?? 'crossfade';
    const transFrames = transType === 'cut' ? 0 : Math.min(Math.floor(durFrames / 3), shot.transitionFrames ?? 12);

    if (shot.assetId) {
      const clip = createDefaultClip({
        name: shot.title.slice(0, 48),
        kind: 'media',
        assetId: shot.assetId,
        startFrame: cursor,
        sourceInFrame: 0,
        sourceOutFrame: durFrames - 1,
        fadeInFrames: Math.min(8, Math.floor(durFrames / 4)),
        fadeOutFrames: Math.min(8, Math.floor(durFrames / 4)),
        transitionIn: { type: transType, durationFrames: transFrames },
      });
      next = {
        ...next,
        tracks: next.tracks.map((t) =>
          t.id === videoTrack!.id ? { ...t, clips: [...t.clips, clip] } : t,
        ),
      };
      if (shot.motionPreset) {
        next = applyMotionPresetToClip(next, clip.id, shot.motionPreset);
      }
    }

    if (shot.lowerThirdText?.trim()) {
      const titleDur = Math.max(24, Math.min(durFrames, Math.round(fps * 3.5)));
      const titleClip = createDefaultClip({
        name: shot.lowerThirdText.slice(0, 32),
        kind: 'title',
        assetId: null,
        startFrame: cursor + Math.min(6, Math.floor(durFrames / 6)),
        sourceInFrame: 0,
        sourceOutFrame: titleDur - 1,
        fadeInFrames: 6,
        fadeOutFrames: 6,
        title: {
          text: shot.lowerThirdText.trim().slice(0, 100),
          fontSize: 34,
          colorHex: '#FFFFFF',
          backgroundHex: '#0F172ACC',
          stylePreset: 'lower-third',
        },
      });
      next = {
        ...next,
        tracks: next.tracks.map((t) =>
          t.id === overlayTrack!.id ? { ...t, clips: [...t.clips, titleClip] } : t,
        ),
      };
    }

    cursor += durFrames;
  }

  return next;
}

export function rippleDeleteClipFromTimeline(
  timeline: TimelineDocument,
  clipId: string,
): TimelineDocument {
  let deleted = false;
  const nextTracks = timeline.tracks.map((track) => {
    if (track.locked) return track;
    const target = track.clips.find((c) => c.id === clipId);
    if (!target) return track;
    deleted = true;
    const removedDuration = getClipDurationFrames(target);
    const removedStart = target.startFrame;
    const remaining = track.clips
      .filter((c) => c.id !== clipId)
      .map((clip) =>
        clip.startFrame > removedStart
          ? { ...clip, startFrame: Math.max(0, clip.startFrame - removedDuration) }
          : clip,
      )
      .sort((a, b) => a.startFrame - b.startFrame);
    return { ...track, clips: remaining };
  });

  if (!deleted) return timeline;
  return {
    ...timeline,
    tracks: nextTracks,
  };
}

export function placeAssetOnTrackAtFrame(
  timeline: TimelineDocument,
  asset: {
    id: string;
    originalFilename: string;
    mimeType: string;
    durationSeconds?: number | null;
  },
  targetTrackId: string,
  startFrame: number,
): { timeline: TimelineDocument; clipId: string | null } {
  const targetTrack = timeline.tracks.find((t) => t.id === targetTrackId);
  if (!targetTrack || targetTrack.locked) {
    return { timeline, clipId: null };
  }

  const fps = timeline.sequence.frameRate || 30;
  const durationFrames =
    asset.durationSeconds && asset.durationSeconds > 0
      ? Math.max(15, Math.round(asset.durationSeconds * fps))
      : Math.round(fps * 4);
  const clampedStart = Math.max(0, Math.round(startFrame));

  const clip = createDefaultClip({
    name: asset.originalFilename,
    kind: 'media',
    assetId: asset.id,
    startFrame: clampedStart,
    sourceInFrame: 0,
    sourceOutFrame: durationFrames - 1,
  });

  return {
    clipId: clip.id,
    timeline: {
      ...timeline,
      tracks: timeline.tracks.map((t) =>
        t.id === targetTrackId
          ? {
              ...t,
              clips: [...t.clips, clip].sort((a, b) => a.startFrame - b.startFrame),
            }
          : t,
      ),
    },
  };
}

export function reframeTimelineAspectRatio(
  timeline: TimelineDocument,
  width: number,
  height: number,
  autoReframe = true,
): TimelineDocument {
  const nextWidth = Math.max(320, Math.min(3840, Math.round(width)));
  const nextHeight = Math.max(320, Math.min(2160, Math.round(height)));
  const prevWidth = Math.max(1, timeline.sequence.width || 1280);
  const prevHeight = Math.max(1, timeline.sequence.height || 720);

  if (nextWidth === prevWidth && nextHeight === prevHeight) {
    return timeline;
  }

  const prevRatio = prevWidth / prevHeight;
  const nextRatio = nextWidth / nextHeight;
  const ratioDiff = Math.abs(prevRatio - nextRatio);
  const xRatio = nextWidth / prevWidth;
  const yRatio = nextHeight / prevHeight;
  const coverBoost =
    autoReframe && ratioDiff > 0.15
      ? Number(
          Math.min(
            1.6,
            Math.max(1, prevRatio > nextRatio ? prevRatio / nextRatio : nextRatio / prevRatio),
          ).toFixed(3),
        )
      : 1;

  return {
    ...timeline,
    sequence: {
      ...timeline.sequence,
      width: nextWidth,
      height: nextHeight,
    },
    tracks: timeline.tracks.map((track) => {
      if (track.type === 'audio' || track.locked) return track;
      return {
        ...track,
        clips: track.clips.map((clip) => {
          const scaledTransform: ClipTransform = {
            ...clip.transform,
            x: Math.round(clip.transform.x * xRatio),
            y: Math.round(clip.transform.y * yRatio),
            ...(autoReframe && clip.kind === 'media' && coverBoost > 1
              ? {
                  scaleX: Number(Math.min(2.5, Math.max(clip.transform.scaleX, coverBoost * 0.85)).toFixed(3)),
                  scaleY: Number(Math.min(2.5, Math.max(clip.transform.scaleY, coverBoost * 0.85)).toFixed(3)),
                }
              : {}),
          };
          const scaledTitle =
            clip.title && autoReframe
              ? {
                  ...clip.title,
                  fontSize: Math.max(18, Math.min(72, Math.round(clip.title.fontSize * Math.min(xRatio, yRatio)))),
                }
              : clip.title;
          return {
            ...clip,
            transform: scaledTransform,
            ...(scaledTitle ? { title: scaledTitle } : {}),
          };
        }),
      };
    }),
  };
}

export function syncReviewMarkersToTimeline(
  timeline: TimelineDocument,
  comments: Array<{
    id: string;
    authorName?: string;
    frame?: number;
    timecodeSeconds?: number;
    note?: string;
    text?: string;
    body?: string;
  }>,
): TimelineDocument {
  const fps = timeline.sequence.frameRate || 30;
  const existing = timeline.markers ?? [];
  const merged = new Map<string, TimelineMarker>();

  for (const m of existing) {
    merged.set(m.id, m);
  }

  for (const c of comments) {
    const markerId = `review-${c.id}`;
    const rawNote = (c.note ?? c.text ?? c.body ?? '').trim();
    if (!rawNote) continue;
    const frame =
      typeof c.frame === 'number' && Number.isFinite(c.frame)
        ? Math.max(0, Math.round(c.frame))
        : Math.max(0, Math.round((c.timecodeSeconds ?? 0) * fps));
    merged.set(markerId, {
      id: markerId,
      frame,
      label: rawNote.slice(0, 90),
      ...(c.authorName ? { author: c.authorName } : {}),
      colorHex: '#f59e0b',
    });
  }

  const nextMarkers = Array.from(merged.values()).sort((a, b) => a.frame - b.frame);
  return {
    ...timeline,
    markers: nextMarkers,
  };
}

export function isVoiceClipOrTrack(trackName: string, clipName: string): boolean {
  return /(voice|voiceover|vo\b|narrat|dialog|speech|host|mic)/i.test(`${trackName} ${clipName}`);
}

export function evaluateMusicDuckingFactor(
  timeline: TimelineDocument,
  timelineFrame: number,
  audioClipId: string,
): number {
  if (!timeline.sequence.duckMusicUnderVoice) return 1;

  let targetClip: TimelineClip | null = null;
  let targetTrackName = '';
  let voiceActiveNow = false;

  for (const track of timeline.tracks) {
    if (track.muted) continue;
    for (const clip of track.clips) {
      if (clip.id === audioClipId) {
        targetClip = clip;
        targetTrackName = track.name;
      }
      const dur = getClipDurationFrames(clip);
      const activeHere = timelineFrame >= clip.startFrame && timelineFrame < clip.startFrame + dur;
      if (
        activeHere &&
        (track.type === 'audio' || clip.kind === 'media') &&
        isVoiceClipOrTrack(track.name, clip.name)
      ) {
        voiceActiveNow = true;
      }
    }
  }

  if (!voiceActiveNow || !targetClip) return 1;
  if (isVoiceClipOrTrack(targetTrackName, targetClip.name)) return 1;
  return 0.42;
}


