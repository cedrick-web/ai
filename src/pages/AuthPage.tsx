import { useEffect, useState } from 'react';
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router-dom';
import { AlertTriangle, ExternalLink, Film, RefreshCw, ShieldCheck } from 'lucide-react';
import {
  classifyFirebaseAuthError,
  clearFirebaseAuthSessionArtifacts,
} from '../lib/firebaseAuthHelpers';
import { useAuthStore } from '../stores/authStore';

export function AuthPage() {
  const [formError, setFormError] = useState<string | null>(null);
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const {
    user,
    initialized,
    loading,
    error,
    authIssue,
    environment,
    loginWithGoogle,
    refreshSession,
    clearError,
  } = useAuthStore();

  useEffect(() => {
    const handlerError = searchParams.get('error') || searchParams.get('firebaseError');
    if (handlerError) {
      setFormError(handlerError);
    }
  }, [searchParams]);

  if (initialized && user) {
    return <Navigate to="/dashboard" replace />;
  }

  const handleGoogleSignIn = async (resetSessionFirst = false) => {
    setFormError(null);
    clearError();
    if (resetSessionFirst) {
      clearFirebaseAuthSessionArtifacts(undefined, { includeAuthUser: true });
    }
    try {
      await loginWithGoogle({ resetSessionFirst });
      navigate('/dashboard');
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Google sign-in failed');
    }
  };

  const activeError = formError || error;
  const resolvedIssue =
    authIssue ?? (activeError ? classifyFirebaseAuthError(activeError, environment) : null);
  const displayErrorMessage = resolvedIssue?.message || activeError;
  const standaloneAuthHref =
    typeof window !== 'undefined' ? `${window.location.origin}/auth` : '/auth';

  return (
    <div className="min-h-screen bg-[#0A0D14] text-slate-100 flex flex-col justify-center items-center px-4 py-10">
      <Link to="/" className="flex items-center gap-2.5 text-lg font-semibold text-slate-100 mb-8">
        <span className="w-8 h-8 rounded-lg bg-gradient-to-br from-sky-400 to-indigo-500 flex items-center justify-center text-slate-950">
          <Film className="w-4 h-4" />
        </span>
        <span className="font-[var(--font-display)]">AI Video Studio</span>
      </Link>

      <div className="w-full max-w-md rounded-xl bg-[#101522] border border-white/10 p-6 space-y-5">
        <div className="space-y-2 text-center">
          <h1 className="text-xl font-semibold text-slate-100">Sign in to Cloud Workspace</h1>
          <p className="text-xs text-slate-400 leading-relaxed">
            Authenticate with your Google account to access owner-scoped projects, Cloud SQL timeline persistence, and cloud rendering workers.
          </p>
        </div>

        {!environment.sessionStorageAvailable && !activeError && (
          <div
            role="status"
            className="p-3 rounded-lg bg-amber-500/10 border border-amber-500/30 text-xs text-amber-200 space-y-2"
          >
            <div className="flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
              <div>
                <p className="font-semibold text-amber-100">Browser sessionStorage is restricted</p>
                <p className="mt-0.5 text-amber-200/90 leading-relaxed">
                  Google Sign-In requires accessible sessionStorage to keep OAuth state. Enable cookies/site data or open Sign-In in a standard browser tab.
                </p>
              </div>
            </div>
            <a
              href={standaloneAuthHref}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 font-medium text-amber-100 underline underline-offset-2 hover:text-white"
            >
              <span>Open Sign-In in New Tab</span>
              <ExternalLink className="w-3.5 h-3.5" />
            </a>
          </div>
        )}

        {displayErrorMessage && (
          <div
            role="alert"
            className="p-3.5 rounded-lg bg-rose-500/10 border border-rose-500/30 text-xs text-rose-200 space-y-2.5"
          >
            <div className="space-y-1">
              <p className="font-semibold text-rose-100">
                {resolvedIssue?.title || 'Google sign-in issue'}
              </p>
              <p className="leading-relaxed text-rose-200/90">{displayErrorMessage}</p>
            </div>

            <div className="flex flex-wrap items-center gap-2 pt-1">
              {(resolvedIssue?.suggestOpenStandalone || environment.isEmbeddedIframe) && (
                <a
                  href={standaloneAuthHref}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-white text-slate-950 font-semibold hover:bg-slate-100 transition-colors"
                >
                  <span>Open Sign-In in New Tab</span>
                  <ExternalLink className="w-3.5 h-3.5" />
                </a>
              )}
              {(resolvedIssue?.suggestClearState || resolvedIssue?.isStoragePartitionIssue) && (
                <button
                  type="button"
                  disabled={loading}
                  onClick={() => void handleGoogleSignIn(true)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-rose-500/20 border border-rose-400/30 text-rose-100 font-medium hover:bg-rose-500/30 disabled:opacity-50 transition-colors"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>Reset State &amp; Retry</span>
                </button>
              )}
            </div>
          </div>
        )}

        <button
          type="button"
          disabled={loading}
          onClick={() => void handleGoogleSignIn(false)}
          className="w-full py-3 px-4 rounded-lg bg-white hover:bg-slate-100 disabled:opacity-50 text-slate-950 font-semibold text-sm transition-colors flex items-center justify-center gap-2.5"
        >
          <svg aria-hidden="true" viewBox="0 0 24 24" className="w-4 h-4 shrink-0">
            <path
              fill="#4285F4"
              d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
            />
            <path
              fill="#34A853"
              d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z"
            />
            <path
              fill="#FBBC05"
              d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z"
            />
            <path
              fill="#EA4335"
              d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z"
            />
          </svg>
          <span>{loading ? 'Signing in with Google...' : 'Continue with Google'}</span>
        </button>

        {(environment.isEmbeddedIframe || environment.isStandalonePwa) && (
          <div className="flex items-center justify-between gap-3 rounded-lg bg-slate-900/70 border border-white/10 px-3 py-2.5 text-[11px] text-slate-300">
            <span>
              {environment.isEmbeddedIframe
                ? 'Inside preview frame: open standalone tab if browser partitions OAuth storage.'
                : 'Installed app window: open in browser tab if OAuth popup state resets.'}
            </span>
            <a
              href={standaloneAuthHref}
              target="_blank"
              rel="noopener noreferrer"
              onClick={() => {
                setTimeout(() => void refreshSession(), 1500);
              }}
              className="shrink-0 inline-flex items-center gap-1 text-sky-400 hover:text-sky-300 font-medium whitespace-nowrap"
            >
              <span>New Tab</span>
              <ExternalLink className="w-3 h-3" />
            </a>
          </div>
        )}

        <div className="pt-3 border-t border-white/10 flex items-center gap-2 text-[11px] text-slate-400">
          <ShieldCheck className="w-4 h-4 text-sky-400 shrink-0" />
          <span>Protected by Firebase Authentication and Cloud SQL owner-scoped access control.</span>
        </div>
      </div>
    </div>
  );
}
