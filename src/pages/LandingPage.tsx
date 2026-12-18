import { lazy, Suspense, useState } from 'react';
import { Link, Navigate } from 'react-router-dom';
import { ArrowRight, Box, Cpu, Film, Layers, Palette, Sparkles } from 'lucide-react';
import { PWAInstallButton } from '../components/PWAInstallButton';
import { useAuthStore } from '../stores/authStore';

const LazyThreeStudioStage = lazy(() =>
  import('../components/ThreeStudioStage').then((m) => ({ default: m.ThreeStudioStage })),
);

export function LandingPage() {
  const { user, initialized } = useAuthStore();
  const [heroView, setHeroView] = useState<'overview' | '3d'>('overview');

  if (initialized && user) {
    return <Navigate to="/dashboard" replace />;
  }

  return (
    <div className="min-h-screen bg-[#0A0D14] text-slate-100 flex flex-col">
      {/* Strict 3-zone Top Bar Contract */}
      <header className="max-w-7xl w-full mx-auto px-6 h-16 flex items-center justify-between gap-8 border-b border-white/10">
        <Link to="/" className="flex items-center gap-2.5 text-lg font-semibold tracking-tight text-slate-100 whitespace-nowrap shrink-0">
          <span className="w-7 h-7 rounded-md bg-gradient-to-br from-sky-400 to-indigo-500 flex items-center justify-center text-slate-950">
            <Film className="w-4 h-4" />
          </span>
          <span className="font-[var(--font-display)]">AI Video Studio</span>
        </Link>

        <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-slate-400">
          <a href="#workflow" className="hover:text-slate-100 transition-colors whitespace-nowrap shrink-0">Workflow</a>
          <a href="#engines" className="hover:text-slate-100 transition-colors whitespace-nowrap shrink-0">Engines</a>
          <a href="#architecture" className="hover:text-slate-100 transition-colors whitespace-nowrap shrink-0">Architecture</a>
        </nav>

        <div className="flex items-center gap-2.5 shrink-0">
          <PWAInstallButton />
          <Link
            to="/auth"
            className="px-4 py-2 rounded-lg bg-sky-500 hover:bg-sky-400 text-slate-950 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 inline-flex items-center gap-1.5"
          >
            <span>Open Studio</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </Link>
        </div>
      </header>

      <main className="flex-1">
        {/* Hero */}
        <section className="max-w-7xl mx-auto px-6 py-14 lg:py-18 grid lg:grid-cols-12 gap-10 items-center">
          <div className="lg:col-span-5 space-y-6">
            <p className="text-xs font-medium text-sky-400 tracking-wide">
              100% Free Full Suite · 3D WebGL PBR · Progressive App · Cloud FFmpeg
            </p>
            <h1 className="text-4xl lg:text-5xl font-bold tracking-tight text-slate-50 leading-[1.1] [text-wrap:balance]">
              Progressive 3D &amp; multitrack video production in the browser
            </h1>
            <p className="text-base text-slate-400 leading-relaxed max-w-xl">
              Every pro feature unlocked free: GPU-accelerated Three.js 3D CGI stages, keyframe motion presets, Color LUTs, AI Director &amp; SRT captions, Cloud SQL version snapshots, and MP4/WebM exports.
            </p>
            <div className="flex flex-wrap items-center gap-3 pt-1">
              <Link
                to="/auth"
                className="px-5 py-2.5 rounded-lg bg-sky-500 hover:bg-sky-400 text-slate-950 text-sm font-semibold transition-colors inline-flex items-center gap-2"
              >
                <span>Sign In with Google</span>
                <ArrowRight className="w-4 h-4" />
              </Link>
              <Link
                to="/3d-studio"
                className="px-5 py-2.5 rounded-lg bg-indigo-500/15 hover:bg-indigo-500/25 border border-indigo-400/35 text-indigo-200 text-sm font-medium transition-colors inline-flex items-center gap-2"
              >
                <Box className="w-4 h-4 text-indigo-300" />
                <span>Open 3D &amp; CGI Workbench</span>
              </Link>
              <Link
                to="/color-studio"
                className="px-4 py-2.5 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 border border-amber-400/35 text-amber-200 text-sm font-medium transition-colors inline-flex items-center gap-2"
              >
                <Palette className="w-4 h-4 text-amber-300" />
                <span>Color Suite</span>
              </Link>
              <button
                type="button"
                onClick={() => setHeroView((v) => (v === 'overview' ? '3d' : 'overview'))}
                className="px-4 py-2.5 rounded-lg bg-white/5 hover:bg-white/10 border border-white/15 text-slate-200 text-sm font-medium transition-colors inline-flex items-center gap-2"
              >
                <span>{heroView === '3d' ? 'Workspace Overview' : 'Preview 3D Stage'}</span>
              </button>
            </div>
          </div>

          <div className="lg:col-span-7 space-y-2.5">
            <div className="flex items-center justify-between gap-3">
              <div className="inline-flex rounded-lg bg-[#101522] border border-white/10 p-0.5">
                <button
                  type="button"
                  onClick={() => setHeroView('overview')}
                  className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors ${
                    heroView === 'overview' ? 'bg-sky-500/20 text-sky-300' : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  Studio Workspace
                </button>
                <button
                  type="button"
                  onClick={() => setHeroView('3d')}
                  className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors flex items-center gap-1.5 ${
                    heroView === '3d' ? 'bg-indigo-500/25 text-indigo-200' : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  <Box className="w-3.5 h-3.5" />
                  <span>Interactive 3D Stage</span>
                </button>
              </div>
              <span className="text-[11px] font-mono text-slate-400 hidden sm:inline">
                {heroView === '3d' ? 'Real-Time WebGL PBR · Zero Paywalls' : 'Instant Load · Installable PWA'}
              </span>
            </div>

            {heroView === 'overview' ? (
              <div className="rounded-xl border border-white/15 bg-[#111622] p-2 shadow-2xl">
                <img
                  src="/assets/aistudio/studio-hero.webp"
                  alt="AI Video Studio multitrack editor workspace concept"
                  width={1280}
                  height={854}
                  referrerPolicy="no-referrer"
                  className="w-full h-auto rounded-lg object-cover"
                />
              </div>
            ) : (
              <Suspense
                fallback={
                  <div className="h-[360px] rounded-xl border border-white/15 bg-[#0B101B] flex items-center justify-center text-xs font-mono text-slate-400">
                    Starting WebGL 3D Stage...
                  </div>
                }
              >
                <LazyThreeStudioStage compact />
              </Suspense>
            )}
          </div>
        </section>

        {/* Capabilities */}
        <section id="workflow" className="max-w-7xl mx-auto px-6 py-14 border-t border-white/10">
          <h2 className="text-2xl font-semibold text-slate-100 mb-8">01. Production Capabilities (All Free)</h2>
          <div className="grid md:grid-cols-3 gap-6">
            <div className="p-6 rounded-xl bg-[#101522] border border-white/10 space-y-2.5">
              <Layers className="w-5 h-5 text-sky-400" />
              <h3 className="text-base font-semibold text-slate-100">Multitrack NLE, 3D &amp; Color Suite</h3>
              <p className="text-sm text-slate-400 leading-relaxed">
                Three.js WebGL PBR rigs, Lift/Gamma/Gain color wheels &amp; curves, shot transitions, keyframe motion presets, Fairlight voiceover auto-ducking, and Cloud SQL snapshots.
              </p>
            </div>
            <div className="p-6 rounded-xl bg-[#101522] border border-white/10 space-y-2.5">
              <Cpu className="w-5 h-5 text-indigo-400" />
              <h3 className="text-base font-semibold text-slate-100">FFmpeg Post-FX &amp; Timecoded Review</h3>
              <p className="text-sm text-slate-400 leading-relaxed">
                Hardware-accelerated FFmpeg stabilization, 2x Lanczos sharpen, optical slow-motion, HEVC/MP4/WebM mastering with <code className="text-slate-300">shell=False</code>, and shareable frame-stamped review rooms.
              </p>
            </div>
            <div className="p-6 rounded-xl bg-[#101522] border border-white/10 space-y-2.5">
              <Sparkles className="w-5 h-5 text-sky-400" />
              <h3 className="text-base font-semibold text-slate-100">Node Workflows &amp; Continuity Bible</h3>
              <p className="text-sm text-slate-400 leading-relaxed">
                Reusable DAG pipelines combining AI Director planning, character &amp; brand continuity lockers, free voiceover &amp; score synthesis, and automated timeline assembly.
              </p>
            </div>
          </div>
        </section>

        {/* Architecture */}
        <section id="engines" className="max-w-7xl mx-auto px-6 py-14 border-t border-white/10">
          <h2 id="architecture" className="text-2xl font-semibold text-slate-100 mb-6">02. Cloud &amp; Worker Architecture</h2>
          <div className="overflow-x-auto rounded-xl border border-white/10 bg-[#101522]">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-white/10 text-xs text-slate-400">
                <tr>
                  <th className="px-5 py-3.5 font-medium">Layer</th>
                  <th className="px-5 py-3.5 font-medium">Technology</th>
                  <th className="px-5 py-3.5 font-medium">Responsibility</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/5 text-slate-300">
                <tr>
                  <td className="px-5 py-3.5 font-medium text-slate-100">3D &amp; PWA Client</td>
                  <td className="px-5 py-3.5 font-mono text-xs text-sky-300">Three.js WebGL · React · Vite PWA</td>
                  <td className="px-5 py-3.5 text-slate-400">Procedural 3D stage, timeline UI, offline cache, installable studio</td>
                </tr>
                <tr>
                  <td className="px-5 py-3.5 font-medium text-slate-100">Database &amp; Auth</td>
                  <td className="px-5 py-3.5 font-mono text-xs text-sky-300">Cloud SQL PostgreSQL · Firebase Auth</td>
                  <td className="px-5 py-3.5 text-slate-400">Owner-scoped projects, version snapshots, media metadata, Google Sign-In</td>
                </tr>
                <tr>
                  <td className="px-5 py-3.5 font-medium text-slate-100">Media &amp; CGI Worker</td>
                  <td className="px-5 py-3.5 font-mono text-xs text-sky-300">FFmpeg · ffprobe · Python · Blender</td>
                  <td className="px-5 py-3.5 text-slate-400">Probing, frame extraction, 480p proxies, MP4/WebM exports, 3D scripts</td>
                </tr>
                <tr>
                  <td className="px-5 py-3.5 font-medium text-slate-100">CI/CD &amp; Hosting</td>
                  <td className="px-5 py-3.5 font-mono text-xs text-sky-300">Cloud Run · Docker · GitHub Actions</td>
                  <td className="px-5 py-3.5 text-slate-400">Automated typecheck, unit tests, worker tests, and cloud deployment</td>
                </tr>
              </tbody>
            </table>
          </div>
        </section>
      </main>

      <footer className="max-w-7xl w-full mx-auto px-6 py-8 border-t border-white/10 text-xs text-slate-500 flex flex-wrap items-center justify-between gap-4">
        <span>AI Video Studio — All Pro, 3D &amp; AI features free</span>
        <span>Progressive Web App · Cloud SQL · Deterministic FFmpeg rendering</span>
      </footer>
    </div>
  );
}
