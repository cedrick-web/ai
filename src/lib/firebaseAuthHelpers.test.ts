import test from 'node:test';
import assert from 'node:assert/strict';
import {
  classifyFirebaseAuthError,
  clearFirebaseAuthSessionArtifacts,
  detectEmbeddedIframe,
  detectStandalonePwa,
  hasPendingOAuthParams,
  testStorageWritable,
  type AuthEnvironmentStatus,
  type StorageLike,
} from './firebaseAuthHelpers';

function createMemoryStorage(initial: Record<string, string> = {}, throwOnWrite = false): StorageLike {
  const map = new Map<string, string>(Object.entries(initial));
  return {
    get length() {
      return map.size;
    },
    key(index: number) {
      return Array.from(map.keys())[index] ?? null;
    },
    getItem(key: string) {
      return map.get(key) ?? null;
    },
    setItem(key: string, value: string) {
      if (throwOnWrite) throw new Error('SecurityError: storage disabled');
      map.set(key, value);
    },
    removeItem(key: string) {
      map.delete(key);
    },
  };
}

const defaultEnv: AuthEnvironmentStatus = {
  sessionStorageAvailable: true,
  localStorageAvailable: true,
  isEmbeddedIframe: false,
  isStandalonePwa: false,
};

test('testStorageWritable verifies read/write and handles blocked storage', () => {
  assert.equal(testStorageWritable(createMemoryStorage()), true);
  assert.equal(testStorageWritable(createMemoryStorage({}, true)), false);
  assert.equal(testStorageWritable(null), false);
});

test('detectEmbeddedIframe handles same-origin, cross-origin SecurityError, and top-level', () => {
  const sameObj = {};
  assert.equal(detectEmbeddedIframe({ self: sameObj, top: sameObj }), false);
  assert.equal(detectEmbeddedIframe({ self: {}, top: {} }), true);
  const throwingWin = {
    get top(): unknown {
      throw new Error('Blocked a frame with origin from accessing a cross-origin frame');
    },
    self: {},
  };
  assert.equal(detectEmbeddedIframe(throwingWin), true);
});

test('detectStandalonePwa identifies display-mode standalone and navigator.standalone', () => {
  assert.equal(
    detectStandalonePwa({ matchMedia: () => ({ matches: true }) }, { standalone: false }),
    true,
  );
  assert.equal(
    detectStandalonePwa({ matchMedia: () => ({ matches: false }) }, { standalone: true }),
    true,
  );
  assert.equal(
    detectStandalonePwa({ matchMedia: () => ({ matches: false }) }, { standalone: false }),
    false,
  );
});

test('clearFirebaseAuthSessionArtifacts clears pending OAuth keys safely and supports full reset', () => {
  const storage = createMemoryStorage({
    'firebase:pendingRedirect:default': 'abc',
    'firebase:authUser:key': 'xyz',
    'studio.activeProjectId': 'proj-123',
    authEvent_123: 'pending',
  });
  const removedPending = clearFirebaseAuthSessionArtifacts(storage);
  assert.equal(removedPending, 2);
  assert.equal(storage.getItem('studio.activeProjectId'), 'proj-123');
  assert.equal(storage.getItem('firebase:pendingRedirect:default'), null);
  assert.equal(storage.getItem('firebase:authUser:key'), 'xyz');

  const removedAll = clearFirebaseAuthSessionArtifacts(storage, { includeAuthUser: true });
  assert.equal(removedAll, 1);
  assert.equal(storage.getItem('firebase:authUser:key'), null);
  assert.equal(storage.getItem('studio.activeProjectId'), 'proj-123');
});

test('hasPendingOAuthParams detects OAuth redirect callback indicators cleanly', () => {
  assert.equal(hasPendingOAuthParams('?state=abc&code=123', ''), true);
  assert.equal(hasPendingOAuthParams('', '#firebaseError=missing'), true);
  assert.equal(hasPendingOAuthParams('?projectId=p1', ''), false);
});

test('classifyFirebaseAuthError identifies missing initial state and sessionStorage partitioning', () => {
  const err = new Error(
    'Unable to process request due to missing initial state. This may happen if browser sessionStorage is inaccessible or accidentally cleared.',
  );
  const iframeResult = classifyFirebaseAuthError(err, {
    ...defaultEnv,
    isEmbeddedIframe: true,
  });
  assert.equal(iframeResult.isStoragePartitionIssue, true);
  assert.equal(iframeResult.suggestOpenStandalone, true);
  assert.equal(iframeResult.suggestClearState, true);
  assert.match(iframeResult.message, /partitioning/i);

  const blockedStorageResult = classifyFirebaseAuthError(
    { code: 'auth/web-storage-unsupported', message: 'Web storage unsupported' },
    { ...defaultEnv, sessionStorageAvailable: false },
  );
  assert.equal(blockedStorageResult.isStoragePartitionIssue, true);
  assert.match(blockedStorageResult.message, /sessionStorage/i);
});

test('classifyFirebaseAuthError preserves popup-blocked, popup-closed, and unauthorized-domain guidance', () => {
  const blocked = classifyFirebaseAuthError({ code: 'auth/popup-blocked' }, defaultEnv);
  assert.equal(blocked.code, 'auth/popup-blocked');
  assert.equal(blocked.isStoragePartitionIssue, false);

  const closedInIframe = classifyFirebaseAuthError(
    { code: 'auth/popup-closed-by-user' },
    { ...defaultEnv, isEmbeddedIframe: true },
  );
  assert.equal(closedInIframe.suggestOpenStandalone, true);
  assert.match(closedInIframe.message, /standalone browser tab/i);

  const unauth = classifyFirebaseAuthError({ code: 'auth/unauthorized-domain' }, defaultEnv);
  assert.equal(unauth.suggestOpenStandalone, true);
});
