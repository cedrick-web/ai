import { useEffect, useState, type ReactNode } from 'react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import {
  Box,
  ChevronRight,
  Clapperboard,
  Film,
  FolderKanban,
  GitBranch,
  HardDrive,
  ListVideo,
  LogOut,
  Menu,
  Palette,
  Settings,
  Sparkles,
  UsersRound,
  X,
} from 'lucide-react';
import {
  buildEditorUrl,
  buildStudioRouteUrl,
  isProjectScopedRoute,
} from '../lib/studioNavigation';
import { useAuthStore } from '../stores/authStore';
import { useStudioContextStore } from '../stores/studioContextStore';
import { PWAInstallButton } from './PWAInstallButton';

interface StudioShellProps {
  title: string;
  subtitle?: string;
  action?: ReactNode;
  children: ReactNode;
}

const NAV_ITEMS = [
  { to: '/dashboard', label: 'Projects', hint: 'Sequences', icon: FolderKanban },
  { to: '/ai-studio', label: 'AI Director', hint: 'Realism & Ads', icon: Sparkles },
  { to: '/actor-motion-transfer', label: 'Actor & Motion Transfer', hint: 'Wan2.2 · Local AI', icon: UsersRound },
  { to: '/workflows', label: 'Workflows & Bible', hint: 'Pipelines & Rules', icon: GitBranch },
  { to: '/assets', label: 'Media Library', hint: 'Clips & Stills', icon: HardDrive },
  { to: '/renders', label: 'Render Queue', hint: 'Cloud Exports', icon: ListVideo },
  { to: '/3d-studio', label: '3D & CGI Studio', hint: 'Gizmos & Shaders', icon: Box },
  { to: '/color-studio', label: 'Color Suite', hint: 'Wheels & Curves', icon: Palette },
  { to: '/settings', label: 'Settings', hint: 'Worker & Auth', icon: Settings },
];

