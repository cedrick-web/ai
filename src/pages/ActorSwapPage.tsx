import { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, CheckCircle2, Clock3, Film, Image as ImageIcon, Loader2, Sparkles, Upload, Video, Wand2 } from 'lucide-react';
import { Link } from 'react-router-dom';
import { StudioShell } from '../components/StudioShell';
import { api } from '../lib/api';
import { appendAssetClipToTimeline } from '../lib/timeline';
import { useStudioContextStore } from '../stores/studioContextStore';
import type { MediaAssetRecord, RenderJobRecord } from '../types/studio';

type ActorSwapMode = 'wan-std' | 'wan-pro';
interface ActorReplacementCapabilities {
  configured: boolean;
  provider: string;
  model: string;
  maximumTargetDurationSeconds: number;
  minimumTargetDurationSeconds: number;
  maximumTargetFileBytes: number;
  modes: ActorSwapMode[];
  message: string;
}

const MAX_UPLOAD_BYTES = 200 * 1024 * 1024;

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return 'Unknown size';
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function VideoUploadCard(props: {
  title: string;
  description: string;
  file: File | null;
  previewUrl: string | null;
  progress: number;
  uploadedAsset: MediaAssetRecord | null;
  onFile: (file: File | null) => void;
  onUpload: () => void;
  uploading: boolean;
  accept?: string;
}) {
  const { title, description, file, previewUrl, progress, uploadedAsset, onFile, onUpload, uploading, accept } = props;
  return (
    <section className="rounded-2xl bg-[#101522] border border-white/10 p-5 space-y-4">
      <div className="flex items-start gap-3">
        <div className="w-10 h-10 rounded-xl bg-sky-500/15 border border-sky-400/20 flex items-center justify-center shrink-0">
          <Video className="w-5 h-5 text-sky-300" />
        </div>
        <div className="min-w-0">
          <h2 className="text-sm font-semibold text-slate-100">{title}</h2>
          <p className="text-xs text-slate-400 mt-1 leading-relaxed">{description}</p>
        </div>
      </div>

      <label className="flex min-h-32 cursor-pointer flex-col items-center justify-center rounded-xl border border-dashed border-white/20 bg-[#0A0D14] px-4 py-5 text-center hover:border-sky-400/50">
        <Upload className="w-5 h-5 text-slate-400 mb-2" />
        <span className="text-xs font-medium text-slate-200">{file ? 'Choose a different video' : 'Select video file'}</span>
        <span className="text-[11px] text-slate-500 mt-1">MP4, MOV, WebM or MKV · up to 200 MB</span>
        <input
          type="file"
          accept={accept || 'video/mp4,video/quicktime,video/webm,video/x-matroska'}
          className="sr-only"
          onChange={(event) => onFile(event.target.files?.[0] || null)}
        />
      </label>

      {file && (
        <div className="space-y-2">
          <div className="flex items-center justify-between gap-3 text-xs">
            <span className="truncate text-slate-200">{file.name}</span>
            <span className="shrink-0 text-slate-500">{formatBytes(file.size)}</span>
          </div>
          {previewUrl && (
            <video src={previewUrl} controls preload="metadata" className="w-full max-h-64 rounded-lg bg-black" />
          )}
          {uploading && (
            <div className="space-y-1">
              <div className="h-1.5 rounded-full bg-white/10 overflow-hidden">
                <div className="h-full bg-sky-400 transition-all" style={{ width: `${progress}%` }} />
              </div>
              <p className="text-[11px] text-slate-400">Uploading to your private media library: {progress}%</p>
            </div>
          )}
          <button
            type="button"
            disabled={uploading || !file.size || file.size > MAX_UPLOAD_BYTES}
            onClick={onUpload}
            className="w-full rounded-lg bg-sky-500 hover:bg-sky-400 disabled:opacity-40 px-3 py-2 text-xs font-semibold text-slate-950"
          >
            {uploading ? 'Uploading video…' : uploadedAsset ? 'Upload again' : 'Upload video'}
          </button>
          {file.size > MAX_UPLOAD_BYTES && (
            <p className="text-[11px] text-rose-300">This file exceeds the 200 MB upload limit.</p>
          )}
        </div>
      )}

      {uploadedAsset && (
        <p className="flex items-center gap-2 text-[11px] text-emerald-300">
          <CheckCircle2 className="w-3.5 h-3.5" />
          Uploaded and available in your Media Library
        </p>
      )}
    </section>
  );
}

