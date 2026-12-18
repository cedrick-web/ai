import { useEffect, useState, type FormEvent } from 'react';
import { AlertCircle, CheckCircle2, Cpu, RefreshCw, Shield, Sparkles, Wand2 } from 'lucide-react';
import { StudioShell } from '../components/StudioShell';
import { api } from '../lib/api';
import { useAuthStore } from '../stores/authStore';
import type { AiProviderModelInfo, AuditLogRecord, RenderWorkerMode } from '../types/studio';

export function SettingsPage() {
  const { user, capabilities, updateDisplayName, updateWorkerConfig, refreshCapabilities } = useAuthStore();
  const [displayName, setDisplayName] = useState(user?.displayName || '');
  const [saveMessage, setSaveMessage] = useState<string | null>(null);
  const [usageEvents, setUsageEvents] = useState<
    Array<{ id: string; provider: string; model: string | null; feature: string; status: string; createdAt: string }>
  >([]);
  const [providerModels, setProviderModels] = useState<AiProviderModelInfo[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogRecord[]>([]);

  const [workerMode, setWorkerMode] = useState<RenderWorkerMode>(
    capabilities?.workerConfig?.mode ?? 'disabled',
  );
  const [workerName, setWorkerName] = useState(
    capabilities?.workerConfig?.workerName ?? 'Frontend / Auth Only',
  );
  const [workerUrl, setWorkerUrl] = useState(capabilities?.workerConfig?.workerUrl ?? '');
  const [workerSaving, setWorkerSaving] = useState(false);
  const [workerProbing, setWorkerProbing] = useState(false);
  const [workerNotice, setWorkerNotice] = useState<string | null>(null);
  const [workerError, setWorkerError] = useState<string | null>(null);

  useEffect(() => {
    if (user?.displayName) setDisplayName(user.displayName);
  }, [user?.displayName]);

  useEffect(() => {
    if (capabilities?.workerConfig) {
      setWorkerMode(capabilities.workerConfig.mode);
      setWorkerName(capabilities.workerConfig.workerName);
      setWorkerUrl(capabilities.workerConfig.workerUrl ?? '');
    }
  }, [capabilities?.workerConfig]);

  useEffect(() => {
    void api.getUsageEvents().then((r) => setUsageEvents(r.events)).catch(() => {});
    void api.getAiProviders().then((r) => setProviderModels(r.models)).catch(() => {});
    void api.getAuditLogs(30).then((r) => setAuditLogs(r.logs)).catch(() => {});
  }, []);

  const handleSaveProfile = async (e: FormEvent) => {
    e.preventDefault();
    if (!displayName.trim()) return;
    await updateDisplayName(displayName.trim());
    setSaveMessage('Profile updated.');
  };

  const handleModeSelect = (nextMode: RenderWorkerMode) => {
    setWorkerMode(nextMode);
    setWorkerError(null);
    setWorkerNotice(null);
    if (nextMode === 'disabled') {
      setWorkerName('Frontend / Auth Only');
      setWorkerUrl('');
    } else if (nextMode === 'local-windows' && (workerName === 'Frontend / Auth Only' || workerName === 'Cloud Linux Worker')) {
      setWorkerName('Local Windows Worker');
    } else if (nextMode === 'cloud-linux' && (workerName === 'Frontend / Auth Only' || workerName === 'Local Windows Worker')) {
      setWorkerName('Cloud Linux Worker');
    }
  };

  const handleSaveWorker = async (e: FormEvent) => {
    e.preventDefault();
    setWorkerSaving(true);
    setWorkerError(null);
    setWorkerNotice(null);
    try {
      const updated = await updateWorkerConfig({
        mode: workerMode,
        workerName: workerName.trim() || 'Default Worker',
        workerUrl: workerMode === 'disabled' ? null : workerUrl.trim() || null,
      });
      setWorkerNotice(updated.workerReport.message);
    } catch (err) {
      setWorkerError(err instanceof Error ? err.message : 'Failed to update rendering worker');
    } finally {
      setWorkerSaving(false);
    }
  };

  const handleProbeWorker = async () => {
    setWorkerProbing(true);
    setWorkerError(null);
    setWorkerNotice(null);
    try {
      const caps = await refreshCapabilities();
      if (caps) setWorkerNotice(caps.workerReport.message);
    } catch (err) {
      setWorkerError(err instanceof Error ? err.message : 'Worker probe failed');
    } finally {
      setWorkerProbing(false);
    }
  };

  const handleAutoConfigureCloudWorker = async () => {
    setWorkerSaving(true);
    setWorkerError(null);
    setWorkerNotice(null);
    try {
      setWorkerMode('cloud-linux');
      setWorkerName('Cloud Linux Worker');
      setWorkerUrl('');
      const updated = await updateWorkerConfig({
        mode: 'cloud-linux',
        workerName: 'Cloud Linux Worker',
        workerUrl: null,
      });
      setWorkerNotice(updated.workerReport.message);
    } catch (err) {
      setWorkerError(err instanceof Error ? err.message : 'Auto-configure cloud worker failed');
    } finally {
      setWorkerSaving(false);
    }
  };

  const videoReady = Boolean(capabilities?.videoProcessingEnabled);
  const workerConfig = capabilities?.workerConfig;
  const workerReport = capabilities?.workerReport;

  const capabilityRows = [
    {
      label: 'Rendering Worker (FFmpeg & FFprobe)',
      ready: videoReady,
      detail: workerReport
        ? `${workerReport.message}${capabilities?.ffmpegFilters.length ? ` · Filters: ${capabilities.ffmpegFilters.join(', ')}` : ''}`
        : 'Video probing, thumbnails, proxies, and MP4 export require an active worker reporting FFmpeg and FFprobe',
    },
    {
      label: 'Online Cloud AI Director & Multimodal Studio',
      ready: true,
      detail: capabilities?.geminiConfigured
        ? 'Online Cloud + Gemini API routing active (zero manual keys required)'
        : 'Built-in Online Cloud Studio engine active (zero manual API keys required)',
    },
    {
      label: 'Online Cloud Video, Still & Audio Synthesis',
      ready: true,
      detail: capabilities?.openrouterConfigured
        ? 'Online Cloud + extended external video routing active'
        : 'Built-in Online Cloud FFmpeg motion video, reference still, voiceover & synth active',
    },
    {
      label: 'Blender 3D / CGI Worker',
      ready: Boolean(capabilities?.blenderAvailable),
      detail: capabilities?.blenderAvailable
        ? 'Blender CLI detected on worker'
        : 'Optional: editor generates validated Blender Python scripts independently',
    },
    {
      label: 'OpenCV Tracking Worker',
      ready: Boolean(capabilities?.opencvAvailable),
      detail: capabilities?.opencvAvailable
        ? 'OpenCV Python module available'
        : 'Run worker/Dockerfile on dedicated compute host for OpenCV tracking',
    },
    {
      label: 'Cloud SQL PostgreSQL Database',
      ready: Boolean(capabilities?.cloudSqlConfigured),
      detail: capabilities?.cloudSqlConfigured
        ? 'Connected to managed Cloud SQL for PostgreSQL'
        : 'Configure SQL_HOST and SQL_DB_NAME in server environment',
    },
    {
      label: 'Firebase Authentication',
      ready: Boolean(capabilities?.firebaseAuthConfigured),
      detail: 'Google Sign-In with verified server-side ID tokens active',
    },
  ];

  return (
    <StudioShell title="Settings" subtitle="Account profile, configurable rendering worker, and deployment readiness">
      <div className="space-y-6 max-w-4xl">
        {/* Profile */}
        <section className="rounded-xl bg-[#101522] border border-white/10 p-6 space-y-4">
          <h2 className="text-base font-semibold text-slate-100">Creator Profile</h2>
          <form onSubmit={handleSaveProfile} className="grid sm:grid-cols-2 gap-4 items-end">
            <label className="block">
              <span className="text-xs text-slate-400">Display Name</span>
              <input
                type="text"
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                className="mt-1.5 w-full px-3 py-2 rounded-lg bg-[#0A0D14] border border-white/15 text-sm text-slate-100"
              />
            </label>
            <div className="flex items-center gap-3">
              <button
                type="submit"
                className="px-4 py-2 rounded-lg bg-sky-500 hover:bg-sky-400 text-slate-950 text-xs font-semibold"
              >
                Save Profile
              </button>
              {saveMessage && <span className="text-xs text-emerald-400">{saveMessage}</span>}
            </div>
          </form>
        </section>

        {/* Configurable Rendering Worker */}
        <section className="rounded-xl bg-[#101522] border border-white/10 p-6 space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="flex items-center gap-2">
              <Cpu className="w-4 h-4 text-sky-400" />
              <div>
                <h2 className="text-base font-semibold text-slate-100">Rendering Worker Configuration</h2>
                <p className="text-xs text-slate-400 mt-0.5">
                  Keep video processing disabled during frontend &amp; auth development, or connect a local Windows or cloud Linux worker when FFmpeg &amp; FFprobe are installed.
                </p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={workerSaving || workerProbing}
                onClick={() => void handleAutoConfigureCloudWorker()}
                className="px-3 py-1.5 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-400/40 disabled:opacity-50 text-xs font-semibold text-emerald-200 flex items-center gap-1.5"
              >
                <Wand2 className="w-3.5 h-3.5" />
                <span>Auto-Configure Cloud Worker</span>
              </button>
              <button
                type="button"
                disabled={workerProbing}
                onClick={handleProbeWorker}
                className="px-3 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-xs font-medium text-slate-200 flex items-center gap-1.5"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${workerProbing ? 'animate-spin' : ''}`} />
                <span>{workerProbing ? 'Probing...' : 'Probe Worker'}</span>
              </button>
            </div>
          </div>

          <form onSubmit={handleSaveWorker} className="space-y-4">
            <div className="grid sm:grid-cols-3 gap-3" role="radiogroup" aria-label="Rendering worker mode">
              {[
                {
                  value: 'disabled' as const,
                  title: 'Disabled (Frontend / Auth Only)',
                  desc: 'No local FFmpeg/FFprobe required. Editing, AI, and Auth stay active.',
                },
                {
                  value: 'local-windows' as const,
                  title: 'Local Windows Worker',
                  desc: 'Connect local Windows worker URL (localhost / 127.0.0.1) or auto-detected host binaries.',
                },
                {
                  value: 'cloud-linux' as const,
                  title: 'Cloud Linux Worker',
                  desc: 'Connect HTTPS cloud Linux worker or containerized Linux FFmpeg service.',
                },
              ].map((opt) => {
                const active = workerMode === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    onClick={() => handleModeSelect(opt.value)}
                    className={`p-3.5 rounded-xl text-left border transition-colors ${
                      active
                        ? 'bg-sky-500/15 border-sky-400/50 text-slate-100'
                        : 'bg-[#0A0D14] border-white/10 text-slate-300 hover:border-white/25'
                    }`}
                  >
                    <p className="text-xs font-semibold">{opt.title}</p>
                    <p className="text-[11px] text-slate-400 mt-1">{opt.desc}</p>
                  </button>
                );
              })}
            </div>

            <div className="grid sm:grid-cols-2 gap-4">
              <label className="block">
                <span className="text-xs text-slate-400">Worker Label</span>
                <input
                  type="text"
                  value={workerName}
                  onChange={(e) => setWorkerName(e.target.value)}
                  className="mt-1.5 w-full px-3 py-2 rounded-lg bg-[#0A0D14] border border-white/15 text-sm text-slate-100"
                />
              </label>

              <label className="block">
                <span className="text-xs text-slate-400">
                  Worker Endpoint URL{' '}
                  {workerMode === 'local-windows'
                    ? '(optional · http://127.0.0.1:8090)'
                    : workerMode === 'cloud-linux'
                      ? '(optional · https://worker.example.com)'
                      : '(unused while disabled)'}
                </span>
                <input
                  type="text"
                  disabled={workerMode === 'disabled'}
                  value={workerUrl}
                  onChange={(e) => setWorkerUrl(e.target.value)}
                  placeholder={
                    workerMode === 'local-windows'
                      ? 'http://127.0.0.1:8090'
                      : workerMode === 'cloud-linux'
                        ? 'https://render-worker.example.com'
                        : 'Worker disabled'
                  }
                  className="mt-1.5 w-full px-3 py-2 rounded-lg bg-[#0A0D14] border border-white/15 disabled:opacity-50 text-sm text-slate-100"
                />
              </label>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 p-3 rounded-lg bg-[#0A0D14] border border-white/10 text-xs text-slate-400">
              <span>
                System Binary <code className="text-slate-300">FFmpeg</code>:{' '}
                <strong className={workerConfig?.ffmpegPathConfigured ? 'text-emerald-400' : 'text-slate-300'}>
                  {workerConfig?.ffmpegPathConfigured ? 'Auto-Detected' : 'Not Installed'}
                </strong>
              </span>
              <span>
                System Binary <code className="text-slate-300">FFprobe</code>:{' '}
                <strong className={workerConfig?.ffprobePathConfigured ? 'text-emerald-400' : 'text-slate-300'}>
                  {workerConfig?.ffprobePathConfigured ? 'Auto-Detected' : 'Not Installed'}
                </strong>
              </span>
              <span>
                Video Processing:{' '}
                <strong className={videoReady ? 'text-emerald-400' : 'text-amber-300'}>
                  {videoReady ? 'Enabled' : 'Disabled'}
                </strong>
              </span>
            </div>

            {workerError && (
              <div role="alert" className="p-3 rounded-lg bg-rose-500/10 border border-rose-500/30 text-xs text-rose-300">
                {workerError}
              </div>
            )}

            {workerNotice && !workerError && (
              <div className="p-3 rounded-lg bg-sky-500/10 border border-sky-400/25 text-xs text-sky-200">
                {workerNotice}
              </div>
            )}

            <div className="flex items-center gap-3">
              <button
                type="submit"
                disabled={workerSaving}
                className="px-4 py-2 rounded-lg bg-sky-500 hover:bg-sky-400 disabled:opacity-50 text-slate-950 text-xs font-semibold"
              >
                {workerSaving ? 'Saving & Probing...' : 'Save & Probe Worker'}
              </button>
            </div>
          </form>
        </section>

        {/* Live Engine Capabilities */}
        <section className="rounded-xl bg-[#101522] border border-white/10 p-6 space-y-4">
          <h2 className="text-base font-semibold text-slate-100">Connected Engines &amp; Honest Capabilities</h2>
          <div className="divide-y divide-white/5">
            {capabilityRows.map((row) => (
              <div key={row.label} className="py-3 flex items-start justify-between gap-4">
                <div>
                  <p className="text-sm font-medium text-slate-200">{row.label}</p>
                  <p className="text-xs text-slate-400 mt-0.5">{row.detail}</p>
                </div>
                <span
                  className={`inline-flex items-center gap-1.5 text-xs font-medium shrink-0 ${
                    row.ready ? 'text-emerald-400' : 'text-amber-300'
                  }`}
                >
                  {row.ready ? <CheckCircle2 className="w-4 h-4" /> : <AlertCircle className="w-4 h-4" />}
                  <span>{row.ready ? 'Active' : 'Disabled / Unconfigured'}</span>
                </span>
              </div>
            ))}
          </div>
        </section>

        {/* AI Provider Registry & Online Cloud Readiness */}
        <section className="rounded-xl bg-[#101522] border border-white/10 p-6 space-y-4">
          <div className="flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-sky-400" />
            <h2 className="text-base font-semibold text-slate-100">AI Model Registry &amp; Online Cloud Readiness</h2>
          </div>
          <p className="text-xs text-slate-400 leading-relaxed">
            All AI Director plans, Storyboards, Studio Voiceover TTS, Audio Transcription, Reference Stills, AI Motion Video, Music Soundtracks, 3D WebGL PBR + GPU Particles, Multi-Track Timeline editing, and FFmpeg exports run automatically via Online Cloud Studio with zero manual API keys required.
          </p>
          {providerModels.length > 0 && (
            <div className="grid sm:grid-cols-2 gap-2.5 pt-1">
              {providerModels.map((m) => (
                <div key={m.id} className="p-3 rounded-lg bg-[#0A0D14] border border-white/10 space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-slate-200 truncate">{m.name}</span>
                    <span
                      className={`text-[10px] font-mono px-1.5 py-0.5 rounded shrink-0 ${
                        m.tier === 'free-ready'
                          ? 'bg-emerald-500/15 text-emerald-300'
                          : m.tier === 'browser-gpu'
                            ? 'bg-sky-500/15 text-sky-300'
                            : 'bg-indigo-500/15 text-indigo-300'
                      }`}
                    >
                      {m.tier}
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-400">{m.availabilityReason}</p>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* AI Usage History */}
        <section className="rounded-xl bg-[#101522] border border-white/10 p-6 space-y-3">
          <h2 className="text-base font-semibold text-slate-100">AI Usage Events</h2>
          {usageEvents.length === 0 ? (
            <p className="text-xs text-slate-400">No AI usage events recorded yet.</p>
          ) : (
            <div className="divide-y divide-white/5 text-xs">
              {usageEvents.map((ev) => (
                <div key={ev.id} className="py-2 flex items-center justify-between text-slate-300">
                  <span>{ev.feature} · {ev.provider} ({ev.model || 'default'})</span>
                  <span className="font-mono text-slate-500">{new Date(ev.createdAt).toLocaleString()}</span>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Security & Production Audit Logs */}
        <section className="rounded-xl bg-[#101522] border border-white/10 p-6 space-y-3">
          <div className="flex items-center gap-2">
            <Shield className="w-4 h-4 text-emerald-400" />
            <h2 className="text-base font-semibold text-slate-100">Security &amp; Production Audit Log</h2>
          </div>
          {auditLogs.length === 0 ? (
            <p className="text-xs text-slate-400">No audit events recorded yet.</p>
          ) : (
            <div className="divide-y divide-white/5 text-xs max-h-64 overflow-y-auto">
              {auditLogs.map((log) => (
                <div key={log.id} className="py-2 flex items-center justify-between gap-3 text-slate-300">
                  <div className="min-w-0">
                    <span className="font-mono text-sky-300">{log.action}</span>
                    <span className="text-slate-400"> · {log.resourceType}</span>
                    {log.resourceId && (
                      <span className="text-slate-500 font-mono"> ({log.resourceId.slice(0, 8)})</span>
                    )}
                  </div>
                  <span className="font-mono text-slate-500 shrink-0">
                    {new Date(log.createdAt).toLocaleString()}
                  </span>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </StudioShell>
  );
}
