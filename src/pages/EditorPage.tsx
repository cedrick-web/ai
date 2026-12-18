import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import {
  ArrowLeft,
  Box,
  Check,
  Copy,
  Download,
  ExternalLink,
  Film,
  GitBranch,
  Keyboard,
  MessageSquare,
  Palette,
  PanelLeft,
  Plus,
  Redo2,
  Save,
  Share2,
  Sliders,
  Sparkles,
  Trash2,
  Type as TypeIcon,
  Undo2,
  Upload,
  Wand2,
  X,
} from 'lucide-react';
import { InspectorPanel } from '../components/InspectorPanel';
import { PreviewPlayer } from '../components/PreviewPlayer';
import { ShortcutsModal } from '../components/ShortcutsModal';
import { ThreeStudioModal } from '../components/ThreeStudioModal';
import { TimelinePanel } from '../components/TimelinePanel';
import { api, type ProjectReviewSession } from '../lib/api';
import { isTextInputTarget } from '../lib/shortcuts';
import {
  buildStudioRouteUrl,
  parseInspectorTabParam,
  parseLeftTabParam,
} from '../lib/studioNavigation';
import { COLOR_LUT_PRESETS, getSequenceDurationFrames } from '../lib/timeline';
import {
  normalizeProductionBible,
  resolveBrandTitleStyle,
  type ProductionBible,
  type SystemTransitionType,
} from '../lib/workflows';
import { runWorkflowPipelineEndToEnd } from '../lib/workflowRunner';
import { useAuthStore } from '../stores/authStore';
import { useEditorStore } from '../stores/editorStore';
import { useStudioContextStore } from '../stores/studioContextStore';
import type { MediaAssetRecord, RenderJobRecord, TimelineClip } from '../types/studio';

const VFX_PRESETS: Array<{
  id: string;
  name: string;
  description: string;
  patch: Partial<TimelineClip>;
}> = [
  ...COLOR_LUT_PRESETS.map((lut) => ({
    id: lut.id,
    name: lut.name,
    description: lut.description,
    patch: { colorGrade: lut.colorGrade, blurAmount: lut.blurAmount ?? 0 },
  })),
  {
    id: 'soft-glow-blur',
    name: 'Soft Focus Blur',
    description: 'Subtle Gaussian blur (FFmpeg gblur)',
    patch: { blurAmount: 2.5 },
  },
  {
    id: 'green-key',
    name: 'Green Chroma Key',
    description: 'Remove green screen (#00C853) on export',
    patch: {
      chromaKey: { enabled: true, colorHex: '#00C853', similarity: 0.22, blend: 0.06 },
    },
  },
];

