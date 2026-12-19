import { useEffect, useMemo, useRef, useState, type ChangeEvent } from 'react';
import { Link } from 'react-router-dom';
import {
  Activity,
  AlertTriangle,
  ArrowRightLeft,
  CheckCircle2,
  Film,
  FolderOpen,
  Loader2,
  RefreshCw,
  Sparkles,
  Upload,
  Video,
} from 'lucide-react';
import { StudioShell } from '../components/StudioShell';
import { api } from '../lib/api';
import { useStudioContextStore } from '../stores/studioContextStore';
import type {
  ActorMotionTransferCapabilities,
  ActorMotionTransferMode,
  MediaAssetRecord,
  RenderJobRecord,
} from '../types/studio';

const DEFAULT_PROMPT =
  'Photorealistic live-action integration. Preserve the target video background, camera angle, framing, perspective, environment, and natural occlusions. Match the target scene’s lighting direction, exposure, contrast, colour temperature, skin tones, contact shadows, edge detail, reflections, and motion blur. Keep the actor anatomically natural and temporally consistent. Do not add extra people, props, or scene changes.';

function formatBytes(bytes: number): string {
  if (bytes < 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
  return `${(bytes / 1024 / 1024 / 1024).toFixed(2)} GB`;
}

function formatTime(seconds: number | null): string {
  if (!seconds || !Number.isFinite(seconds)) return 'Duration unavailable';
  return `${seconds.toFixed(1)}s`;
}

export function ActorMotionTransferPage() {
  const activeProjectId = useStudioContextStore((state) => state.activeProjectId);
  const identityInputRef = useRef<HTMLInputElement | null>(null);
  const targetInputRef = useRef<HTMLInputElement | null>(null);

  const [assets, setAssets] = useState<MediaAssetRecord[]>([]);
  const [capabilities, setCapabilities] = useState<ActorMotionTransferCapabilities | null>(null);
  const [identityVideoAssetId, setIdentityVideoAssetId] = useState('');
  const [targetVideoAssetId, setTargetVideoAssetId] = useState('');
  const [mode, setMode] = useState<ActorMotionTransferMode>('transfer-reference-performance');
  const [identityStartSeconds, setIdentityStartSeconds] = useState(0);
  const [targetStartSeconds, setTargetStartSeconds] = useState(0);
  const [referenceTimeSeconds, setReferenceTimeSeconds] = useState(0.5);
  const [durationSeconds, setDurationSeconds] = useState(4.5);
  const [prompt, setPrompt] = useState(DEFAULT_PROMPT);
  const [preserveTargetAudio, setPreserveTargetAudio] = useState(true);
  const [usePoseRetargeting, setUsePoseRetargeting] = useState(false);
  const [useRelighting, setUseRelighting] = useState(true);
  const [maskIterations, setMaskIterations] = useState(3);
  const [maskKernelSize, setMaskKernelSize] = useState(7);
  const [rightsConfirmed, setRightsConfirmed] = useState(false);
  const [uploadingSlot, setUploadingSlot] = useState<'identity' | 'target' | null>(null);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [job, setJob] = useState<RenderJobRecord | null>(null);
  const [outputAsset, setOutputAsset] = useState<MediaAssetRecord | null>(null);
  const [identityFramePreview, setIdentityFramePreview] = useState<MediaAssetRecord | null>(null);
  const [previewingIdentityFrame, setPreviewingIdentityFrame] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const videoAssets = useMemo(
    () => assets.filter((asset) => asset.mimeType.startsWith('video/')),
    [assets],
  );
  const identityAsset = videoAssets.find((asset) => asset.id === identityVideoAssetId) ?? null;
  const targetAsset = videoAssets.find((asset) => asset.id === targetVideoAssetId) ?? null;
  const activeJob = Boolean(job && ['queued', 'running'].includes(job.status));
  const availableDurationSeconds = Math.max(
    0,
    Math.min(
      capabilities?.maxClipDurationSeconds ?? 20,
      Math.max(0, (identityAsset?.durationSeconds ?? 0) - identityStartSeconds),
      Math.max(0, (targetAsset?.durationSeconds ?? 0) - targetStartSeconds),
    ),
  );
  const sameSourceAndTarget = Boolean(identityAsset && targetAsset && identityAsset.id === targetAsset.id);
  const latestIdentityFrameTime = Math.max(
    identityStartSeconds,
    Math.min(
      (identityAsset?.durationSeconds ?? identityStartSeconds) - 0.05,
      identityStartSeconds + Math.max(0, Math.min(durationSeconds, availableDurationSeconds)) - 0.05,
    ),
  );

  const refreshData = async () => {
    setLoading(true);
    setError(null);
    try {
      const [assetResult, capabilityResult] = await Promise.all([
        api.listAssets(undefined, { limit: 200, offset: 0 }),
        api.getActorMotionTransferCapabilities(),
      ]);
      setAssets(assetResult.assets);
      setCapabilities(capabilityResult.capabilities);
      if (!identityVideoAssetId) {
        const firstVideo = assetResult.assets.find((asset) => asset.mimeType.startsWith('video/'));
        if (firstVideo) setIdentityVideoAssetId(firstVideo.id);
        const secondVideo = assetResult.assets.find(
          (asset) => asset.mimeType.startsWith('video/') && asset.id !== firstVideo?.id,
        );
        if (secondVideo) setTargetVideoAssetId(secondVideo.id);
      } else if (!targetVideoAssetId) {
        const firstDifferentVideo = assetResult.assets.find(
          (asset) => asset.mimeType.startsWith('video/') && asset.id !== identityVideoAssetId,
        );
        if (firstDifferentVideo) setTargetVideoAssetId(firstDifferentVideo.id);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load media and local model status.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void refreshData();
  }, []);

  useEffect(() => {
    if (!job?.id || !['queued', 'running'].includes(job.status)) return;
    let disposed = false;
    const poll = async () => {
      try {
        const response = await api.listJobs({ limit: 100, offset: 0 });
        if (disposed) return;
        const latest = response.jobs.find((candidate) => candidate.id === job.id);
        if (!latest) return;

        if (latest.status === 'succeeded' && latest.outputAssetId) {
          const assetResponse = await api.listAssets(undefined, { limit: 200, offset: 0 });
          if (!disposed) {
            setJob(latest);
            setAssets(assetResponse.assets);
            setOutputAsset(
              assetResponse.assets.find((asset) => asset.id === latest.outputAssetId) ?? null,
            );
          }
          return;
        }
        if (!disposed) setJob(latest);
      } catch {
        // A transient poll failure must not destroy the running job view.
      }
    };
    void poll();
    const timer = window.setInterval(() => void poll(), 4000);
    return () => {
      disposed = true;
      window.clearInterval(timer);
    };
  }, [job?.id, job?.status]);

  const uploadVideo = async (file: File | undefined, slot: 'identity' | 'target') => {
    if (!file) return;
    setError(null);
    setNotice(null);
    if (!file.type.startsWith('video/')) {
      setError('Choose a video file for this input.');
      return;
    }
    const maxUploadBytes = 100 * 1024 * 1024;
    if (file.size > maxUploadBytes) {
      setError(`This upload is larger than the app’s 100 MB per-file limit (${formatBytes(file.size)}).`);
      return;
    }
    setUploadingSlot(slot);
    setUploadProgress(0);
    try {
      const response = await api.uploadAsset(
        file,
        activeProjectId || null,
        setUploadProgress,
      );
      setAssets((previous) => [response.asset, ...previous.filter((asset) => asset.id !== response.asset.id)]);
      if (slot === 'identity') {
        setIdentityVideoAssetId(response.asset.id);
        setIdentityStartSeconds(0);
        setReferenceTimeSeconds(usePoseRetargeting ? 0 : 0.5);
        setIdentityFramePreview(null);
      } else {
        setTargetVideoAssetId(response.asset.id);
      }
      setNotice(`Uploaded ${response.asset.originalFilename} to the Media Library.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Video upload failed.');
    } finally {
      setUploadingSlot(null);
      setUploadProgress(0);
    }
  };

  const handleFileChange = (event: ChangeEvent<HTMLInputElement>, slot: 'identity' | 'target') => {
    const file = event.target.files?.[0];
    event.target.value = '';
    void uploadVideo(file, slot);
  };

  const handleSubmit = async () => {
    if (!identityAsset || !targetAsset) {
      setError('Select both a reference video and a target video.');
      return;
    }
    if (sameSourceAndTarget) {
      setError('Use two different videos for the reference and target.');
      return;
    }
    if (durationSeconds > availableDurationSeconds) {
      setError(`The selected time ranges only have ${availableDurationSeconds.toFixed(1)} seconds in common. Shorten the output segment or move the start points.`);
      return;
    }
    if (referenceTimeSeconds < identityStartSeconds || referenceTimeSeconds > latestIdentityFrameTime) {
      setError('Choose an identity frame inside the selected Video A segment.');
      return;
    }
    if (!rightsConfirmed) {
      setError('Confirm that you have permission to use both videos and the people shown in them.');
      return;
    }
    setSubmitting(true);
    setError(null);
    setNotice(null);
    setOutputAsset(null);
    try {
      const response = await api.createActorMotionTransfer({
        projectId: activeProjectId || null,
        identityVideoAssetId,
        targetVideoAssetId,
        mode,
        identityStartSeconds,
        targetStartSeconds,
        referenceTimeSeconds,
        durationSeconds,
        prompt,
        preserveTargetAudio,
        usePoseRetargeting,
        useRelighting,
        maskIterations,
        maskKernelSize,
        rightsConfirmed,
      });
      setJob(response.job);
      setNotice('Actor-transfer job submitted to the local Wan2.2 engine.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not start the actor-transfer job.');
    } finally {
      setSubmitting(false);
    }
  };

  const previewIdentityFrame = async () => {
    if (!identityAsset) {
      setError('Choose Video A before previewing its identity frame.');
      return;
    }
    if (referenceTimeSeconds < identityStartSeconds || referenceTimeSeconds > latestIdentityFrameTime) {
      setError('Choose an identity frame inside the selected Video A segment.');
      return;
    }
    setPreviewingIdentityFrame(true);
    setError(null);
    try {
      const response = await api.extractFrame(identityAsset.id, referenceTimeSeconds);
      setIdentityFramePreview(response.asset);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not extract the selected identity frame.');
    } finally {
      setPreviewingIdentityFrame(false);
    }
  };

  const updateCapabilities = async () => {
    try {
      const response = await api.getActorMotionTransferCapabilities();
      setCapabilities(response.capabilities);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not refresh Wan2.2 readiness.');
    }
  };

  const renderAssetPicker = (
    slot: 'identity' | 'target',
    selectedId: string,
    onSelect: (id: string) => void,
    asset: MediaAssetRecord | null,
  ) => (
    <div className="rounded-2xl border border-white/10 bg-[#111827] p-4 space-y-3">
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2 text-sm font-semibold text-slate-100">
          <Video className="h-4 w-4 text-sky-300" />
          {slot === 'identity' ? 'Video A · Actor and performance reference' : 'Video B · Destination scene'}
        </div>
        <button
          type="button"
          onClick={() => (slot === 'identity' ? identityInputRef.current : targetInputRef.current)?.click()}
          disabled={uploadingSlot !== null || activeJob}
          className="inline-flex items-center gap-2 rounded-lg border border-sky-400/30 bg-sky-400/10 px-3 py-2 text-xs font-semibold text-sky-200 hover:bg-sky-400/20 disabled:opacity-50"
        >
          <Upload className="h-3.5 w-3.5" />
          Upload
        </button>
      </div>
      <input
        ref={slot === 'identity' ? identityInputRef : targetInputRef}
        type="file"
        accept="video/*"
        className="hidden"
        onChange={(event) => handleFileChange(event, slot)}
      />
      <select
        value={selectedId}
        onChange={(event) => onSelect(event.target.value)}
        disabled={activeJob}
        className="w-full rounded-lg border border-white/10 bg-[#0b1220] px-3 py-2.5 text-sm text-slate-100 outline-none focus:border-sky-400"
      >
        <option value="">Choose a video from your Media Library</option>
        {videoAssets.map((item) => (
          <option key={item.id} value={item.id}>
            {item.originalFilename} · {formatTime(item.durationSeconds)}
          </option>
        ))}
      </select>
      {asset ? (
        <div className="space-y-2">
          {asset.mediaUrl && (
            <video src={asset.mediaUrl} controls playsInline preload="metadata" className="max-h-48 w-full rounded-lg bg-black object-contain" />
          )}
          <div className="flex items-center justify-between gap-3 rounded-xl border border-white/5 bg-black/20 px-3 py-2">
          <div className="min-w-0">
            <p className="truncate text-xs font-medium text-slate-200">{asset.originalFilename}</p>
            <p className="text-[11px] text-slate-500">
              {asset.width && asset.height ? `${asset.width} × ${asset.height}` : 'Dimensions pending'} · {formatTime(asset.durationSeconds)} · {formatBytes(asset.fileSizeBytes)}
            </p>
          </div>
            <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
          </div>
        </div>
      ) : (
        <p className="text-xs text-slate-500">Upload a clip or select an existing video asset.</p>
      )}
      {uploadingSlot === slot && (
        <div className="space-y-1">
          <div className="h-1.5 overflow-hidden rounded-full bg-white/10">
            <div className="h-full bg-sky-400 transition-all" style={{ width: `${uploadProgress}%` }} />
          </div>
          <p className="text-[11px] text-sky-300">Uploading… {uploadProgress}%</p>
        </div>
      )}
    </div>
  );

  return (
    <StudioShell
      title="Actor & Motion Transfer"
      subtitle="Two-video actor replacement using a local open-source video model"
      action={
        <Link
          to="/assets"
          className="inline-flex items-center gap-2 rounded-lg border border-white/10 bg-white/5 px-3 py-2 text-xs font-semibold text-slate-200 hover:bg-white/10"
        >
          <FolderOpen className="h-4 w-4" />
          Media Library
        </Link>
      }
    >
      <div className="mx-auto max-w-6xl space-y-6 p-4 md:p-6">
        <section className="overflow-hidden rounded-3xl border border-sky-400/20 bg-gradient-to-br from-[#13243a] via-[#111827] to-[#10121b] p-5 md:p-7">
          <div className="flex flex-col gap-5 md:flex-row md:items-center md:justify-between">
            <div className="max-w-3xl space-y-2">
              <div className="inline-flex items-center gap-2 rounded-full border border-sky-300/20 bg-sky-300/10 px-3 py-1 text-[11px] font-semibold uppercase tracking-wider text-sky-200">
                <Sparkles className="h-3.5 w-3.5" />
                Free · Local inference · No API billing
              </div>
              <h1 className="text-2xl font-bold tracking-tight text-white md:text-3xl">Replace the actor. Keep the scene.</h1>
              <p className="text-sm leading-6 text-slate-300">
                Use a frame from Video A for the actor identity, then either keep Video B’s original action or drive the new actor with Video A’s body and facial movement.
              </p>
            </div>
            <div className="flex h-20 w-20 shrink-0 items-center justify-center rounded-2xl border border-sky-300/20 bg-sky-300/10 text-sky-200">
              <ArrowRightLeft className="h-9 w-9" />
            </div>
          </div>
        </section>

        {error && (
          <div role="alert" className="flex gap-3 rounded-xl border border-rose-400/30 bg-rose-400/10 p-3 text-sm text-rose-200">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
            {error}
          </div>
        )}
        {notice && (
          <div className="rounded-xl border border-emerald-400/20 bg-emerald-400/5 p-3 text-sm text-emerald-200">
            {notice}
          </div>
        )}

        <section className="rounded-2xl border border-white/10 bg-[#101722] p-4 md:p-5">
          <div className="mb-4 flex items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-semibold text-white">Local engine readiness</h2>
              <p className="mt-1 text-xs text-slate-500">Wan2.2 Animate 14B · Apache 2.0 model · no paid API provider</p>
            </div>
            <button
              type="button"
              onClick={() => void updateCapabilities()}
              className="inline-flex items-center gap-2 rounded-lg border border-white/10 px-3 py-2 text-xs text-slate-300 hover:bg-white/5"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Recheck
            </button>
          </div>
          {loading ? (
            <div className="flex items-center gap-2 py-3 text-sm text-slate-400">
              <Loader2 className="h-4 w-4 animate-spin" /> Checking local model, Python, FFmpeg, and CUDA…
            </div>
          ) : capabilities?.ready ? (
            <div className="space-y-3">
              {capabilities.busy && (
                <div className="rounded-xl border border-amber-300/20 bg-amber-300/5 p-3 text-xs text-amber-200">
                  The local GPU is currently rendering another actor-transfer job. New jobs are temporarily disabled.
                </div>
              )}
              <div className="grid gap-3 md:grid-cols-3">
              <div className="rounded-xl bg-emerald-400/10 p-3">
                <p className="text-[11px] uppercase tracking-wider text-emerald-300">Ready</p>
                <p className="mt-1 text-sm font-semibold text-white">{capabilities.cudaDeviceName || 'CUDA GPU detected'}</p>
              </div>
              <div className="rounded-xl bg-white/5 p-3">
                <p className="text-[11px] uppercase tracking-wider text-slate-500">GPU memory</p>
                <p className="mt-1 text-sm font-semibold text-white">{capabilities.cudaMemoryGb ? `${capabilities.cudaMemoryGb} GB` : 'Unknown'}</p>
              </div>
              <div className="rounded-xl bg-white/5 p-3">
                <p className="text-[11px] uppercase tracking-wider text-slate-500">Clip limit</p>
                <p className="mt-1 text-sm font-semibold text-white">Up to {capabilities.maxClipDurationSeconds}s per job</p>
              </div>
              </div>
            </div>
          ) : (
            <div className="rounded-xl border border-amber-300/20 bg-amber-300/5 p-3">
              <div className="flex items-start gap-2 text-amber-200">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                <div>
                  <p className="text-sm font-semibold">Local Wan2.2 engine is not ready</p>
                  <p className="mt-1 text-xs leading-5 text-amber-100/80">{capabilities?.reason || 'Loading model readiness information.'}</p>
                  <p className="mt-2 text-xs leading-5 text-slate-400">
                    Install the official Wan2.2 repository and Animate-14B checkpoints on a compatible CUDA machine, then set WAN_ANIMATE_REPO_DIR, WAN_ANIMATE_CKPT_DIR, and WAN_ANIMATE_PYTHON on the machine running this app. The application does not send your videos to a paid cloud service.
                  </p>
                </div>
              </div>
              {capabilities && capabilities.missingPythonModules.length > 0 && (
                <p className="mt-2 text-[11px] text-slate-500">
                  Missing Python modules: {capabilities.missingPythonModules.join(', ')}
                </p>
              )}
            </div>
          )}
        </section>

        <div className="grid gap-4 lg:grid-cols-2">
          {renderAssetPicker('identity', identityVideoAssetId, (id) => {
            setIdentityVideoAssetId(id);
            setIdentityStartSeconds(0);
            setReferenceTimeSeconds(usePoseRetargeting ? 0 : 0.5);
            setIdentityFramePreview(null);
          }, identityAsset)}
          {renderAssetPicker('target', targetVideoAssetId, (id) => {
            setTargetVideoAssetId(id);
            setTargetStartSeconds(0);
          }, targetAsset)}
        </div>

        <section className="rounded-2xl border border-white/10 bg-[#101722] p-4 md:p-5 space-y-4">
          <div>
            <h2 className="text-sm font-semibold text-white">Choose the movement source</h2>
            <p className="mt-1 text-xs text-slate-500">These modes deliberately use different motion and scene inputs.</p>
          </div>
          <div className="grid gap-3 md:grid-cols-2">
            <button
              type="button"
              onClick={() => setMode('replace-target-actor')}
              disabled={activeJob}
              className={`rounded-xl border p-4 text-left transition-colors ${mode === 'replace-target-actor' ? 'border-sky-400/50 bg-sky-400/10' : 'border-white/10 bg-black/10 hover:bg-white/5'}`}
            >
              <p className="text-sm font-semibold text-white">1. Identity swap</p>
              <p className="mt-1 text-xs leading-5 text-slate-400">Video A supplies actor identity. Video B keeps its own body movement, facial action, camera, and scene.</p>
            </button>
            <button
              type="button"
              onClick={() => setMode('transfer-reference-performance')}
              disabled={activeJob}
              className={`rounded-xl border p-4 text-left transition-colors ${mode === 'transfer-reference-performance' ? 'border-sky-400/50 bg-sky-400/10' : 'border-white/10 bg-black/10 hover:bg-white/5'}`}
            >
              <p className="text-sm font-semibold text-white">2. Identity + performance transfer</p>
              <p className="mt-1 text-xs leading-5 text-slate-400">Video A supplies actor identity, body pose, and facial movement. Video B supplies the background, camera scene, and actor replacement mask.</p>
            </button>
          </div>

          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <label className="space-y-1 text-xs text-slate-400">
              Video A start (sec)
              <input type="number" min="0" max={Math.max(0, (identityAsset?.durationSeconds ?? 0) - 1)} step="0.1" value={identityStartSeconds} onChange={(event) => {
                const next = Math.max(0, Number(event.target.value) || 0);
                setIdentityStartSeconds(next);
                setReferenceTimeSeconds(usePoseRetargeting ? next : Math.max(next, referenceTimeSeconds));
                setIdentityFramePreview(null);
              }} disabled={activeJob} className="w-full rounded-lg border border-white/10 bg-[#0b1220] px-3 py-2 text-sm text-white" />
            </label>
            <label className="space-y-1 text-xs text-slate-400">
              Video B start (sec)
              <input type="number" min="0" max={Math.max(0, (targetAsset?.durationSeconds ?? 0) - 1)} step="0.1" value={targetStartSeconds} onChange={(event) => setTargetStartSeconds(Math.max(0, Number(event.target.value) || 0))} disabled={activeJob} className="w-full rounded-lg border border-white/10 bg-[#0b1220] px-3 py-2 text-sm text-white" />
            </label>
            <label className="space-y-1 text-xs text-slate-400">
              Actor identity frame in Video A (sec)
              <input type="number" min={identityStartSeconds} max={latestIdentityFrameTime} step="0.1" value={referenceTimeSeconds} onChange={(event) => {
                const next = Math.max(identityStartSeconds, Math.min(latestIdentityFrameTime, Number(event.target.value) || identityStartSeconds));
                setReferenceTimeSeconds(next);
                if (usePoseRetargeting) setIdentityStartSeconds(next);
                setIdentityFramePreview(null);
              }} disabled={activeJob || !identityAsset} className="w-full rounded-lg border border-white/10 bg-[#0b1220] px-3 py-2 text-sm text-white" />
            </label>
            <label className="space-y-1 text-xs text-slate-400">
              Output segment (seconds)
              <input type="number" min="1" max={capabilities?.maxClipDurationSeconds ?? 20} step="0.5" value={durationSeconds} onChange={(event) => {
                const next = Math.max(1, Number(event.target.value) || 1);
                setDurationSeconds(next);
                setReferenceTimeSeconds((previous) => Math.min(previous, identityStartSeconds + next - 0.05));
              }} disabled={activeJob} className="w-full rounded-lg border border-white/10 bg-[#0b1220] px-3 py-2 text-sm text-white" />
            </label>
          </div>

          <div className="rounded-xl border border-white/10 bg-black/20 p-3">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <p className="text-xs font-semibold text-slate-200">Identity-frame preview</p>
                <p className="mt-1 text-[11px] text-slate-500">Extract the selected frame from Video A before rendering so you can check face, hair, clothing, and visibility.</p>
              </div>
              <button type="button" onClick={() => void previewIdentityFrame()} disabled={!identityAsset || previewingIdentityFrame || activeJob} className="inline-flex items-center justify-center gap-2 rounded-lg border border-sky-300/30 bg-sky-300/10 px-3 py-2 text-xs font-semibold text-sky-200 hover:bg-sky-300/20 disabled:opacity-40">
                {previewingIdentityFrame ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Film className="h-3.5 w-3.5" />}
                {previewingIdentityFrame ? 'Extracting frame…' : 'Preview selected frame'}
              </button>
            </div>
            {identityFramePreview?.mediaUrl && (
              <div className="mt-3 flex items-start gap-3">
                <img src={identityFramePreview.mediaUrl} alt="Selected actor identity frame from Video A" className="max-h-56 max-w-56 rounded-lg border border-white/10 bg-black object-contain" />
                <div className="text-[11px] leading-5 text-slate-400">
                  <p className="font-medium text-emerald-300">Reference frame ready</p>
                  <p>{referenceTimeSeconds.toFixed(2)} seconds in Video A.</p>
                  <p>Use a clear face and enough visible body/clothing for more reliable identity preservation.</p>
                </div>
              </div>
            )}
          </div>

          <label className="block space-y-1 text-xs text-slate-400">
            Integration direction and shot-specific instructions
            <textarea
              rows={4}
              value={prompt}
              onChange={(event) => setPrompt(event.target.value)}
              maxLength={1200}
              disabled={activeJob}
              className="w-full resize-y rounded-lg border border-white/10 bg-[#0b1220] px-3 py-2.5 text-sm leading-6 text-slate-100 outline-none focus:border-sky-400"
            />
          </label>

          <div className="grid gap-4 rounded-xl border border-white/10 bg-black/20 p-3 md:grid-cols-2">
            <label className="space-y-2 text-xs text-slate-300">
              <span className="flex items-center justify-between gap-3">
                <span className="font-semibold">Actor mask expansion</span>
                <span className="font-mono text-sky-300">{maskIterations}</span>
              </span>
              <input type="range" min="0" max="8" step="1" value={maskIterations} onChange={(event) => setMaskIterations(Number(event.target.value))} disabled={activeJob} className="w-full accent-sky-400" />
              <span className="block text-[11px] leading-5 text-slate-500">Expand the actor mask to reduce edge leaks. Larger values may replace more of the original background around the person.</span>
            </label>
            <label className="space-y-2 text-xs text-slate-300">
              <span className="font-semibold">Mask edge size</span>
              <select value={maskKernelSize} onChange={(event) => setMaskKernelSize(Number(event.target.value))} disabled={activeJob} className="w-full rounded-lg border border-white/10 bg-[#0b1220] px-3 py-2 text-sm text-white">
                {[3, 5, 7, 9, 11, 13, 15].map((value) => <option key={value} value={value}>{value} px kernel</option>)}
              </select>
              <span className="block text-[11px] leading-5 text-slate-500">Tune the dilation kernel to balance subject coverage against preserving fine background edges.</span>
            </label>
            <label className="flex items-center gap-3 text-sm text-slate-300 md:col-span-2">
              <input type="checkbox" checked={useRelighting} onChange={(event) => setUseRelighting(event.target.checked)} disabled={activeJob} className="h-4 w-4 accent-sky-400" />
              Use Wan relighting LoRA to adapt the replacement actor to the destination scene
            </label>
          </div>

          {mode === 'transfer-reference-performance' && (
            <div className="rounded-xl border border-white/10 bg-black/20 p-3">
              <label className="flex items-start gap-3 text-sm text-slate-300">
                <input type="checkbox" checked={usePoseRetargeting} onChange={(event) => {
                  const enabled = event.target.checked;
                  setUsePoseRetargeting(enabled);
                  if (enabled) setIdentityStartSeconds(referenceTimeSeconds);
                }} disabled={activeJob} className="mt-1 h-4 w-4 accent-sky-400" />
                <span>
                  <span className="font-semibold text-slate-100">Retarget Video A’s pose to the replacement actor</span>
                  <span className="mt-1 block text-[11px] leading-5 text-slate-500">
                    Recommended when the reference and driving people have different body proportions. Wan’s basic retargeting expects the chosen identity frame and Video A’s first frame to be the same timestamp and show a front-facing, clearly visible, stretched pose. Enabling this option automatically aligns Video A’s start to the selected identity frame. Turn it off when those starting-pose conditions are not met. Enhanced FLUX retargeting is intentionally not included because it requires another very large model.
                  </span>
                </span>
              </label>
            </div>
          )}

          <label className="flex items-center gap-3 rounded-xl bg-black/20 p-3 text-sm text-slate-300">
            <input type="checkbox" checked={preserveTargetAudio} onChange={(event) => setPreserveTargetAudio(event.target.checked)} disabled={activeJob} className="h-4 w-4 accent-sky-400" />
            Preserve Video B’s original audio and synchronize it to the output
          </label>
          <label className="flex items-start gap-3 rounded-xl border border-white/10 bg-black/20 p-3 text-xs leading-5 text-slate-400">
            <input type="checkbox" checked={rightsConfirmed} onChange={(event) => setRightsConfirmed(event.target.checked)} disabled={activeJob} className="mt-1 h-4 w-4 accent-sky-400" />
            I have the rights and permission to use both videos, and the people shown have consented to this identity and performance transfer.
          </label>

          <div className="flex flex-col gap-3 border-t border-white/10 pt-4 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-[11px] leading-5 text-slate-500">
              Best with one clearly visible person in each clip, similar body proportions, minimal occlusion, and matching clip lengths. Available common duration: {availableDurationSeconds.toFixed(1)}s. Multi-person masks are not supported by the built-in preprocessing.
            </p>
            <button
              type="button"
              onClick={() => void handleSubmit()}
              disabled={!capabilities?.ready || capabilities.busy || !identityAsset || !targetAsset || sameSourceAndTarget || durationSeconds > availableDurationSeconds || uploadingSlot !== null || submitting || activeJob || !rightsConfirmed}
              className="inline-flex shrink-0 items-center justify-center gap-2 rounded-xl bg-sky-400 px-5 py-3 text-sm font-bold text-slate-950 shadow-lg shadow-sky-950/30 hover:bg-sky-300 disabled:cursor-not-allowed disabled:opacity-40"
            >
              {submitting || activeJob ? <Loader2 className="h-4 w-4 animate-spin" /> : <Activity className="h-4 w-4" />}
              {submitting ? 'Submitting…' : activeJob ? 'Processing…' : 'Start free actor transfer'}
            </button>
          </div>
        </section>

        {job && (
          <section className="rounded-2xl border border-white/10 bg-[#101722] p-4 md:p-5">
            <div className="flex items-center justify-between gap-3">
              <div>
                <h2 className="text-sm font-semibold text-white">Render progress</h2>
                <p className="mt-1 text-xs text-slate-500">Wan2.2 Animate · Local GPU · Job {job.id.slice(0, 8)}</p>
              </div>
              <span className={`rounded-full px-3 py-1 text-[11px] font-semibold uppercase tracking-wide ${job.status === 'succeeded' ? 'bg-emerald-400/10 text-emerald-300' : job.status === 'failed' ? 'bg-rose-400/10 text-rose-300' : 'bg-sky-400/10 text-sky-300'}`}>
                {job.status}
              </span>
            </div>
            <div className="mt-4 h-2 overflow-hidden rounded-full bg-white/10">
              <div className="h-full bg-sky-400 transition-all" style={{ width: `${Math.max(0, Math.min(100, job.progress))}%` }} />
            </div>
            <div className="mt-2 flex justify-between text-[11px] text-slate-500">
              <span>{job.errorMessage || (job.status === 'succeeded' ? 'Output saved to Media Library.' : 'Preprocessing and inference may take a long time.')}</span>
              <span>{job.progress}%</span>
            </div>
            {outputAsset?.mediaUrl && (
              <div className="mt-5 space-y-3">
                <video controls playsInline src={outputAsset.mediaUrl} className="max-h-[520px] w-full rounded-xl bg-black" />
                <Link to="/assets" className="inline-flex items-center gap-2 text-sm font-semibold text-sky-300 hover:text-sky-200">
                  Open generated video in Media Library <ArrowRightLeft className="h-4 w-4" />
                </Link>
              </div>
            )}
            {job.status === 'failed' && job.errorMessage && (
              <p className="mt-3 rounded-lg border border-rose-400/20 bg-rose-400/5 p-3 text-xs leading-5 text-rose-200">
                {job.errorMessage}
              </p>
            )}
          </section>
        )}

        <section className="rounded-2xl border border-white/10 bg-[#0c121d] p-4 text-xs leading-5 text-slate-500">
          <h2 className="mb-2 flex items-center gap-2 font-semibold text-slate-300">
            <Film className="h-4 w-4" />
            Quality and model limitations
          </h2>
          Wan2.2 Animate is a large video model, not an After Effects one-click filter. Face/body consistency, occlusions, body-proportion differences, fast movement, and background interactions can still create artifacts. The app uses its relighting option and preserves the destination audio, but every generated clip should be reviewed frame by frame before delivery. The model is free and open-source; running it still requires suitable local GPU hardware and storage.
        </section>
      </div>
    </StudioShell>
  );
}