export function StudioShell({ title, subtitle, action, children }: StudioShellProps) {
  const location = useLocation();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const { user, logout, capabilities } = useAuthStore();
  const {
    projects,
    activeProjectId,
    activeClipId,
    loadedForUserId,
    setActiveProjectId,
    refreshProjects,
    clearContext,
  } = useStudioContextStore();
  const [mobileOpen, setMobileOpen] = useState(false);

  const urlProjectId = searchParams.get('projectId') || '';

  useEffect(() => {
    if (!user) return;
    if (loadedForUserId !== user.id) {
      void refreshProjects(user.id, urlProjectId || undefined);
    } else if (urlProjectId && urlProjectId !== activeProjectId && projects.some((p) => p.id === urlProjectId)) {
      setActiveProjectId(urlProjectId);
    }
  }, [user, loadedForUserId, urlProjectId, activeProjectId, projects, refreshProjects, setActiveProjectId]);

  const handleLogout = async () => {
    clearContext();
    await logout();
    navigate('/auth');
  };

  const handleSidebarProjectChange = (nextProjectId: string) => {
    setActiveProjectId(nextProjectId);
    if (isProjectScopedRoute(location.pathname)) {
      const nextParams = new URLSearchParams(searchParams);
      if (nextProjectId) {
        nextParams.set('projectId', nextProjectId);
      } else {
        nextParams.delete('projectId');
      }
      nextParams.delete('clipId');
      setSearchParams(nextParams, { replace: true });
    }
  };

  const resolveNavHref = (route: string) => {
    if (!activeProjectId || !isProjectScopedRoute(route)) {
      return route;
    }
    if (route === '/color-studio' && activeClipId) {
      return buildStudioRouteUrl(route, { projectId: activeProjectId, clipId: activeClipId });
    }
    return buildStudioRouteUrl(route, { projectId: activeProjectId });
  };

  const editorHref = activeProjectId
    ? buildEditorUrl(activeProjectId, {
        clipId: activeClipId || undefined,
      })
    : '/dashboard';

  return (
    <div className="min-h-screen bg-[#0A0D14] text-slate-100 flex flex-col md:flex-row">
      {/* Desktop Sidebar */}
      <aside className="hidden md:flex md:w-64 md:flex-col md:fixed md:inset-y-0 bg-[#0D121D] border-r border-white/10">
        <div className="h-16 px-5 flex items-center gap-3 border-b border-white/10 shrink-0">
          <Link
            to="/dashboard"
            className="flex items-center gap-2.5 text-slate-100 font-semibold tracking-tight whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400 rounded-lg"
          >
            <span className="w-8 h-8 rounded-lg bg-gradient-to-br from-sky-400 to-indigo-500 flex items-center justify-center text-slate-950 shadow-sm">
              <Film className="w-4 h-4" />
            </span>
            <span className="font-[var(--font-display)] text-base tracking-tight">AI Video Studio</span>
          </Link>
        </div>

        {/* Active Sequence Context Strip + Quick Open Editor */}
        {user && (
          <div className="px-3 pt-3 pb-2 border-b border-white/10 bg-[#0B0F18]/80 space-y-2 shrink-0">
            <div className="flex items-center justify-between text-[10px] uppercase tracking-wider text-slate-500 font-semibold px-0.5">
              <span>Active Sequence</span>
              {activeProjectId && (
                <span className="text-sky-400 font-mono lowercase">synced</span>
              )}
            </div>
            {projects.length > 0 ? (
              <>
                <select
                  aria-label="Active workspace sequence"
                  value={activeProjectId}
                  onChange={(e) => handleSidebarProjectChange(e.target.value)}
                  className="w-full px-2.5 py-1.5 rounded-lg bg-[#0A0D14] border border-white/15 text-xs text-slate-100 truncate focus:outline-none focus:border-sky-400"
                >
                  {projects.map((proj) => (
                    <option key={proj.id} value={proj.id}>
                      {proj.name}
                    </option>
                  ))}
                </select>
                <Link
                  to={editorHref}
                  data-testid="sidebar-open-editor"
                  className="w-full py-1.5 px-2.5 rounded-lg bg-sky-500 hover:bg-sky-400 text-slate-950 text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap"
                >
                  <Clapperboard className="w-3.5 h-3.5" />
                  <span>Open Editor</span>
                </Link>
              </>
            ) : (
              <Link
                to="/dashboard"
                className="w-full py-1.5 px-2.5 rounded-lg bg-sky-500/15 hover:bg-sky-500/25 border border-sky-400/35 text-sky-200 text-xs font-medium flex items-center justify-center gap-1.5"
              >
                <FolderKanban className="w-3.5 h-3.5" />
                <span>Create First Sequence</span>
              </Link>
            )}
          </div>
        )}

        <nav aria-label="Studio navigation" className="flex-1 overflow-y-auto px-3 py-3 space-y-1.5">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = location.pathname === item.to;
            return (
              <Link
                key={item.to}
                to={resolveNavHref(item.to)}
                className={`group flex items-center justify-between gap-2.5 px-2.5 py-2.5 rounded-xl text-sm font-medium transition-all duration-150 whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400/80 ${
                  active
                    ? 'bg-[#151E30] text-slate-50 border border-sky-400/35 shadow-[inset_0_1px_0_rgba(255,255,255,0.06)]'
                    : 'text-slate-400 hover:text-slate-100 hover:bg-white/[0.04] border border-transparent hover:border-white/10'
                }`}
              >
                <span className="flex items-center gap-3 min-w-0">
                  <span
                    className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 border transition-colors ${
                      active
                        ? 'bg-sky-500/20 border-sky-400/40 text-sky-300'
                        : 'bg-white/[0.03] border-white/10 text-slate-400 group-hover:text-slate-200 group-hover:border-white/15'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5" />
                  </span>
                  <span className="flex flex-col leading-tight min-w-0">
                    <span className="truncate">{item.label}</span>
                    <span
                      className={`text-[10px] font-normal truncate ${
                        active ? 'text-sky-300/80' : 'text-slate-500 group-hover:text-slate-400'
                      }`}
                    >
                      {item.hint}
                    </span>
                  </span>
                </span>
                <ChevronRight
                  className={`w-3.5 h-3.5 shrink-0 transition-transform ${
                    active
                      ? 'text-sky-300 translate-x-0 opacity-100'
                      : 'text-slate-600 -translate-x-1 opacity-0 group-hover:opacity-60 group-hover:translate-x-0'
                  }`}
                />
              </Link>
            );
          })}
        </nav>

        <div className="p-4 border-t border-white/10 space-y-3 bg-[#0B0F18] shrink-0">
          <div className="text-[11px] text-slate-400 font-mono flex items-center justify-between border border-white/10 rounded-lg px-2.5 py-2 bg-[#0F1522]">
            <span>Cloud Worker</span>
            <span className={capabilities?.videoProcessingEnabled ? 'text-emerald-400 font-medium' : 'text-amber-300'}>
              {capabilities?.videoProcessingEnabled ? 'FFmpeg Ready' : 'Standby'}
            </span>
          </div>
          <div>
            <p className="text-sm font-medium text-slate-200 truncate">{user?.displayName || 'Creator'}</p>
            <p className="text-xs text-slate-400 truncate">{user?.email}</p>
          </div>
          <PWAInstallButton compact />
          <button
            type="button"
            onClick={handleLogout}
            className="w-full flex items-center justify-center gap-2 px-3 py-2 rounded-lg text-xs font-medium text-slate-300 bg-white/5 hover:bg-white/10 border border-white/10 transition-colors"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>Sign out</span>
          </button>
        </div>
      </aside>

      {/* Mobile Top Header */}
      <header className="md:hidden sticky top-0 z-30 h-14 px-4 bg-[#0D121D] border-b border-white/10 flex items-center justify-between">
        <Link to="/dashboard" className="flex items-center gap-2 text-sm font-semibold text-slate-100 whitespace-nowrap">
          <Film className="w-4 h-4 text-sky-400" />
          <span>AI Video Studio</span>
        </Link>
        <div className="flex items-center gap-2">
          {user && activeProjectId && (
            <Link
              to={editorHref}
              className="px-2.5 py-1.5 rounded-lg bg-sky-500 text-slate-950 text-xs font-semibold flex items-center gap-1 whitespace-nowrap"
            >
              <Clapperboard className="w-3.5 h-3.5" />
              <span>Editor</span>
            </Link>
          )}
          <button
            type="button"
            aria-label={mobileOpen ? 'Close navigation menu' : 'Open navigation menu'}
            onClick={() => setMobileOpen((v) => !v)}
            className="p-2 rounded-lg text-slate-300 hover:bg-white/10"
          >
            {mobileOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
          </button>
        </div>
      </header>

      {mobileOpen && (
        <div className="md:hidden bg-[#0D121D] border-b border-white/10 px-4 py-3 space-y-2">
          {user && projects.length > 0 && (
            <div className="flex items-center gap-2 pb-2 border-b border-white/10">
              <select
                aria-label="Mobile active workspace sequence"
                value={activeProjectId}
                onChange={(e) => {
                  handleSidebarProjectChange(e.target.value);
                  setMobileOpen(false);
                }}
                className="flex-1 min-w-0 px-2.5 py-1.5 rounded-lg bg-[#0A0D14] border border-white/15 text-xs text-slate-100"
              >
                {projects.map((proj) => (
                  <option key={proj.id} value={proj.id}>
                    {proj.name}
                  </option>
                ))}
              </select>
              <Link
                to={editorHref}
                onClick={() => setMobileOpen(false)}
                className="px-3 py-1.5 rounded-lg bg-sky-500 text-slate-950 text-xs font-semibold whitespace-nowrap"
              >
                Open Editor
              </Link>
            </div>
          )}
          <div className="space-y-1">
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const active = location.pathname === item.to;
              return (
                <Link
                  key={item.to}
                  to={resolveNavHref(item.to)}
                  onClick={() => setMobileOpen(false)}
                  className={`flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium border ${
                    active
                      ? 'bg-[#151E30] text-sky-300 border-sky-400/30'
                      : 'text-slate-300 hover:bg-white/5 border-transparent'
                  }`}
                >
                  <Icon className="w-4 h-4" />
                  <span>{item.label}</span>
                </Link>
              );
            })}
          </div>
          <button
            type="button"
            onClick={handleLogout}
            className="w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium text-rose-300 hover:bg-white/5"
          >
            <LogOut className="w-4 h-4" />
            <span>Sign out</span>
          </button>
        </div>
      )}

      {/* Main Content */}
      <div className="flex-1 md:pl-64 flex flex-col min-w-0">
        <div className="min-h-16 px-4 sm:px-6 py-2 border-b border-white/10 bg-[#0C101A] flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <h1 className="text-lg font-semibold text-slate-100 truncate">{title}</h1>
            {subtitle && <p className="text-xs text-slate-400 truncate">{subtitle}</p>}
          </div>
          {action && <div className="shrink-0">{action}</div>}
        </div>
        <main className="flex-1 p-6 max-w-7xl w-full mx-auto">{children}</main>
      </div>
    </div>
  );
}
