export interface AuthEnvironmentStatus {
  sessionStorageAvailable: boolean;
  localStorageAvailable: boolean;
  isEmbeddedIframe: boolean;
  isStandalonePwa: boolean;
}

export interface ClassifiedFirebaseAuthError {
  code: string;
  title: string;
  message: string;
  isStoragePartitionIssue: boolean;
  suggestOpenStandalone: boolean;
  suggestClearState: boolean;
}

export interface StorageLike {
  length: number;
  key(index: number): string | null;
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export function testStorageWritable(storage: StorageLike | null | undefined): boolean {
  if (!storage) return false;
  const probeKey = '__avs_auth_storage_probe__';
  try {
    storage.setItem(probeKey, '1');
    const readBack = storage.getItem(probeKey);
    storage.removeItem(probeKey);
    return readBack === '1';
  } catch {
    return false;
  }
}

export function detectEmbeddedIframe(win?: { self?: unknown; top?: unknown } | null): boolean {
  const target = win ?? (typeof window !== 'undefined' ? window : null);
  if (!target) return false;
  try {
    return target.self !== target.top;
  } catch {
    return true;
  }
}

export function detectStandalonePwa(
  win?: { matchMedia?: (query: string) => { matches: boolean } } | null,
  nav?: { standalone?: boolean } | null,
): boolean {
  const targetWin = win ?? (typeof window !== 'undefined' ? window : null);
  const targetNav = nav ?? (typeof navigator !== 'undefined' ? (navigator as { standalone?: boolean }) : null);
  try {
    if (targetNav?.standalone === true) return true;
    if (typeof targetWin?.matchMedia === 'function') {
      return targetWin.matchMedia('(display-mode: standalone)').matches;
    }
  } catch {
    // Ignore restricted matchMedia checks
  }
  return false;
}

export function probeAuthEnvironment(): AuthEnvironmentStatus {
  if (typeof window === 'undefined') {
    return {
      sessionStorageAvailable: false,
      localStorageAvailable: false,
      isEmbeddedIframe: false,
      isStandalonePwa: false,
    };
  }

  let sessionStorageRef: StorageLike | null = null;
  let localStorageRef: StorageLike | null = null;
  try {
    sessionStorageRef = window.sessionStorage;
  } catch {
    sessionStorageRef = null;
  }
  try {
    localStorageRef = window.localStorage;
  } catch {
    localStorageRef = null;
  }

  return {
    sessionStorageAvailable: testStorageWritable(sessionStorageRef),
    localStorageAvailable: testStorageWritable(localStorageRef),
    isEmbeddedIframe: detectEmbeddedIframe(window),
    isStandalonePwa: detectStandalonePwa(window),
  };
}

export function hasPendingOAuthParams(search = '', hash = ''): boolean {
  const combined = `${search}&${hash}`.toLowerCase();
  return (
    combined.includes('code=') ||
    combined.includes('state=') ||
    combined.includes('authevent=') ||
    combined.includes('firebaseerror=') ||
    combined.includes('error=missing')
  );
}

export function clearFirebaseAuthSessionArtifacts(
  storage?: StorageLike | null,
  options: { includeAuthUser?: boolean } = {},
): number {
  const target =
    storage ??
    (typeof window !== 'undefined'
      ? (() => {
          try {
            return window.sessionStorage;
          } catch {
            return null;
          }
        })()
      : null);
  if (!target) return 0;

  const keysToRemove: string[] = [];
  try {
    for (let i = 0; i < target.length; i++) {
      const k = target.key(i);
      if (!k) continue;
      const isPendingOAuthKey =
        k.startsWith('firebase:pendingRedirect') ||
        k.includes('pendingRedirect') ||
        k.includes('authEvent') ||
        k.includes('firebaseui');
      const isAuthUserKey = options.includeAuthUser && k.startsWith('firebase:');
      if (isPendingOAuthKey || isAuthUserKey) {
        keysToRemove.push(k);
      }
    }
    for (const k of keysToRemove) {
      target.removeItem(k);
    }
    return keysToRemove.length;
  } catch {
    return 0;
  }
}

export function classifyFirebaseAuthError(
  err: unknown,
  env: AuthEnvironmentStatus,
): ClassifiedFirebaseAuthError {
  const code =
    typeof err === 'object' && err !== null && 'code' in err
      ? String((err as { code?: unknown }).code || '')
      : '';
  const rawMessage =
    err instanceof Error
      ? err.message
      : typeof err === 'string'
        ? err
        : typeof err === 'object' && err !== null && 'message' in err
          ? String((err as { message?: unknown }).message || '')
          : '';
  const normalized = `${code} ${rawMessage}`.toLowerCase();

  if (
    normalized.includes('missing initial state') ||
    normalized.includes('missing-initial-state') ||
    normalized.includes('sessionstorage') ||
    normalized.includes('storage-partitioned') ||
    code === 'auth/web-storage-unsupported' ||
    code === 'auth/operation-not-supported-in-this-environment'
  ) {
    const contextNote = env.isEmbeddedIframe
      ? 'This preview frame or browser is partitioning third-party sessionStorage between the embedded app and Google sign-in.'
      : !env.sessionStorageAvailable
        ? 'Browser sessionStorage is currently blocked or disabled (for example via private/incognito site-data restrictions or strict tracking shields).'
        : 'Browser storage partitioning or privacy shields cleared the temporary Google OAuth state before sign-in completed.';

    return {
      code: code || 'auth/missing-initial-state',
      title: 'Browser sessionStorage blocked or partitioned during Google Sign-In',
      message: `${contextNote} Open Sign-In in a new browser tab or allow cookies and site storage for this domain and firebaseapp.com, then retry.`,
      isStoragePartitionIssue: true,
      suggestOpenStandalone: true,
      suggestClearState: true,
    };
  }

  if (code === 'auth/popup-blocked') {
    return {
      code,
      title: 'Sign-in popup was blocked',
      message:
        'Your browser blocked the Google sign-in popup. Allow popups for this site or open Sign-In in a new tab.',
      isStoragePartitionIssue: false,
      suggestOpenStandalone: env.isEmbeddedIframe || env.isStandalonePwa,
      suggestClearState: false,
    };
  }

  if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
    return {
      code,
      title: 'Google sign-in did not complete',
      message: env.isEmbeddedIframe
        ? 'The sign-in popup closed before finishing. If third-party storage is partitioned inside the preview frame, open Sign-In in a standalone browser tab.'
        : 'Google sign-in popup was closed before finishing. Try again or clear stale session state if it repeats.',
      isStoragePartitionIssue: false,
      suggestOpenStandalone: env.isEmbeddedIframe,
      suggestClearState: true,
    };
  }

