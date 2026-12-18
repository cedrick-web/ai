import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Box,
  Check,
  Clapperboard,
  Diamond,
  Download,
  History,
  Palette,
  RotateCcw,
  Sliders,
  Sparkles,
  Subtitles,
  Trash2,
  Undo2,
  Wand2,
} from 'lucide-react';
import { api } from '../lib/api';
import { buildStudioRouteUrl, type StudioInspectorTab } from '../lib/studioNavigation';
import { EDITOR_SCENE_TEMPLATES, MOTION_PRESETS, TRANSITION_PRESETS } from '../lib/timeline';
import { ColorGradingPanel } from './ColorGradingPanel';
import type {
  AiCaptionsResponse,
  AiEditPlanResponse,
  AiStoryboardResponse,
  CapabilitiesStatus,
  ClipTransitionType,
  KeyframeProperty,
  MotionPresetId,
  ProjectRecord,
  ProjectVersionRecord,
  TimelineClip,
  TimelineDocument,
} from '../types/studio';

interface InspectorPanelProps {
  projectId: string;
  timeline: TimelineDocument;
  playheadFrame: number;
  selectedClip: TimelineClip | null;
  capabilities: CapabilitiesStatus | null;
  requestedTab?: StudioInspectorTab | null;
  onUpdateClip: (patch: Partial<TimelineClip>) => void;
  onUpsertKeyframe: (property: KeyframeProperty, value: number) => void;
  onRemoveKeyframe: (keyframeId: string) => void;
  onApplyMotionPreset: (presetId: MotionPresetId) => void;
  onApplyAiPlan: (operations: AiEditPlanResponse['operations']) => void;
  onAutoPolishClip?: () => void;
  onRestoreProject: (project: ProjectRecord) => void;
  onSaveNow: () => Promise<void>;
  onUndo: () => void;
  onOpen3DStudio?: () => void;
}

