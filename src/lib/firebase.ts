import { getApp, getApps, initializeApp, type FirebaseApp } from 'firebase/app';
import {
  browserLocalPersistence,
  browserPopupRedirectResolver,
  browserSessionPersistence,
  getAuth,
  getRedirectResult,
  GoogleAuthProvider,
  indexedDBLocalPersistence,
  initializeAuth,
  inMemoryPersistence,
  onAuthStateChanged,
  signInWithPopup,
  signOut,
  type Auth,
  type User,
  type UserCredential,
} from 'firebase/auth';
import firebaseConfig from '../../firebase-applet-config.json';
import {
  clearFirebaseAuthSessionArtifacts,
  hasPendingOAuthParams,
} from './firebaseAuthHelpers';

const app = getApps().length ? getApp() : initializeApp(firebaseConfig);

function createResilientAuth(firebaseApp: FirebaseApp): Auth {
  try {
    return initializeAuth(firebaseApp, {
      persistence: [
        indexedDBLocalPersistence,
        browserLocalPersistence,
        browserSessionPersistence,
        inMemoryPersistence,
      ],
      popupRedirectResolver: browserPopupRedirectResolver,
    });
  } catch {
    return getAuth(firebaseApp);
  }
}

export const auth = createResilientAuth(app);
export const googleAuthProvider = new GoogleAuthProvider();
googleAuthProvider.setCustomParameters({ prompt: 'select_account' });

export const signInWithGoogle = () =>
  signInWithPopup(auth, googleAuthProvider, browserPopupRedirectResolver);

export async function checkPendingRedirectResult(): Promise<UserCredential | null> {
  if (typeof window === 'undefined') return null;
  if (!hasPendingOAuthParams(window.location.search, window.location.hash)) {
    return null;
  }
  return getRedirectResult(auth, browserPopupRedirectResolver);
}

export function resetFirebaseAuthSessionState(): number {
  return clearFirebaseAuthSessionArtifacts();
}

export const logOut = () => signOut(auth);
export { onAuthStateChanged, type User };

export async function getFreshIdToken(forceRefresh = false): Promise<string | null> {
  await auth.authStateReady();
  const user = auth.currentUser;
  if (!user) return null;
  return user.getIdToken(forceRefresh);
}