export function EditorPage() {
  const { projectId } = useParams<{ projectId: string }>();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const capabilities = useAuthStore((s) => s.capabilities);
  const urlClipId = searchParams.get('clipId') || '';
  const requestedInspectorTab = parseInspectorTabParam(searchParams.get('inspectorTab'));
  const requestedLeftTab = parseLeftTabParam(searchParams.get('leftTab'));

  const {
    project,
    timeline,
    assets,
    bible,
    pipelines,
    selectedClipId,
    playheadFrame,
    isPlaying,
    playbackSpeed,
    snapEnabled,
    zoomPxPerFrame,
    undoStack,
    redoStack,
    saveStatus,
    saveError,
    loading,
    loadError,
    loadProjectWorkspace,
    refreshAssets,
    setBible,
    setPlayheadFrame,
    setIsPlaying,
    setPlaybackSpeed,
    toggleSnap,
    setZoom,
    selectClip,
    addMediaClipToTrack,
    addTitleClip,
    addTrack,
    toggleTrackFlag,
    moveClip,
    nudgeClip,
    splitSelectedOrAtPlayhead,
    duplicateSelectedOrClip,
    trimClip,
    trimClipEdgeToPlayhead,
    selectAdjacentClip,
    deleteClip,
    rippleDeleteClip,
    dropAssetOnTrack,
    reframeSequence,
    syncReviewMarkers,
    updateSelectedClip,
    upsertSelectedKeyframe,
    removeSelectedKeyframe,
    applyMotionPresetToSelected,
    applyAiPlan,
    autoAlignAllTracks,
    autoAssembleAssets,
    autoPolishSelectedClip,
    autoGradeAllClips,
    setSequenceDuckMusic,
    replaceProjectFromRestore,
    undo,
    redo,
    saveNow,
  } = useEditorStore();

  const [leftTab, setLeftTab] = useState<'media' | 'titles' | 'vfx'>('media');
  const [mobileDrawer, setMobileDrawer] = useState<'none' | 'left' | 'right'>('none');
  const [titleInput, setTitleInput] = useState('AI Video Studio');
  const [titlePreset, setTitlePreset] = useState<'cinematic-clean' | 'lower-third' | 'bold-center'>('cinematic-clean');
  const [sampleGenerating, setSampleGenerating] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [leftError, setLeftError] = useState<string | null>(null);

  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [safeZones, setSafeZones] = useState(false);
  const [mutedMaster, setMutedMaster] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const [threeStudioOpen, setThreeStudioOpen] = useState(false);
  const [workflowModalOpen, setWorkflowModalOpen] = useState(false);
  const [selectedWorkflowId, setSelectedWorkflowId] = useState('');
  const [runningWorkflowOnTimeline, setRunningWorkflowOnTimeline] = useState(false);
  const [workflowRunLogs, setWorkflowRunLogs] = useState<string[]>([]);
  const [savingBibleRule, setSavingBibleRule] = useState(false);
  const [reviewOpen, setReviewOpen] = useState(false);
  const [reviewSession, setReviewSession] = useState<ProjectReviewSession | null>(null);
  const [reviewLoading, setReviewLoading] = useState(false);
  const [reviewError, setReviewError] = useState<string | null>(null);
  const [reviewCopied, setReviewCopied] = useState(false);
  const [exportPreset, setExportPreset] = useState<'draft' | 'balanced' | 'high'>('balanced');
  const [exportFormat, setExportFormat] = useState<'mp4' | 'hevc' | 'webm'>('mp4');
  const [exportReframe, setExportReframe] = useState<'sequence' | '16:9' | '9:16' | '1:1' | '21:9'>('sequence');
  const [burnInTimecode, setBurnInTimecode] = useState(false);
  const [normalizeAudio, setNormalizeAudio] = useState(true);
  const [exportJob, setExportJob] = useState<RenderJobRecord | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);

  const videoProcessingEnabled = Boolean(capabilities?.videoProcessingEnabled);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const appliedDeepLinkRef = useRef<string>('');

  useEffect(() => {
    if (projectId) {
      useStudioContextStore.getState().setActiveProjectId(projectId);
      void loadProjectWorkspace(projectId);
    }
  }, [projectId, loadProjectWorkspace]);

  // Keep shared sidebar context synced with the loaded Cloud SQL project & selected clip
  useEffect(() => {
    if (project) {
      useStudioContextStore.getState().upsertProject(project);
    }
  }, [project]);

  useEffect(() => {
    useStudioContextStore.getState().setActiveClipId(selectedClipId || '');
  }, [selectedClipId]);

  useEffect(() => {
    if (requestedLeftTab) {
      setLeftTab(requestedLeftTab);
    }
  }, [requestedLeftTab]);

  // Select deep-linked clip from Color Suite / Assets / Renders on open
  useEffect(() => {
    if (!project || !urlClipId) return;
    const key = `${project.id}:${urlClipId}`;
    if (appliedDeepLinkRef.current === key) return;
    for (const track of timeline.tracks) {
      const clip = track.clips.find((c) => c.id === urlClipId);
      if (clip) {
        appliedDeepLinkRef.current = key;
        selectClip(clip.id);
        setPlayheadFrame(clip.startFrame);
        break;
      }
    }
  }, [project, urlClipId, timeline.tracks, selectClip, setPlayheadFrame]);

  useEffect(() => {
    if (pipelines.length > 0 && !pipelines.some((p) => p.id === selectedWorkflowId)) {
      setSelectedWorkflowId(pipelines[0].id);
    }
  }, [pipelines, selectedWorkflowId]);

  useEffect(() => {
    if (bible.brandKit.brandName && titleInput === 'AI Video Studio') {
      setTitleInput(bible.brandKit.brandName);
    }
  }, [bible.brandKit.brandName]);

  // Complete NLE Keyboard Shortcuts handler matching ShortcutsModal registry
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (shortcutsOpen) {
          e.preventDefault();
          setShortcutsOpen(false);
          return;
        }
        if (exportOpen) {
          e.preventDefault();
          setExportOpen(false);
          return;
        }
        if (threeStudioOpen) {
          e.preventDefault();
          setThreeStudioOpen(false);
          return;
        }
        if (workflowModalOpen) {
          e.preventDefault();
          setWorkflowModalOpen(false);
          return;
        }
        if (reviewOpen) {
          e.preventDefault();
          setReviewOpen(false);
          return;
        }
        if (mobileDrawer !== 'none') {
          e.preventDefault();
          setMobileDrawer('none');
          return;
        }
        if (!isTextInputTarget(e.target) && useEditorStore.getState().selectedClipId) {
          e.preventDefault();
          selectClip(null);
        }
        return;
      }

      const mod = e.metaKey || e.ctrlKey;
      const key = e.key.toLowerCase();

      if (mod && key === 's') {
        e.preventDefault();
        void saveNow();
        return;
      }

      if (isTextInputTarget(e.target)) return;

      const state = useEditorStore.getState();
      const fps = state.timeline.sequence.frameRate || 30;
      const totalFrames = Math.max(fps * 3, getSequenceDurationFrames(state.timeline));

      if (e.key === '?' || (e.key === '/' && e.shiftKey)) {
        e.preventDefault();
        setShortcutsOpen((prev) => !prev);
      } else if (e.code === 'Space') {
        e.preventDefault();
        setIsPlaying(!state.isPlaying);
      } else if (mod && key === 'z') {
        e.preventDefault();
        if (e.shiftKey) redo();
        else undo();
      } else if (mod && key === 'y') {
        e.preventDefault();
        redo();
      } else if (mod && key === 'd') {
        e.preventDefault();
        duplicateSelectedOrClip();
      } else if (mod && key === 'e') {
        e.preventDefault();
        if (videoProcessingEnabled) {
          setExportJob(null);
          setExportError(null);
          setExportOpen(true);
        }
      } else if (!mod && !e.altKey) {
        if (key === 's') {
          e.preventDefault();
          splitSelectedOrAtPlayhead();
        } else if (key === 'j') {
          e.preventDefault();
          setIsPlaying(false);
          setPlayheadFrame(Math.max(0, state.playheadFrame - 10));
        } else if (key === 'k') {
          e.preventDefault();
          setIsPlaying(false);
        } else if (key === 'l') {
          e.preventDefault();
          setPlaybackSpeed(2);
          setIsPlaying(true);
        } else if (key === 'm') {
          e.preventDefault();
          setMutedMaster((prev) => !prev);
        } else if (key === 'g') {
          e.preventDefault();
          setSafeZones((prev) => !prev);
        } else if (key === 'n') {
          e.preventDefault();
          toggleSnap();
        } else if (key === 'a') {
          e.preventDefault();
          autoAlignAllTracks();
        } else if (e.key === 'ArrowLeft') {
          e.preventDefault();
          setIsPlaying(false);
          setPlayheadFrame(Math.max(0, state.playheadFrame - (e.shiftKey ? fps : 1)));
        } else if (e.key === 'ArrowRight') {
          e.preventDefault();
          setIsPlaying(false);
          setPlayheadFrame(Math.min(totalFrames, state.playheadFrame + (e.shiftKey ? fps : 1)));
        } else if (e.key === 'Home') {
          e.preventDefault();
          setIsPlaying(false);
          setPlayheadFrame(0);
        } else if (e.key === 'End') {
          e.preventDefault();
          setIsPlaying(false);
          setPlayheadFrame(totalFrames);
        } else if (e.key === 'ArrowUp') {
          e.preventDefault();
          selectAdjacentClip(-1);
        } else if (e.key === 'ArrowDown') {
          e.preventDefault();
          selectAdjacentClip(1);
        } else if (e.key === 'Delete' || e.key === 'Backspace') {
          if (state.selectedClipId) {
            e.preventDefault();
            if (e.shiftKey) rippleDeleteClip(state.selectedClipId);
            else deleteClip(state.selectedClipId);
          }
        } else if (e.key === ',' || e.key === '<') {
          if (state.selectedClipId) {
            e.preventDefault();
            nudgeClip(state.selectedClipId, e.shiftKey ? -10 : -1);
          }
        } else if (e.key === '.' || e.key === '>') {
          if (state.selectedClipId) {
            e.preventDefault();
            nudgeClip(state.selectedClipId, e.shiftKey ? 10 : 1);
          }
        } else if (e.key === '[') {
          if (state.selectedClipId) {
            e.preventDefault();
            trimClipEdgeToPlayhead(state.selectedClipId, 'left');
          }
        } else if (e.key === ']') {
          if (state.selectedClipId) {
            e.preventDefault();
            trimClipEdgeToPlayhead(state.selectedClipId, 'right');
          }
        } else if (e.key === '=' || e.key === '+') {
          e.preventDefault();
          setZoom(state.zoomPxPerFrame + 0.5);
        } else if (e.key === '-') {
          e.preventDefault();
          setZoom(state.zoomPxPerFrame - 0.5);
        } else if (e.key === '0') {
          e.preventDefault();
          setZoom(2.5);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    shortcutsOpen,
    exportOpen,
    threeStudioOpen,
    workflowModalOpen,
    reviewOpen,
    mobileDrawer,
    videoProcessingEnabled,
    selectClip,
    setIsPlaying,
    setPlayheadFrame,
    setPlaybackSpeed,
    toggleSnap,
    autoAlignAllTracks,
    nudgeClip,
    trimClipEdgeToPlayhead,
    selectAdjacentClip,
    setZoom,
    undo,
    redo,
    duplicateSelectedOrClip,
    splitSelectedOrAtPlayhead,
    deleteClip,
    rippleDeleteClip,
    saveNow,
  ]);

  // Poll active export job while export modal is open
  useEffect(() => {
    if (!exportJob || ['succeeded', 'failed', 'cancelled'].includes(exportJob.status)) return;
    const id = setInterval(async () => {
      try {
        const res = await api.listJobs();
        const found = res.jobs.find((j) => j.id === exportJob.id);
        if (found) setExportJob(found);
      } catch {
        // ignore transient poll error
      }
    }, 1200);
    return () => clearInterval(id);
  }, [exportJob]);

  const selectedClip: TimelineClip | null = useMemo(() => {
    if (!selectedClipId) return null;
    for (const track of timeline.tracks) {
      const found = track.clips.find((c) => c.id === selectedClipId);
      if (found) return found;
    }
    return null;
  }, [timeline.tracks, selectedClipId]);

  const handleUploadInEditor = async (file: File | undefined) => {
    if (!file || !projectId) return;
    setUploading(true);
    setLeftError(null);
    try {
      const res = await api.uploadAsset(file, projectId);
      await refreshAssets(projectId);
      addMediaClipToTrack(res.asset);
    } catch (err) {
      setLeftError(err instanceof Error ? err.message : 'Upload failed');
    } finally {
      setUploading(false);
    }
  };

  const handleGenerateSample = async (variant: 'cyber-grid' | 'green-screen') => {
    if (!projectId) return;
    setSampleGenerating(true);
    setLeftError(null);
    try {
      const res = await api.createSampleVideo({ projectId, variant });
      await refreshAssets(projectId);
      addMediaClipToTrack(res.asset);
    } catch (err) {
      setLeftError(err instanceof Error ? err.message : 'Sample generation failed');
    } finally {
      setSampleGenerating(false);
    }
  };

  const handleBakeThreeAsset = async (blob: Blob, filename: string) => {
    if (!projectId) return;
    const file = new File([blob], filename, { type: blob.type || 'image/png' });
    const res = await api.uploadAsset(file, projectId);
    await refreshAssets(projectId);
    addMediaClipToTrack(res.asset);
  };

  const handleStartExport = async () => {
    if (!project) return;
    setExportError(null);
    try {
      await saveNow();
      const res = await api.createExportJob({
        projectId: project.id,
        qualityPreset: exportPreset,
        format: exportFormat,
        burnInTimecode,
        normalizeAudio,
        reframeTarget: exportReframe,
        timelineJson: { ...timeline, playheadFrame },
      });
      setExportJob(res.job);
    } catch (err) {
      setExportError(err instanceof Error ? err.message : 'Failed to start export');
    }
  };

  const handleOpenReviewDialog = async () => {
    if (!project) return;
    setReviewOpen(true);
    setReviewError(null);
    setReviewLoading(true);
    try {
      const existing = await api.getProjectReviewLink(project.id);
      if (existing.review) {
        setReviewSession(existing.review);
      } else {
        const created = await api.createProjectReviewLink(project.id);
        setReviewSession(created.review);
      }
    } catch (err) {
      setReviewError(err instanceof Error ? err.message : 'Unable to prepare review link');
    } finally {
      setReviewLoading(false);
    }
  };

  const handleRegenerateReviewLink = async () => {
    if (!project) return;
    setReviewLoading(true);
    setReviewError(null);
    try {
      const created = await api.createProjectReviewLink(project.id);
      setReviewSession(created.review);
    } catch (err) {
      setReviewError(err instanceof Error ? err.message : 'Failed to create review link');
    } finally {
      setReviewLoading(false);
    }
  };

  const handleRevokeReviewLink = async () => {
    if (!project) return;
    setReviewLoading(true);
    setReviewError(null);
    try {
      await api.revokeProjectReviewLink(project.id);
      setReviewSession(null);
    } catch (err) {
      setReviewError(err instanceof Error ? err.message : 'Failed to revoke review link');
    } finally {
      setReviewLoading(false);
    }
  };

  const handleRunWorkflowOnTimeline = async () => {
    if (!project) return;
    const pipeline = pipelines.find((p) => p.id === selectedWorkflowId) ?? pipelines[0];
    if (!pipeline || runningWorkflowOnTimeline) return;
    setRunningWorkflowOnTimeline(true);
    setWorkflowRunLogs([`Starting "${pipeline.name}" on "${project.name}"...`]);
    try {
      await saveNow();
      await runWorkflowPipelineEndToEnd({
        pipeline,
        bible,
        targetProjectId: project.id,
        onLog: (msg) => setWorkflowRunLogs((prev) => [...prev.slice(-8), msg]),
      });
      await loadProjectWorkspace(project.id);
      setWorkflowRunLogs((prev) => [...prev, 'Timeline reloaded with newly generated assets & continuity styling.']);
    } catch (err) {
      setWorkflowRunLogs((prev) => [
        ...prev,
        `Error: ${err instanceof Error ? err.message : 'Workflow execution failed'}`,
      ]);
    } finally {
      setRunningWorkflowOnTimeline(false);
    }
  };

  const handleSaveEditorBibleRule = async (patch: Partial<NonNullable<ProductionBible['systemRules']>>) => {
    setSavingBibleRule(true);
    try {
      const next = normalizeProductionBible({
        ...bible,
        systemRules: {
          ...(bible.systemRules ?? {}),
          ...patch,
        } as ProductionBible['systemRules'],
      });
      const res = await api.saveBible(next);
      setBible(res.bible);
    } catch {
      // non-fatal
    } finally {
      setSavingBibleRule(false);
    }
  };

  const preferredLut = useMemo(
    () =>
      bible.systemRules?.preferredLutId
        ? COLOR_LUT_PRESETS.find((l) => l.id === bible.systemRules?.preferredLutId) ?? null
        : null,
    [bible],
  );

  if (loading) {
    return (
      <div className="min-h-screen bg-[#0A0D14] text-slate-200 flex items-center justify-center">
        <p className="text-sm text-slate-400">Loading project workspace...</p>
      </div>
    );
  }

  if (loadError || !project) {
    return (
      <div className="min-h-screen bg-[#0A0D14] text-slate-200 flex flex-col items-center justify-center p-6 gap-4">
        <p className="text-base font-medium text-rose-300">{loadError || 'Project not found'}</p>
        <Link to="/dashboard" className="px-4 py-2 rounded-lg bg-sky-500 text-slate-950 text-xs font-semibold">
          Back to Projects
        </Link>
      </div>
    );
  }

  return (
    <div className="h-screen bg-[#0A0D14] text-slate-100 flex flex-col overflow-hidden">
      {/* Top Editor Toolbar */}
      <header className="min-h-13 px-3 sm:px-4 py-1.5 bg-[#0F1420] border-b border-white/10 flex flex-wrap items-center justify-between gap-2 sm:gap-4 shrink-0">
        <div className="flex items-center gap-2 sm:gap-3 min-w-0">
          <Link
            to="/dashboard"
            aria-label="Back to projects"
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-100 hover:bg-white/10"
          >
            <ArrowLeft className="w-4 h-4" />
          </Link>
          <div className="min-w-0">
            <h1 className="text-sm font-semibold text-slate-100 truncate">{project.name}</h1>
          </div>
          <span
            data-testid="save-status"
            className={`text-xs font-mono whitespace-nowrap ${
              saveStatus === 'error'
                ? 'text-rose-400'
                : saveStatus === 'saving' || saveStatus === 'unsaved'
                  ? 'text-amber-300'
                  : 'text-slate-400'
            }`}
          >
            {saveStatus === 'saved'
              ? 'Saved'
              : saveStatus === 'saving'
                ? 'Saving...'
                : saveStatus === 'unsaved'
                  ? 'Unsaved'
                  : saveError || 'Save error'}
          </span>
        </div>

        <div className="flex items-center gap-1.5 sm:gap-2 overflow-x-auto max-w-full shrink-0">
          <button
            type="button"
            onClick={() => setMobileDrawer((v) => (v === 'left' ? 'none' : 'left'))}
            aria-label="Toggle Media and LUTs drawer"
            className={`lg:hidden px-2.5 py-1.5 rounded-lg text-xs font-medium border flex items-center gap-1 whitespace-nowrap ${
              mobileDrawer === 'left'
                ? 'bg-sky-500/20 border-sky-400/40 text-sky-300'
                : 'bg-white/5 border-white/10 text-slate-200'
            }`}
          >
            <PanelLeft className="w-3.5 h-3.5" />
            <span>Media</span>
          </button>
          <button
            type="button"
            onClick={() => setMobileDrawer((v) => (v === 'right' ? 'none' : 'right'))}
            aria-label="Toggle Clip Inspector drawer"
            className={`md:hidden px-2.5 py-1.5 rounded-lg text-xs font-medium border flex items-center gap-1 whitespace-nowrap ${
              mobileDrawer === 'right'
                ? 'bg-sky-500/20 border-sky-400/40 text-sky-300'
                : 'bg-white/5 border-white/10 text-slate-200'
            }`}
          >
            <Sliders className="w-3.5 h-3.5" />
            <span>Inspector</span>
          </button>
          <button
            type="button"
            disabled={undoStack.length === 0}
            onClick={undo}
            aria-label="Undo"
            title="Undo (Ctrl+Z)"
            className="p-1.5 rounded-lg bg-white/5 hover:bg-white/10 disabled:opacity-35 text-slate-300 border border-white/10"
          >
            <Undo2 className="w-4 h-4" />
          </button>
          <button
            type="button"
            disabled={redoStack.length === 0}
            onClick={redo}
            aria-label="Redo"
            title="Redo (Ctrl+Shift+Z)"
            className="p-1.5 rounded-lg bg-white/5 hover:bg-white/10 disabled:opacity-35 text-slate-300 border border-white/10"
          >
            <Redo2 className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => setShortcutsOpen(true)}
            aria-label="Keyboard shortcuts"
            title="Keyboard Shortcuts (?)"
            className="px-2.5 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 text-xs font-medium text-slate-200 border border-white/10 flex items-center gap-1.5 whitespace-nowrap"
          >
            <Keyboard className="w-3.5 h-3.5 text-sky-400" />
            <span className="hidden sm:inline">Shortcuts</span>
            <kbd className="hidden md:inline px-1 py-0.2 rounded bg-black/40 border border-white/15 font-mono text-[10px] text-slate-300">
              ?
            </kbd>
          </button>
          <button
            type="button"
            onClick={() => void saveNow()}
            title="Save Project (Ctrl+S)"
            className="px-2.5 sm:px-3 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 text-xs font-medium text-slate-200 border border-white/10 flex items-center gap-1.5 whitespace-nowrap"
          >
            <Save className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Save</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setWorkflowRunLogs([]);
              setWorkflowModalOpen(true);
            }}
            title="Run Workflow Pipeline & Configure Continuity Bible Rules"
            className="px-2.5 py-1.5 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 text-xs font-medium text-emerald-200 border border-emerald-400/35 flex items-center gap-1.5 whitespace-nowrap"
          >
            <GitBranch className="w-3.5 h-3.5 text-emerald-400" />
            <span className="hidden sm:inline">Workflows</span>
          </button>
          <Link
            to={buildStudioRouteUrl('/color-studio', {
              projectId: project.id,
              clipId: selectedClip?.id ?? null,
            })}
            title="Open full DaVinci-style Color Suite synced to the selected clip"
            className="px-2.5 py-1.5 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 text-xs font-medium text-amber-200 border border-amber-400/35 flex items-center gap-1.5 whitespace-nowrap"
          >
            <Palette className="w-3.5 h-3.5 text-amber-300" />
            <span className="hidden sm:inline">Color Suite</span>
          </Link>
          <button
            type="button"
            onClick={() => void handleOpenReviewDialog()}
            title="Share Timecoded Client Review Room"
            className="px-2.5 sm:px-3 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 text-xs font-medium text-slate-200 border border-white/10 flex items-center gap-1.5 whitespace-nowrap"
          >
            <Share2 className="w-3.5 h-3.5 text-sky-400" />
            <span className="hidden sm:inline">Review</span>
          </button>
          <button
            type="button"
            onClick={() => setThreeStudioOpen(true)}
            className="px-2.5 sm:px-3 py-1.5 rounded-lg bg-indigo-500/20 hover:bg-indigo-500/30 text-xs font-medium text-indigo-200 border border-indigo-400/35 flex items-center gap-1.5 whitespace-nowrap"
          >
            <Box className="w-3.5 h-3.5 text-indigo-300" />
            <span>3D</span>
          </button>
          <select
            aria-label="Switch studio workspace"
            value=""
            onChange={(e) => {
              const target = e.target.value;
              if (!target) return;
              if (target === '/dashboard' || target === '/settings') {
                navigate(target);
              } else {
                navigate(
                  buildStudioRouteUrl(target, {
                    projectId: project.id,
                    clipId: target === '/color-studio' ? selectedClip?.id ?? null : null,
                  }),
                );
              }
            }}
            className="hidden md:block px-2 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 text-xs font-medium text-slate-200 border border-white/10 cursor-pointer"
          >
            <option value="">Studio Panels ▾</option>
            <option value="/ai-studio">AI Director</option>
            <option value="/color-studio">Color Suite</option>
            <option value="/3d-studio">3D &amp; CGI Studio</option>
            <option value="/workflows">Workflows &amp; Bible</option>
            <option value="/assets">Media Library</option>
            <option value="/renders">Render Queue</option>
            <option value="/dashboard">All Projects</option>
            <option value="/settings">Settings</option>
          </select>
          <button
            type="button"
            disabled={!videoProcessingEnabled}
            title={
              videoProcessingEnabled
                ? 'Export sequence via configured cloud FFmpeg worker (Ctrl+E)'
                : capabilities?.workerReport?.message || 'Connect a rendering worker with FFmpeg & FFprobe in Settings to enable video export.'
            }
            onClick={() => {
              setExportJob(null);
              setExportError(null);
              setExportOpen(true);
            }}
            className="px-3 sm:px-3.5 py-1.5 rounded-lg bg-sky-500 hover:bg-sky-400 disabled:opacity-40 disabled:cursor-not-allowed text-slate-950 text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Export</span>
          </button>
        </div>
      </header>

      {!videoProcessingEnabled && (
        <div
          data-testid="worker-disabled-banner"
          className="px-4 py-2 bg-amber-500/10 border-b border-amber-400/20 text-xs text-amber-200 flex flex-wrap items-center justify-between gap-2 shrink-0"
        >
          <span>
            {capabilities?.workerReport?.message ||
              'Rendering worker disabled: timeline editing, titles, saving, and AI tools work normally; video export waits on FFmpeg & FFprobe.'}
          </span>
          <Link to="/settings" className="text-sky-300 hover:text-sky-200 font-medium whitespace-nowrap">
            Configure Worker →
          </Link>
        </div>
      )}

      {/* Main Workspace Split */}
      <div className="flex-1 min-h-0 flex overflow-hidden relative">
        {/* Left Drawer: Media, Titles, VFX & LUTs (Responsive Overlay below lg, Fixed Sidebar >= lg) */}
        <aside
          className={`${
            mobileDrawer === 'left'
              ? 'flex fixed inset-y-0 left-0 z-40 shadow-2xl w-72 max-w-[85vw]'
              : 'hidden lg:flex w-72'
          } shrink-0 bg-[#101522] border-r border-white/10 flex-col overflow-hidden`}
        >
          {mobileDrawer === 'left' && (
            <div className="lg:hidden px-3 py-2 border-b border-white/10 flex items-center justify-between bg-[#0B0F18]">
              <span className="text-xs font-semibold text-slate-200">Media, Titles &amp; LUTs</span>
              <button
                type="button"
                aria-label="Close Media drawer"
                onClick={() => setMobileDrawer('none')}
                className="p-1 rounded text-slate-400 hover:text-slate-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          )}
          <div className="p-2 border-b border-white/10 grid grid-cols-3 gap-1 bg-[#0D111A]">
            <button
              type="button"
              onClick={() => setLeftTab('media')}
              className={`py-1.5 rounded text-xs font-medium flex items-center justify-center gap-1 ${
                leftTab === 'media' ? 'bg-sky-500/20 text-sky-300' : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <Film className="w-3.5 h-3.5" /> Media
            </button>
            <button
              type="button"
              onClick={() => setLeftTab('titles')}
              className={`py-1.5 rounded text-xs font-medium flex items-center justify-center gap-1 ${
                leftTab === 'titles' ? 'bg-sky-500/20 text-sky-300' : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <TypeIcon className="w-3.5 h-3.5" /> Titles
            </button>
            <button
              type="button"
              onClick={() => setLeftTab('vfx')}
              className={`py-1.5 rounded text-xs font-medium flex items-center justify-center gap-1 ${
                leftTab === 'vfx' ? 'bg-sky-500/20 text-sky-300' : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <Wand2 className="w-3.5 h-3.5" /> LUTs
            </button>
          </div>

          <div className="flex-1 overflow-y-auto p-3 space-y-3">
            {leftError && (
              <div className="p-2.5 rounded bg-rose-500/10 border border-rose-500/30 text-xs text-rose-300">
                {leftError}
              </div>
            )}

            {leftTab === 'media' && (
              <>
                <div className="flex gap-2">
                  <button
                    type="button"
                    disabled={uploading}
                    onClick={() => fileInputRef.current?.click()}
                    className="flex-1 py-2 px-2.5 rounded-lg bg-sky-500/15 hover:bg-sky-500/25 border border-sky-400/30 text-xs font-medium text-sky-300 flex items-center justify-center gap-1.5"
                  >
                    <Upload className="w-3.5 h-3.5" />
                    <span>{uploading ? 'Uploading...' : 'Upload'}</span>
                  </button>
                  <button
                    type="button"
                    disabled={sampleGenerating || !videoProcessingEnabled}
                    title={
                      videoProcessingEnabled
                        ? 'Generate 5s FFmpeg sample video'
                        : 'Requires a rendering worker with FFmpeg & FFprobe'
                    }
                    onClick={() => handleGenerateSample('cyber-grid')}
                    className="flex-1 py-2 px-2.5 rounded-lg bg-white/5 hover:bg-white/10 disabled:opacity-40 disabled:cursor-not-allowed border border-white/10 text-xs font-medium text-slate-200 flex items-center justify-center gap-1"
                  >
                    <Sparkles className="w-3.5 h-3.5 text-sky-400" />
                    <span>{sampleGenerating ? 'Making...' : 'Sample'}</span>
                  </button>
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="video/*,audio/*,image/*"
                    className="hidden"
                    onChange={(e) => void handleUploadInEditor(e.target.files?.[0])}
                  />
                </div>

                {assets.length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      const count = autoAssembleAssets();
                      setLeftError(
                        count === 0
                          ? 'All uploaded media assets are already placed on the timeline.'
                          : null,
                      );
                    }}
                    className="w-full py-2 px-2.5 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-400/40 text-xs font-semibold text-emerald-200 flex items-center justify-center gap-1.5"
                  >
                    <Wand2 className="w-3.5 h-3.5" />
                    <span>Auto-Assemble All Media → Timeline</span>
                  </button>
                )}

                {assets.length === 0 ? (
                  <p className="text-xs text-slate-400 py-8 text-center">
                    No media assets yet. Upload a clip above
                    {videoProcessingEnabled
                      ? ' or generate a 5s FFmpeg sample.'
                      : ' or add titles/keyframes while no rendering worker is connected.'}
                  </p>
                ) : (
                  <div className="space-y-2">
                    {assets.map((asset: MediaAssetRecord) => (
                      <div
                        key={asset.id}
                        draggable
                        onDragStart={(e) => {
                          e.dataTransfer.setData('text/asset-id', asset.id);
                        }}
                        title="Drag directly onto any timeline track or click + to append"
                        className="p-2 rounded-lg bg-[#0A0D14] border border-white/10 hover:border-sky-400/35 flex items-center gap-2.5 cursor-grab active:cursor-grabbing"
                      >
                        <div className="w-14 h-9 rounded bg-black shrink-0 overflow-hidden flex items-center justify-center">
                          {asset.thumbnailUrl ? (
                            <img
                              src={asset.thumbnailUrl}
                              alt={asset.originalFilename}
                              referrerPolicy="no-referrer"
                              className="w-full h-full object-cover"
                            />
                          ) : (
                            <Film className="w-4 h-4 text-slate-600" />
                          )}
                        </div>
                        <div className="min-w-0 flex-1">
                          <p className="text-xs font-medium text-slate-200 truncate">{asset.originalFilename}</p>
                          <p className="text-[11px] text-slate-500 font-mono tabular-nums">
                            {asset.durationSeconds ? `${asset.durationSeconds.toFixed(1)}s` : asset.assetType}
                          </p>
                        </div>
                        <button
                          type="button"
                          aria-label={`Add ${asset.originalFilename} to timeline`}
                          onClick={() => addMediaClipToTrack(asset)}
                          className="p-1.5 rounded bg-sky-500/20 hover:bg-sky-500/35 text-sky-300 shrink-0"
                        >
                          <Plus className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </>
            )}

            {leftTab === 'titles' && (
              <div className="space-y-3">
                <div className="p-2 rounded-lg bg-[#0A0D14] border border-white/10 flex items-center justify-between gap-2 text-[10px]">
                  <span className="text-slate-400 truncate">
                    Brand Kit: <strong className="text-slate-200">{bible.brandKit.brandName}</strong>
                  </span>
                  <span className="flex items-center gap-1 shrink-0">
                    <span
                      className="w-2.5 h-2.5 rounded-sm border border-white/20"
                      style={{ backgroundColor: bible.brandKit.primaryHex }}
                    />
                    <span
                      className="w-2.5 h-2.5 rounded-sm border border-white/20"
                      style={{ backgroundColor: bible.brandKit.accentHex }}
                    />
                  </span>
                </div>
                <label className="block">
                  <span className="text-xs text-slate-400">Title Text</span>
                  <input
                    type="text"
                    value={titleInput}
                    onChange={(e) => setTitleInput(e.target.value)}
                    className="mt-1 w-full px-2.5 py-1.5 rounded bg-[#0A0D14] border border-white/15 text-xs text-slate-100"
                  />
                </label>
                <label className="block">
                  <span className="text-xs text-slate-400">Preset</span>
                  <select
                    value={titlePreset}
                    onChange={(e) => setTitlePreset(e.target.value as typeof titlePreset)}
                    className="mt-1 w-full px-2.5 py-1.5 rounded bg-[#0A0D14] border border-white/15 text-xs text-slate-100"
                  >
                    <option value="cinematic-clean">Cinematic Center</option>
                    <option value="lower-third">Lower Third</option>
                    <option value="bold-center">Bold Headline</option>
                  </select>
                </label>
                <button
                  type="button"
                  onClick={() => addTitleClip(titleInput, titlePreset)}
                  className="w-full py-2 px-3 rounded-lg bg-indigo-500 hover:bg-indigo-400 text-white text-xs font-medium"
                >
                  Add Title at Playhead
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const label = bible.brandKit.brandName || titleInput.trim() || project.name;
                    const cta = bible.brandKit.defaultCta || `${label} · Studio Production`;
                    const centerSt = resolveBrandTitleStyle('bold-center', bible);
                    const lowerSt = resolveBrandTitleStyle('lower-third', bible);
                    applyAiPlan([
                      {
                        type: 'add_title',
                        text: label,
                        startFrame: 0,
                        durationFrames: 90,
                        stylePreset: 'bold-center',
                      },
                      {
                        type: 'add_title',
                        text: cta,
                        startFrame: 95,
                        durationFrames: 90,
                        stylePreset: 'lower-third',
                      },
                    ]);
                    if (bible.systemRules?.autoApplyBrandToTitles) {
                      useEditorStore.getState().commitTimelineChange((prev) => ({
                        ...prev,
                        tracks: prev.tracks.map((tr) => ({
                          ...tr,
                          clips: tr.clips.map((c) => {
                            if (c.kind !== 'title' || !c.title) return c;
                            if (c.title.text === label) {
                              return { ...c, title: { ...c.title, ...centerSt } };
                            }
                            if (c.title.text === cta) {
                              return { ...c, title: { ...c.title, ...lowerSt } };
                            }
                            return c;
                          }),
                        })),
                      }));
                    }
                  }}
                  className="w-full py-2 px-3 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-400/40 text-emerald-200 text-xs font-semibold flex items-center justify-center gap-1.5"
                >
                  <Wand2 className="w-3.5 h-3.5" />
                  <span>Auto-Add Brand Intro + CTA Pack</span>
                </button>
              </div>
            )}

            {leftTab === 'vfx' && (
              <div className="space-y-2.5">
                <Link
                  to={buildStudioRouteUrl('/color-studio', {
                    projectId: project.id,
                    clipId: selectedClip?.id ?? null,
                  })}
                  className="w-full py-2 px-3 rounded-lg bg-amber-400 hover:bg-amber-300 text-slate-950 text-xs font-semibold flex items-center justify-center gap-1.5"
                >
                  <Palette className="w-3.5 h-3.5" />
                  <span>Open Full Color Suite (Scopes &amp; Wheels)</span>
                </Link>
                <button
                  type="button"
                  onClick={autoGradeAllClips}
                  className="w-full py-2 px-3 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-400/40 text-emerald-200 text-xs font-semibold flex items-center justify-center gap-1.5"
                >
                  <Wand2 className="w-3.5 h-3.5" />
                  <span>
                    {preferredLut
                      ? `Auto-Grade All (${preferredLut.name})`
                      : 'Auto-Grade All Clips (Cinema Balance)'}
                  </span>
                </button>
                <p className="text-xs text-slate-400">
                  Color LUT &amp; VFX presets. Select a clip on the timeline to apply:
                </p>
                {VFX_PRESETS.map((preset) => (
                  <button
                    key={preset.id}
                    type="button"
                    disabled={!selectedClip}
                    onClick={() => updateSelectedClip(preset.patch)}
                    className="w-full text-left p-2.5 rounded-lg bg-[#0A0D14] hover:bg-white/5 disabled:opacity-40 border border-white/10 space-y-0.5 transition-colors"
                  >
                    <p className="text-xs font-medium text-slate-100">{preset.name}</p>
                    <p className="text-[11px] text-slate-400">{preset.description}</p>
                  </button>
                ))}
              </div>
            )}
          </div>
        </aside>

        {/* Center Preview */}
        <div className="flex-1 min-w-0">
          <PreviewPlayer
            timeline={timeline}
            assets={assets}
            playheadFrame={playheadFrame}
            isPlaying={isPlaying}
            playbackSpeed={playbackSpeed}
            safeZones={safeZones}
            onToggleSafeZones={() => setSafeZones((s) => !s)}
            mutedMaster={mutedMaster}
            onToggleMute={() => setMutedMaster((m) => !m)}
            onChangeSequenceAspect={(w, h) => reframeSequence(w, h, true)}
            onPlayPause={() => setIsPlaying(!isPlaying)}
            onSeekFrame={setPlayheadFrame}
            onSpeedChange={setPlaybackSpeed}
          />
        </div>

        {/* Right Inspector (Responsive Overlay below md, Fixed Sidebar >= md) */}
        <div
          className={`${
            mobileDrawer === 'right'
              ? 'flex fixed inset-y-0 right-0 z-40 shadow-2xl flex-col bg-[#101522]'
              : 'hidden md:flex shrink-0 h-full'
          }`}
        >
          {mobileDrawer === 'right' && (
            <div className="md:hidden px-3 py-2 border-b border-white/10 flex items-center justify-between bg-[#0B0F18]">
              <span className="text-xs font-semibold text-slate-200">Clip &amp; Studio Inspector</span>
              <button
                type="button"
                aria-label="Close Inspector drawer"
                onClick={() => setMobileDrawer('none')}
                className="p-1 rounded text-slate-400 hover:text-slate-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          )}
          <InspectorPanel
            projectId={project.id}
            timeline={timeline}
            playheadFrame={playheadFrame}
            selectedClip={selectedClip}
            capabilities={capabilities}
            requestedTab={requestedInspectorTab}
            onUpdateClip={updateSelectedClip}
            onUpsertKeyframe={upsertSelectedKeyframe}
            onRemoveKeyframe={removeSelectedKeyframe}
            onApplyMotionPreset={applyMotionPresetToSelected}
            onApplyAiPlan={applyAiPlan}
            onAutoPolishClip={autoPolishSelectedClip}
            onRestoreProject={replaceProjectFromRestore}
            onSaveNow={saveNow}
            onUndo={undo}
            onOpen3DStudio={() => setThreeStudioOpen(true)}
          />
        </div>
      </div>

      {/* Bottom Multitrack Timeline */}
      <TimelinePanel
        timeline={timeline}
        assets={assets}
        playheadFrame={playheadFrame}
        selectedClipId={selectedClipId}
        zoomPxPerFrame={zoomPxPerFrame}
        snapEnabled={snapEnabled}
        onSeekFrame={setPlayheadFrame}
        onSelectClip={selectClip}
        onMoveClip={moveClip}
        onDropAssetOnTrack={dropAssetOnTrack}
        onTrimClip={trimClip}
        onSplitAtPlayhead={() => splitSelectedOrAtPlayhead()}
        onDuplicateClip={() => duplicateSelectedOrClip()}
        onDeleteClip={deleteClip}
        onRippleDeleteClip={rippleDeleteClip}
        onAddTrack={addTrack}
        onToggleTrackFlag={toggleTrackFlag}
        onToggleSnap={toggleSnap}
        onAutoAlign={autoAlignAllTracks}
        onZoomChange={setZoom}
        onOpenShortcuts={() => setShortcutsOpen(true)}
      />

      {/* Pro Export Modal */}
      {exportOpen && (
        <div role="dialog" aria-modal="true" aria-labelledby="export-dialog-title" className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-xl bg-[#111622] border border-white/15 p-6 space-y-4">
            <h2 id="export-dialog-title" className="text-base font-semibold text-slate-100">
              Export Sequence
            </h2>

            {!exportJob ? (
              <>
                <p className="text-xs text-slate-400 font-mono tabular-nums">
                  {timeline.sequence.width}×{timeline.sequence.height} · {timeline.sequence.frameRate} fps
                </p>
                <div className="grid grid-cols-2 gap-3">
                  <label className="block">
                    <span className="text-xs font-medium text-slate-300">Container &amp; Codec</span>
                    <select
                      value={exportFormat}
                      onChange={(e) => setExportFormat(e.target.value as typeof exportFormat)}
                      className="mt-1.5 w-full px-3 py-2 rounded-lg bg-[#0A0D14] border border-white/15 text-xs text-slate-100"
                    >
                      <option value="mp4">MP4 (H.264 / AAC)</option>
                      <option value="hevc">MP4 HEVC (H.265 / AAC)</option>
                      <option value="webm">WebM (VP9 / Opus)</option>
                    </select>
                  </label>
                  <label className="block">
                    <span className="text-xs font-medium text-slate-300">Quality Preset</span>
                    <select
                      value={exportPreset}
                      onChange={(e) => setExportPreset(e.target.value as typeof exportPreset)}
                      className="mt-1.5 w-full px-3 py-2 rounded-lg bg-[#0A0D14] border border-white/15 text-xs text-slate-100"
                    >
                      <option value="draft">Draft (fastest)</option>
                      <option value="balanced">Balanced (CRF 22)</option>
                      <option value="high">Mastering (CRF 18)</option>
                    </select>
                  </label>
                </div>

                <label className="block">
                  <span className="text-xs font-medium text-slate-300">Output Aspect Reframe</span>
                  <select
                    value={exportReframe}
                    onChange={(e) => setExportReframe(e.target.value as typeof exportReframe)}
                    className="mt-1.5 w-full px-3 py-2 rounded-lg bg-[#0A0D14] border border-white/15 text-xs text-slate-100"
                  >
                    <option value="sequence">
                      Match Sequence ({timeline.sequence.width}×{timeline.sequence.height})
                    </option>
                    <option value="9:16">9:16 Vertical Reels / Shorts (1080×1920 Auto-Reframe)</option>
                    <option value="1:1">1:1 Square Feed (1080×1080 Auto-Reframe)</option>
                    <option value="16:9">16:9 Full HD Landscape (1920×1080)</option>
                    <option value="21:9">21:9 Anamorphic Cinema (1920×820)</option>
                  </select>
                </label>

                <label className="flex items-center gap-2.5 pt-1 text-xs text-slate-300">
                  <input
                    type="checkbox"
                    checked={burnInTimecode}
                    onChange={(e) => setBurnInTimecode(e.target.checked)}
                    className="accent-sky-400"
                  />
                  <span>Burn-in SMPTE review timecode overlay</span>
                </label>

                <label className="flex items-center gap-2.5 text-xs text-slate-300">
                  <input
                    type="checkbox"
                    checked={normalizeAudio}
                    onChange={(e) => setNormalizeAudio(e.target.checked)}
                    className="accent-sky-400"
                  />
                  <span>Broadcast loudness normalization (-14 LUFS + limiter)</span>
                </label>

                <label className="flex items-center gap-2.5 text-xs text-slate-300">
                  <input
                    type="checkbox"
                    checked={Boolean(timeline.sequence.duckMusicUnderVoice)}
                    onChange={(e) => setSequenceDuckMusic(e.target.checked)}
                    className="accent-sky-400"
                  />
                  <span>Fairlight VO Auto-Ducking (duck music under dialogue tracks)</span>
                </label>

                {exportError && (
                  <p className="text-xs text-rose-300">{exportError}</p>
                )}
                <div className="flex justify-end gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => setExportOpen(false)}
                    className="px-3 py-1.5 rounded-lg bg-white/5 text-xs text-slate-300"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={handleStartExport}
                    className="px-4 py-1.5 rounded-lg bg-sky-500 hover:bg-sky-400 text-xs font-semibold text-slate-950"
                  >
                    Start Cloud Export
                  </button>
                </div>
              </>
            ) : (
              <div className="space-y-4">
                <div className="space-y-1.5">
                  <div className="flex justify-between text-xs text-slate-300">
                    <span className="capitalize">Status: {exportJob.status}</span>
                    <span className="font-mono tabular-nums">{exportJob.progress}%</span>
                  </div>
                  <div className="h-2 rounded-full bg-slate-800 overflow-hidden">
                    <div
                      className={`h-full transition-all ${
                        exportJob.status === 'failed'
                          ? 'bg-rose-500'
                          : exportJob.status === 'succeeded'
                            ? 'bg-emerald-500'
                            : 'bg-sky-400'
                      }`}
                      style={{ width: `${exportJob.progress}%` }}
                    />
                  </div>
                </div>

                {exportJob.errorMessage && (
                  <p className="text-xs text-rose-300">{exportJob.errorMessage}</p>
                )}

                {exportJob.status === 'succeeded' && exportJob.outputUrl && (
                  <div className="space-y-2">
                    <video src={exportJob.outputUrl} controls className="w-full rounded-lg bg-black max-h-48" />
                    <a
                      href={exportJob.outputUrl}
                      download={`export-${project.name.replace(/\s+/g, '-').toLowerCase()}.${exportFormat === 'webm' ? 'webm' : 'mp4'}`}
                      className="w-full py-2 px-3 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-semibold flex items-center justify-center gap-1.5"
                    >
                      <Download className="w-3.5 h-3.5" /> Download Rendered {exportFormat === 'hevc' ? 'HEVC MP4' : exportFormat.toUpperCase()}
                    </a>
                  </div>
                )}

                <div className="flex justify-between items-center pt-2">
                  <button
                    type="button"
                    onClick={() => navigate('/renders')}
                    className="text-xs text-sky-400 hover:text-sky-300"
                  >
                    View Render Queue
                  </button>
                  <button
                    type="button"
                    onClick={() => setExportOpen(false)}
                    className="px-3 py-1.5 rounded-lg bg-white/5 text-xs text-slate-300"
                  >
                    Close
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
      <ShortcutsModal open={shortcutsOpen} onClose={() => setShortcutsOpen(false)} />
      <ThreeStudioModal
        open={threeStudioOpen}
        onClose={() => setThreeStudioOpen(false)}
        initialTitle={
          bible.systemRules?.autoApplyBrandTo3D && bible.brandKit.brandName
            ? bible.brandKit.brandName
            : project.name
        }
        initialAccentHex={
          bible.systemRules?.autoApplyBrandTo3D ? bible.brandKit.primaryHex : undefined
        }
        brandKit={bible.brandKit}
        autoSyncBrandKit={Boolean(bible.systemRules?.autoApplyBrandTo3D)}
        onBakeStill={handleBakeThreeAsset}
        onBakeVideo={handleBakeThreeAsset}
      />

      {/* In-Editor Workflow Runner & Continuity Bible Rules Modal */}
      {workflowModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="editor-workflows-title"
          className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4"
        >
          <div className="w-full max-w-lg rounded-xl bg-[#111622] border border-white/15 p-5 space-y-4">
            <div className="flex items-center justify-between gap-2 border-b border-white/10 pb-3">
              <div className="flex items-center gap-2">
                <GitBranch className="w-4 h-4 text-emerald-400" />
                <h2 id="editor-workflows-title" className="text-sm font-semibold text-slate-100">
                  Workflow Pipelines &amp; Continuity Bible
                </h2>
              </div>
              <button
                type="button"
                aria-label="Close workflows dialog"
                onClick={() => setWorkflowModalOpen(false)}
                className="p-1 rounded text-slate-400 hover:text-slate-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-3">
              <div className="p-3 rounded-lg bg-[#0A0D14] border border-white/10 space-y-2.5">
                <label className="block">
                  <span className="text-[11px] text-slate-400">Execute DAG Pipeline Into Open Timeline</span>
                  <select
                    value={selectedWorkflowId}
                    onChange={(e) => setSelectedWorkflowId(e.target.value)}
                    className="mt-1 w-full px-2.5 py-1.5 rounded bg-[#111622] border border-white/15 text-xs text-slate-100"
                  >
                    {pipelines.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                </label>
                <button
                  type="button"
                  disabled={runningWorkflowOnTimeline}
                  onClick={() => void handleRunWorkflowOnTimeline()}
                  className="w-full py-2 px-3 rounded-lg bg-emerald-500 hover:bg-emerald-400 disabled:opacity-50 text-slate-950 text-xs font-semibold flex items-center justify-center gap-1.5"
                >
                  <Wand2 className="w-3.5 h-3.5" />
                  <span>
                    {runningWorkflowOnTimeline
                      ? 'Executing Pipeline on Timeline...'
                      : 'Run Pipeline Directly on Open Timeline'}
                  </span>
                </button>
                {workflowRunLogs.length > 0 && (
                  <div className="p-2 rounded bg-black/50 border border-white/10 max-h-28 overflow-y-auto space-y-1 font-mono text-[10px] text-slate-300">
                    {workflowRunLogs.map((line, i) => (
                      <div key={i}>{line}</div>
                    ))}
                  </div>
                )}
              </div>

              <div className="p-3 rounded-lg bg-[#0A0D14] border border-white/10 space-y-2.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-slate-200">Live Global Continuity Rules</span>
                  {savingBibleRule && <span className="text-[10px] text-sky-400">Saving...</span>}
                </div>
                <div className="grid grid-cols-2 gap-2 text-xs">
                  <label className="block">
                    <span className="text-[10px] text-slate-400">Active Subject</span>
                    <select
                      value={bible.systemRules?.activeCharacterId ?? ''}
                      onChange={(e) =>
                        void handleSaveEditorBibleRule({ activeCharacterId: e.target.value || null })
                      }
                      className="mt-0.5 w-full px-2 py-1 rounded bg-[#111622] border border-white/15 text-[11px] text-slate-100"
                    >
                      <option value="">None (Brand Kit Only)</option>
                      {bible.characters.map((ch) => (
                        <option key={ch.id} value={ch.id}>
                          {ch.name}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="block">
                    <span className="text-[10px] text-slate-400">Preferred Global LUT</span>
                    <select
                      value={bible.systemRules?.preferredLutId ?? ''}
                      onChange={(e) =>
                        void handleSaveEditorBibleRule({ preferredLutId: e.target.value || null })
                      }
                      className="mt-0.5 w-full px-2 py-1 rounded bg-[#111622] border border-white/15 text-[11px] text-slate-100"
                    >
                      <option value="">Auto Scope Balance</option>
                      {COLOR_LUT_PRESETS.map((lut) => (
                        <option key={lut.id} value={lut.id}>
                          {lut.name}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
                <div className="grid grid-cols-2 gap-2 text-[11px] text-slate-300">
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={Boolean(bible.systemRules?.autoApplyToAi)}
                      onChange={(e) =>
                        void handleSaveEditorBibleRule({ autoApplyToAi: e.target.checked })
                      }
                      className="accent-emerald-400"
                    />
                    <span>Auto-Lock AI Prompts</span>
                  </label>
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={Boolean(bible.systemRules?.autoApplyBrandToTitles)}
                      onChange={(e) =>
                        void handleSaveEditorBibleRule({ autoApplyBrandToTitles: e.target.checked })
                      }
                      className="accent-emerald-400"
                    />
                    <span>Brand Title Colors</span>
                  </label>
                </div>
                <div className="grid grid-cols-2 gap-2 text-xs">
                  <label className="block col-span-2">
                    <span className="text-[10px] text-slate-400">Default Assembly Transition</span>
                    <select
                      value={bible.systemRules?.defaultTransitionType ?? 'crossfade'}
                      onChange={(e) =>
                        void handleSaveEditorBibleRule({
                          defaultTransitionType: e.target.value as SystemTransitionType,
                        })
                      }
                      className="mt-0.5 w-full px-2 py-1 rounded bg-[#111622] border border-white/15 text-[11px] text-slate-100"
                    >
                      <option value="crossfade">Crossfade</option>
                      <option value="dissolve">Film Dissolve</option>
                      <option value="wipeleft">Wipe Left</option>
                      <option value="wiperight">Wipe Right</option>
                      <option value="slideup">Slide Up</option>
                      <option value="zoomin">Zoom In</option>
                      <option value="cut">Clean Cut</option>
                    </select>
                  </label>
                </div>
              </div>
            </div>

            <div className="flex items-center justify-between pt-1">
              <Link
                to="/workflows"
                className="text-xs text-sky-400 hover:text-sky-300 font-medium"
              >
                Open Full Node Canvas &amp; Cast Editor →
              </Link>
              <button
                type="button"
                onClick={() => setWorkflowModalOpen(false)}
                className="px-3 py-1.5 rounded-lg bg-white/5 text-xs text-slate-300"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {reviewOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="review-share-title"
          className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4"
        >
          <div className="w-full max-w-lg rounded-xl bg-[#111622] border border-white/15 p-5 space-y-4">
            <div className="flex items-center justify-between gap-2 border-b border-white/10 pb-3">
              <div className="flex items-center gap-2">
                <MessageSquare className="w-4 h-4 text-sky-400" />
                <h2 id="review-share-title" className="text-sm font-semibold text-slate-100">
                  Timecoded Client Review Room
                </h2>
              </div>
              <button
                type="button"
                aria-label="Close Review Room dialog"
                onClick={() => setReviewOpen(false)}
                className="p-1 rounded text-slate-400 hover:text-slate-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {reviewError && (
              <p className="text-xs text-rose-300 bg-rose-500/10 border border-rose-500/30 rounded-lg p-2.5">
                {reviewError}
              </p>
            )}

            {reviewLoading ? (
              <p className="text-xs text-slate-400 py-4 text-center">Preparing shareable review link...</p>
            ) : reviewSession ? (
              <div className="space-y-4">
                <div className="space-y-1.5">
                  <span className="text-[11px] text-slate-400">Shareable Reviewer Link</span>
                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      readOnly
                      value={`${window.location.origin}/review/${reviewSession.token}`}
                      className="flex-1 px-2.5 py-1.5 rounded bg-[#0A0D14] border border-white/15 text-xs font-mono text-slate-200"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        void navigator.clipboard?.writeText(
                          `${window.location.origin}/review/${reviewSession.token}`,
                        );
                        setReviewCopied(true);
                        setTimeout(() => setReviewCopied(false), 1600);
                      }}
                      className="px-2.5 py-1.5 rounded bg-sky-500 hover:bg-sky-400 text-slate-950 text-xs font-semibold flex items-center gap-1 whitespace-nowrap"
                    >
                      {reviewCopied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                      <span>{reviewCopied ? 'Copied' : 'Copy'}</span>
                    </button>
                    <Link
                      to={`/review/${reviewSession.token}`}
                      className="px-2.5 py-1.5 rounded bg-white/5 hover:bg-white/10 border border-white/15 text-xs text-slate-200 flex items-center gap-1 whitespace-nowrap"
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                      <span>Open</span>
                    </Link>
                  </div>
                </div>

                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2 text-xs text-slate-300">
                    <span className="font-medium">
                      Reviewer Notes ({reviewSession.comments.length})
                    </span>
                    <div className="flex items-center gap-2">
                      {reviewSession.comments.length > 0 && (
                        <button
                          type="button"
                          onClick={() => {
                            syncReviewMarkers(reviewSession.comments);
                            setReviewOpen(false);
                          }}
                          className="px-2 py-1 rounded bg-amber-500/20 hover:bg-amber-500/30 border border-amber-400/40 text-[11px] font-medium text-amber-200"
                        >
                          Sync Notes → Timeline Markers
                        </button>
                      )}
                      <span className="text-[11px] text-slate-500 hidden sm:inline">Click any note to jump</span>
                    </div>
                  </div>
                  <div className="max-h-48 overflow-y-auto space-y-1.5">
                    {reviewSession.comments.length === 0 ? (
                      <p className="text-xs text-slate-500 py-4 text-center border border-white/10 rounded-lg bg-[#0A0D14]">
                        No feedback notes posted yet. Share the link above with clients or directors.
                      </p>
                    ) : (
                      reviewSession.comments.map((c) => (
                        <button
                          key={c.id}
                          type="button"
                          onClick={() => {
                            setPlayheadFrame(c.frame);
                            setReviewOpen(false);
                          }}
                          className="w-full text-left p-2.5 rounded-lg bg-[#0A0D14] hover:border-sky-400/50 border border-white/10 space-y-1"
                        >
                          <div className="flex items-center justify-between text-[11px]">
                            <span className="font-semibold text-slate-200">{c.authorName}</span>
                            <span className="font-mono text-sky-400 tabular-nums">{c.timecode}</span>
                          </div>
                          <p className="text-xs text-slate-300">{c.note}</p>
                        </button>
                      ))
                    )}
                  </div>
                </div>

                <div className="flex items-center justify-between pt-2 border-t border-white/10">
                  <button
                    type="button"
                    onClick={() => void handleRevokeReviewLink()}
                    className="px-2.5 py-1.5 rounded bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/30 text-xs text-rose-200 flex items-center gap-1"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Revoke Link</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleRegenerateReviewLink()}
                    className="px-3 py-1.5 rounded bg-white/5 hover:bg-white/10 border border-white/15 text-xs text-slate-200"
                  >
                    Refresh Attached Export
                  </button>
                </div>
              </div>
            ) : (
              <div className="py-4 text-center space-y-3">
                <p className="text-xs text-slate-400">No active review session for this project.</p>
                <button
                  type="button"
                  onClick={() => void handleRegenerateReviewLink()}
                  className="px-4 py-2 rounded-lg bg-sky-500 hover:bg-sky-400 text-slate-950 text-xs font-semibold"
                >
                  Generate Shareable Review Link
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
