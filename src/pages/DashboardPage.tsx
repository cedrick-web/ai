import { useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  Archive,
  Clapperboard,
  Copy,
  Film,
  FolderPlus,
  GitBranch,
  Monitor,
  Pencil,
  Play,
  Search,
  Smartphone,
  Square,
  Trash2,
  Wand2,
} from 'lucide-react';
import { StudioShell } from '../components/StudioShell';
import { api } from '../lib/api';
import { buildStudioRouteUrl } from '../lib/studioNavigation';
import { applyAiEditOperations, framesToTimecode, getSequenceDurationFrames } from '../lib/timeline';
import {
  BUILTIN_WORKFLOW_TEMPLATES,
  DEFAULT_PRODUCTION_BIBLE,
  normalizeProductionBible,
  resolveBrandTitleStyle,
  type ProductionBible,
  type WorkflowPipeline,
} from '../lib/workflows';
import { runWorkflowPipelineEndToEnd } from '../lib/workflowRunner';
import { useStudioContextStore } from '../stores/studioContextStore';
import type { AspectRatioPreset, ProjectRecord } from '../types/studio';

const STARTER_TEMPLATES: Array<{
  id: string;
  label: string;
  spec: string;
  width: number;
  height: number;
  fps: number;
  aspectRatio: AspectRatioPreset;
  icon: typeof Monitor;
}> = [
  {
    id: 'cinema-16-9',
    label: 'YouTube & Cinema 16:9',
    spec: '1920×1080 · 30 fps',
    width: 1920,
    height: 1080,
    fps: 30,
    aspectRatio: '16:9',
    icon: Monitor,
  },
  {
    id: 'vertical-9-16',
    label: 'Shorts & Reels 9:16',
    spec: '1080×1920 · 60 fps',
    width: 1080,
    height: 1920,
    fps: 60,
    aspectRatio: '9:16',
    icon: Smartphone,
  },
  {
    id: 'square-1-1',
    label: 'Social Feed 1:1',
    spec: '1080×1080 · 30 fps',
    width: 1080,
    height: 1080,
    fps: 30,
    aspectRatio: '1:1',
    icon: Square,
  },
  {
    id: 'widescreen-21-9',
    label: 'Anamorphic Trailer 21:9',
    spec: '1920×820 · 24 fps',
    width: 1920,
    height: 820,
    fps: 24,
    aspectRatio: '21:9',
    icon: Clapperboard,
  },
];