export function ActorSwapPage() {
  const activeProjectId = useStudioContextStore((state) => state.activeProjectId);
  const [capabilities, setCapabilities] = useState<ActorReplacementCapabilities | null>(null);
  const [capabilitiesLoading, setCapabilitiesLoading] = useState(true);

  const [identityFile, setIdentityFile] = useState<File | null>(null);
  const [targetFile, setTargetFile] = useState<File | null>(null);
  const [identityPreviewUrl, setIdentityPreviewUrl] = useState<string | null>(null);
  const [targetPreviewUrl, setTargetPreviewUrl] = useState<string | null>(null);
  const [identityProgress, setIdentityProgress] = useState(0);
  const [targetProgress, setTargetProgress] = useState(0);
  const [identityUploading, setIdentityUploading] = useState(false);
  const [targetUploading, setTargetUploading] = useState(false);
  const [identityVideoAsset, setIdentityVideoAsset] = useState<MediaAssetRecord | null>(null);
  const [targetVideoAsset, setTargetVideoAsset] = useState<MediaAssetRecord | null>(null);

  const [frameTime, setFrameTime] = useState('0.5');
  const [identityImageAsset, setIdentityImageAsset] = useState<MediaAssetRecord | null>(null);
  const [extractingFrame, setExtractingFrame] = useState(false);
  const [mode, setMode] = useState<ActorSwapMode>('wan-pro');
  const [preserveOriginalAudio, setPreserveOriginalAudio] = useState(true);
  const [rightsConfirmed, setRightsConfirmed] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [job, setJob] = useState<RenderJobRecord | null>(null);
  const [outputAsset, setOutputAsset] = useState<MediaAssetRecord | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [addingToTimeline, setAddingToTimeline] = useState(false);

  useEffect(() => {
    if (!identityFile) {
      setIdentityPreviewUrl(null);
      return;
    }
    const url = URL.createObjectURL(identityFile);
    setIdentityPreviewUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [identityFile]);

  useEffect(() => {
    if (!targetFile) {
      setTargetPreviewUrl(null);
      return;
    }
    const url = URL.createObjectURL(targetFile);
    setTargetPreviewUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [targetFile]);

  useEffect(() => {
    let active = true;
    setCapabilitiesLoading(true);
    void api.getActorReplacementCapabilities()
      .then((result) => { if (active) setCapabilities(result); })
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : 'Could not check actor-replacement availability.');
      })
      .finally(() => { if (active) setCapabilitiesLoading(false); });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (!job || !['queued', 'running'].includes(job.status)) return;
    let cancelled = false;
    const poll = async () => {
      try {
        const response = await api.listJobs({ limit: 80 });
        const latest = response.jobs.find((candidate) => candidate.id === job.id);
        if (!latest || cancelled) return;
        if (latest.status === 'succeeded' && latest.outputAssetId) {
          const assets = await api.listAssets(activeProjectId || undefined, { limit: 100 });
          if (cancelled) return;
          setOutputAsset(assets.assets.find((asset) => asset.id === latest.outputAssetId) || null);
          setJob(latest);
          setNotice('Actor replacement is complete. The MP4 has been saved to your Media Library.');
        } else {
          setJob(latest);
          if (latest.status === 'failed') {
            setError(latest.errorMessage || 'Actor replacement failed. Review the job details and try another clip.');
          }
        }
      } catch {
        // A temporary poll failure must not cancel a running provider job.
      }
    };
    const timer = window.setInterval(() => { void poll(); }, 6000);
    void poll();
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [job?.id, job?.status, activeProjectId]);

  const validateVideoFile = (file: File | null): string | null => {
    if (!file) return 'Select a video file first.';
    if (!file.type.startsWith('video/')) return 'Select a valid video file.';
    if (file.size > MAX_UPLOAD_BYTES) return 'The selected video exceeds the 200 MB upload limit.';
    return null;
  };

  const handleIdentityUpload = async () => {
    const invalid = validateVideoFile(identityFile);
    if (invalid || !identityFile) { setError(invalid); return; }
    setError(null);
    setNotice(null);
    setIdentityUploading(true);
    setIdentityProgress(0);
    setIdentityImageAsset(null);
    try {
      const result = await api.uploadAsset(identityFile, activeProjectId || null, setIdentityProgress);
      setIdentityVideoAsset(result.asset);
      setNotice('Identity video uploaded. Choose a clear full-body frame below.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Identity video upload failed.');
    } finally {
      setIdentityUploading(false);
    }
  };

  const handleTargetUpload = async () => {
    const invalid = validateVideoFile(targetFile);
    if (invalid || !targetFile) { setError(invalid); return; }
    setError(null);
    setNotice(null);
    setTargetUploading(true);
    setTargetProgress(0);
    setOutputAsset(null);
    try {
      const result = await api.uploadAsset(targetFile, activeProjectId || null, setTargetProgress);
      setTargetVideoAsset(result.asset);
      setNotice('Target video uploaded. The actor in this clip will be replaced.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Target video upload failed.');
    } finally {
      setTargetUploading(false);
    }
  };

  const handleExtractIdentityFrame = async () => {
    if (!identityVideoAsset) return;
    const seconds = Number(frameTime);
    if (!Number.isFinite(seconds) || seconds < 0) {
      setError('Enter a valid frame time in seconds.');
      return;
    }
    if (
      identityVideoAsset.durationSeconds != null &&
      seconds > identityVideoAsset.durationSeconds
    ) {
      setError('The selected frame time is beyond the identity video duration.');
      return;
    }
    setError(null);
    setNotice(null);
    setExtractingFrame(true);
    setIdentityImageAsset(null);
    try {
      const result = await api.extractFrame(identityVideoAsset.id, seconds);
      setIdentityImageAsset(result.asset);
      setNotice('Reference frame extracted. Use a frame with your face and body clearly visible.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not extract the identity frame.');
    } finally {
      setExtractingFrame(false);
    }
  };

  const handleStartReplacement = async () => {
    if (!capabilities?.configured) {
      setError('The provider is not configured. Add DASHSCOPE_API_KEY to the server environment.');
      return;
    }
    if (!identityVideoAsset || !identityImageAsset || !targetVideoAsset) {
      setError('Upload both videos and extract a reference frame from the identity video first.');
      return;
    }
    if (!rightsConfirmed) {
      setError('Confirm your rights to use both videos and consent to provider processing.');
      return;
    }
    setError(null);
    setNotice(null);
    setOutputAsset(null);
    setSubmitting(true);
    try {
      const result = await api.createActorReplacement({
        projectId: activeProjectId || null,
        identityVideoAssetId: identityVideoAsset.id,
        identityImageAssetId: identityImageAsset.id,
        targetVideoAssetId: targetVideoAsset.id,
        mode,
        preserveOriginalAudio,
        rightsConfirmed: true,
      });
      setJob(result.job);
      setNotice('Actor replacement job submitted. You can leave this page while the render continues.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not submit actor replacement.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleAddToTimeline = async () => {
    if (!activeProjectId || !outputAsset) return;
    setAddingToTimeline(true);
    setError(null);
    try {
      const { project } = await api.getProject(activeProjectId);
      const nextTimeline = appendAssetClipToTimeline(project.timelineJson, outputAsset, 'video').timeline;
      await api.updateProject(activeProjectId, { timelineJson: nextTimeline });
      setNotice('The replacement video has been added to your project timeline.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not add the replacement video to the timeline.');
    } finally {
      setAddingToTimeline(false);
    }
  };

  const progressLabel = useMemo(() => {
    if (!job) return '';
    if (job.status === 'queued') return 'Waiting for a worker';
    if (job.status === 'running') return 'Processing identity, motion and final video';
    if (job.status === 'succeeded') return 'Completed';
    if (job.status === 'failed') return 'Failed';
    return job.status;
  }, [job]);

  return (
    <StudioShell title="Actor Replacement" subtitle="Two-video identity transfer · Full-body performance replacement">
      <div className="max-w-6xl mx-auto space-y-6 pb-12">
        <section className="rounded-2xl border border-sky-400/25 bg-gradient-to-br from-sky-500/10 via-[#101522] to-indigo-500/10 p-5 md:p-7">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="max-w-3xl space-y-2">
              <div className="flex items-center gap-2 text-sky-300 text-xs font-semibold uppercase tracking-[0.16em]">
                <Sparkles className="w-4 h-4" /> Character identity transfer
              </div>
              <h1 className="text-2xl md:text-3xl font-bold text-white">Replace the actor. Keep the performance.</h1>
              <p className="text-sm leading-relaxed text-slate-300">
                Upload a video of the person you want to appear, choose a clear frame, then upload the target performance.
                The replacement model uses the selected frame for identity and the target clip for movement, camera and scene.
              </p>
            </div>
            <div className="rounded-xl border border-white/10 bg-black/20 px-3.5 py-2.5 text-xs">
              <p className="text-slate-400">Provider status</p>
              <p className={capabilities?.configured ? 'text-emerald-300 font-semibold mt-1' : 'text-amber-300 font-semibold mt-1'}>
                {capabilitiesLoading ? 'Checking…' : capabilities?.configured ? 'Connected' : 'API key required'}
              </p>
            </div>
          </div>
          {!capabilitiesLoading && capabilities && !capabilities.configured && (
            <div className="mt-5 rounded-xl border border-amber-400/25 bg-amber-500/10 p-3.5 text-xs text-amber-100">
              <strong>Setup required:</strong> configure <code className="font-mono">DASHSCOPE_API_KEY</code> on the server.
              Actor replacement runs through Alibaba Cloud Model Studio and is billed by generated video duration.
            </div>
          )}
        </section>

        {error && (
          <div role="alert" className="rounded-xl border border-rose-400/25 bg-rose-500/10 px-4 py-3 text-sm text-rose-200 flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" /> {error}
          </div>
        )}
        {notice && (
          <div className="rounded-xl border border-emerald-400/25 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-200 flex items-start gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" /> {notice}
          </div>
        )}

        <div className="grid lg:grid-cols-2 gap-5">
          <VideoUploadCard
            title="Video A · Identity source"
            description="Upload a video containing you or the person whose identity should replace the actor. After upload, choose a timestamp and extract a clear reference frame."
            file={identityFile}
            previewUrl={identityPreviewUrl}
            progress={identityProgress}
            uploadedAsset={identityVideoAsset}
            onFile={(file) => {
              setIdentityFile(file);
              setIdentityVideoAsset(null);
              setIdentityImageAsset(null);
              setError(null);
            }}
            onUpload={() => void handleIdentityUpload()}
            uploading={identityUploading}
          />
          <VideoUploadCard
            title="Video B · Target performance"
            description="Upload the clip whose actor should be replaced. This video's performance, camera movement, background and scene are used as the target."
            file={targetFile}
            previewUrl={targetPreviewUrl}
            progress={targetProgress}
            uploadedAsset={targetVideoAsset}
            onFile={(file) => {
              setTargetFile(file);
              setTargetVideoAsset(null);
              setOutputAsset(null);
              setError(null);
            }}
            onUpload={() => void handleTargetUpload()}
            uploading={targetUploading}
          />
        </div>

        <section className="rounded-2xl bg-[#101522] border border-white/10 p-5 md:p-6 space-y-4">
          <div className="flex items-center gap-2">
            <ImageIcon className="w-4 h-4 text-sky-300" />
            <h2 className="text-sm font-semibold text-slate-100">Choose the identity frame from Video A</h2>
          </div>
          <p className="text-xs text-slate-400">
            The current provider accepts one person reference image and one target video. The app extracts this still from Video A;
            the full video is retained in your library as the identity source.
          </p>
          <div className="flex flex-wrap items-end gap-3">
            <label className="block w-40">
              <span className="text-[11px] text-slate-400">Frame time (seconds)</span>
              <input
                type="number"
                min="0"
                step="0.1"
                value={frameTime}
                onChange={(event) => setFrameTime(event.target.value)}
                className="mt-1 w-full rounded-lg bg-[#0A0D14] border border-white/15 px-3 py-2 text-sm text-slate-100"
              />
            </label>
            <button
              type="button"
              disabled={!identityVideoAsset || extractingFrame}
              onClick={() => void handleExtractIdentityFrame()}
              className="rounded-lg bg-sky-500 hover:bg-sky-400 disabled:opacity-40 px-4 py-2.5 text-xs font-semibold text-slate-950 flex items-center gap-2"
            >
              {extractingFrame ? <Loader2 className="w-4 h-4 animate-spin" /> : <ImageIcon className="w-4 h-4" />}
              {extractingFrame ? 'Extracting frame…' : 'Extract identity frame'}
            </button>
          </div>
          {identityImageAsset?.mediaUrl && (
            <div className="max-w-md rounded-xl border border-emerald-400/25 bg-black/20 p-3 space-y-2">
              <img src={identityImageAsset.mediaUrl} alt="Selected identity reference frame" className="max-h-80 w-full object-contain rounded-lg bg-black" />
              <p className="text-[11px] text-emerald-300">Identity reference ready · {identityImageAsset.originalFilename}</p>
            </div>
          )}
          <div className="rounded-lg bg-slate-500/10 border border-white/10 p-3 text-[11px] leading-relaxed text-slate-400">
            For full-body replacement, choose a frame where the complete body is visible, the face is clear, the person is not
            motion-blurred, and the clothing is similar to what you want in the final video. A face-only frame is less suitable
            for a full-body shot.
          </div>
        </section>

        <section className="rounded-2xl bg-[#101522] border border-white/10 p-5 md:p-6 space-y-5">
          <div>
            <h2 className="text-sm font-semibold text-slate-100">Replacement settings</h2>
            <p className="text-xs text-slate-400 mt-1">The provider preserves the target performance and scene as best effort; review the rendered output before publishing.</p>
          </div>
          <div className="grid md:grid-cols-3 gap-4">
            <label className="block">
              <span className="text-[11px] text-slate-400">Quality mode</span>
              <select
                value={mode}
                onChange={(event) => setMode(event.target.value as ActorSwapMode)}
                className="mt-1 w-full rounded-lg bg-[#0A0D14] border border-white/15 px-3 py-2.5 text-xs text-slate-100"
              >
                <option value="wan-pro">Pro · smoother, higher quality</option>
                <option value="wan-std">Standard · lower cost</option>
              </select>
            </label>
            <div className="rounded-lg border border-white/10 bg-[#0A0D14] px-3 py-2.5">
              <p className="text-[11px] text-slate-500">Target video limit</p>
              <p className="text-xs text-slate-200 mt-1">2–30 seconds · MP4 output</p>
            </div>
            <label className="flex items-center gap-2 rounded-lg border border-white/10 bg-[#0A0D14] px-3 py-2.5 cursor-pointer">
              <input type="checkbox" checked={preserveOriginalAudio} onChange={(event) => setPreserveOriginalAudio(event.target.checked)} className="accent-sky-400" />
              <span className="text-xs text-slate-200">Keep target video audio</span>
            </label>
          </div>
          <label className="flex items-start gap-2.5 rounded-lg border border-white/10 bg-[#0A0D14] p-3 cursor-pointer">
            <input type="checkbox" checked={rightsConfirmed} onChange={(event) => setRightsConfirmed(event.target.checked)} className="accent-sky-400 mt-0.5" />
            <span className="text-xs text-slate-300 leading-relaxed">
              I have the necessary rights and consent to use both videos and the identifiable person. I understand that the identity
              frame and target video will be sent to Alibaba Cloud Model Studio for processing and that generated video is usage-billed.
            </span>
          </label>
          <button
            type="button"
            disabled={
              submitting ||
              !capabilities?.configured ||
              !identityVideoAsset ||
              !identityImageAsset ||
              !targetVideoAsset ||
              !rightsConfirmed ||
              Boolean(job && ['queued', 'running'].includes(job.status))
            }
            onClick={() => void handleStartReplacement()}
            className="w-full md:w-auto rounded-xl bg-gradient-to-r from-sky-500 to-indigo-500 hover:from-sky-400 hover:to-indigo-400 disabled:opacity-40 px-6 py-3 text-sm font-bold text-white flex items-center justify-center gap-2"
          >
            {submitting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Wand2 className="w-4 h-4" />}
            {submitting ? 'Submitting…' : 'Replace actor in target video'}
          </button>
          <p className="text-[11px] text-slate-500">
            Note: the model selects the main visible subject automatically. Clips with one clearly visible actor work best.
            Crowded scenes, occlusions, fast spins, extreme perspective changes and multiple similar-looking people can reduce quality.
          </p>
        </section>

        {job && (
          <section className="rounded-2xl border border-indigo-400/25 bg-[#101522] p-5 space-y-3">
            <div className="flex items-center justify-between gap-3">
              <div>
                <h2 className="text-sm font-semibold text-slate-100">Render status</h2>
                <p className="text-[11px] text-slate-400 mt-1">{progressLabel} · Job {job.id.slice(0, 8)}</p>
              </div>
              <span className="text-xs font-semibold text-indigo-200">{job.progress}%</span>
            </div>
            <div className="h-2 rounded-full bg-white/10 overflow-hidden">
              <div className="h-full bg-indigo-400 transition-all" style={{ width: `${job.progress}%` }} />
            </div>
            {job.status === 'running' && (
              <p className="flex items-center gap-2 text-[11px] text-slate-400">
                <Clock3 className="w-3.5 h-3.5" /> AI processing may take several minutes. This page checks the saved job status automatically.
              </p>
            )}
          </section>
        )}

        {outputAsset?.mediaUrl && (
          <section className="rounded-2xl border border-emerald-400/30 bg-[#101522] p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-semibold text-emerald-300">Replacement video ready</h2>
                <p className="text-xs text-slate-400 mt-1">{outputAsset.originalFilename}</p>
              </div>
              <a href={outputAsset.mediaUrl} download className="text-xs text-emerald-300 underline">Download MP4</a>
            </div>
            <video src={outputAsset.mediaUrl} controls className="w-full max-h-[620px] rounded-xl bg-black" />
            {activeProjectId ? (
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={addingToTimeline}
                  onClick={() => void handleAddToTimeline()}
                  className="rounded-lg bg-emerald-500 hover:bg-emerald-400 disabled:opacity-50 px-4 py-2 text-xs font-semibold text-slate-950"
                >
                  {addingToTimeline ? 'Adding to timeline…' : 'Add replacement to project timeline'}
                </button>
                <Link to={`/editor/${activeProjectId}`} className="rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 px-4 py-2 text-xs text-slate-200">
                  Open Editor
                </Link>
                <Link to="/color-studio" className="rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 px-4 py-2 text-xs text-slate-200">
                  Fine-tune colour
                </Link>
              </div>
            ) : (
              <p className="text-xs text-slate-400">The video is saved in your Media Library. Select a project to add it to a timeline.</p>
            )}
          </section>
        )}

        <section className="rounded-xl border border-white/10 bg-[#0D121D] p-4 text-[11px] leading-relaxed text-slate-500">
          <div className="flex items-center gap-2 text-slate-300 font-semibold mb-1">
            <Film className="w-3.5 h-3.5" /> What the feature actually does
          </div>
          It extracts one still identity reference from Video A, then sends that image and Video B to the actor-replacement model.
          The model generates a new video; it does not paste a static cutout over every frame. Original target audio can be restored
          after generation. Automatic colour, lighting and motion matching are AI model outputs, not a guarantee of perfect results.
        </section>
      </div>
    </StudioShell>
  );
}
