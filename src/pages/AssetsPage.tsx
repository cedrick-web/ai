import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import {
  Activity,
  Camera,
  Clapperboard,
  FileVideo,
  Film,
  Image as ImageIcon,
  Music,
  Plus,
  Search,
  Sparkles,
  Trash2,
  Upload,
  Wand2,
  X,
} from 'lucide-react';
import { StudioShell } from '../components/StudioShell';
import { api } from '../lib/api';
import { buildEditorUrl } from '../lib/studioNavigation';
import { appendAssetClipToTimeline } from '../lib/timeline';
import { useAuthStore } from '../stores/authStore';
import { useStudioContextStore } from '../stores/studioContextStore';
import type { MediaAssetRecord } from '../types/studio';

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

type AssetFilter = 'all' | 'video' | 'audio' | 'image' | 'render';

export function AssetsPage() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const capabilities = useAuthStore((s) => s.capabilities);
  const videoProcessingEnabled = Boolean(capabilities?.videoProcessingEnabled);
  const {
    projects,
    activeProjectId,
    setActiveProjectId,
    setActiveClipId,
    upsertProject,
  } = useStudioContextStore();
  const targetProjectId = searchParams.get('projectId') || activeProjectId;
  const targetProject = projects.find((p) => p.id === targetProjectId) ?? null;

  const [assets, setAssets] = useState<MediaAssetRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [hasMore, setHasMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [uploadPct, setUploadPct] = useState<number | null>(null);
  const [generatingSample, setGeneratingSample] = useState(false);
  const [autoOptimizing, setAutoOptimizing] = useState(false);
  const [busyAssetId, setBusyAssetId] = useState<string | null>(null);
  const [pushingAssetId, setPushingAssetId] = useState<string | null>(null);
  const [previewAsset, setPreviewAsset] = useState<MediaAssetRecord | null>(null);
  const [typeFilter, setTypeFilter] = useState<AssetFilter>('all');
  const [search, setSearch] = useState('');
  const abortRef = useRef<AbortController | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const PAGE_SIZE = 24;

  const loadAssets = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.listAssets(undefined, { limit: PAGE_SIZE, offset: 0 });
      setAssets(res.assets);
      setHasMore(res.assets.length === PAGE_SIZE);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load media library');
    } finally {
      setLoading(false);
    }
  };

  const handleLoadMore = async () => {
    setLoadingMore(true);
    try {
      const res = await api.listAssets(undefined, { limit: PAGE_SIZE, offset: assets.length });
      setAssets((prev) => {
        const seen = new Set(prev.map((a) => a.id));
        return [...prev, ...res.assets.filter((a) => !seen.has(a.id))];
      });
      setHasMore(res.assets.length === PAGE_SIZE);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load additional media');
    } finally {
      setLoadingMore(false);
    }
  };

  useEffect(() => {
    void loadAssets();
  }, []);

  const handlePushToTimeline = async (asset: MediaAssetRecord, openEditorAfter: boolean) => {
    if (!targetProjectId) {
      setError('Select or create an Active Sequence in the sidebar before pushing to a timeline.');
      return;
    }
    setPushingAssetId(asset.id);
    setError(null);
    setNotice(null);
    try {
      const { project } = await api.getProject(targetProjectId);
      const appended = appendAssetClipToTimeline(project.timelineJson, asset);
      const res = await api.updateProject(project.id, { timelineJson: appended.timeline });
      upsertProject(res.project);
      setActiveClipId(appended.clipId);
      if (openEditorAfter) {
        navigate(buildEditorUrl(res.project.id, { clipId: appended.clipId }));
        return;
      }
      setNotice(`Added "${asset.originalFilename}" to "${res.project.name}" timeline.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to push asset to timeline');
    } finally {
      setPushingAssetId(null);
    }
  };

  const handleFileSelected = async (file: File | undefined) => {
    if (!file) return;
    setError(null);
    setNotice(null);
    setUploadPct(0);
    const controller = new AbortController();
    abortRef.current = controller;
    try {
      const res = await api.uploadAsset(file, targetProjectId || null, setUploadPct, controller.signal);
      setAssets((prev) => [res.asset, ...prev]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Upload failed');
    } finally {
      setUploadPct(null);
      abortRef.current = null;
    }
  };

  const handleGenerateSample = async (variant: 'cyber-grid' | 'color-bars' | 'green-screen') => {
    setGeneratingSample(true);
    setError(null);
    setNotice(null);
    try {
      const res = await api.createSampleVideo({ variant, projectId: targetProjectId || undefined });
      setAssets((prev) => [res.asset, ...prev]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Sample generation failed');
    } finally {
      setGeneratingSample(false);
    }
  };

  const handleCreateProxy = async (asset: MediaAssetRecord) => {
    setBusyAssetId(asset.id);
    setError(null);
    setNotice(null);
    try {
      await api.createProxy(asset.id);
      setNotice(`480p editing proxy queued for ${asset.originalFilename}.`);
      setTimeout(() => void loadAssets(), 1800);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Proxy generation failed');
    } finally {
      setBusyAssetId(null);
    }
  };

  const handleAutoOptimizeVideos = async () => {
    const candidates = assets.filter((a) => a.mimeType.startsWith('video/') && !a.proxyUrl);
    if (candidates.length === 0) {
      setNotice('All uploaded videos already have 480p editing proxies.');
      return;
    }
    setAutoOptimizing(true);
    setError(null);
    setNotice(null);
    try {
      const results = await Promise.allSettled(candidates.map((a) => api.createProxy(a.id)));
      const queued = results.filter((r) => r.status === 'fulfilled').length;
      setNotice(`Queued 480p editing proxies for ${queued} video asset${queued === 1 ? '' : 's'}.`);
      setTimeout(() => void loadAssets(), 1800);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Batch proxy optimization failed');
    } finally {
      setAutoOptimizing(false);
    }
  };

  const handleExtractFrame = async (asset: MediaAssetRecord) => {
    setBusyAssetId(asset.id);
    setError(null);
    setNotice(null);
    try {
      const res = await api.extractFrame(asset.id, 0.5);
      setAssets((prev) => [res.asset, ...prev]);
      setNotice(`Extracted still image ${res.asset.originalFilename}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Frame extraction failed');
    } finally {
      setBusyAssetId(null);
    }
  };

  const handleAnalyzeAsset = async (asset: MediaAssetRecord) => {
    setBusyAssetId(asset.id);
    setError(null);
    setNotice(null);
    try {
      const res = await api.analyzeAsset(asset.id);
      setAssets((prev) => prev.map((a) => (a.id === asset.id ? res.asset : a)));
      setPreviewAsset((prev) => (prev?.id === asset.id ? res.asset : prev));
      const cuts = res.analysis.sceneCutsSeconds.length;
      const keyframes = res.analysis.keyframesSeconds.length;
      const loudness =
        res.analysis.meanVolumeDb !== null ? ` · Mean ${res.analysis.meanVolumeDb.toFixed(1)} dB` : '';
      setNotice(
        `FFprobe analysis complete for ${asset.originalFilename}: ${keyframes} keyframes, ${cuts} scene cuts${loudness}.`,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'FFprobe analysis failed');
    } finally {
      setBusyAssetId(null);
    }
  };

  const handleEnhanceAsset = async (
    asset: MediaAssetRecord,
    preset: 'stabilize' | 'upscale-sharpen' | 'slowmo-optical' | 'denoise' | 'reverse',
  ) => {
    setBusyAssetId(asset.id);
    setError(null);
    setNotice(null);
    try {
      const res = await api.enhanceAsset(asset.id, preset);
      setAssets((prev) => [res.asset, ...prev]);
      setPreviewAsset(res.asset);
      setNotice(`FFmpeg Post-FX (${preset}) rendered new clip "${res.asset.originalFilename}".`);
    } catch (err) {
      setError(err instanceof Error ? err.message : `FFmpeg Post-FX (${preset}) failed`);
    } finally {
      setBusyAssetId(null);
    }
  };

  const handleDelete = async (asset: MediaAssetRecord) => {
    try {
      await api.deleteAsset(asset.id);
      setAssets((prev) => prev.filter((a) => a.id !== asset.id));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete asset');
    }
  };

  const filteredAssets = useMemo(() => {
    const q = search.trim().toLowerCase();
    return assets.filter((a) => {
      if (typeFilter === 'render' && a.assetType !== 'render') return false;
      if (typeFilter === 'video' && (!a.mimeType.startsWith('video/') || a.assetType === 'render')) return false;
      if (typeFilter === 'audio' && !a.mimeType.startsWith('audio/')) return false;
      if (typeFilter === 'image' && !a.mimeType.startsWith('image/')) return false;
      if (q && !a.originalFilename.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [assets, typeFilter, search]);

  return (
    <StudioShell
      title="Media Library"
      subtitle={
        videoProcessingEnabled
          ? 'Private per-user storage · Worker FFprobe metadata, 480p editing proxies & still frame extraction'
          : 'Private per-user storage (media probing & thumbnails paused until rendering worker connects)'
      }
      action={
        <div className="flex flex-wrap items-center gap-2">
          {videoProcessingEnabled && (
            <button
              type="button"
              disabled={autoOptimizing}
              onClick={() => void handleAutoOptimizeVideos()}
              className="px-3 py-2 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/30 disabled:opacity-50 border border-emerald-400/40 text-xs font-semibold text-emerald-200 flex items-center gap-1.5 whitespace-nowrap shrink-0"
            >
              <Wand2 className="w-3.5 h-3.5" />
              <span>{autoOptimizing ? 'Optimizing...' : 'Auto-Optimize Videos'}</span>
            </button>
          )}
          <button
            type="button"
            disabled={generatingSample || !videoProcessingEnabled}
            title={
              videoProcessingEnabled
                ? 'Generate 5s sample clip using active worker FFmpeg'
                : 'Disabled until a rendering worker reports FFmpeg and FFprobe available'
            }
            onClick={() => handleGenerateSample('cyber-grid')}
            className="px-3 py-2 rounded-lg bg-white/5 hover:bg-white/10 disabled:opacity-40 disabled:cursor-not-allowed border border-white/10 text-xs font-medium text-slate-200 flex items-center gap-1.5 whitespace-nowrap shrink-0"
          >
            <Sparkles className="w-3.5 h-3.5 text-sky-400" />
            <span>{generatingSample ? 'Generating...' : 'Generate 5s Sample'}</span>
          </button>
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="px-4 py-2 rounded-lg bg-sky-500 hover:bg-sky-400 text-slate-950 text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0"
          >
            <Upload className="w-3.5 h-3.5" />
            <span>Upload Media</span>
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept="video/*,audio/*,image/*"
            className="hidden"
            onChange={(e) => void handleFileSelected(e.target.files?.[0])}
          />
        </div>
      }
    >
      <div className="space-y-6">
        {/* Shared Active Sequence Target Bar */}
        {projects.length > 0 && (
          <div className="p-3.5 rounded-xl bg-[#101522] border border-sky-400/25 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="text-slate-400">Timeline Push Target:</span>
              <select
                aria-label="Target project for media assets"
                value={targetProjectId}
                onChange={(e) => setActiveProjectId(e.target.value)}
                className="px-2.5 py-1.5 rounded-lg bg-[#0A0D14] border border-white/15 text-xs text-slate-100"
              >
                {projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </div>
            {targetProject && (
              <Link
                to={buildEditorUrl(targetProject.id)}
                className="px-3 py-1.5 rounded-lg bg-sky-500 hover:bg-sky-400 text-slate-950 text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap"
              >
                <Clapperboard className="w-3.5 h-3.5" />
                <span>Open Editor</span>
              </Link>
            )}
          </div>
        )}

        {!videoProcessingEnabled && (
          <div className="p-4 rounded-xl bg-amber-500/10 border border-amber-400/25 flex flex-wrap items-center justify-between gap-3 text-xs text-amber-200">
            <span>
              {capabilities?.workerReport?.message ||
                'No rendering worker with FFmpeg & FFprobe is active. Uploads and browser playback work normally; sample generation and probing stay disabled.'}
            </span>
            <Link to="/settings" className="text-sky-300 hover:text-sky-200 font-medium whitespace-nowrap">
              Configure Worker →
            </Link>
          </div>
        )}

        {/* Filter & Search Bar */}
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-1 p-1 rounded-lg bg-[#101522] border border-white/10">
            {(
              [
                { id: 'all', label: 'All Media' },
                { id: 'video', label: 'Video' },
                { id: 'audio', label: 'Audio' },
                { id: 'image', label: 'Images' },
                { id: 'render', label: 'Exports' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setTypeFilter(tab.id)}
                className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                  typeFilter === tab.id ? 'bg-sky-500/20 text-sky-300' : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className="relative w-full sm:w-72">
            <Search className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Filter filenames..."
              aria-label="Filter media assets"
              className="w-full pl-9 pr-3 py-2 rounded-lg bg-[#101522] border border-white/10 text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-sky-400"
            />
          </div>
        </div>

        {uploadPct !== null && (
          <div className="p-4 rounded-xl bg-[#101522] border border-sky-400/30 flex items-center justify-between gap-4">
            <div className="flex-1 space-y-1.5">
              <div className="flex justify-between text-xs text-slate-300">
                <span>Uploading and probing media...</span>
                <span className="font-mono tabular-nums">{uploadPct}%</span>
              </div>
              <div className="h-2 rounded-full bg-slate-800 overflow-hidden">
                <div className="h-full bg-sky-400 transition-all" style={{ width: `${uploadPct}%` }} />
              </div>
            </div>
            <button
              type="button"
              onClick={() => abortRef.current?.abort()}
              className="px-3 py-1.5 rounded bg-white/5 hover:bg-white/10 text-xs text-slate-300"
            >
              Cancel
            </button>
          </div>
        )}

        {notice && (
          <div className="p-3.5 rounded-xl bg-sky-500/10 border border-sky-400/25 text-xs text-sky-200">
            {notice}
          </div>
        )}

        {error && (
          <div role="alert" className="p-4 rounded-xl bg-rose-500/10 border border-rose-500/30 text-sm text-rose-300">
            {error}
          </div>
        )}

        {loading ? (
          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {[1, 2, 3].map((i) => (
              <div key={i} className="h-52 rounded-xl bg-[#101522] border border-white/10 animate-pulse" />
            ))}
          </div>
        ) : filteredAssets.length === 0 ? (
          <div className="rounded-xl bg-[#101522] border border-white/10 p-12 text-center space-y-4">
            <h2 className="text-base font-semibold text-slate-100">
              {assets.length === 0 ? 'Your media library is empty' : 'No matching assets found'}
            </h2>
            <p className="text-sm text-slate-400 max-w-lg mx-auto">
              Upload MP4/MOV/WebM videos, audio tracks, or images (up to 100 MB), or generate a real 5-second test video with FFmpeg.
            </p>
            {assets.length === 0 && (
              <div className="flex flex-wrap justify-center gap-3">
                <button
                  type="button"
                  disabled={generatingSample || !videoProcessingEnabled}
                  onClick={() => handleGenerateSample('cyber-grid')}
                  className="px-4 py-2 rounded-lg bg-sky-500 hover:bg-sky-400 disabled:opacity-40 disabled:cursor-not-allowed text-slate-950 text-xs font-semibold"
                >
                  Generate 5s FFmpeg Test Clip
                </button>
                <button
                  type="button"
                  disabled={generatingSample || !videoProcessingEnabled}
                  onClick={() => handleGenerateSample('green-screen')}
                  className="px-4 py-2 rounded-lg bg-white/5 hover:bg-white/10 disabled:opacity-40 disabled:cursor-not-allowed border border-white/10 text-slate-200 text-xs font-medium"
                >
                  Generate Green-Screen Test Clip
                </button>
              </div>
            )}
          </div>
        ) : (
          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {filteredAssets.map((asset) => {
              const isVideo = asset.mimeType.startsWith('video/');
              const busy = busyAssetId === asset.id;
              return (
                <article
                  key={asset.id}
                  className="rounded-xl bg-[#101522] border border-white/10 overflow-hidden flex flex-col"
                >
                  <button
                    type="button"
                    onClick={() => setPreviewAsset(asset)}
                    className="aspect-video bg-[#080B12] relative flex items-center justify-center overflow-hidden group"
                  >
                    {asset.thumbnailUrl || (asset.mimeType.startsWith('image/') && asset.mediaUrl) ? (
                      <img
                        src={asset.thumbnailUrl || asset.mediaUrl || ''}
                        alt={asset.originalFilename}
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover group-hover:scale-105 transition-transform"
                      />
                    ) : asset.mimeType.startsWith('audio/') ? (
                      <Music className="w-8 h-8 text-emerald-400" />
                    ) : asset.mimeType.startsWith('image/') ? (
                      <ImageIcon className="w-8 h-8 text-indigo-400" />
                    ) : (
                      <FileVideo className="w-8 h-8 text-sky-400" />
                    )}
                  </button>
                  <div className="p-4 flex-1 flex flex-col justify-between gap-3">
                    <div>
                      <h3 className="text-sm font-medium text-slate-100 truncate">{asset.originalFilename}</h3>
                      <p className="text-xs text-slate-400 font-mono tabular-nums mt-1">
                        {formatBytes(asset.fileSizeBytes)}
                        {asset.width && asset.height ? ` · ${asset.width}×${asset.height}` : ''}
                        {asset.durationSeconds ? ` · ${asset.durationSeconds.toFixed(1)}s` : ''}
                        {asset.frameRate ? ` · ${asset.frameRate.toFixed(2).replace(/\.00$/, '')}fps` : ''}
                        {typeof asset.metadata?.videoCodec === 'string'
                          ? ` · ${String(asset.metadata.videoCodec).toUpperCase()}`
                          : ''}
                        {typeof asset.metadata?.bitRateKbps === 'number'
                          ? ` · ${asset.metadata.bitRateKbps} kbps`
                          : ''}
                        {typeof asset.metadata?.meanVolumeDb === 'number'
                          ? ` · ${Number(asset.metadata.meanVolumeDb).toFixed(1)} dB`
                          : ''}
                        {asset.proxyUrl ? ' · 480p Proxy' : ''}
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-white/10">
                      {targetProjectId ? (
                        <button
                          type="button"
                          disabled={pushingAssetId === asset.id}
                          onClick={() => void handlePushToTimeline(asset, true)}
                          className="px-2.5 py-1 rounded-lg bg-sky-500/15 hover:bg-sky-500/25 border border-sky-400/35 text-sky-200 text-[11px] font-semibold inline-flex items-center gap-1 disabled:opacity-50"
                        >
                          <Plus className="w-3 h-3" />
                          <span>{pushingAssetId === asset.id ? 'Adding...' : 'Timeline & Edit'}</span>
                        </button>
                      ) : (
                        <span className="text-xs text-slate-400 capitalize">{asset.processingStatus}</span>
                      )}
                      <div className="flex items-center gap-1">
                        {(isVideo || asset.mimeType.startsWith('audio/')) && videoProcessingEnabled && (
                          <button
                            type="button"
                            disabled={busy}
                            title="Run deep FFprobe & waveform/scene-cut analysis"
                            aria-label={`Analyze ${asset.originalFilename} with FFprobe`}
                            onClick={() => void handleAnalyzeAsset(asset)}
                            className="p-1.5 rounded text-slate-400 hover:text-emerald-300 hover:bg-emerald-500/10 disabled:opacity-40"
                          >
                            <Activity className="w-3.5 h-3.5" />
                          </button>
                        )}
                        {isVideo && videoProcessingEnabled && (
                          <>
                            <button
                              type="button"
                              disabled={busy}
                              title="Extract still frame (0.5s) as JPEG image"
                              aria-label={`Extract frame from ${asset.originalFilename}`}
                              onClick={() => void handleExtractFrame(asset)}
                              className="p-1.5 rounded text-slate-400 hover:text-sky-300 hover:bg-sky-500/10 disabled:opacity-40"
                            >
                              <Camera className="w-3.5 h-3.5" />
                            </button>
                            {!asset.proxyUrl && (
                              <button
                                type="button"
                                disabled={busy}
                                title="Transcode 480p editing proxy"
                                aria-label={`Create 480p proxy for ${asset.originalFilename}`}
                                onClick={() => void handleCreateProxy(asset)}
                                className="p-1.5 rounded text-slate-400 hover:text-indigo-300 hover:bg-indigo-500/10 disabled:opacity-40"
                              >
                                <Film className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </>
                        )}
                        <button
                          type="button"
                          aria-label={`Delete ${asset.originalFilename}`}
                          onClick={() => void handleDelete(asset)}
                          className="p-1.5 rounded text-slate-400 hover:text-rose-300 hover:bg-rose-500/10"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )}
        {hasMore && !loading && (
          <div className="flex justify-center pt-2">
            <button
              type="button"
              disabled={loadingMore}
              onClick={() => void handleLoadMore()}
              className="px-5 py-2 rounded-lg bg-white/5 hover:bg-white/10 disabled:opacity-50 border border-white/10 text-xs font-medium text-slate-200"
            >
              {loadingMore ? 'Loading more...' : 'Load More Media Assets'}
            </button>
          </div>
        )}
      </div>

      {previewAsset && (
        <div role="dialog" aria-modal="true" className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4">
          <div className="w-full max-w-3xl rounded-xl bg-[#111622] border border-white/15 overflow-hidden max-h-[92vh] flex flex-col">
            <div className="px-4 py-3 border-b border-white/10 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <h2 className="text-sm font-semibold text-slate-100 truncate">{previewAsset.originalFilename}</h2>
                <p className="text-[11px] font-mono tabular-nums text-slate-400 truncate mt-0.5">
                  {formatBytes(previewAsset.fileSizeBytes)}
                  {previewAsset.width && previewAsset.height ? ` · ${previewAsset.width}×${previewAsset.height}` : ''}
                  {previewAsset.frameRate ? ` · ${previewAsset.frameRate.toFixed(2)} fps` : ''}
                  {previewAsset.durationSeconds ? ` · ${previewAsset.durationSeconds.toFixed(2)}s` : ''}
                </p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                {targetProjectId && (
                  <button
                    type="button"
                    disabled={pushingAssetId === previewAsset.id}
                    onClick={() => void handlePushToTimeline(previewAsset, true)}
                    className="px-2.5 py-1.5 rounded bg-sky-500 hover:bg-sky-400 disabled:opacity-50 text-slate-950 text-[11px] font-semibold flex items-center gap-1.5"
                  >
                    <Clapperboard className="w-3.5 h-3.5" />
                    <span>{pushingAssetId === previewAsset.id ? 'Pushing...' : 'Add & Open Editor'}</span>
                  </button>
                )}
                {(previewAsset.mimeType.startsWith('video/') || previewAsset.mimeType.startsWith('audio/')) &&
                  videoProcessingEnabled && (
                    <button
                      type="button"
                      disabled={busyAssetId === previewAsset.id}
                      onClick={() => void handleAnalyzeAsset(previewAsset)}
                      className="px-2.5 py-1.5 rounded bg-emerald-500/15 hover:bg-emerald-500/25 disabled:opacity-50 border border-emerald-400/30 text-[11px] font-medium text-emerald-200 flex items-center gap-1.5"
                    >
                      <Activity className="w-3.5 h-3.5" />
                      <span>{busyAssetId === previewAsset.id ? 'Analyzing...' : 'Deep FFprobe'}</span>
                    </button>
                  )}
                <button
                  type="button"
                  aria-label="Close preview"
                  onClick={() => setPreviewAsset(null)}
                  className="p-1 rounded text-slate-400 hover:text-slate-100"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
            <div className="p-4 bg-black flex justify-center">
              {previewAsset.mimeType.startsWith('video/') && previewAsset.mediaUrl ? (
                <video src={previewAsset.mediaUrl} controls autoPlay className="max-h-[55vh] w-full" />
              ) : previewAsset.mimeType.startsWith('audio/') && previewAsset.mediaUrl ? (
                <audio src={previewAsset.mediaUrl} controls className="w-full my-6" />
              ) : previewAsset.mediaUrl ? (
                <img src={previewAsset.mediaUrl} alt={previewAsset.originalFilename} referrerPolicy="no-referrer" className="max-h-[55vh] object-contain" />
              ) : null}
            </div>
            <div className="p-4 border-t border-white/10 bg-[#0D121D] text-xs space-y-3 overflow-y-auto">
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 font-mono tabular-nums">
                <div>
                  <span className="text-[10px] uppercase tracking-wider text-slate-500 block">Video Codec</span>
                  <span className="text-slate-200">
                    {typeof previewAsset.metadata?.videoCodec === 'string'
                      ? `${previewAsset.metadata.videoCodec}${previewAsset.metadata.pixelFormat ? ` (${previewAsset.metadata.pixelFormat})` : ''}`
                      : '—'}
                  </span>
                </div>
                <div>
                  <span className="text-[10px] uppercase tracking-wider text-slate-500 block">Bitrate / Color</span>
                  <span className="text-slate-200">
                    {typeof previewAsset.metadata?.bitRateKbps === 'number'
                      ? `${previewAsset.metadata.bitRateKbps} kbps`
                      : '—'}
                    {typeof previewAsset.metadata?.colorSpace === 'string'
                      ? ` · ${previewAsset.metadata.colorSpace}`
                      : ''}
                  </span>
                </div>
                <div>
                  <span className="text-[10px] uppercase tracking-wider text-slate-500 block">Audio Stream</span>
                  <span className="text-slate-200">
                    {typeof previewAsset.metadata?.audioCodec === 'string'
                      ? `${previewAsset.metadata.audioCodec} · ${previewAsset.metadata.audioSampleRate ?? '?'}Hz · ${previewAsset.metadata.audioChannels ?? '?'}ch`
                      : 'No audio'}
                  </span>
                </div>
                <div>
                  <span className="text-[10px] uppercase tracking-wider text-slate-500 block">Loudness (dB)</span>
                  <span className="text-slate-200">
                    {typeof previewAsset.metadata?.meanVolumeDb === 'number'
                      ? `Mean ${Number(previewAsset.metadata.meanVolumeDb).toFixed(1)} · Peak ${typeof previewAsset.metadata?.peakVolumeDb === 'number' ? Number(previewAsset.metadata.peakVolumeDb).toFixed(1) : '—'}`
                      : 'Run Deep FFprobe'}
                  </span>
                </div>
              </div>
              {previewAsset.mimeType.startsWith('video/') && videoProcessingEnabled && (
                <div className="p-3 rounded-lg bg-[#0A0D14] border border-white/10 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-semibold text-sky-300 flex items-center gap-1.5">
                      <Wand2 className="w-3.5 h-3.5" />
                      <span>FFmpeg Post-FX Enhance Lab (Renders New Versioned Clip)</span>
                    </span>
                    {busyAssetId === previewAsset.id && (
                      <span className="text-[11px] font-mono text-amber-300">Processing FFmpeg...</span>
                    )}
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {(
                      [
                        { id: 'upscale-sharpen', label: '2x Lanczos + Sharpen' },
                        { id: 'stabilize', label: 'Stabilize (Deshake)' },
                        { id: 'slowmo-optical', label: 'Optical 60fps 0.5x Slow-Mo' },
                        { id: 'denoise', label: 'Temporal Denoise' },
                        { id: 'reverse', label: 'Reverse Motion + Audio' },
                      ] as const
                    ).map((fx) => (
                      <button
                        key={fx.id}
                        type="button"
                        disabled={busyAssetId === previewAsset.id}
                        onClick={() => void handleEnhanceAsset(previewAsset, fx.id)}
                        className="px-2.5 py-1 rounded bg-white/5 hover:bg-sky-500/20 hover:text-sky-200 disabled:opacity-40 border border-white/10 text-[11px] text-slate-200 whitespace-nowrap"
                      >
                        {fx.label}
                      </button>
                    ))}
                  </div>
                </div>
              )}
              {Array.isArray(previewAsset.metadata?.waveformPeaks) &&
                previewAsset.metadata.waveformPeaks.length > 0 && (
                  <div>
                    <span className="text-[10px] uppercase tracking-wider text-slate-500 block mb-1">
                      Audio Peak Envelope ({previewAsset.metadata.waveformPeaks.length} buckets)
                    </span>
                    <div className="h-9 rounded bg-black/40 border border-white/10 px-2 flex items-center gap-[2px]">
                      {(previewAsset.metadata.waveformPeaks as number[]).map((peak, idx) => (
                        <div
                          key={idx}
                          className="flex-1 bg-emerald-400/75 rounded-xs"
                          style={{ height: `${Math.max(8, Math.round(peak * 100))}%` }}
                        />
                      ))}
                    </div>
                  </div>
                )}
              {(Array.isArray(previewAsset.metadata?.keyframesSeconds) ||
                Array.isArray(previewAsset.metadata?.sceneCutsSeconds)) && (
                <div className="flex flex-wrap gap-4 text-[11px] font-mono tabular-nums text-slate-400">
                  {Array.isArray(previewAsset.metadata?.keyframesSeconds) && (
                    <span>
                      Keyframes ({previewAsset.metadata.keyframesSeconds.length}):{' '}
                      {(previewAsset.metadata.keyframesSeconds as number[])
                        .slice(0, 8)
                        .map((s) => `${s.toFixed(2)}s`)
                        .join(', ')}
                    </span>
                  )}
                  {Array.isArray(previewAsset.metadata?.sceneCutsSeconds) && (
                    <span>
                      Scene cuts ({previewAsset.metadata.sceneCutsSeconds.length}):{' '}
                      {previewAsset.metadata.sceneCutsSeconds.length > 0
                        ? (previewAsset.metadata.sceneCutsSeconds as number[])
                            .slice(0, 8)
                            .map((s) => `${s.toFixed(2)}s`)
                            .join(', ')
                        : 'None detected'}
                    </span>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </StudioShell>
  );
}