export function DashboardPage() {
  const navigate = useNavigate();
  const [projects, setProjects] = useState<ProjectRecord[]>([]);
  const [assetCount, setAssetCount] = useState<number>(0);
  const [completedRenders, setCompletedRenders] = useState<number>(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<'active' | 'archived' | 'all'>('active');
  const [search, setSearch] = useState('');

  const [createOpen, setCreateOpen] = useState(false);
  const [newName, setNewName] = useState('');
  const [newDesc, setNewDesc] = useState('');
  const [newResolution, setNewResolution] = useState<'1280x720' | '1920x1080' | '1080x1920' | '1080x1080'>('1920x1080');
  const [newFps, setNewFps] = useState(30);
  const [creating, setCreating] = useState(false);
  const [creatingTemplateId, setCreatingTemplateId] = useState<string | null>(null);
  const [autoCreating, setAutoCreating] = useState(false);

  const [bible, setBible] = useState<ProductionBible>(DEFAULT_PRODUCTION_BIBLE);
  const [pipelines, setPipelines] = useState<WorkflowPipeline[]>(BUILTIN_WORKFLOW_TEMPLATES);
  const [selectedPipelineId, setSelectedPipelineId] = useState<string>(BUILTIN_WORKFLOW_TEMPLATES[0].id);
  const [runningPipeline, setRunningPipeline] = useState(false);
  const [pipelineStatus, setPipelineStatus] = useState<string | null>(null);

  const [renameTarget, setRenameTarget] = useState<ProjectRecord | null>(null);
  const [renameValue, setRenameValue] = useState('');
  const [deleteTarget, setDeleteTarget] = useState<ProjectRecord | null>(null);

  const loadWorkspaceData = async () => {
    setLoading(true);
    setError(null);
    try {
      const [projRes, assetsRes, jobsRes, bibleRes, wfRes] = await Promise.all([
        api.listProjects(filter),
        api.listAssets().catch(() => ({ assets: [] })),
        api.listJobs().catch(() => ({ jobs: [] })),
        api.getBible().catch(() => ({ bible: DEFAULT_PRODUCTION_BIBLE })),
        api.getWorkflows().catch(() => ({ pipelines: BUILTIN_WORKFLOW_TEMPLATES })),
      ]);
      setProjects(projRes.projects);
      if (filter === 'active') {
        useStudioContextStore.getState().syncProjects(projRes.projects);
      }
      setAssetCount(assetsRes.assets.length);
      setCompletedRenders(jobsRes.jobs.filter((j) => j.status === 'succeeded').length);
      setBible(normalizeProductionBible(bibleRes.bible));
      const list = wfRes.pipelines.length > 0 ? wfRes.pipelines : BUILTIN_WORKFLOW_TEMPLATES;
      setPipelines(list);
      setSelectedPipelineId((prev) => (list.some((p) => p.id === prev) ? prev : list[0].id));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load projects');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadWorkspaceData();
  }, [filter]);

  const handleCreate = async (e: FormEvent) => {
    e.preventDefault();
    if (!newName.trim()) return;
    setCreating(true);
    try {
      const [w, h] = newResolution.split('x').map(Number);
      const aspectRatio: AspectRatioPreset =
        w === h ? '1:1' : w < h ? '9:16' : '16:9';
      const res = await api.createProject({
        name: newName.trim(),
        description: newDesc.trim() || undefined,
        width: w,
        height: h,
        frameRate: newFps,
        aspectRatio,
      });
      useStudioContextStore.getState().upsertProject(res.project);
      setCreateOpen(false);
      setNewName('');
      setNewDesc('');
      navigate(`/editor/${res.project.id}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create project');
    } finally {
      setCreating(false);
    }
  };

  const handleQuickTemplateCreate = async (tpl: (typeof STARTER_TEMPLATES)[number]) => {
    setCreatingTemplateId(tpl.id);
    setError(null);
    try {
      const res = await api.createProject({
        name: `${tpl.label.split(' ')[0]} Sequence`,
        description: `Starter template · ${tpl.spec}`,
        width: tpl.width,
        height: tpl.height,
        frameRate: tpl.fps,
        aspectRatio: tpl.aspectRatio,
      });
      useStudioContextStore.getState().upsertProject(res.project);
      navigate(`/editor/${res.project.id}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create starter sequence');
    } finally {
      setCreatingTemplateId(null);
    }
  };

  const handleAutoCreateStarterProject = async () => {
    setAutoCreating(true);
    setError(null);
    try {
      const brandLabel = bible.brandKit.brandName || 'AI Video Studio';
      const brandCta = bible.brandKit.defaultCta || bible.brandKit.tagline || '1080p Master Sequence';
      const centerStyle = resolveBrandTitleStyle('bold-center', bible);
      const lowerStyle = resolveBrandTitleStyle('lower-third', bible);

      const created = await api.createProject({
        name: `${brandLabel} · ${new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`,
        description: `Auto-staged with ${brandLabel} Brand Kit & Continuity Rules`,
        width: 1920,
        height: 1080,
        frameRate: 30,
        aspectRatio: '16:9',
      });
      let seeded = applyAiEditOperations(created.project.timelineJson, [
        {
          type: 'add_title',
          text: brandLabel,
          startFrame: 0,
          durationFrames: 90,
          stylePreset: 'bold-center',
        },
        {
          type: 'add_title',
          text: bible.brandKit.tagline || 'Cinema NLE · Real-Time Scopes & LUTs',
          startFrame: 92,
          durationFrames: 90,
          stylePreset: 'cinematic-clean',
        },
        {
          type: 'add_title',
          text: brandCta,
          startFrame: 184,
          durationFrames: 90,
          stylePreset: 'lower-third',
        },
      ]);
      seeded = {
        ...seeded,
        sequence: {
          ...seeded.sequence,
          duckMusicUnderVoice: true,
        },
        tracks: seeded.tracks.map((tr) => ({
          ...tr,
          clips: tr.clips.map((c) => {
            if (c.kind !== 'title' || !c.title) return c;
            const st = c.title.stylePreset === 'bold-center' ? centerStyle : lowerStyle;
            return {
              ...c,
              fadeInFrames: 10,
              fadeOutFrames: 10,
              transitionIn: { type: 'crossfade', durationFrames: 10 },
              ...(bible.systemRules?.autoApplyBrandToTitles
                ? { title: { ...c.title, colorHex: st.colorHex, backgroundHex: st.backgroundHex } }
                : {}),
            };
          }),
        })),
      };
      const saved = await api.updateProject(created.project.id, { timelineJson: seeded });
      useStudioContextStore.getState().upsertProject(saved.project);
      navigate(`/editor/${created.project.id}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Auto-create project failed');
    } finally {
      setAutoCreating(false);
    }
  };

  const handleRunSelectedPipeline = async () => {
    const pipeline = pipelines.find((p) => p.id === selectedPipelineId) ?? pipelines[0];
    if (!pipeline || runningPipeline) return;
    setRunningPipeline(true);
    setError(null);
    setPipelineStatus(`Running "${pipeline.name}"...`);
    try {
      const result = await runWorkflowPipelineEndToEnd({
        pipeline,
        bible,
        onLog: (msg) => setPipelineStatus(msg),
      });
      navigate(`/editor/${result.projectId}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Workflow pipeline launch failed');
      setPipelineStatus(null);
    } finally {
      setRunningPipeline(false);
    }
  };

  const handleDuplicate = async (projectId: string) => {
    try {
      const res = await api.duplicateProject(projectId);
      setProjects((prev) => [res.project, ...prev]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to duplicate project');
    }
  };

  const handleArchiveToggle = async (project: ProjectRecord) => {
    try {
      const nextStatus = project.status === 'archived' ? 'active' : 'archived';
      await api.updateProject(project.id, { status: nextStatus });
      void loadWorkspaceData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update project status');
    }
  };

  const handleRenameSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!renameTarget || !renameValue.trim()) return;
    try {
      const res = await api.updateProject(renameTarget.id, { name: renameValue.trim() });
      setProjects((prev) => prev.map((p) => (p.id === res.project.id ? res.project : p)));
      setRenameTarget(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Rename failed');
    }
  };

  const handleDeleteConfirm = async () => {
    if (!deleteTarget) return;
    try {
      await api.deleteProject(deleteTarget.id);
      setProjects((prev) => prev.filter((p) => p.id !== deleteTarget.id));
      setDeleteTarget(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Delete failed');
    }
  };

  const filtered = projects.filter((p) =>
    p.name.toLowerCase().includes(search.toLowerCase()),
  );

  return (
    <StudioShell
      title="Projects"
      subtitle="Cloud SQL video sequences, starter templates, and timeline revisions"
      action={
        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={autoCreating}
            onClick={() => void handleAutoCreateStarterProject()}
            className="px-3.5 py-2 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-400/40 disabled:opacity-50 text-emerald-200 text-xs font-semibold flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
          >
            <Wand2 className="w-3.5 h-3.5" />
            <span>{autoCreating ? 'Creating...' : 'Auto-Create & Open Studio'}</span>
          </button>
          <button
            type="button"
            onClick={() => setCreateOpen(true)}
            className="px-4 py-2 rounded-lg bg-sky-500 hover:bg-sky-400 text-slate-950 text-xs font-semibold flex items-center gap-2 transition-colors whitespace-nowrap shrink-0"
          >
            <FolderPlus className="w-4 h-4" />
            <span>New Project</span>
          </button>
        </div>
      }
    >
      <div className="space-y-6">
        {/* Studio Overview Strip */}
        <section
          aria-label="Workspace summary"
          className="grid grid-cols-3 divide-x divide-white/10 rounded-xl bg-[#101522] border border-white/10"
        >
          <div className="px-5 py-3.5">
            <p className="text-xs text-slate-400">Sequences</p>
            <p className="text-xl font-semibold text-slate-100 font-mono tabular-nums mt-0.5">{projects.length}</p>
          </div>
          <div className="px-5 py-3.5">
            <p className="text-xs text-slate-400">Media Assets</p>
            <p className="text-xl font-semibold text-slate-100 font-mono tabular-nums mt-0.5">{assetCount}</p>
          </div>
          <div className="px-5 py-3.5">
            <p className="text-xs text-slate-400">Completed Renders</p>
            <p className="text-xl font-semibold text-emerald-400 font-mono tabular-nums mt-0.5">{completedRenders}</p>
          </div>
        </section>

        {/* Workflow Pipelines & Continuity Bible Launcher */}
        <section
          aria-label="Workflow pipelines and brand continuity launcher"
          className="rounded-xl bg-[#101522] border border-emerald-400/25 p-4 flex flex-wrap items-center justify-between gap-3"
        >
          <div className="min-w-0 space-y-0.5">
            <div className="flex items-center gap-2 text-xs font-semibold text-emerald-300">
              <GitBranch className="w-4 h-4 shrink-0" />
              <span>Run Saved Workflow Pipeline</span>
              <span className="text-[11px] font-mono text-slate-400">
                · Brand: {bible.brandKit.brandName}
                {bible.systemRules?.activeCharacterId
                  ? ` · Cast: ${bible.characters.find((c) => c.id === bible.systemRules?.activeCharacterId)?.name ?? 'Active'}`
                  : ''}
              </span>
            </div>
            <p className="text-[11px] text-slate-400 truncate">
              {pipelineStatus ||
                'Executes brief, Continuity Bible lock, AI Director, free still/motion/audio generation & auto-assembled timeline.'}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Select workflow pipeline to launch"
              value={selectedPipelineId}
              onChange={(e) => setSelectedPipelineId(e.target.value)}
              className="px-2.5 py-1.5 rounded-lg bg-[#0A0D14] border border-white/15 text-xs text-slate-100 max-w-60"
            >
              {pipelines.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
            <button
              type="button"
              disabled={runningPipeline}
              onClick={() => void handleRunSelectedPipeline()}
              className="px-3.5 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 disabled:opacity-50 text-slate-950 text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap"
            >
              <Play className="w-3.5 h-3.5" />
              <span>{runningPipeline ? 'Producing Cut...' : 'Run Pipeline & Edit'}</span>
            </button>
            <Link
              to="/workflows"
              className="px-2.5 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-xs text-slate-300 whitespace-nowrap"
            >
              Configure Rules
            </Link>
          </div>
        </section>

        {/* Starter Sequence Templates */}
        <section aria-label="Starter sequence templates" className="space-y-2.5">
          <div className="flex items-center justify-between">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-400">Quick-Start Sequence Formats</h2>
          </div>
          <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3">
            {STARTER_TEMPLATES.map((tpl) => {
              const Icon = tpl.icon;
              const isCreating = creatingTemplateId === tpl.id;
              return (
                <button
                  key={tpl.id}
                  type="button"
                  disabled={Boolean(creatingTemplateId)}
                  onClick={() => void handleQuickTemplateCreate(tpl)}
                  className="text-left p-3.5 rounded-xl bg-[#101522] hover:bg-[#141B2D] border border-white/10 hover:border-sky-400/35 transition-colors flex items-center gap-3 disabled:opacity-50"
                >
                  <span className="w-9 h-9 rounded-lg bg-sky-500/10 border border-sky-400/20 text-sky-300 flex items-center justify-center shrink-0">
                    <Icon className="w-4 h-4" />
                  </span>
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-slate-100 truncate">
                      {isCreating ? 'Creating...' : tpl.label}
                    </p>
                    <p className="text-[11px] text-slate-400 font-mono tabular-nums mt-0.5">{tpl.spec}</p>
                  </div>
                </button>
              );
            })}
          </div>
        </section>

        {/* Filter & Search Bar */}
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-1 p-1 rounded-lg bg-[#101522] border border-white/10">
            {(['active', 'archived', 'all'] as const).map((tab) => (
              <button
                key={tab}
                type="button"
                onClick={() => setFilter(tab)}
                className={`px-3 py-1.5 rounded-md text-xs font-medium capitalize transition-colors ${
                  filter === tab ? 'bg-sky-500/20 text-sky-300' : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {tab}
              </button>
            ))}
          </div>

          <div className="relative w-full sm:w-72">
            <Search className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search projects..."
              aria-label="Search projects"
              className="w-full pl-9 pr-3 py-2 rounded-lg bg-[#101522] border border-white/10 text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-sky-400"
            />
          </div>
        </div>

        {error && (
          <div role="alert" className="p-4 rounded-xl bg-rose-500/10 border border-rose-500/30 text-sm text-rose-300">
            {error}
          </div>
        )}

        {loading ? (
          <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-4">
            {[1, 2, 3].map((i) => (
              <div key={i} className="h-44 rounded-xl bg-[#101522] border border-white/10 animate-pulse" />
            ))}
          </div>
        ) : filtered.length === 0 ? (
          <div className="rounded-xl bg-[#101522] border border-white/10 p-12 text-center space-y-4">
            <div className="w-12 h-12 rounded-xl bg-sky-500/10 border border-sky-400/20 flex items-center justify-center mx-auto text-sky-400">
              <Film className="w-6 h-6" />
            </div>
            <div className="space-y-1">
              <h2 className="text-base font-semibold text-slate-100">No projects found</h2>
              <p className="text-sm text-slate-400 max-w-md mx-auto">
                Create a sequence or click a starter format above to import media, keyframe animations, and render MP4/WebM exports.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setCreateOpen(true)}
              className="px-4 py-2 rounded-lg bg-sky-500 hover:bg-sky-400 text-slate-950 text-xs font-semibold inline-flex items-center gap-2"
            >
              <FolderPlus className="w-4 h-4" />
              <span>Create First Project</span>
            </button>
          </div>
        ) : (
          <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-4">
            {filtered.map((project) => {
              const durationFrames = getSequenceDurationFrames(project.timelineJson);
              const clipCount = project.timelineJson.tracks.reduce((sum, t) => sum + t.clips.length, 0);
              return (
                <article
                  key={project.id}
                  className="rounded-xl bg-[#101522] border border-white/10 p-5 flex flex-col justify-between gap-4 hover:border-white/20 transition-colors"
                >
                  <div className="space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <Link
                        to={`/editor/${project.id}`}
                        className="text-base font-semibold text-slate-100 hover:text-sky-300 transition-colors truncate"
                      >
                        {project.name}
                      </Link>
                      <span className="text-[11px] font-mono text-slate-500 shrink-0">{project.aspectRatio}</span>
                    </div>
                    <p className="text-xs text-slate-400 font-mono tabular-nums">
                      {project.width}×{project.height} · {project.frameRate} fps · {framesToTimecode(durationFrames, project.frameRate)} · {clipCount} clips
                    </p>
                    {project.description && (
                      <p className="text-xs text-slate-400 line-clamp-2">{project.description}</p>
                    )}
                  </div>

                  <div className="pt-3 border-t border-white/10 flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5">
                      <Link
                        to={`/editor/${project.id}`}
                        onClick={() => useStudioContextStore.getState().setActiveProjectId(project.id)}
                        className="px-3 py-1.5 rounded-lg bg-sky-500/15 hover:bg-sky-500/25 text-sky-300 text-xs font-medium transition-colors"
                      >
                        Open Editor
                      </Link>
                      <Link
                        to={buildStudioRouteUrl('/color-studio', { projectId: project.id })}
                        onClick={() => useStudioContextStore.getState().setActiveProjectId(project.id)}
                        className="px-2.5 py-1.5 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 text-amber-200 text-xs font-medium transition-colors"
                      >
                        Color
                      </Link>
                    </div>

                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        aria-label={`Rename ${project.name}`}
                        onClick={() => {
                          setRenameTarget(project);
                          setRenameValue(project.name);
                        }}
                        className="p-1.5 rounded text-slate-400 hover:text-slate-100 hover:bg-white/5"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        aria-label={`Duplicate ${project.name}`}
                        onClick={() => handleDuplicate(project.id)}
                        className="p-1.5 rounded text-slate-400 hover:text-slate-100 hover:bg-white/5"
                      >
                        <Copy className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        aria-label={`${project.status === 'archived' ? 'Restore' : 'Archive'} ${project.name}`}
                        onClick={() => handleArchiveToggle(project)}
                        className="p-1.5 rounded text-slate-400 hover:text-slate-100 hover:bg-white/5"
                      >
                        <Archive className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        aria-label={`Delete ${project.name}`}
                        onClick={() => setDeleteTarget(project)}
                        className="p-1.5 rounded text-slate-400 hover:text-rose-300 hover:bg-rose-500/10"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </div>

      {/* Create Project Modal */}
      {createOpen && (
        <div role="dialog" aria-modal="true" aria-labelledby="create-project-title" className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4">
          <form onSubmit={handleCreate} className="w-full max-w-md rounded-xl bg-[#111622] border border-white/15 p-6 space-y-4">
            <h2 id="create-project-title" className="text-base font-semibold text-slate-100">Create New Project</h2>
            <label className="block">
              <span className="text-xs font-medium text-slate-300">Project Name</span>
              <input
                type="text"
                required
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder="Product Launch Teaser"
                className="mt-1.5 w-full px-3 py-2 rounded-lg bg-[#0A0D14] border border-white/15 text-sm text-slate-100"
              />
            </label>
            <label className="block">
              <span className="text-xs font-medium text-slate-300">Description (optional)</span>
              <input
                type="text"
                value={newDesc}
                onChange={(e) => setNewDesc(e.target.value)}
                placeholder="1080p edit with keyframes, LUT grade, and captions"
                className="mt-1.5 w-full px-3 py-2 rounded-lg bg-[#0A0D14] border border-white/15 text-sm text-slate-100"
              />
            </label>
            <div className="grid grid-cols-2 gap-3">
              <label className="block">
                <span className="text-xs font-medium text-slate-300">Resolution</span>
                <select
                  value={newResolution}
                  onChange={(e) => setNewResolution(e.target.value as typeof newResolution)}
                  className="mt-1.5 w-full px-3 py-2 rounded-lg bg-[#0A0D14] border border-white/15 text-sm text-slate-100"
                >
                  <option value="1280x720">1280×720 (720p HD)</option>
                  <option value="1920x1080">1920×1080 (1080p)</option>
                  <option value="1080x1920">1080×1920 (9:16 Vertical)</option>
                  <option value="1080x1080">1080×1080 (1:1 Square)</option>
                </select>
              </label>
              <label className="block">
                <span className="text-xs font-medium text-slate-300">Frame Rate</span>
                <select
                  value={newFps}
                  onChange={(e) => setNewFps(Number(e.target.value))}
                  className="mt-1.5 w-full px-3 py-2 rounded-lg bg-[#0A0D14] border border-white/15 text-sm text-slate-100"
                >
                  <option value={24}>24 fps</option>
                  <option value={30}>30 fps</option>
                  <option value={60}>60 fps</option>
                </select>
              </label>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setCreateOpen(false)}
                className="px-4 py-2 rounded-lg bg-white/5 hover:bg-white/10 text-xs font-medium text-slate-300"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={creating}
                className="px-4 py-2 rounded-lg bg-sky-500 hover:bg-sky-400 disabled:opacity-50 text-xs font-semibold text-slate-950"
              >
                {creating ? 'Creating...' : 'Create & Open Editor'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Rename Modal */}
      {renameTarget && (
        <div role="dialog" aria-modal="true" className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4">
          <form onSubmit={handleRenameSubmit} className="w-full max-w-sm rounded-xl bg-[#111622] border border-white/15 p-6 space-y-4">
            <h2 className="text-base font-semibold text-slate-100">Rename Project</h2>
            <input
              type="text"
              required
              value={renameValue}
              onChange={(e) => setRenameValue(e.target.value)}
              className="w-full px-3 py-2 rounded-lg bg-[#0A0D14] border border-white/15 text-sm text-slate-100"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setRenameTarget(null)}
                className="px-3 py-1.5 rounded-lg bg-white/5 text-xs text-slate-300"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-1.5 rounded-lg bg-sky-500 text-xs font-semibold text-slate-950"
              >
                Save Name
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Delete Confirmation Modal */}
      {deleteTarget && (
        <div role="dialog" aria-modal="true" className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4">
          <div className="w-full max-w-sm rounded-xl bg-[#111622] border border-white/15 p-6 space-y-4">
            <h2 className="text-base font-semibold text-slate-100">Delete Project</h2>
            <p className="text-sm text-slate-400">
              Are you sure you want to permanently delete <span className="text-slate-100 font-medium">{deleteTarget.name}</span>?
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                className="px-3 py-1.5 rounded-lg bg-white/5 text-xs text-slate-300"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleDeleteConfirm}
                className="px-4 py-1.5 rounded-lg bg-rose-500 hover:bg-rose-400 text-xs font-semibold text-white"
              >
                Delete Project
              </button>
            </div>
          </div>
        </div>
      )}
    </StudioShell>
  );
}