  if (code === 'auth/unauthorized-domain') {
    return {
      code,
      title: 'Domain not authorized for OAuth',
      message:
        'This domain is not allowlisted in Firebase Authentication Authorized Domains. Open from the primary app URL or add this host in Firebase Console.',
      isStoragePartitionIssue: false,
      suggestOpenStandalone: true,
      suggestClearState: false,
    };
  }

  if (code === 'auth/network-request-failed') {
    return {
      code,
      title: 'Network error during authentication',
      message: 'Unable to reach Firebase Authentication. Check your connection and try again.',
      isStoragePartitionIssue: false,
      suggestOpenStandalone: false,
      suggestClearState: false,
    };
  }

  if (code === 'auth/internal-error') {
    return {
      code,
      title: 'Authentication handoff interrupted',
      message:
        'Firebase encountered an internal handoff error (often caused by blocked third-party cookies or partitioned iframe storage). Clear session state or open Sign-In in a new browser tab.',
      isStoragePartitionIssue: true,
      suggestOpenStandalone: true,
      suggestClearState: true,
    };
  }

  return {
    code: code || 'auth/unknown',
    title: 'Google sign-in failed',
    message: rawMessage || 'Google sign-in failed. Please try again.',
    isStoragePartitionIssue: false,
    suggestOpenStandalone: env.isEmbeddedIframe,
    suggestClearState: false,
  };
}
