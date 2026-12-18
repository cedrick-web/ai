import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { Clapperboard, Cpu, Download, Play, Plus, RefreshCw, Sparkles, Wand2, X, XCircle } from 'lucide-react';
import { StudioShell } from '../components/StudioShell';
import { api } from '../lib/api';
import { buildEditorUrl, buildStudioRouteUrl } from '../lib/studioNavigation';
import { appendAssetClipToTimeline } from '../lib/timeline';
import { useAuthStore } from '../stores/authStore';
import { useStudioContextStore } from '../stores/studioContextStore';
import type { RenderJobRecord } from '../types/studio';

type JobFilter = 'all' | 'active' | 'succeeded' | 'failed';

function getPreviewKind(job: RenderJobRecord): 'audio' | 'image' | 'video' {
  if (job.jobType === 'ai_voiceover_generation' || job.jobType === 'ai_music_generation') {
    return 'audio';
  }
  if (job.jobType === 'ai_image_generation') {
    return 'image';
  }
  return 'video';
}

function getDownloadExt(job: RenderJobRecord): string {
  const kind = getPreviewKind(job);
  if (kind === 'audio') return 'wav';
  if (kind === 'image') return 'png';
  return 'mp4';
}

export function RendersPage() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const capabilities = useAuthStore((s) => s.capabilities);
  const { activeProjectId, setActiveClipId, upsertProject } = useStudioContextStore();
  const targetProjectId = searchParams.get('projectId') || activeProjectId;

  const [jobs, setJobs] = useState<RenderJobRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [hasMore, setHasMore] = useState(false);
  const [statusFilter, setStatusFilter] = useState<JobFilter>('all');
  const [error, setError] = useState<string | null>(null);
  const [activePreviewJob, setActivePreviewJob] = useState<RenderJobRecord | null>(null);
  const [pushingJobId, setPushingJobId] = useState<string | null>(null);

  const [videoModels, setVideoModels] = useState<Array<{ id: string; name: string; pricingNote: string }>>([]);
  const [selectedModel, setSelectedModel] = useState('');
  const [genPrompt, setGenPrompt] = useState('');
  const [genStatus, setGenStatus] = useState<string | null>(null);
  const [freePrompt, setFreePrompt] = useState('');
  const [freeRendering, setFreeRendering] = useState(false);
  const [freeStatus, setFreeStatus] = useState<string | null>(null);

  const PAGE_SIZE = 30;

  const loadJobs = async () => {
    try {
      const res = await api.listJobs({ limit: PAGE_SIZE, offset: 0 });
      setJobs(res.jobs);
      setHasMore(res.jobs.length === PAGE_SIZE);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load render queue');
    } finally {
      setLoading(false);
    }
  };

  const handleLoadMore = async () => {
    setLoadingMore(true);
    try {
      const res = await api.listJobs({ limit: PAGE_SIZE, offset: jobs.length });
      setJobs((prev) => {
        const seen = new Set(prev.map((j) => j.id));
        return [...prev, ...res.jobs.filter((j) => !seen.has(j.id))];
      });
      setHasMore(res.jobs.length === PAGE_SIZE);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load older jobs');
    } finally {
      setLoadingMore(false);
    }
  };

  useEffect(() => {
    void loadJobs();
    if (capabilities?.openrouterConfigured) {
      void api
        .getVideoModels()
        .then((res) => {
          setVideoModels(res.models);
          if (res.models[0]) setSelectedModel(res.models[0].id);
        })
        .catch(() => {});
    }
  }, [capabilities?.openrouterConfigured]);

  // Poll while any job is queued or running
  useEffect(() => {
    const hasActive = jobs.some((j) => j.status === 'queued' || j.status === 'running');
    if (!hasActive) return;
    const id = setInterval(() => void loadJobs(), 1500);
    return () => clearInterval(id);
  }, [jobs]);

  const handleRetry = async (jobId: string) => {
    try {
      await api.retryJob(jobId);
      void loadJobs();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Retry failed');
    }
  };

  const handleCancel = async (jobId: string) => {
    try {
      await api.cancelJob(jobId);
      void loadJobs();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Cancel failed');
    }
  };

  const handlePushOutputToEditor = async (job: RenderJobRecord) => {
    const projId = job.projectId || targetProjectId;
    if (!projId) {
      setError('Select an Active Sequence in the sidebar before sending a render to the Editor.');
      return;
    }
    if (!job.outputAssetId) {
      navigate(buildEditorUrl(projId));
      return;
    }
    setPushingJobId(job.id);
    setError(null);
    try {
      const [assetsRes, projectRes] = await Promise.all([
        api.listAssets(undefined, { limit: 100 }),
        api.getProject(projId),
      ]);
      const asset = assetsRes.assets.find((a) => a.id === job.outputAssetId);
      if (!asset) {
        navigate(buildEditorUrl(projId));
        return;
      }
      const appended = appendAssetClipToTimeline(projectRes.project.timelineJson, asset);
      const saved = await api.updateProject(projId, { timelineJson: appended.timeline });
      upsertProject(saved.project);
      setActiveClipId(appended.clipId);
      navigate(buildEditorUrl(projId, { clipId: appended.clipId }));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to push render to timeline');
    } finally {
      setPushingJobId(null);
    }
  };

  const handleStartAiVideo = async () => {
    if (!selectedModel || !genPrompt.trim()) return;
    setGenStatus('Submitting async generation job...');
    try {
      await api.createVideoGeneration({
        projectId: targetProjectId || '',
        model: selectedModel,
        prompt: genPrompt.trim(),
        aspectRatio: '16:9',
        durationSeconds: 5,
      });
      setGenPrompt('');
      setGenStatus('Job queued.');
      void loadJobs();
    } catch (err) {
      setGenStatus(err instanceof Error ? err.message : 'Failed to queue AI video job');
    }
  };

  const handleStartFreeAiVideo = async (autoDefault = false) => {
    const prompt =
      freePrompt.trim() ||
      (autoDefault
        ? 'Cinematic slow camera push-in through volumetric neon atmosphere and warm amber highlights'
        : '');
    if (!prompt) return;
    if (!freePrompt.trim()) setFreePrompt(prompt);
    setFreeRendering(true);
    setFreeStatus('Rendering free AI video via Gemini 4 + FFmpeg Motion...');
    try {
      const res = await api.generateOmniVideo({
        projectId: targetProjectId || null,
        model: 'free-hydrogen-motion',
        mode: 'text-to-video',
        prompt,
        aspectRatio: '16:9',
        durationSeconds: 6,
        resolution: '720p',
      });
      setFreeStatus(`Rendered job ${res.job.id.slice(0, 8)} (${res.job.status}).`);
      void loadJobs();
    } catch (err) {
      setFreeStatus(err instanceof Error ? err.message : 'Free AI video render failed');
    } finally {
      setFreeRendering(false);
    }
  };

  const filteredJobs = useMemo(() => {
    if (statusFilter === 'all') return jobs;
    if (statusFilter === 'active') return jobs.filter((j) => j.status === 'queued' || j.status === 'running');
    return jobs.filter((j) => j.status === statusFilter);
  }, [jobs, statusFilter]);

  return (
    <StudioShell
      title="Render Queue"
      subtitle="Asynchronous FFmpeg exports, Blender CGI scripts, voiceovers, and multimodal AI generation jobs"
      action={
        <div className="flex items-center gap-2">
          <Link
            to={buildStudioRouteUrl('/ai-studio', { projectId: targetProjectId || null })}
            className="px-3 py-2 rounded-lg bg-sky-500 hover:bg-sky-400 text-slate-950 text-xs font-semibold flex items-center gap-1.5"
          >
            <Sparkles className="w-3.5 h-3.5" />
            <span>AI Director &amp; Lab</span>
          </Link>
          {targetProjectId && (
            <Link
              to={buildEditorUrl(targetProjectId)}
              className="px-3 py-2 rounded-lg bg-white/10 hover:bg-white/15 border border-white/15 text-xs font-medium text-slate-100 flex items-center gap-1.5"
            >
              <Clapperboard className="w-3.5 h-3.5 text-sky-300" />
              <span>Open Editor</span>
            </Link>
          )}
          <button
            type="button"
            onClick={() => void loadJobs()}
            className="px-3 py-2 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-xs font-medium text-slate-200 flex items-center gap-1.5"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Refresh</span>
          </button>
        </div>
      }
    >
      <div className="space-y-6">
        {/* Active Rendering Worker Banner */}
        <section className="rounded-xl bg-[#101522] border border-white/10 p-5 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <Cpu className={`w-5 h-5 mt-0.5 ${capabilities?.videoProcessingEnabled ? 'text-emerald-400' : 'text-amber-300'}`} />
            <div>
              <h2 className="text-sm font-semibold text-slate-100">
                Rendering Worker:{' '}
                <span className={capabilities?.videoProcessingEnabled ? 'text-emerald-400' : 'text-amber-300'}>
                  {capabilities?.videoProcessingEnabled ? 'Ready' : 'Disabled / Unconfigured'}
                </span>
              </h2>
              <p className="text-xs text-slate-400 mt-0.5">
                Mode: <span className="font-mono text-slate-300">{capabilities?.workerConfig?.mode ?? 'disabled'}</span>
                {capabilities?.workerReport?.platform && capabilities.workerReport.platform !== 'none'
                  ? ` · Platform: ${capabilities.workerReport.platform}`
                  : ''}
                {' · '}
                {capabilities?.workerReport?.message || 'Configure a local Windows or cloud Linux worker in Settings.'}
              </p>
            </div>
          </div>
          <Link
            to="/settings"
            className="px-3 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-xs font-medium text-sky-300 whitespace-nowrap"
          >
            Worker Settings
          </Link>
        </section>

        {/* Online Cloud AI Video Render Card (Zero Cost / Zero Manual Keys) */}
        <section className="rounded-xl bg-[#101522] border border-emerald-400/25 p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Wand2 className="w-4 h-4 text-emerald-400" />
              <h2 className="text-sm font-semibold text-slate-100">Online Cloud AI Video Render (Gemini 4 + FFmpeg Motion)</h2>
            </div>
            <span className="text-[11px] font-mono text-emerald-300">ONLINE CLOUD READY · FREE</span>
          </div>
          <div className="flex flex-wrap gap-2.5">
            <input
              type="text"
              value={freePrompt}
              onChange={(e) => setFreePrompt(e.target.value)}
              placeholder="Describe a commercial or cinema clip to render immediately in the cloud..."
              className="flex-1 min-w-60 px-3 py-2 rounded-lg bg-[#0A0D14] border border-white/15 text-xs text-slate-100"
            />
            <button
              type="button"
              disabled={freeRendering || freePrompt.trim().length < 3}
              onClick={() => void handleStartFreeAiVideo(false)}
              className="px-4 py-2 rounded-lg bg-sky-500 hover:bg-sky-400 disabled:opacity-50 text-slate-950 text-xs font-semibold"
            >
              {freeRendering ? 'Rendering...' : 'Render Cloud AI Video'}
            </button>
            <button
              type="button"
              disabled={freeRendering}
              onClick={() => void handleStartFreeAiVideo(true)}
              className="px-4 py-2 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-400/40 disabled:opacity-50 text-emerald-200 text-xs font-semibold flex items-center gap-1.5"
            >
              <Wand2 className="w-3.5 h-3.5" />
              <span>Auto-Render Demo Clip (Free)</span>
            </button>
          </div>
          {freeStatus && <p className="text-xs text-emerald-300">{freeStatus}</p>}
        </section>

        {/* Optional External Cloud Model Catalog (shown only when connected) */}
        {capabilities?.openrouterConfigured && videoModels.length > 0 && (
          <section className="rounded-xl bg-[#101522] border border-white/10 p-5 space-y-3">
            <div className="flex items-center justify-between gap-4">
              <div className="flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-indigo-400" />
                <h2 className="text-sm font-semibold text-slate-100">Extended Cloud Video Models</h2>
              </div>
              <span className="text-xs text-emerald-400">Online Cloud Active</span>
            </div>
            <div className="grid md:grid-cols-4 gap-3">
              <select
                value={selectedModel}
                onChange={(e) => setSelectedModel(e.target.value)}
                className="px-3 py-2 rounded-lg bg-[#0A0D14] border border-white/15 text-xs text-slate-100"
              >
                {videoModels.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name}
                  </option>
                ))}
              </select>
              <input
                type="text"
                value={genPrompt}
                onChange={(e) => setGenPrompt(e.target.value)}
                placeholder="Describe a short video clip to launch async cloud generation..."
                className="md:col-span-2 px-3 py-2 rounded-lg bg-[#0A0D14] border border-white/15 text-xs text-slate-100"
              />
              <button
                type="button"
                onClick={handleStartAiVideo}
                className="px-4 py-2 rounded-lg bg-indigo-500 hover:bg-indigo-400 text-white text-xs font-semibold"
              >
                Generate Cloud Video
              </button>
            </div>
            {genStatus && <p className="text-xs text-sky-300">{genStatus}</p>}
          </section>
        )}

        {/* Status Filter Tabs */}
        <div className="flex items-center gap-1 p-1 rounded-lg bg-[#101522] border border-white/10 w-fit">
          {(
            [
              { id: 'all', label: `All (${jobs.length})` },
              { id: 'active', label: 'Active' },
              { id: 'succeeded', label: 'Succeeded' },
              { id: 'failed', label: 'Failed' },
            ] as const
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setStatusFilter(t.id)}
              className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors ${
                statusFilter === t.id ? 'bg-sky-500/20 text-sky-300' : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        {error && (
          <div role="alert" className="p-4 rounded-xl bg-rose-500/10 border border-rose-500/30 text-sm text-rose-300">
            {error}
          </div>
        )}

        {loading ? (
          <div className="space-y-3">
            {[1, 2].map((i) => (
              <div key={i} className="h-20 rounded-xl bg-[#101522] border border-white/10 animate-pulse" />
            ))}
          </div>
        ) : filteredJobs.length === 0 ? (
          <div className="rounded-xl bg-[#101522] border border-white/10 p-12 text-center space-y-2">
            <h2 className="text-base font-semibold text-slate-100">No matching render jobs</h2>
            <p className="text-sm text-slate-400">
              Open a project in the editor to export MP4/WebM or visit AI Director &amp; Lab to synthesize voiceovers and visuals.
            </p>
          </div>
        ) : (
          <div className="rounded-xl bg-[#101522] border border-white/10 overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-white/10 text-xs text-slate-400">
                <tr>
                  <th className="px-4 py-3 font-medium">Job</th>
                  <th className="px-4 py-3 font-medium">Engine / Model</th>
                  <th className="px-4 py-3 font-medium">Status</th>
                  <th className="px-4 py-3 font-medium">Progress</th>
                  <th className="px-4 py-3 font-medium text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/5">
                {filteredJobs.map((job) => (
                  <tr key={job.id} className="hover:bg-white/[0.02]">
                    <td className="px-4 py-3">
                      <p className="font-mono text-xs text-slate-200">{job.id.slice(0, 8)}</p>
                      <p className="text-xs text-slate-500">{new Date(job.createdAt).toLocaleString()}</p>
                    </td>
                    <td className="px-4 py-3 font-mono text-xs text-slate-300">
                      <span>{job.jobType}</span>
                      {job.model && <span className="block text-[11px] text-slate-500">{job.model}</span>}
                    </td>
                    <td className="px-4 py-3">
                      <span
                        className={`text-xs font-medium capitalize ${
                          job.status === 'succeeded'
                            ? 'text-emerald-400'
                            : job.status === 'failed'
                              ? 'text-rose-400'
                              : job.status === 'running'
                                ? 'text-sky-400'
                                : 'text-slate-400'
                        }`}
                      >
                        {job.status}
                      </span>
                      {job.errorMessage && (
                        <p className="text-xs text-rose-300 max-w-xs truncate" title={job.errorMessage}>
                          {job.errorMessage}
                        </p>
                      )}
                    </td>
                    <td className="px-4 py-3 font-mono text-xs tabular-nums text-slate-300">{job.progress}%</td>
                    <td className="px-4 py-3 text-right">
                      <div className="inline-flex items-center gap-2">
                        {job.status === 'succeeded' && job.outputUrl && (
                          <>
                            {(job.projectId || targetProjectId) && (
                              <button
                                type="button"
                                disabled={pushingJobId === job.id}
                                onClick={() => void handlePushOutputToEditor(job)}
                                className="px-2.5 py-1 rounded bg-amber-400/20 hover:bg-amber-400/30 border border-amber-400/35 text-amber-200 text-xs flex items-center gap-1 disabled:opacity-50"
                              >
                                <Plus className="w-3 h-3" />
                                <span>
                                  {pushingJobId === job.id
                                    ? 'Opening...'
                                    : job.outputAssetId
                                      ? 'Timeline'
                                      : 'Editor'}
                                </span>
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => setActivePreviewJob(job)}
                              className="px-2.5 py-1 rounded bg-sky-500/15 hover:bg-sky-500/25 text-sky-300 text-xs flex items-center gap-1"
                            >
                              <Play className="w-3 h-3" /> Preview
                            </button>
                            <a
                              href={job.outputUrl}
                              download={`render-${job.id.slice(0, 8)}.${getDownloadExt(job)}`}
                              className="px-2.5 py-1 rounded bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-300 text-xs flex items-center gap-1"
                            >
                              <Download className="w-3 h-3" /> Download
                            </a>
                          </>
                        )}
                        {job.status === 'failed' && job.jobType === 'ffmpeg_export' && (
                          <button
                            type="button"
                            onClick={() => void handleRetry(job.id)}
                            className="px-2.5 py-1 rounded bg-white/5 hover:bg-white/10 text-slate-200 text-xs"
                          >
                            Retry
                          </button>
                        )}
                        {(job.status === 'queued' || job.status === 'running') && (
                          <button
                            type="button"
                            onClick={() => void handleCancel(job.id)}
                            className="px-2.5 py-1 rounded bg-rose-500/15 text-rose-300 text-xs flex items-center gap-1"
                          >
                            <XCircle className="w-3 h-3" /> Cancel
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {hasMore && !loading && (
          <div className="flex justify-center">
            <button
              type="button"
              disabled={loadingMore}
              onClick={() => void handleLoadMore()}
              className="px-5 py-2 rounded-lg bg-white/5 hover:bg-white/10 disabled:opacity-50 border border-white/10 text-xs font-medium text-slate-200"
            >
              {loadingMore ? 'Loading older jobs...' : 'Load Older Render Jobs'}
            </button>
          </div>
        )}
      </div>

      {activePreviewJob && activePreviewJob.outputUrl && (
        <div role="dialog" aria-modal="true" className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4">
          <div className="w-full max-w-3xl rounded-xl bg-[#111622] border border-white/15 overflow-hidden">
            <div className="px-4 py-3 border-b border-white/10 flex justify-between items-center">
              <h2 className="text-sm font-semibold text-slate-100">
                Output Preview ({activePreviewJob.jobType})
              </h2>
              <button
                type="button"
                aria-label="Close preview"
                onClick={() => setActivePreviewJob(null)}
                className="p-1 text-slate-400 hover:text-slate-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-6 bg-black flex justify-center">
              {getPreviewKind(activePreviewJob) === 'audio' ? (
                <audio src={activePreviewJob.outputUrl} controls autoPlay className="w-full my-6" />
              ) : getPreviewKind(activePreviewJob) === 'image' ? (
                <img
                  src={activePreviewJob.outputUrl}
                  alt="Generated studio output"
                  className="max-h-[70vh] object-contain"
                />
              ) : (
                <video src={activePreviewJob.outputUrl} controls autoPlay className="w-full max-h-[70vh]" />
              )}
            </div>
          </div>
        </div>
      )}
    </StudioShell>
  );
}
