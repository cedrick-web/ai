import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ArrowLeft, ArrowRight, Box, Clapperboard } from 'lucide-react';
import { StudioShell } from '../components/StudioShell';
import {
  ThreeStudioWorkbench,
  type BlenderQueuePayload,
} from '../components/ThreeStudioWorkbench';
import { api } from '../lib/api';
import { buildEditorUrl, resolveActiveProjectId } from '../lib/studioNavigation';
import { appendAssetClipToTimeline } from '../lib/timeline';
import {
  DEFAULT_PRODUCTION_BIBLE,
  normalizeProductionBible,
  type ProductionBible,
} from '../lib/workflows';
import type { ProjectRecord } from '../types/studio';
import { useAuthStore } from '../stores/authStore';
import { useStudioContextStore } from '../stores/studioContextStore';
import { PWAInstallButton } from '../components/PWAInstallButton';

export function ThreeStudioPage() {
  const { user } = useAuthStore();
  const [searchParams, setSearchParams] = useSearchParams();
  const urlProjectId = searchParams.get('projectId') || '';
  const {
    activeProjectId: storedProjectId,
    setActiveProjectId,
    setActiveClipId,
    syncProjects,
    upsertProject,
  } = useStudioContextStore();

  const [projects, setProjects] = useState<ProjectRecord[]>([]);
  const [selectedProjectId, setSelectedProjectId] = useState<string>(urlProjectId || storedProjectId);
  const [lastBakedClipId, setLastBakedClipId] = useState<string>('');
  const [bible, setBible] = useState<ProductionBible>(DEFAULT_PRODUCTION_BIBLE);
  const [statusBanner, setStatusBanner] = useState<string | null>(null);

  useEffect(() => {
    if (!user) return;
    let active = true;
    Promise.all([
      api.listProjects(),
      api.getBible().catch(() => ({ bible: DEFAULT_PRODUCTION_BIBLE })),
    ])
      .then(([res, bibleRes]) => {
        if (!active) return;
        setProjects(res.projects);
        setBible(normalizeProductionBible(bibleRes.bible));
        const resolved = syncProjects(res.projects, urlProjectId || storedProjectId);
        if (resolved) {
          setSelectedProjectId(resolved);
        }
      })
      .catch(() => {
        // Non-fatal: standalone GLB/PNG/WebM/Blender exports still remain active
      });
    return () => {
      active = false;
    };
  }, [user, urlProjectId]);

  useEffect(() => {
    if (!urlProjectId || projects.length === 0) return;
    const valid = resolveActiveProjectId(urlProjectId, selectedProjectId, projects);
    if (valid && valid !== selectedProjectId) {
      setSelectedProjectId(valid);
    }
  }, [urlProjectId, projects]);

  const handleSelectProject = (nextId: string) => {
    setSelectedProjectId(nextId);
    setActiveProjectId(nextId);
    setLastBakedClipId('');
    const nextParams = new URLSearchParams(searchParams);
    if (nextId) nextParams.set('projectId', nextId);
    else nextParams.delete('projectId');
    setSearchParams(nextParams, { replace: true });
  };

  const bakeAssetToProject = async (blob: Blob, filename: string) => {
    if (!selectedProjectId) {
      throw new Error('Select a Cloud SQL project first to bake into timeline.');
    }
    const file = new File([blob], filename, {
      type: blob.type || (filename.endsWith('.webm') ? 'video/webm' : 'image/png'),
    });
    const uploaded = await api.uploadAsset(file, selectedProjectId);
    let addedNote = '';
    try {
      const { project } = await api.getProject(selectedProjectId);
      const appended = appendAssetClipToTimeline(project.timelineJson, uploaded.asset);
      const saved = await api.updateProject(project.id, { timelineJson: appended.timeline });
      upsertProject(saved.project);
      setActiveClipId(appended.clipId);
      setLastBakedClipId(appended.clipId);
      addedNote = ` and appended to "${saved.project.name}" timeline`;
    } catch {
      addedNote = ' (available in Media Library)';
    }
    setStatusBanner(`Baked "${uploaded.asset.originalFilename}"${addedNote}.`);
  };

  const queueBlenderForProject = async (payload: BlenderQueuePayload) => {
    if (!selectedProjectId) {
      throw new Error('Select a Cloud SQL project first to queue a Blender job.');
    }
    const res = await api.createBlenderJob({
      projectId: selectedProjectId,
      ...payload,
    });
    setStatusBanner(`Blender job logged (${res.job.status}) in Render Queue.`);
    return { scriptPreview: res.scriptPreview };
  };

  const projectSelector =
    user && projects.length > 0 ? (
      <div className="flex items-center gap-2">
        <label className="flex items-center gap-2 text-xs text-slate-300">
          <span className="hidden sm:inline text-slate-400">Target Project:</span>
          <select
            aria-label="Target project for 3D bakes"
            value={selectedProjectId}
            onChange={(e) => handleSelectProject(e.target.value)}
            className="px-2.5 py-1.5 rounded-lg bg-[#0D1320] border border-white/15 text-xs text-slate-100"
          >
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </label>
        {selectedProjectId && (
          <Link
            to={buildEditorUrl(selectedProjectId, {
              clipId: lastBakedClipId || undefined,
            })}
            className="px-3 py-1.5 rounded-lg bg-sky-500 hover:bg-sky-400 text-slate-950 text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap"
          >
            <Clapperboard className="w-3.5 h-3.5" />
            <span>Open Editor</span>
          </Link>
        )}
      </div>
    ) : null;

  const autoBrand3D = Boolean(bible.systemRules?.autoApplyBrandTo3D);

  const content = (
    <div className="space-y-4">
      {statusBanner && (
        <div className="px-4 py-2.5 rounded-xl bg-emerald-500/10 border border-emerald-400/35 text-xs text-emerald-200 flex items-center justify-between">
          <span>{statusBanner}</span>
          <button
            type="button"
            onClick={() => setStatusBanner(null)}
            className="text-slate-400 hover:text-slate-100 text-[11px]"
          >
            Dismiss
          </button>
        </div>
      )}

      <ThreeStudioWorkbench
        initialTitle={
          autoBrand3D && bible.brandKit.brandName
            ? bible.brandKit.brandName
            : projects.find((p) => p.id === selectedProjectId)?.name || 'AI VIDEO STUDIO'
        }
        initialAccentHex={autoBrand3D ? bible.brandKit.primaryHex : '#38BDF8'}
        brandKit={bible.brandKit}
        autoSyncBrandKit={autoBrand3D}
        onBakeStill={selectedProjectId ? bakeAssetToProject : undefined}
        onBakeVideo={selectedProjectId ? bakeAssetToProject : undefined}
        onQueueBlender={selectedProjectId ? queueBlenderForProject : undefined}
      />
    </div>
  );

  if (user) {
    return (
      <StudioShell
        title="3D & CGI Authoring Studio"
        subtitle="Real-time WebGL PBR, transform gizmos, GLSL hologram shaders, post-FX bloom, keyframe animation & Blender Cycles"
        action={projectSelector}
      >
        {content}
      </StudioShell>
    );
  }

  return (
    <div className="min-h-screen bg-[#090C12] text-slate-100 flex flex-col">
      <header className="h-14 px-4 sm:px-6 border-b border-white/10 bg-[#0A0E17] flex items-center justify-between gap-4">
        <div className="flex items-center gap-3 min-w-0">
          <Link
            to="/"
            className="p-1.5 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-slate-300"
            aria-label="Back to home"
          >
            <ArrowLeft className="w-4 h-4" />
          </Link>
          <div className="flex items-center gap-2 min-w-0">
            <span className="w-7 h-7 rounded-lg bg-gradient-to-br from-sky-400 to-indigo-500 flex items-center justify-center text-slate-950 shrink-0">
              <Box className="w-4 h-4" />
            </span>
            <div className="min-w-0">
              <h1 className="text-sm font-semibold text-slate-100 truncate">
                3D &amp; CGI Authoring Studio
              </h1>
              <p className="text-[11px] text-slate-400 truncate hidden sm:block">
                Free Real-Time WebGL PBR · GLB / PNG / WebM / Blender Cycles Exports
              </p>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <PWAInstallButton compact />
          <Link
            to="/auth"
            className="px-3.5 py-1.5 rounded-lg bg-sky-500 hover:bg-sky-400 text-slate-950 text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap"
          >
            <span>Sign In to Bake to Cloud</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </Link>
        </div>
      </header>

      <main className="flex-1 p-4 sm:p-6 max-w-[1440px] w-full mx-auto">{content}</main>
    </div>
  );
}
