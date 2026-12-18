import { create } from 'zustand';
import { api } from '../lib/api';
import {
  BUILTIN_WORKFLOW_TEMPLATES,
  DEFAULT_PRODUCTION_BIBLE,
  normalizeProductionBible,
  resolveBrandTitleStyle,
  type ProductionBible,
  type WorkflowPipeline,
} from '../lib/workflows';
import {
  COLOR_LUT_PRESETS,
  addTrackToTimeline,
  appendAssetClipToTimeline,
  applyAiEditOperations,
  applyMotionPresetToClip,
  autoAssembleAssetsToTimeline,
  autoGradeAllClipsInTimeline,
  autoPolishClipPatch,
  createDefaultClip,
  createDefaultTimeline,
  duplicateClipInTimeline,
  getClipDurationFrames,
  moveClipToFrame,
  packTrackGaps,
  placeAssetOnTrackAtFrame,
  reframeTimelineAspectRatio,
  removeClipKeyframe,
  rippleDeleteClipFromTimeline,
  snapFrameToTargets,
  splitClipAtFrame,
  syncReviewMarkersToTimeline,
  trimClipEdge,
  updateClipProperties,
  upsertClipKeyframe,
} from '../lib/timeline';
import type {
  AiEditOperation,
  ClipColorGrade,
  ClipTransform,
  KeyframeProperty,
  MediaAssetRecord,
  MotionPresetId,
  ProjectRecord,
  TimelineClip,
  TimelineDocument,
  TrackType,
} from '../types/studio';

export type SaveStatus = 'saved' | 'saving' | 'unsaved' | 'error';

interface EditorState {
  project: ProjectRecord | null;
  timeline: TimelineDocument;
  assets: MediaAssetRecord[];
  bible: ProductionBible;
  pipelines: WorkflowPipeline[];
  selectedClipId: string | null;
  playheadFrame: number;
  isPlaying: boolean;
  playbackSpeed: 0.5 | 1 | 2;
  snapEnabled: boolean;
  zoomPxPerFrame: number;
  undoStack: TimelineDocument[];
  redoStack: TimelineDocument[];
  saveStatus: SaveStatus;
  saveError: string | null;
  loading: boolean;
  loadError: string | null;

  loadProjectWorkspace: (projectId: string) => Promise<void>;
  refreshAssets: (projectId?: string) => Promise<void>;
  setBible: (nextBible: ProductionBible) => void;
  refreshWorkspaceRules: () => Promise<void>;
  setPlayheadFrame: (frame: number) => void;
  setIsPlaying: (playing: boolean) => void;
  setPlaybackSpeed: (speed: 0.5 | 1 | 2) => void;
  toggleSnap: () => void;
  setZoom: (pxPerFrame: number) => void;
  selectClip: (clipId: string | null) => void;

  commitTimelineChange: (updater: (prev: TimelineDocument) => TimelineDocument) => void;
  addMediaClipToTrack: (asset: MediaAssetRecord, trackType?: TrackType) => void;
  addTitleClip: (text: string, stylePreset?: 'cinematic-clean' | 'lower-third' | 'bold-center') => void;
  addTrack: (type: TrackType) => void;
  toggleTrackFlag: (trackId: string, flag: 'muted' | 'locked' | 'visible') => void;
  moveClip: (clipId: string, targetTrackId: string, startFrame: number) => void;
  nudgeClip: (clipId: string, deltaFrames: number) => void;
  splitSelectedOrAtPlayhead: (clipId?: string) => void;
  duplicateSelectedOrClip: (clipId?: string) => void;
  trimClip: (clipId: string, edge: 'left' | 'right', deltaFrames: number) => void;
  trimClipEdgeToPlayhead: (clipId: string, edge: 'left' | 'right') => void;
  selectAdjacentClip: (direction: -1 | 1) => void;
  deleteClip: (clipId: string) => void;
  rippleDeleteClip: (clipId: string) => void;
  dropAssetOnTrack: (assetId: string, trackId: string, startFrame: number) => void;
  reframeSequence: (width: number, height: number, autoReframe?: boolean) => void;
  syncReviewMarkers: (
    comments: Array<{
      id: string;
      authorName?: string;
      frame?: number;
      timecodeSeconds?: number;
      note?: string;
      text?: string;
      body?: string;
    }>,
  ) => void;
  removeTimelineMarker: (markerId: string) => void;
  updateSelectedClip: (
    patch: Omit<Partial<TimelineClip>, 'transform' | 'colorGrade' | 'chromaKey'> & {
      transform?: Partial<ClipTransform>;
      colorGrade?: Partial<ClipColorGrade>;
      chromaKey?: Partial<TimelineClip['chromaKey']>;
    },
  ) => void;
  upsertSelectedKeyframe: (property: KeyframeProperty, value: number) => void;
  removeSelectedKeyframe: (keyframeId: string) => void;
  applyMotionPresetToSelected: (presetId: MotionPresetId) => void;
  applyAiPlan: (operations: AiEditOperation[]) => void;
  autoAlignAllTracks: () => void;
  autoAssembleAssets: () => number;
  autoPolishSelectedClip: () => void;
  autoGradeAllClips: () => void;
  setSequenceDuckMusic: (enabled: boolean) => void;
  replaceProjectFromRestore: (project: ProjectRecord) => void;