export function InspectorPanel({
  projectId,
  timeline,
  playheadFrame,
  selectedClip,
  capabilities,
  requestedTab,
  onUpdateClip,
  onUpsertKeyframe,
  onRemoveKeyframe,
  onApplyMotionPreset,
  onApplyAiPlan,
  onAutoPolishClip,
  onRestoreProject,
  onSaveNow,
  onUndo,
  onOpen3DStudio,
}: InspectorPanelProps) {
  const [tab, setTab] = useState<'properties' | 'color' | 'ai' | 'versions' | 'cgi'>(
    requestedTab ?? 'properties',
  );
  const [aiMode, setAiMode] = useState<'edit' | 'storyboard' | 'captions'>('edit');

  // AI Edit Plan
  const [aiPrompt, setAiPrompt] = useState('');
  const [aiLoading, setAiLoading] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);
  const [proposedPlan, setProposedPlan] = useState<AiEditPlanResponse | null>(null);

  // AI Storyboard Director
  const [storyConcept, setStoryConcept] = useState('');
  const [storySeconds, setStorySeconds] = useState(15);
  const [storyboard, setStoryboard] = useState<AiStoryboardResponse | null>(null);

  // AI Captions & SRT
  const [captionScript, setCaptionScript] = useState('');
  const [captionsResult, setCaptionsResult] = useState<AiCaptionsResponse | null>(null);

  // Version Snapshots (Cloud SQL project_versions)
  const [versions, setVersions] = useState<ProjectVersionRecord[]>([]);
  const [versionsLoading, setVersionsLoading] = useState(false);
  const [checkpointLabel, setCheckpointLabel] = useState('');
  const [versionNotice, setVersionNotice] = useState<string | null>(null);

  // 3D / CGI
  const [cgiTemplate, setCgiTemplate] = useState<
    | 'studio_turntable'
    | 'neon_logo_extrude'
    | 'product_pedestal'
    | 'orbital_hologram'
    | 'cyber_mech_core'
    | 'aurora_portal'
  >('studio_turntable');
  const [cgiTitle, setCgiTitle] = useState('AI VIDEO STUDIO');
  const [cgiColor, setCgiColor] = useState('#38BDF8');
  const [cgiFrames, setCgiFrames] = useState(60);
  const [cgiLoading, setCgiLoading] = useState(false);
  const [cgiResult, setCgiResult] = useState<{ message: string; script?: string } | null>(null);

  const loadVersions = async () => {
    setVersionsLoading(true);
    try {
      const res = await api.listProjectVersions(projectId);
      setVersions(res.versions);
    } catch {
      // ignore transient error
    } finally {
      setVersionsLoading(false);
    }
  };

  useEffect(() => {
    if (requestedTab) {
      setTab(requestedTab);
    }
  }, [requestedTab]);

  useEffect(() => {
    if (tab === 'versions') {
      void loadVersions();
    }
  }, [tab, projectId]);

  const handleGeneratePlan = async () => {
    if (!aiPrompt.trim()) return;
    setAiLoading(true);
    setAiError(null);
    try {
      const res = await api.generateAiEditPlan({
        projectId,
        prompt: aiPrompt,
        timelineJson: timeline,
      });
      setProposedPlan(res.plan);
    } catch (err) {
      setAiError(err instanceof Error ? err.message : 'Failed to generate edit plan');
    } finally {
      setAiLoading(false);
    }
  };

  const handleAutoEnhanceNow = async () => {
    const prompt =
      aiPrompt.trim() ||
      'Apply ken-burns-in motion, smooth 12f fade-in and fade-out, cinema color balance, and add a bold opening title at frame 0';
    if (!aiPrompt.trim()) setAiPrompt(prompt);
    setAiLoading(true);
    setAiError(null);
    try {
      const res = await api.generateAiEditPlan({
        projectId,
        prompt,
        timelineJson: timeline,
      });
      if (res.plan.operations.length > 0) {
        onApplyAiPlan(res.plan.operations);
      }
      setProposedPlan(null);
    } catch (err) {
      setAiError(err instanceof Error ? err.message : 'Auto-enhance edit failed');
    } finally {
      setAiLoading(false);
    }
  };

  const handleGenerateStoryboard = async () => {
    if (!storyConcept.trim()) return;
    setAiLoading(true);
    setAiError(null);
    try {
      const res = await api.generateAiStoryboard({
        concept: storyConcept,
        durationSeconds: storySeconds,
        timelineJson: timeline,
      });
      setStoryboard(res.storyboard);
    } catch (err) {
      setAiError(err instanceof Error ? err.message : 'Failed to generate storyboard');
    } finally {
      setAiLoading(false);
    }
  };

  const handleGenerateCaptions = async () => {
    if (!captionScript.trim()) return;
    setAiLoading(true);
    setAiError(null);
    try {
      const res = await api.generateAiCaptions({
        script: captionScript,
        timelineJson: timeline,
      });
      setCaptionsResult(res.captions);
    } catch (err) {
      setAiError(err instanceof Error ? err.message : 'Failed to generate captions');
    } finally {
      setAiLoading(false);
    }
  };

  const handleCreateCheckpoint = async () => {
    setVersionNotice(null);
    try {
      await onSaveNow();
      const res = await api.createProjectVersion(projectId, {
        label: checkpointLabel.trim() || `Checkpoint ${new Date().toLocaleTimeString()}`,
        timelineJson: { ...timeline, playheadFrame },
      });
      setCheckpointLabel('');
      setVersions((prev) => [res.version, ...prev]);
      setVersionNotice(`Saved v${res.version.versionNumber}: ${res.version.label}`);
    } catch (err) {
      setVersionNotice(err instanceof Error ? err.message : 'Failed to save checkpoint');
    }
  };

  const handleRestoreCheckpoint = async (versionId: string) => {
    setVersionNotice(null);
    try {
      const res = await api.restoreProjectVersion(projectId, versionId);
      onRestoreProject(res.project);
      setVersionNotice('Restored timeline snapshot.');
    } catch (err) {
      setVersionNotice(err instanceof Error ? err.message : 'Restore failed');
    }
  };

  const handleCreateBlenderJob = async () => {
    setCgiLoading(true);
    setCgiResult(null);
    try {
      const res = await api.createBlenderJob({
        projectId,
        templateId: cgiTemplate,
        titleText: cgiTitle,
        width: timeline.sequence.width,
        height: timeline.sequence.height,
        frameCount: cgiFrames,
        samples: 16,
        primaryColorHex: cgiColor,
        cameraOrbitDegrees: 45,
      });
      setCgiResult({
        message:
          res.job.status === 'failed'
            ? res.job.errorMessage || 'Blender not installed on this preview host; Python script generated.'
            : `Blender job queued (${res.job.id.slice(0, 8)}).`,
        script: res.scriptPreview,
      });
    } catch (err) {
      setCgiResult({
        message: err instanceof Error ? err.message : 'Failed to create Blender job',
      });
    } finally {
      setCgiLoading(false);
    }
  };

  const localFrame = selectedClip ? Math.max(0, playheadFrame - selectedClip.startFrame) : 0;

  return (
    <aside className="w-84 shrink-0 bg-[#101522] border-l border-white/10 flex flex-col h-full overflow-hidden">
      {/* Tab Switcher */}
      <div className="p-1.5 border-b border-white/10 grid grid-cols-5 gap-1 bg-[#0D111A]">
        <button
          type="button"
          onClick={() => setTab('properties')}
          className={`py-1.5 px-1 rounded text-[11px] font-medium flex items-center justify-center gap-1 transition-colors whitespace-nowrap ${
            tab === 'properties' ? 'bg-sky-500/20 text-sky-300' : 'text-slate-400 hover:text-slate-200'
          }`}
        >
          <Sliders className="w-3 h-3" />
          <span>Clip</span>
        </button>
        <button
          type="button"
          onClick={() => setTab('color')}
          className={`py-1.5 px-1 rounded text-[11px] font-medium flex items-center justify-center gap-1 transition-colors whitespace-nowrap ${
            tab === 'color' ? 'bg-amber-500/20 text-amber-300' : 'text-slate-400 hover:text-slate-200'
          }`}
        >
          <Palette className="w-3 h-3" />
          <span>Color</span>
        </button>
        <button
          type="button"
          onClick={() => setTab('ai')}
          className={`py-1.5 px-1 rounded text-[11px] font-medium flex items-center justify-center gap-1 transition-colors whitespace-nowrap ${
            tab === 'ai' ? 'bg-indigo-500/20 text-indigo-300' : 'text-slate-400 hover:text-slate-200'
          }`}
        >
          <Sparkles className="w-3 h-3" />
          <span>AI</span>
        </button>
        <button
          type="button"
          onClick={() => setTab('versions')}
          className={`py-1.5 px-1 rounded text-[11px] font-medium flex items-center justify-center gap-1 transition-colors whitespace-nowrap ${
            tab === 'versions' ? 'bg-sky-500/20 text-sky-300' : 'text-slate-400 hover:text-slate-200'
          }`}
        >
          <History className="w-3 h-3" />
          <span>History</span>
        </button>
        <button
          type="button"
          onClick={() => setTab('cgi')}
          className={`py-1.5 px-1 rounded text-[11px] font-medium flex items-center justify-center gap-1 transition-colors whitespace-nowrap ${
            tab === 'cgi' ? 'bg-sky-500/20 text-sky-300' : 'text-slate-400 hover:text-slate-200'
          }`}
        >
          <Box className="w-3 h-3" />
          <span>3D</span>
        </button>
      </div>

      <div className="flex-1 overflow-y-auto p-4 space-y-5">
        {tab === 'properties' && (
          <>
            {!selectedClip ? (
              <div className="space-y-4">
                <div className="p-3 rounded-lg bg-[#0A0D14] border border-white/10 text-center">
                  <p className="text-xs text-slate-300">
                    Select any timeline clip to inspect transforms, motion presets, color LUTs, keying, or fades.
                  </p>
                </div>

                <div className="space-y-2 pt-2 border-t border-white/10">
                  <div className="flex items-center justify-between">
                    <h4 className="text-xs font-semibold text-slate-300">1-Click Pro Timeline Templates</h4>
                    <span className="text-[10px] text-sky-400 font-mono">Instant</span>
                  </div>
                  <div className="space-y-1.5">
                    {EDITOR_SCENE_TEMPLATES.map((tpl) => (
                      <button
                        key={tpl.id}
                        type="button"
                        onClick={() => onApplyAiPlan(tpl.operations)}
                        className="w-full p-2.5 rounded-lg border border-white/10 bg-[#0A0D14] hover:border-sky-400/50 hover:bg-sky-500/10 text-left transition-colors"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-medium text-slate-100">{tpl.name}</span>
                          <span className="text-[10px] font-mono text-sky-400 shrink-0">Apply</span>
                        </div>
                        <p className="text-[11px] text-slate-400 mt-0.5">{tpl.description}</p>
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            ) : (
              <>
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <h3 className="text-xs font-semibold text-slate-300 mb-1 truncate">{selectedClip.name}</h3>
                    <p className="text-xs text-slate-500 font-mono tabular-nums">
                      Start {selectedClip.startFrame}f · In {selectedClip.sourceInFrame}f · Out {selectedClip.sourceOutFrame}f
                    </p>
                  </div>
                  {onAutoPolishClip && (
                    <button
                      type="button"
                      onClick={onAutoPolishClip}
                      title="Apply smooth fades, normalize volume, and balance cinema grade"
                      className="px-2 py-1 rounded bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-400/40 text-[11px] font-semibold text-emerald-200 flex items-center gap-1 shrink-0 whitespace-nowrap"
                    >
                      <Wand2 className="w-3 h-3" />
                      <span>Auto-Polish</span>
                    </button>
                  )}
                </div>

                {/* Title Editor */}
                {selectedClip.kind === 'title' && selectedClip.title && (
                  <div className="space-y-2.5 pt-3 border-t border-white/10">
                    <h4 className="text-xs font-semibold text-slate-300">Title Content</h4>
                    <label className="block">
                      <span className="text-xs text-slate-400">Text</span>
                      <input
                        type="text"
                        value={selectedClip.title.text}
                        onChange={(e) =>
                          onUpdateClip({
                            title: { ...selectedClip.title!, text: e.target.value },
                            name: e.target.value.slice(0, 28) || 'Title',
                          })
                        }
                        className="mt-1 w-full px-2.5 py-1.5 rounded bg-[#0A0D14] border border-white/15 text-xs text-slate-100"
                      />
                    </label>
                    <div className="grid grid-cols-2 gap-2">
                      <label className="block">
                        <span className="text-xs text-slate-400">Font Size</span>
                        <input
                          type="number"
                          min={16}
                          max={140}
                          value={selectedClip.title.fontSize}
                          onChange={(e) =>
                            onUpdateClip({
                              title: { ...selectedClip.title!, fontSize: Number(e.target.value) || 42 },
                            })
                          }
                          className="mt-1 w-full px-2 py-1 rounded bg-[#0A0D14] border border-white/15 text-xs font-mono tabular-nums"
                        />
                      </label>
                      <label className="block">
                        <span className="text-xs text-slate-400">Text Color</span>
                        <input
                          type="color"
                          value={selectedClip.title.colorHex}
                          onChange={(e) =>
                            onUpdateClip({
                              title: { ...selectedClip.title!, colorHex: e.target.value },
                            })
                          }
                          className="mt-1 w-full h-7 rounded bg-[#0A0D14] border border-white/15"
                        />
                      </label>
                    </div>
                  </div>
                )}

                {/* Transform + Keyframe Animation */}
                <div className="space-y-3 pt-3 border-t border-white/10">
                  <div className="flex items-center justify-between">
                    <h4 className="text-xs font-semibold text-slate-300">Transform &amp; Keyframes</h4>
                    <span className="text-[11px] font-mono text-amber-300 tabular-nums">+{localFrame}f</span>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <label className="block">
                      <div className="flex items-center justify-between text-xs text-slate-400">
                        <span>Pos X</span>
                        <button
                          type="button"
                          title="Add Position X keyframe at playhead"
                          onClick={() => onUpsertKeyframe('x', selectedClip.transform.x)}
                          className="text-amber-300 hover:text-amber-200"
                        >
                          <Diamond className="w-3 h-3" />
                        </button>
                      </div>
                      <input
                        type="number"
                        value={selectedClip.transform.x}
                        onChange={(e) =>
                          onUpdateClip({
                            transform: { ...selectedClip.transform, x: Number(e.target.value) || 0 },
                          })
                        }
                        className="mt-1 w-full px-2 py-1 rounded bg-[#0A0D14] border border-white/15 text-xs font-mono tabular-nums"
                      />
                    </label>
                    <label className="block">
                      <div className="flex items-center justify-between text-xs text-slate-400">
                        <span>Pos Y</span>
                        <button
                          type="button"
                          title="Add Position Y keyframe at playhead"
                          onClick={() => onUpsertKeyframe('y', selectedClip.transform.y)}
                          className="text-amber-300 hover:text-amber-200"
                        >
                          <Diamond className="w-3 h-3" />
                        </button>
                      </div>
                      <input
                        type="number"
                        value={selectedClip.transform.y}
                        onChange={(e) =>
                          onUpdateClip({
                            transform: { ...selectedClip.transform, y: Number(e.target.value) || 0 },
                          })
                        }
                        className="mt-1 w-full px-2 py-1 rounded bg-[#0A0D14] border border-white/15 text-xs font-mono tabular-nums"
                      />
                    </label>
                  </div>

                  <label className="block">
                    <div className="flex justify-between items-center text-xs text-slate-400">
                      <span>Scale</span>
                      <div className="flex items-center gap-2">
                        <span className="font-mono tabular-nums">{Math.round(selectedClip.transform.scaleX * 100)}%</span>
                        <button
                          type="button"
                          title="Keyframe Scale at playhead"
                          onClick={() => {
                            onUpsertKeyframe('scaleX', selectedClip.transform.scaleX);
                            onUpsertKeyframe('scaleY', selectedClip.transform.scaleY);
                          }}
                          className="text-amber-300 hover:text-amber-200"
                        >
                          <Diamond className="w-3 h-3" />
                        </button>
                      </div>
                    </div>
                    <input
                      type="range"
                      min={0.2}
                      max={2.5}
                      step={0.05}
                      value={selectedClip.transform.scaleX}
                      onChange={(e) => {
                        const val = Number(e.target.value);
                        onUpdateClip({
                          transform: { ...selectedClip.transform, scaleX: val, scaleY: val },
                        });
                      }}
                      className="w-full accent-sky-400 mt-1"
                    />
                  </label>

                  <label className="block">
                    <div className="flex justify-between items-center text-xs text-slate-400">
                      <span>Rotation</span>
                      <div className="flex items-center gap-2">
                        <span className="font-mono tabular-nums">{selectedClip.transform.rotation}°</span>
                        <button
                          type="button"
                          title="Keyframe Rotation at playhead"
                          onClick={() => onUpsertKeyframe('rotation', selectedClip.transform.rotation)}
                          className="text-amber-300 hover:text-amber-200"
                        >
                          <Diamond className="w-3 h-3" />
                        </button>
                      </div>
                    </div>
                    <input
                      type="range"
                      min={-180}
                      max={180}
                      step={1}
                      value={selectedClip.transform.rotation}
                      onChange={(e) =>
                        onUpdateClip({
                          transform: { ...selectedClip.transform, rotation: Number(e.target.value) },
                        })
                      }
                      className="w-full accent-sky-400 mt-1"
                    />
                  </label>

                  <label className="block">
                    <div className="flex justify-between items-center text-xs text-slate-400">
                      <span>Opacity</span>
                      <div className="flex items-center gap-2">
                        <span className="font-mono tabular-nums">{Math.round(selectedClip.transform.opacity * 100)}%</span>
                        <button
                          type="button"
                          title="Keyframe Opacity at playhead"
                          onClick={() => onUpsertKeyframe('opacity', selectedClip.transform.opacity)}
                          className="text-amber-300 hover:text-amber-200"
                        >
                          <Diamond className="w-3 h-3" />
                        </button>
                      </div>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={1}
                      step={0.05}
                      value={selectedClip.transform.opacity}
                      onChange={(e) =>
                        onUpdateClip({
                          transform: { ...selectedClip.transform, opacity: Number(e.target.value) },
                        })
                      }
                      className="w-full accent-sky-400 mt-1"
                    />
                  </label>

                  {/* 1-Click Motion Presets (8 Pro Presets) */}
                  <div className="space-y-1.5 pt-1">
                    <span className="text-[11px] font-medium text-slate-400">Motion Keyframe Presets</span>
                    <div className="grid grid-cols-2 gap-1.5">
                      {MOTION_PRESETS.map((preset) => (
                        <button
                          key={preset.id}
                          type="button"
                          title={preset.description}
                          onClick={() => onApplyMotionPreset(preset.id)}
                          className="px-2 py-1.5 rounded bg-[#0A0D14] hover:bg-white/5 border border-white/10 text-[11px] text-slate-200 text-left truncate"
                        >
                          {preset.name}
                        </button>
                      ))}
                    </div>
                  </div>

                  {selectedClip.keyframes.length > 0 && (
                    <div className="space-y-1 pt-1">
                      <span className="text-[11px] text-slate-400">Active Keyframes ({selectedClip.keyframes.length})</span>
                      <div className="max-h-24 overflow-y-auto space-y-1">
                        {selectedClip.keyframes.map((kf) => (
                          <div
                            key={kf.id}
                            className="flex items-center justify-between px-2 py-1 rounded bg-[#0A0D14] border border-white/10 text-[11px] font-mono"
                          >
                            <span className="text-slate-300">
                              +{kf.frame}f · {kf.property} = {kf.value}
                            </span>
                            <button
                              type="button"
                              aria-label={`Delete keyframe ${kf.property}`}
                              onClick={() => onRemoveKeyframe(kf.id)}
                              className="text-slate-500 hover:text-rose-300"
                            >
                              <Trash2 className="w-3 h-3" />
                            </button>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>

                {/* Transitions / Fade In & Out */}
                <div className="space-y-2.5 pt-3 border-t border-white/10">
                  <h4 className="text-xs font-semibold text-slate-300">Transitions, Fades &amp; Dissolves</h4>
                  {selectedClip.kind === 'media' && (
                    <div className="grid grid-cols-3 gap-2">
                      <label className="col-span-2 block">
                        <span className="text-xs text-slate-400">Shot Transition-In</span>
                        <select
                          value={selectedClip.transitionIn?.type ?? 'cut'}
                          onChange={(e) => {
                            const nextType = e.target.value as ClipTransitionType;
                            onUpdateClip({
                              transitionIn: {
                                type: nextType,
                                durationFrames:
                                  nextType === 'cut'
                                    ? 0
                                    : selectedClip.transitionIn?.durationFrames &&
                                        selectedClip.transitionIn.durationFrames > 0
                                      ? selectedClip.transitionIn.durationFrames
                                      : 12,
                              },
                            });
                          }}
                          className="mt-1 w-full px-2 py-1 rounded bg-[#0A0D14] border border-white/15 text-xs text-slate-100"
                        >
                          {TRANSITION_PRESETS.map((tr) => (
                            <option key={tr.id} value={tr.id}>
                              {tr.name}
                            </option>
                          ))}
                        </select>
                      </label>
                      <label className="block">
                        <span className="text-xs text-slate-400">Frames</span>
                        <input
                          type="number"
                          min={0}
                          max={60}
                          disabled={(selectedClip.transitionIn?.type ?? 'cut') === 'cut'}
                          value={selectedClip.transitionIn?.durationFrames ?? 0}
                          onChange={(e) =>
                            onUpdateClip({
                              transitionIn: {
                                type: selectedClip.transitionIn?.type ?? 'crossfade',
                                durationFrames: Math.max(0, Math.min(60, Number(e.target.value) || 0)),
                              },
                            })
                          }
                          className="mt-1 w-full px-2 py-1 rounded bg-[#0A0D14] border border-white/15 text-xs font-mono tabular-nums disabled:opacity-40"
                        />
                      </label>
                    </div>
                  )}
                  <div className="grid grid-cols-2 gap-2">
                    <label className="block">
                      <span className="text-xs text-slate-400">Fade In (frames)</span>
                      <input
                        type="number"
                        min={0}
                        max={180}
                        value={selectedClip.fadeInFrames}
                        onChange={(e) => onUpdateClip({ fadeInFrames: Math.max(0, Number(e.target.value) || 0) })}
                        className="mt-1 w-full px-2 py-1 rounded bg-[#0A0D14] border border-white/15 text-xs font-mono tabular-nums"
                      />
                    </label>
                    <label className="block">
                      <span className="text-xs text-slate-400">Fade Out (frames)</span>
                      <input
                        type="number"
                        min={0}
                        max={180}
                        value={selectedClip.fadeOutFrames}
                        onChange={(e) => onUpdateClip({ fadeOutFrames: Math.max(0, Number(e.target.value) || 0) })}
                        className="mt-1 w-full px-2 py-1 rounded bg-[#0A0D14] border border-white/15 text-xs font-mono tabular-nums"
                      />
                    </label>
                  </div>
                </div>

                {/* Quick Color Grade Link */}
                <div className="space-y-2.5 pt-3 border-t border-white/10">
                  <div className="flex items-center justify-between gap-2">
                    <h4 className="text-xs font-semibold text-slate-300">Color Wheels, LUTs &amp; Curves</h4>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => setTab('color')}
                        className="px-2 py-1 rounded bg-white/10 hover:bg-white/15 border border-white/15 text-[11px] font-medium text-slate-200 whitespace-nowrap"
                      >
                        Color Tab
                      </button>
                      <Link
                        to={buildStudioRouteUrl('/color-studio', {
                          projectId,
                          clipId: selectedClip.id,
                        })}
                        className="px-2 py-1 rounded bg-amber-400 hover:bg-amber-300 text-slate-950 text-[11px] font-semibold whitespace-nowrap"
                      >
                        Color Suite →
                      </Link>
                    </div>
                  </div>
                  <p className="text-[11px] text-slate-400 font-mono tabular-nums">
                    Exposure {selectedClip.colorGrade.brightness.toFixed(2)} · Contrast {selectedClip.colorGrade.contrast.toFixed(2)} · Sat {selectedClip.colorGrade.saturation.toFixed(2)}
                    {selectedClip.colorGrade.lutId ? ` · LUT: ${selectedClip.colorGrade.lutId}` : ''}
                  </p>
                </div>

                {/* Chroma Key */}
                <div className="space-y-2.5 pt-3 border-t border-white/10">
                  <div className="flex items-center justify-between">
                    <h4 className="text-xs font-semibold text-slate-300">Chroma Key (Export)</h4>
                    <input
                      type="checkbox"
                      aria-label="Enable chroma key"
                      checked={selectedClip.chromaKey.enabled}
                      onChange={(e) =>
                        onUpdateClip({
                          chromaKey: { ...selectedClip.chromaKey, enabled: e.target.checked },
                        })
                      }
                      className="accent-sky-400"
                    />
                  </div>
                  {selectedClip.chromaKey.enabled && (
                    <div className="space-y-2">
                      <label className="flex items-center justify-between text-xs text-slate-400">
                        <span>Key Color</span>
                        <input
                          type="color"
                          value={selectedClip.chromaKey.colorHex}
                          onChange={(e) =>
                            onUpdateClip({
                              chromaKey: { ...selectedClip.chromaKey, colorHex: e.target.value },
                            })
                          }
                          className="h-6 w-12 bg-[#0A0D14] border border-white/15 rounded"
                        />
                      </label>
                      <label className="block">
                        <div className="flex justify-between text-xs text-slate-400">
                          <span>Similarity</span>
                          <span className="font-mono tabular-nums">{selectedClip.chromaKey.similarity.toFixed(2)}</span>
                        </div>
                        <input
                          type="range"
                          min={0.05}
                          max={0.45}
                          step={0.02}
                          value={selectedClip.chromaKey.similarity}
                          onChange={(e) =>
                            onUpdateClip({
                              chromaKey: { ...selectedClip.chromaKey, similarity: Number(e.target.value) },
                            })
                          }
                          className="w-full accent-sky-400"
                        />
                      </label>
                    </div>
                  )}
                </div>

                {/* Audio & Speed */}
                <div className="space-y-2.5 pt-3 border-t border-white/10">
                  <h4 className="text-xs font-semibold text-slate-300">Audio &amp; Speed</h4>
                  <label className="block">
                    <div className="flex justify-between text-xs text-slate-400">
                      <span>Volume</span>
                      <span className="font-mono tabular-nums">{Math.round(selectedClip.volume * 100)}%</span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={1.5}
                      step={0.05}
                      value={selectedClip.volume}
                      onChange={(e) => onUpdateClip({ volume: Number(e.target.value) })}
                      className="w-full accent-sky-400 mt-1"
                    />
                  </label>
                  <label className="block">
                    <div className="flex justify-between text-xs text-slate-400">
                      <span>Speed (0.25x slow-mo – 4x)</span>
                      <span className="font-mono tabular-nums">{selectedClip.speed.toFixed(2)}x</span>
                    </div>
                    <input
                      type="range"
                      min={0.25}
                      max={4}
                      step={0.25}
                      value={selectedClip.speed}
                      onChange={(e) => onUpdateClip({ speed: Number(e.target.value) })}
                      className="w-full accent-sky-400 mt-1"
                    />
                  </label>
                </div>
              </>
            )}
          </>
        )}

        {tab === 'color' && (
          <div className="space-y-4">
            <div className="p-2.5 rounded-lg bg-amber-500/10 border border-amber-400/25 flex items-center justify-between gap-2">
              <span className="text-[11px] text-amber-100 leading-tight">
                {selectedClip
                  ? `Grade "${selectedClip.name}" with RGB Scopes & A/B Wipe`
                  : 'Need all 3 wheels side-by-side & RGB Scopes?'}
              </span>
              <Link
                to={buildStudioRouteUrl('/color-studio', {
                  projectId,
                  clipId: selectedClip?.id ?? null,
                })}
                className="px-2.5 py-1 rounded bg-amber-400 hover:bg-amber-300 text-slate-950 text-[10px] font-semibold shrink-0 whitespace-nowrap"
              >
                Open Color Suite →
              </Link>
            </div>

            {!selectedClip ? (
              <div className="p-4 rounded-lg bg-[#0A0D14] border border-white/10 text-center space-y-2">
                <p className="text-xs text-slate-300">
                  Select a timeline clip to grade with Lift, Gamma, Gain wheels, LUTs, and curves.
                </p>
              </div>
            ) : (
              <ColorGradingPanel
                compact
                colorGrade={selectedClip.colorGrade}
                blurAmount={selectedClip.blurAmount}
                onChange={(patch) => onUpdateClip(patch)}
              />
            )}
          </div>
        )}

        {tab === 'ai' && (
          <div className="space-y-4">
            <div className="p-2.5 rounded-lg bg-indigo-500/10 border border-indigo-400/25 flex items-center justify-between gap-2">
              <span className="text-[11px] text-indigo-200 leading-tight">
                Need reference faces, commercial briefs, voiceover TTS, or Gemini Omni?
              </span>
              <Link
                to={`/ai-studio?projectId=${encodeURIComponent(projectId)}`}
                className="px-2 py-1 rounded bg-indigo-500 hover:bg-indigo-400 text-white text-[10px] font-semibold shrink-0"
              >
                AI Studio →
              </Link>
            </div>
            {/* AI Mode Switcher */}
            <div className="grid grid-cols-3 gap-1 p-1 rounded-lg bg-[#0A0D14] border border-white/10">
              <button
                type="button"
                onClick={() => setAiMode('edit')}
                className={`py-1 rounded text-[11px] font-medium flex items-center justify-center gap-1 ${
                  aiMode === 'edit' ? 'bg-indigo-500/25 text-indigo-300' : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                <Sparkles className="w-3 h-3" /> Edit
              </button>
              <button
                type="button"
                onClick={() => setAiMode('storyboard')}
                className={`py-1 rounded text-[11px] font-medium flex items-center justify-center gap-1 ${
                  aiMode === 'storyboard' ? 'bg-indigo-500/25 text-indigo-300' : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                <Clapperboard className="w-3 h-3" /> Director
              </button>
              <button
                type="button"
                onClick={() => setAiMode('captions')}
                className={`py-1 rounded text-[11px] font-medium flex items-center justify-center gap-1 ${
                  aiMode === 'captions' ? 'bg-indigo-500/25 text-indigo-300' : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                <Subtitles className="w-3 h-3" /> Captions
              </button>
            </div>

            {aiError && (
              <div className="p-3 rounded-lg bg-rose-500/10 border border-rose-500/30 text-xs text-rose-300">
                {aiError}
              </div>
            )}

            {aiMode === 'edit' && (
              <div className="space-y-3">
                <p className="text-xs text-slate-400">
                  Describe timeline edits, motion presets, color passes, fades, or titles. Validated JSON changes apply on confirmation.
                </p>
                <textarea
                  rows={4}
                  value={aiPrompt}
                  onChange={(e) => setAiPrompt(e.target.value)}
                  placeholder="Apply ken-burns-in to the first clip, add 15f fades, and place a bold title at frame 0..."
                  className="w-full px-3 py-2 rounded-lg bg-[#0A0D14] border border-white/15 text-xs text-slate-100 placeholder:text-slate-500"
                />
                <div className="space-y-2">
                  <button
                    type="button"
                    disabled={aiLoading || !aiPrompt.trim()}
                    onClick={handleGeneratePlan}
                    className="w-full py-2 px-3 rounded-lg bg-indigo-500 hover:bg-indigo-400 disabled:opacity-50 text-white text-xs font-medium"
                  >
                    {aiLoading ? 'Generating Edit Plan...' : 'Propose Edit Plan'}
                  </button>
                  <button
                    type="button"
                    disabled={aiLoading}
                    onClick={() => void handleAutoEnhanceNow()}
                    className="w-full py-2 px-3 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-400/40 disabled:opacity-50 text-emerald-200 text-xs font-semibold flex items-center justify-center gap-1.5"
                  >
                    <Wand2 className="w-3.5 h-3.5" />
                    <span>Auto-Enhance Timeline Now</span>
                  </button>
                </div>
                {proposedPlan && (
                  <div className="p-3 rounded-lg bg-[#0A0D14] border border-indigo-400/30 space-y-3">
                    <div>
                      <p className="text-xs font-medium text-indigo-300">{proposedPlan.summary}</p>
                      <p className="text-[11px] text-slate-500 mt-0.5">
                        {proposedPlan.provider} · {proposedPlan.model} · {proposedPlan.operations.length} ops
                      </p>
                    </div>
                    <ul className="space-y-1.5 text-xs text-slate-300">
                      {proposedPlan.operations.map((op, i) => (
                        <li key={i} className="px-2 py-1.5 rounded bg-white/5 font-mono text-[11px]">
                          {op.type}
                          {op.type === 'add_title' ? `: "${op.text}" @ ${op.startFrame}f` : ''}
                          {'clipId' in op ? `: ${op.clipId}` : ''}
                        </li>
                      ))}
                    </ul>
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          onApplyAiPlan(proposedPlan.operations);
                          setProposedPlan(null);
                        }}
                        className="flex-1 py-1.5 px-2.5 rounded bg-sky-500 hover:bg-sky-400 text-slate-950 text-xs font-medium flex items-center justify-center gap-1"
                      >
                        <Check className="w-3.5 h-3.5" /> Apply Plan
                      </button>
                      <button
                        type="button"
                        onClick={onUndo}
                        className="py-1.5 px-2.5 rounded bg-white/5 hover:bg-white/10 text-slate-300 text-xs flex items-center gap-1"
                      >
                        <Undo2 className="w-3.5 h-3.5" /> Undo
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}

            {aiMode === 'storyboard' && (
              <div className="space-y-3">
                <p className="text-xs text-slate-400">
                  Generate a structured multi-scene director plan with camera motion presets and lower-third callouts.
                </p>
                <textarea
                  rows={3}
                  value={storyConcept}
                  onChange={(e) => setStoryConcept(e.target.value)}
                  placeholder="A crisp 15-second launch film for an electric studio workstation..."
                  className="w-full px-3 py-2 rounded-lg bg-[#0A0D14] border border-white/15 text-xs text-slate-100 placeholder:text-slate-500"
                />
                <label className="block">
                  <span className="text-xs text-slate-400">Target Duration (seconds)</span>
                  <input
                    type="number"
                    min={5}
                    max={90}
                    value={storySeconds}
                    onChange={(e) => setStorySeconds(Number(e.target.value) || 15)}
                    className="mt-1 w-full px-2.5 py-1.5 rounded bg-[#0A0D14] border border-white/15 text-xs font-mono tabular-nums"
                  />
                </label>
                <button
                  type="button"
                  disabled={aiLoading || !storyConcept.trim()}
                  onClick={handleGenerateStoryboard}
                  className="w-full py-2 px-3 rounded-lg bg-indigo-500 hover:bg-indigo-400 disabled:opacity-50 text-white text-xs font-medium"
                >
                  {aiLoading ? 'Directing Scenes...' : 'Generate Storyboard'}
                </button>
                {storyboard && (
                  <div className="p-3 rounded-lg bg-[#0A0D14] border border-indigo-400/30 space-y-2.5">
                    <p className="text-xs font-semibold text-indigo-300">{storyboard.conceptTitle}</p>
                    <p className="text-[11px] text-slate-400">{storyboard.logline}</p>
                    <div className="space-y-1.5 max-h-48 overflow-y-auto">
                      {storyboard.scenes.map((sc) => (
                        <div key={sc.sceneNumber} className="p-2 rounded bg-white/5 space-y-0.5">
                          <p className="text-[11px] font-medium text-slate-200">
                            {sc.sceneNumber}. {sc.title} · {sc.durationSeconds}s
                          </p>
                          <p className="text-[10px] text-slate-400">{sc.visualDirection}</p>
                        </div>
                      ))}
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        onApplyAiPlan(storyboard.operations);
                        setStoryboard(null);
                      }}
                      className="w-full py-1.5 px-2.5 rounded bg-sky-500 hover:bg-sky-400 text-slate-950 text-xs font-medium"
                    >
                      Apply Titles &amp; Motion to Timeline
                    </button>
                  </div>
                )}
              </div>
            )}

            {aiMode === 'captions' && (
              <div className="space-y-3">
                <p className="text-xs text-slate-400">
                  Paste voiceover copy or a topic to generate frame-timed lower-third captions and downloadable .SRT subtitles.
                </p>
                <textarea
                  rows={4}
                  value={captionScript}
                  onChange={(e) => setCaptionScript(e.target.value)}
                  placeholder="Welcome to our cloud studio. Edit multi-track timelines, animate keyframes, and render cinema MP4 exports..."
                  className="w-full px-3 py-2 rounded-lg bg-[#0A0D14] border border-white/15 text-xs text-slate-100 placeholder:text-slate-500"
                />
                <button
                  type="button"
                  disabled={aiLoading || !captionScript.trim()}
                  onClick={handleGenerateCaptions}
                  className="w-full py-2 px-3 rounded-lg bg-indigo-500 hover:bg-indigo-400 disabled:opacity-50 text-white text-xs font-medium"
                >
                  {aiLoading ? 'Timing Subtitles...' : 'Generate Timed Captions'}
                </button>
                {captionsResult && (
                  <div className="p-3 rounded-lg bg-[#0A0D14] border border-indigo-400/30 space-y-2.5">
                    <p className="text-xs font-medium text-indigo-300">
                      {captionsResult.segments.length} timed segments ready
                    </p>
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          onApplyAiPlan(captionsResult.operations);
                          setCaptionsResult(null);
                        }}
                        className="flex-1 py-1.5 px-2 rounded bg-sky-500 hover:bg-sky-400 text-slate-950 text-xs font-medium"
                      >
                        Add to Track
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          const blob = new Blob([captionsResult.srtContent], { type: 'text/plain' });
                          const url = URL.createObjectURL(blob);
                          const a = document.createElement('a');
                          a.href = url;
                          a.download = `captions-${projectId.slice(0, 8)}.srt`;
                          a.click();
                          URL.revokeObjectURL(url);
                        }}
                        className="py-1.5 px-2.5 rounded bg-white/5 hover:bg-white/10 text-slate-200 text-xs flex items-center gap-1"
                      >
                        <Download className="w-3 h-3" /> .SRT
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {tab === 'versions' && (
          <div className="space-y-4">
            <div>
              <h3 className="text-xs font-semibold text-slate-200">Timeline Version Snapshots</h3>
              <p className="text-xs text-slate-400 mt-1">
                Save immutable Cloud SQL checkpoints before major edits and restore any revision with one click.
              </p>
            </div>
            <div className="space-y-2">
              <input
                type="text"
                value={checkpointLabel}
                onChange={(e) => setCheckpointLabel(e.target.value)}
                placeholder="e.g. Pre-color grade pass..."
                className="w-full px-2.5 py-1.5 rounded bg-[#0A0D14] border border-white/15 text-xs text-slate-100"
              />
              <button
                type="button"
                onClick={() => void handleCreateCheckpoint()}
                className="w-full py-2 px-3 rounded-lg bg-sky-500 hover:bg-sky-400 text-slate-950 text-xs font-semibold flex items-center justify-center gap-1.5"
              >
                <Wand2 className="w-3.5 h-3.5" />
                <span>{checkpointLabel.trim() ? 'Save Checkpoint Snapshot' : 'Auto-Checkpoint Snapshot Now'}</span>
              </button>
            </div>

            {versionNotice && (
              <p className="text-xs text-sky-300">{versionNotice}</p>
            )}

            {versionsLoading ? (
              <p className="text-xs text-slate-400">Loading checkpoints...</p>
            ) : versions.length === 0 ? (
              <p className="text-xs text-slate-500 py-4 text-center">No saved checkpoints yet.</p>
            ) : (
              <div className="space-y-2">
                {versions.map((ver) => (
                  <div
                    key={ver.id}
                    className="p-2.5 rounded-lg bg-[#0A0D14] border border-white/10 flex items-center justify-between gap-2"
                  >
                    <div className="min-w-0">
                      <p className="text-xs font-medium text-slate-200 truncate">
                        v{ver.versionNumber} · {ver.label}
                      </p>
                      <p className="text-[11px] text-slate-500 font-mono">
                        {new Date(ver.createdAt).toLocaleString()}
                      </p>
                    </div>
                    <button
                      type="button"
                      aria-label={`Restore ${ver.label}`}
                      onClick={() => void handleRestoreCheckpoint(ver.id)}
                      className="px-2 py-1 rounded bg-white/5 hover:bg-white/10 text-sky-300 text-[11px] flex items-center gap-1 shrink-0"
                    >
                      <RotateCcw className="w-3 h-3" /> Restore
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {tab === 'cgi' && (
          <div className="space-y-4">
            <div className="p-3 rounded-lg bg-sky-500/10 border border-sky-400/30 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-xs font-semibold text-sky-200 flex items-center gap-1.5">
                  <Box className="w-3.5 h-3.5 text-sky-400" />
                  <span>Real-Time 3D WebGL Stage</span>
                </h3>
                <span className="text-[10px] font-mono text-sky-300">Free GPU</span>
              </div>
              <p className="text-[11px] text-slate-300 leading-relaxed">
                Preview procedural PBR 3D rigs with studio reflections, exploded parts &amp; camera presets, then bake stills or 3D motion clips straight to your timeline.
              </p>
              <div className="flex flex-col gap-1.5">
                {onOpen3DStudio && (
                  <button
                    type="button"
                    onClick={onOpen3DStudio}
                    className="w-full py-2 px-3 rounded-lg bg-sky-500 hover:bg-sky-400 text-slate-950 text-xs font-semibold transition-colors"
                  >
                    Open Live 3D Studio Modal
                  </button>
                )}
                <Link
                  to={buildStudioRouteUrl('/3d-studio', { projectId })}
                  className="w-full py-1.5 px-3 rounded-lg bg-white/10 hover:bg-white/15 border border-white/15 text-slate-100 text-[11px] font-medium text-center transition-colors"
                >
                  Open Full 3D &amp; CGI Workspace →
                </Link>
              </div>
            </div>

            <div className="pt-2 border-t border-white/10">
              <h3 className="text-xs font-semibold text-slate-200">Offline Blender CGI Script</h3>
              <p className="text-xs text-slate-400 mt-1">
                {capabilities?.blenderAvailable
                  ? 'Blender CLI detected on worker host. Queue a validated Cycles background render.'
                  : 'Generate a validated Blender Python scene script for offline Cycles rendering.'}
              </p>
            </div>

            <label className="block">
              <span className="text-xs text-slate-400">Scene Template</span>
              <select
                value={cgiTemplate}
                onChange={(e) => setCgiTemplate(e.target.value as typeof cgiTemplate)}
                className="mt-1 w-full px-2.5 py-1.5 rounded bg-[#0A0D14] border border-white/15 text-xs text-slate-100"
              >
                <option value="studio_turntable">Studio Turntable</option>
                <option value="neon_logo_extrude">3D Extruded Title</option>
                <option value="product_pedestal">Product Pedestal</option>
                <option value="orbital_hologram">Gyro Hologram</option>
                <option value="cyber_mech_core">Cyber Reactor</option>
                <option value="aurora_portal">Aurora Portal</option>
              </select>
            </label>

            <label className="block">
              <span className="text-xs text-slate-400">3D Scene Title</span>
              <input
                type="text"
                value={cgiTitle}
                onChange={(e) => setCgiTitle(e.target.value)}
                className="mt-1 w-full px-2.5 py-1.5 rounded bg-[#0A0D14] border border-white/15 text-xs text-slate-100"
              />
            </label>

            <div className="grid grid-cols-2 gap-2">
              <label className="block">
                <span className="text-xs text-slate-400">Frames</span>
                <input
                  type="number"
                  min={1}
                  max={240}
                  value={cgiFrames}
                  onChange={(e) => setCgiFrames(Number(e.target.value) || 60)}
                  className="mt-1 w-full px-2 py-1 rounded bg-[#0A0D14] border border-white/15 text-xs font-mono tabular-nums"
                />
              </label>
              <label className="block">
                <span className="text-xs text-slate-400">Accent Color</span>
                <input
                  type="color"
                  value={cgiColor}
                  onChange={(e) => setCgiColor(e.target.value)}
                  className="mt-1 w-full h-7 rounded bg-[#0A0D14] border border-white/15"
                />
              </label>
            </div>

            <div className="space-y-2">
              <button
                type="button"
                disabled={cgiLoading}
                onClick={handleCreateBlenderJob}
                className="w-full py-2 px-3 rounded-lg bg-sky-500 hover:bg-sky-400 disabled:opacity-50 text-slate-950 text-xs font-medium"
              >
                {cgiLoading ? 'Preparing Blender Job...' : 'Generate Blender CGI Job'}
              </button>
              <button
                type="button"
                disabled={cgiLoading}
                onClick={() => {
                  setCgiTemplate('studio_turntable');
                  setCgiFrames(90);
                  void handleCreateBlenderJob();
                }}
                className="w-full py-2 px-3 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-400/40 disabled:opacity-50 text-emerald-200 text-xs font-semibold flex items-center justify-center gap-1.5"
              >
                <Wand2 className="w-3.5 h-3.5" />
                <span>Auto-Queue 3D Turntable</span>
              </button>
            </div>

            {cgiResult && (
              <div className="p-3 rounded-lg bg-[#0A0D14] border border-white/15 space-y-2">
                <p className="text-xs text-slate-300">{cgiResult.message}</p>
                {cgiResult.script && (
                  <>
                    <pre className="p-2 rounded bg-black/60 text-[10px] font-mono text-sky-300 overflow-x-auto max-h-44">
                      {cgiResult.script}
                    </pre>
                    <button
                      type="button"
                      onClick={() => {
                        const blob = new Blob([cgiResult.script || ''], { type: 'text/x-python' });
                        const url = URL.createObjectURL(blob);
                        const link = document.createElement('a');
                        link.href = url;
                        link.download = `${cgiTemplate}.py`;
                        link.click();
                        URL.revokeObjectURL(url);
                      }}
                      className="w-full py-1.5 px-2.5 rounded bg-white/5 hover:bg-white/10 border border-white/15 text-xs text-sky-300 font-medium flex items-center justify-center gap-1.5"
                    >
                      <Download className="w-3.5 h-3.5" /> Download .py Script
                    </button>
                  </>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    </aside>
  );
}
