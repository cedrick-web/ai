import { create } from 'zustand';
import { api } from '../lib/api';
import {
  auth,
  checkPendingRedirectResult,
  logOut,
  onAuthStateChanged,
  resetFirebaseAuthSessionState,
  signInWithGoogle,
} from '../lib/firebase';
import {
  classifyFirebaseAuthError,
  probeAuthEnvironment,
  type AuthEnvironmentStatus,
  type ClassifiedFirebaseAuthError,
} from '../lib/firebaseAuthHelpers';
import type { CapabilitiesStatus, RenderWorkerMode, UserProfile } from '../types/studio';

interface AuthState {
  user: UserProfile | null;
  initialized: boolean;
  loading: boolean;
  error: string | null;
  authIssue: ClassifiedFirebaseAuthError | null;
  environment: AuthEnvironmentStatus;
  capabilities: CapabilitiesStatus | null;
  initialize: () => Promise<void>;
  refreshSession: () => Promise<void>;
  refreshCapabilities: () => Promise<CapabilitiesStatus | null>;
  updateWorkerConfig: (payload: {
    mode: RenderWorkerMode;
    workerUrl?: string | null;
    workerName: string;
  }) => Promise<CapabilitiesStatus>;
  loginWithGoogle: (options?: { resetSessionFirst?: boolean }) => Promise<void>;
  logout: () => Promise<void>;
  updateDisplayName: (displayName: string) => Promise<void>;
  clearError: () => void;
}

let unsubscribeAuthListener: (() => void) | null = null;
let focusSyncRegistered = false;

export const useAuthStore = create<AuthState>((set, get) => ({
  user: null,
  initialized: false,
  loading: false,
  error: null,
  authIssue: null,
  environment: probeAuthEnvironment(),
  capabilities: null,

  initialize: async () => {
    const env = probeAuthEnvironment();
    set({ environment: env });

    void api
      .getHealth()
      .then((res) => set({ capabilities: res.capabilities }))
      .catch(() => {});

    void checkPendingRedirectResult().catch((err) => {
      const classified = classifyFirebaseAuthError(err, get().environment);
      set({ error: classified.message, authIssue: classified });
    });

    if (typeof window !== 'undefined' && !focusSyncRegistered) {
      focusSyncRegistered = true;
      window.addEventListener('focus', () => {
        void get().refreshSession();
      });
    }

    if (unsubscribeAuthListener) {
      return;
    }

    await new Promise<void>((resolve) => {
      let resolved = false;
      unsubscribeAuthListener = onAuthStateChanged(auth, async (firebaseUser) => {
        if (!firebaseUser) {
          set({ user: null, initialized: true, loading: false });
          if (!resolved) {
            resolved = true;
            resolve();
          }
          return;
        }

        try {
          const meRes = await api.me();
          set({ user: meRes.user, initialized: true, loading: false, error: null, authIssue: null });
        } catch (err) {
          set({
            user: null,
            initialized: true,
            loading: false,
            error: err instanceof Error ? err.message : 'Unable to verify cloud session',
          });
        } finally {
          if (!resolved) {
            resolved = true;
            resolve();
          }
        }
      });
    });
  },

  refreshSession: async () => {
    try {
      await auth.authStateReady();
      if (!auth.currentUser || get().user) return;
      const meRes = await api.me();
      set({ user: meRes.user, initialized: true, loading: false, error: null, authIssue: null });
    } catch {
      // Non-fatal focus session check
    }
  },

  refreshCapabilities: async () => {
    const res = await api.getCapabilities();
    set({ capabilities: res.capabilities });
    return res.capabilities;
  },

  updateWorkerConfig: async (payload) => {
    const res = await api.updateWorkerConfig(payload);
    set({ capabilities: res.capabilities });
    return res.capabilities;
  },

  loginWithGoogle: async (options) => {
    const env = probeAuthEnvironment();
    set({ loading: true, error: null, authIssue: null, environment: env });
    if (options?.resetSessionFirst) {
      resetFirebaseAuthSessionState();
    }
    try {
      await signInWithGoogle();
      const meRes = await api.me();
      set({
        user: meRes.user,
        loading: false,
        initialized: true,
        error: null,
        authIssue: null,
      });
    } catch (err) {
      const classified = classifyFirebaseAuthError(err, env);
      set({ loading: false, error: classified.message, authIssue: classified });
      throw new Error(classified.message);
    }
  },

  logout: async () => {
    try {
      await logOut();
    } finally {
      set({ user: null, error: null, authIssue: null });
    }
  },

  updateDisplayName: async (displayName) => {
    const res = await api.updateProfile({ displayName });
    set({ user: res.user });
  },

  clearError: () => set({ error: null, authIssue: null }),
}));