  undo: () => void;
  redo: () => void;
  saveNow: () => Promise<void>;
}

let autosaveTimer: ReturnType<typeof setTimeout> | null = null;

function scheduleAutosave(get: () => EditorState) {
  if (autosaveTimer) clearTimeout(autosaveTimer);
  autosaveTimer = setTimeout(() => {
    void get().saveNow();
  }, 900);
}

export const useEditorStore = create<EditorState>((set, get) => ({
  project: null,
  timeline: createDefaultTimeline(),
  assets: [],
  bible: DEFAULT_PRODUCTION_BIBLE,
  pipelines: BUILTIN_WORKFLOW_TEMPLATES,
  selectedClipId: null,
  playheadFrame: 0,
  isPlaying: false,
  playbackSpeed: 1,
  snapEnabled: true,
  zoomPxPerFrame: 2.5,
  undoStack: [],
  redoStack: [],
  saveStatus: 'saved',
  saveError: null,
  loading: false,
  loadError: null,

  loadProjectWorkspace: async (projectId) => {
    set({ loading: true, loadError: null, isPlaying: false, undoStack: [], redoStack: [], selectedClipId: null });
    try {
      const [projRes, assetsRes, bibleRes, workflowsRes] = await Promise.all([
        api.getProject(projectId),
        api.listAssets(projectId),
        api.getBible().catch(() => ({ bible: DEFAULT_PRODUCTION_BIBLE })),
        api.getWorkflows().catch(() => ({ pipelines: BUILTIN_WORKFLOW_TEMPLATES })),
      ]);
      set({
        project: projRes.project,
        timeline: projRes.project.timelineJson,
        assets: assetsRes.assets,
        bible: normalizeProductionBible(bibleRes.bible),
        pipelines: workflowsRes.pipelines.length > 0 ? workflowsRes.pipelines : BUILTIN_WORKFLOW_TEMPLATES,
        playheadFrame: projRes.project.timelineJson.playheadFrame || 0,
        saveStatus: 'saved',
        loading: false,
      });
    } catch (err) {
      set({
        loading: false,
        loadError: err instanceof Error ? err.message : 'Failed to load project',
      });
    }
  },

  refreshAssets: async (projectId) => {
    const res = await api.listAssets(projectId);
    set({ assets: res.assets });
  },

  setBible: (nextBible) => set({ bible: normalizeProductionBible(nextBible) }),

  refreshWorkspaceRules: async () => {
    try {
      const [bibleRes, workflowsRes] = await Promise.all([
        api.getBible().catch(() => ({ bible: DEFAULT_PRODUCTION_BIBLE })),
        api.getWorkflows().catch(() => ({ pipelines: BUILTIN_WORKFLOW_TEMPLATES })),
      ]);
      set({
        bible: normalizeProductionBible(bibleRes.bible),
        pipelines: workflowsRes.pipelines.length > 0 ? workflowsRes.pipelines : BUILTIN_WORKFLOW_TEMPLATES,
      });
    } catch {
      // keep cached rules
    }
  },

  setPlayheadFrame: (frame) => {
    const clamped = Math.max(0, Math.round(frame));
    set({ playheadFrame: clamped });
  },

  setIsPlaying: (playing) => set({ isPlaying: playing }),

  setPlaybackSpeed: (playbackSpeed) => set({ playbackSpeed }),

  toggleSnap: () => set((s) => ({ snapEnabled: !s.snapEnabled })),

  setZoom: (pxPerFrame) => set({ zoomPxPerFrame: Math.max(0.5, Math.min(10, pxPerFrame)) }),

  selectClip: (clipId) => set({ selectedClipId: clipId }),

  commitTimelineChange: (updater) => {
    const prev = get().timeline;
    const next = updater(prev);
    if (next === prev) return;
    set((state) => ({
      timeline: next,
      undoStack: [...state.undoStack.slice(-29), prev],
      redoStack: [],
      saveStatus: 'unsaved',
      saveError: null,
    }));
    scheduleAutosave(get);
  },

  addMediaClipToTrack: (asset, preferredType) => {
    let createdId = '';
    get().commitTimelineChange((prev) => {
      const res = appendAssetClipToTimeline(prev, asset, preferredType);
      createdId = res.clipId;
      return res.timeline;
    });
    if (createdId) set({ selectedClipId: createdId });
  },

  addTitleClip: (text, stylePreset = 'cinematic-clean') => {
    const fps = get().timeline.sequence.frameRate || 30;
    const playhead = get().playheadFrame;
    const bible = get().bible;
    const brandStyle = resolveBrandTitleStyle(stylePreset, bible);
    let createdId = '';
    get().commitTimelineChange((prev) => {
      let track = prev.tracks.find((t) => t.type === 'overlay' && !t.locked);
      let next = prev;
      if (!track) {
        next = addTrackToTimeline(prev, 'overlay');
        track = next.tracks[next.tracks.length - 1];
      }
      const clip = createDefaultClip({
        name: text.slice(0, 28) || 'Title Overlay',
        kind: 'title',
        assetId: null,
        startFrame: playhead,
        sourceInFrame: 0,
        sourceOutFrame: Math.round(fps * 3) - 1,
        fadeInFrames: 6,
        fadeOutFrames: 6,
        title: {
          text: text || bible.brandKit.brandName || 'AI Video Studio',
          fontSize: stylePreset === 'bold-center' ? 54 : stylePreset === 'lower-third' ? 32 : 42,
          colorHex: brandStyle.colorHex,
          backgroundHex: brandStyle.backgroundHex,
          stylePreset,
        },
      });
      createdId = clip.id;
      return {
        ...next,
        tracks: next.tracks.map((t) =>
          t.id === track!.id ? { ...t, clips: [...t.clips, clip] } : t,
        ),
      };
    });
    if (createdId) set({ selectedClipId: createdId });
  },

  addTrack: (type) => {
    get().commitTimelineChange((prev) => addTrackToTimeline(prev, type));
  },

  toggleTrackFlag: (trackId, flag) => {
    get().commitTimelineChange((prev) => ({
      ...prev,
      tracks: prev.tracks.map((t) => (t.id === trackId ? { ...t, [flag]: !t[flag] } : t)),
    }));
  },

  moveClip: (clipId, targetTrackId, startFrame) => {
    const snap = get().snapEnabled;
    const playhead = get().playheadFrame;
    get().commitTimelineChange((prev) => {
      const withPlayhead = { ...prev, playheadFrame: playhead };
      const finalStart = snap ? snapFrameToTargets(startFrame, withPlayhead, clipId, 8) : startFrame;
      return moveClipToFrame(prev, clipId, targetTrackId, finalStart);
    });
  },

  nudgeClip: (clipId, deltaFrames) => {
    if (!clipId || deltaFrames === 0) return;
    get().commitTimelineChange((prev) => {
      for (const track of prev.tracks) {
        if (track.locked) continue;
        const found = track.clips.find((c) => c.id === clipId);
        if (found) {
          const targetStart = Math.max(0, found.startFrame + Math.round(deltaFrames));
          return moveClipToFrame(prev, clipId, track.id, targetStart);
        }
      }
      return prev;
    });
  },

  splitSelectedOrAtPlayhead: (explicitClipId) => {
    const state = get();
    const frame = state.playheadFrame;
    let clipId = explicitClipId || state.selectedClipId;
    if (!clipId) {
      for (const track of state.timeline.tracks) {
        if (track.locked) continue;
        const underPlayhead = track.clips.find((c) => {
          const dur = getClipDurationFrames(c);
          return frame > c.startFrame && frame < c.startFrame + dur;
        });
        if (underPlayhead) {
          clipId = underPlayhead.id;
          break;
        }
      }
    }
    if (!clipId) return;
    get().commitTimelineChange((prev) => splitClipAtFrame(prev, clipId!, frame));
  },

  duplicateSelectedOrClip: (explicitClipId) => {
    const clipId = explicitClipId || get().selectedClipId;
    if (!clipId) return;
    let newId: string | null = null;
    get().commitTimelineChange((prev) => {
      const res = duplicateClipInTimeline(prev, clipId);
      newId = res.duplicatedClipId;
      return res.timeline;
    });
    if (newId) set({ selectedClipId: newId });
  },

  trimClip: (clipId, edge, deltaFrames) => {
    get().commitTimelineChange((prev) => trimClipEdge(prev, clipId, edge, deltaFrames));
  },

  trimClipEdgeToPlayhead: (clipId, edge) => {
    const playhead = get().playheadFrame;
    get().commitTimelineChange((prev) => {
      for (const track of prev.tracks) {
        if (track.locked) continue;
        const clip = track.clips.find((c) => c.id === clipId);
        if (!clip) continue;
        const dur = getClipDurationFrames(clip);
        const delta = edge === 'left' ? playhead - clip.startFrame : playhead - (clip.startFrame + dur);
        if (delta === 0) return prev;
        return trimClipEdge(prev, clipId, edge, delta);
      }
      return prev;
    });
  },

  selectAdjacentClip: (direction) => {
    const { timeline, selectedClipId } = get();
    const ordered: string[] = [];
    const sortedTracks = [...timeline.tracks].sort((a, b) => a.order - b.order);
    for (const track of sortedTracks) {
      const clips = [...track.clips].sort((a, b) => a.startFrame - b.startFrame);
      for (const clip of clips) ordered.push(clip.id);
    }
    if (ordered.length === 0) return;
    if (!selectedClipId) {
      set({ selectedClipId: direction > 0 ? ordered[0] : ordered[ordered.length - 1] });
      return;
    }
    const idx = ordered.indexOf(selectedClipId);
    if (idx === -1) {
      set({ selectedClipId: ordered[0] });
      return;
    }
    const nextIdx = (idx + direction + ordered.length) % ordered.length;
    set({ selectedClipId: ordered[nextIdx] });
  },

  deleteClip: (clipId) => {
    get().commitTimelineChange((prev) => ({
      ...prev,
      tracks: prev.tracks.map((t) =>
        t.locked ? t : { ...t, clips: t.clips.filter((c) => c.id !== clipId) },
      ),
    }));
    if (get().selectedClipId === clipId) set({ selectedClipId: null });
  },

  rippleDeleteClip: (clipId) => {
    get().commitTimelineChange((prev) => rippleDeleteClipFromTimeline(prev, clipId));
    if (get().selectedClipId === clipId) set({ selectedClipId: null });
  },

  dropAssetOnTrack: (assetId, trackId, startFrame) => {
    const asset = get().assets.find((a) => a.id === assetId);
    if (!asset) return;
    const snap = get().snapEnabled;
    const playhead = get().playheadFrame;
    let placedId: string | null = null;
    get().commitTimelineChange((prev) => {
      const targetFrame = snap
        ? snapFrameToTargets(startFrame, { ...prev, playheadFrame: playhead }, undefined, 8)
        : startFrame;
      const res = placeAssetOnTrackAtFrame(prev, asset, trackId, targetFrame);
      placedId = res.clipId;
      return res.timeline;
    });
    if (placedId) set({ selectedClipId: placedId });
  },

  reframeSequence: (width, height, autoReframe = true) => {
    get().commitTimelineChange((prev) => reframeTimelineAspectRatio(prev, width, height, autoReframe));
  },

  syncReviewMarkers: (comments) => {
    get().commitTimelineChange((prev) => syncReviewMarkersToTimeline(prev, comments));
  },

  removeTimelineMarker: (markerId) => {
    get().commitTimelineChange((prev) => ({
      ...prev,
      markers: (prev.markers ?? []).filter((m) => m.id !== markerId),
    }));
  },

  updateSelectedClip: (patch) => {
    const clipId = get().selectedClipId;
    if (!clipId) return;
    get().commitTimelineChange((prev) => updateClipProperties(prev, clipId, patch));
  },

  upsertSelectedKeyframe: (property, value) => {
    const clipId = get().selectedClipId;
    const playhead = get().playheadFrame;
    if (!clipId) return;
    get().commitTimelineChange((prev) => {
      let clipStart = 0;
      for (const t of prev.tracks) {
        const found = t.clips.find((c) => c.id === clipId);
        if (found) {
          clipStart = found.startFrame;
          break;
        }
      }
      const localFrame = Math.max(0, playhead - clipStart);
      return upsertClipKeyframe(prev, clipId, localFrame, property, value);
    });
  },

  removeSelectedKeyframe: (keyframeId) => {
    const clipId = get().selectedClipId;
    if (!clipId) return;
    get().commitTimelineChange((prev) => removeClipKeyframe(prev, clipId, keyframeId));
  },

  applyMotionPresetToSelected: (presetId) => {
    const clipId = get().selectedClipId;
    if (!clipId) return;
    get().commitTimelineChange((prev) => applyMotionPresetToClip(prev, clipId, presetId));
  },

  applyAiPlan: (operations) => {
    get().commitTimelineChange((prev) => applyAiEditOperations(prev, operations));
  },

  autoAlignAllTracks: () => {
    get().commitTimelineChange((prev) => packTrackGaps(prev));
  },

  autoAssembleAssets: () => {
    let addedCount = 0;
    const assets = get().assets;
    get().commitTimelineChange((prev) => {
      const res = autoAssembleAssetsToTimeline(prev, assets);
      addedCount = res.addedCount;
      return res.timeline;
    });
    return addedCount;
  },

  autoPolishSelectedClip: () => {
    const clipId = get().selectedClipId;
    if (!clipId) return;
    get().commitTimelineChange((prev) => {
      const found = prev.tracks.flatMap((t) => t.clips).find((c) => c.id === clipId);
      if (!found) return prev;
      const patch = autoPolishClipPatch(found, prev.sequence.frameRate || 30);
      return updateClipProperties(prev, clipId, patch);
    });
  },

  autoGradeAllClips: () => {
    const preferredLutId = get().bible.systemRules?.preferredLutId ?? null;
    const preferredPreset = preferredLutId
      ? COLOR_LUT_PRESETS.find((l) => l.id === preferredLutId) ?? null
      : null;

    get().commitTimelineChange((prev) => {
      if (!preferredPreset) {
        return autoGradeAllClipsInTimeline(prev);
      }
      return {
        ...prev,
        tracks: prev.tracks.map((tr) =>
          tr.locked || tr.type === 'audio'
            ? tr
            : {
                ...tr,
                clips: tr.clips.map((c) =>
                  c.kind === 'media'
                    ? {
                        ...c,
                        colorGrade: preferredPreset.colorGrade,
                        blurAmount: preferredPreset.blurAmount ?? c.blurAmount,
                      }
                    : c,
                ),
              },
        ),
      };
    });
  },

  setSequenceDuckMusic: (enabled) => {
    get().commitTimelineChange((prev) => ({
      ...prev,
      sequence: {
        ...prev.sequence,
        duckMusicUnderVoice: enabled,
      },
    }));
  },

  replaceProjectFromRestore: (project) => {
    set({
      project,
      timeline: project.timelineJson,
      playheadFrame: project.timelineJson.playheadFrame || 0,
      selectedClipId: null,
      undoStack: [],
      redoStack: [],
      saveStatus: 'saved',
      saveError: null,
    });
  },

  undo: () => {
    const { undoStack, timeline } = get();
    if (undoStack.length === 0) return;
    const previous = undoStack[undoStack.length - 1];
    set((state) => ({
      timeline: previous,
      undoStack: state.undoStack.slice(0, -1),
      redoStack: [...state.redoStack, timeline],
      saveStatus: 'unsaved',
    }));
    scheduleAutosave(get);
  },

  redo: () => {
    const { redoStack, timeline } = get();
    if (redoStack.length === 0) return;
    const next = redoStack[redoStack.length - 1];
    set((state) => ({
      timeline: next,
      undoStack: [...state.undoStack, timeline],
      redoStack: state.redoStack.slice(0, -1),
      saveStatus: 'unsaved',
    }));
    scheduleAutosave(get);
  },

  saveNow: async () => {
    const { project, timeline, playheadFrame } = get();
    if (!project) return;
    set({ saveStatus: 'saving', saveError: null });
    try {
      const payload: TimelineDocument = { ...timeline, playheadFrame };
      const res = await api.updateProject(project.id, { timelineJson: payload });
      set({ project: res.project, saveStatus: 'saved' });
    } catch (err) {
      set({
        saveStatus: 'error',
        saveError: err instanceof Error ? err.message : 'Autosave failed',
      });
    }
  },
}));
