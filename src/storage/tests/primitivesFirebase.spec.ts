/**
 * Firebase primitives tests — mirrors primitives.spec.ts for LocalStorageEngine.
 *
 * Uses in-memory Firestore mocks (no emulator required).
 *
 *   yarn vitest run src/storage/tests/primitivesFirebase.spec.ts
 */

import {
  beforeAll, beforeEach, afterAll, afterEach, describe, expect, test, vi,
} from 'vitest';
import { getDoc, setDoc } from 'firebase/firestore';
import { initializeAppCheck, ReCaptchaV3Provider, ReCaptchaEnterpriseProvider } from '@firebase/app-check';

import { updateMetadata } from 'firebase/storage';
import { type ParticipantMetadata, type StudyConfig } from '../../parser/types';
import testConfigSimple from './testConfigSimple.json';
import { generateSequenceArray } from '../../utils/handleRandomSequences';
import { FirebaseStorageEngine } from '../engines/FirebaseStorageEngine';
import { cleanupModes } from '../engines/types';
import { hash } from '../engines/utils/storageEngineHelpers';

type DocData = Record<string, string | number | boolean | null | object>;

const firestoreData: Record<string, DocData> = {};
const SERVER_TS_SENTINEL = { __sentinel: 'serverTimestamp' };
const DELETE_FIELD_SENTINEL = { __sentinel: 'deleteField' };
const storageObjects: Record<string, string> = {};
const localStore: Record<string, string | number | object | null> = {};
const authState: { currentUser: { email: string | null; uid: string } | null } = {
  currentUser: null,
};

// ── mocks ─────────────────────────────────────────────────────────────────────
vi.mock('firebase/app', () => ({
  initializeApp: vi.fn(() => ({})),
}));

vi.mock('@firebase/app-check', () => ({
  initializeAppCheck: vi.fn(),
  ReCaptchaV3Provider: vi.fn(),
  ReCaptchaEnterpriseProvider: vi.fn(),
}));

vi.mock('@firebase/auth', () => ({
  getAuth: vi.fn(() => ({
    get currentUser() { return authState.currentUser; },
    authStateReady: vi.fn(() => Promise.resolve()),
  })),
  onAuthStateChanged: vi.fn(() => vi.fn()),
  signInAnonymously: vi.fn(() => {
    authState.currentUser = { email: null, uid: 'anon-uid' };
    return Promise.resolve();
  }),
  signInWithPopup: vi.fn(() => Promise.resolve()),
  signOut: vi.fn(() => Promise.resolve()),
  GoogleAuthProvider: vi.fn(),
  browserPopupRedirectResolver: {},
}));

vi.mock('firebase/storage', () => {
  function makeRef(path: string) { return { path, fullPath: path }; }

  return {
    getStorage: vi.fn(() => ({})),
    ref: vi.fn((_storage: object, path: string) => makeRef(path)),
    uploadBytes: vi.fn(async (refObj: { path: string }, blob: Blob | Uint8Array | object, metadata?: { contentEncoding?: string }) => {
      let text: string;
      if (blob instanceof Uint8Array) {
        // Store what a browser would read back: it decompresses gzip objects itself.
        text = metadata?.contentEncoding === 'gzip'
          ? await new Response(new Response(blob.slice()).body!.pipeThrough(new DecompressionStream('gzip'))).text()
          : new TextDecoder().decode(blob);
      } else {
        text = blob instanceof Blob ? await blob.text() : JSON.stringify(blob);
      }
      storageObjects[refObj.path] = text;
      return { ref: refObj };
    }),
    getBlob: vi.fn(async (refObj: { path: string }) => {
      const data = storageObjects[refObj.path];
      if (data !== undefined) {
        return new Blob([data], { type: 'application/json' });
      }
      return Promise.reject(
        Object.assign(new Error('storage/object-not-found'), { code: 'storage/object-not-found' }),
      );
    }),
    getDownloadURL: vi.fn((refObj: { path: string }) => {
      if (refObj.path in storageObjects) {
        return Promise.resolve(`mock-storage://${refObj.path}`);
      }
      return Promise.reject(
        Object.assign(new Error('storage/object-not-found'), { code: 'storage/object-not-found' }),
      );
    }),
    deleteObject: vi.fn((refObj: { path: string }) => {
      delete storageObjects[refObj.path];
      return Promise.resolve();
    }),
    listAll: vi.fn((refObj: { path: string }) => {
      const prefix = refObj.path.endsWith('/') ? refObj.path : `${refObj.path}/`;
      const items = Object.keys(storageObjects)
        .filter((k) => k.startsWith(prefix))
        .map((k) => ({ path: k, fullPath: k }));
      return Promise.resolve({ items, prefixes: [] });
    }),
    updateMetadata: vi.fn(() => Promise.resolve({})),
  };
});

vi.mock('localforage', () => ({
  default: {
    createInstance: vi.fn(() => ({
      getItem: vi.fn((key: string) => Promise.resolve(localStore[key] ?? null)),
      setItem: vi.fn((key: string, value: string | number | object | null) => {
        localStore[key] = value;
        return Promise.resolve();
      }),
      removeItem: vi.fn((key: string) => {
        delete localStore[key];
        return Promise.resolve();
      }),
      clear: vi.fn(() => {
        Object.keys(localStore).forEach((k) => delete localStore[k]);
        return Promise.resolve();
      }),
    })),
  },
}));

vi.mock('firebase/firestore', () => {
  type QueryConstraint = {
    type: 'where' | 'limit' | 'orderBy';
    field?: string;
    operator?: string;
    value?: unknown;
    count?: number;
    direction?: 'asc' | 'desc';
  };

  class MockTimestamp {
    constructor(public seconds: number, public nanoseconds: number) { }

    toMillis() { return this.seconds * 1000 + Math.floor(this.nanoseconds / 1e6); }

    static fromMillis(milliseconds: number) {
      return new MockTimestamp(Math.floor(milliseconds / 1000), (milliseconds % 1000) * 1e6);
    }
  }

  function resolveSentinels(data: DocData): DocData {
    const now = Date.now();
    const result: DocData = {};
    for (const [k, v] of Object.entries(data)) {
      result[k] = v === SERVER_TS_SENTINEL ? (k === 'readAt' ? MockTimestamp.fromMillis(now) : now) : v;
    }
    return result;
  }

  function mockCollection(parent: object | null, path: string) {
    if (parent && typeof parent === 'object' && '_path' in parent) {
      return { _path: `${(parent as { _path: string })._path}/${path}` };
    }
    return { _path: path };
  }

  function mockDoc(...args: [{ _path: string }, string] | [object, string, string]) {
    if (args.length === 2) {
      const [parent, id] = args;
      return { _path: `${parent._path}/${id}`, id };
    }
    const [, collPath, docId] = args as [object, string, string];
    return { _path: `${collPath}/${docId}`, id: docId };
  }

  function mockSetDoc(docRef: { _path: string }, data: DocData, options?: { merge?: boolean; mergeFields?: string[] }) {
    const resolved = resolveSentinels(data);
    if (options?.merge || options?.mergeFields) {
      const merged = { ...(firestoreData[docRef._path] ?? {}), ...resolved };
      // A merging write also honours deleteField(), same as Firestore itself.
      for (const [key, value] of Object.entries(merged)) {
        if (value === DELETE_FIELD_SENTINEL) delete merged[key];
      }
      firestoreData[docRef._path] = merged;
    } else {
      firestoreData[docRef._path] = resolved;
    }
    return Promise.resolve();
  }

  function mockGetDoc(docRef: { _path: string; id?: string }) {
    const data = firestoreData[docRef._path];
    return Promise.resolve({
      exists: () => data !== undefined,
      data: () => (data ? { ...data } : undefined),
      id: docRef.id ?? docRef._path.split('/').pop(),
    });
  }

  function getDocsInCollection(collPath: string) {
    const prefix = `${collPath}/`;
    const docs: Array<{ id: string; data: () => DocData }> = [];
    for (const [path, data] of Object.entries(firestoreData)) {
      if (path.startsWith(prefix)) {
        const remainder = path.slice(prefix.length);
        if (!remainder.includes('/')) {
          const copy = { ...data };
          docs.push({ id: remainder, data: () => copy });
        }
      }
    }
    return docs;
  }

  function mockGetDocs(collRef: { _path: string; _constraints?: QueryConstraint[] }) {
    let docs = getDocsInCollection(collRef._path);
    (collRef._constraints ?? []).forEach((constraint) => {
      if (constraint.type === 'where') {
        docs = docs.filter((document) => {
          const fieldValue = document.data()[constraint.field!];
          if (constraint.operator === '==') return fieldValue === constraint.value;
          if (constraint.operator === '<' || constraint.operator === '>=') {
            const toComparableNumber = (value: unknown) => (
              value
              && typeof value === 'object'
              && 'toMillis' in value
              && typeof value.toMillis === 'function'
                ? value.toMillis()
                : Number(value)
            );
            const constraintValue = toComparableNumber(constraint.value);
            const comparableFieldValue = toComparableNumber(fieldValue);
            if (typeof fieldValue !== typeof constraint.value) return false;
            return constraint.operator === '<'
              ? comparableFieldValue < constraintValue
              : comparableFieldValue >= constraintValue;
          }
          if (constraint.operator === '>') {
            return fieldValue !== undefined
              && fieldValue !== null
              && String(fieldValue) > String(constraint.value);
          }
          return true;
        });
      } else if (constraint.type === 'orderBy') {
        docs = [...docs].sort((a, b) => {
          const aValue = a.data()[constraint.field!];
          const bValue = b.data()[constraint.field!];
          const toComparableNumber = (value: unknown) => (
            value
            && typeof value === 'object'
            && 'toMillis' in value
            && typeof value.toMillis === 'function'
              ? value.toMillis()
              : Number(value)
          );
          const typeComparison = typeof aValue === typeof bValue ? 0 : (typeof aValue === 'number' ? -1 : 1);
          return (typeComparison || (toComparableNumber(aValue) - toComparableNumber(bValue)))
            * (constraint.direction === 'desc' ? -1 : 1);
        });
      } else if (constraint.type === 'limit') {
        docs = docs.slice(0, constraint.count);
      }
    });
    return Promise.resolve({
      docs,
      forEach: (cb: (d: { id: string; data: () => DocData }) => void) => docs.forEach(cb),
    });
  }

  function mockUpdateDoc(docRef: { _path: string }, fields: DocData, fieldValue?: unknown) {
    const data = fieldValue === undefined ? fields : { [String(fields.key)]: fieldValue };
    const existing = firestoreData[docRef._path];
    if (!existing) return Promise.reject(new Error(`No document to update: ${docRef._path}`));
    const now = Date.now();
    const updated = { ...existing };
    for (const [key, value] of Object.entries(data)) {
      if (value === DELETE_FIELD_SENTINEL) delete updated[key];
      else if (value === SERVER_TS_SENTINEL) updated[key] = now;
      else updated[key] = value;
    }
    firestoreData[docRef._path] = updated;
    return Promise.resolve();
  }

  function mockOnSnapshot(
    collRef: { _path: string },
    callback: (snapshot: { docs: Array<{ id: string; data: () => DocData }> }) => void,
  ) {
    Promise.resolve().then(() => callback({ docs: getDocsInCollection(collRef._path) }));
    return vi.fn();
  }

  function mockWriteBatch() {
    const ops: Array<() => void> = [];
    return {
      set: (docRef: { _path: string }, data: DocData) => {
        ops.push(() => { firestoreData[docRef._path] = resolveSentinels(data); });
      },
      delete: (docRef: { _path: string }) => {
        ops.push(() => { delete firestoreData[docRef._path]; });
      },
      commit: () => { ops.forEach((op) => op()); return Promise.resolve(); },
    };
  }

  function mockRunTransaction<T>(
    _firestore: unknown,
    updateFunction: (transaction: {
      get: (docRef: { _path: string; id?: string }) => Promise<unknown>;
      set: (docRef: { _path: string }, data: DocData, options?: { merge?: boolean; mergeFields?: string[] }) => void;
      update: (docRef: { _path: string }, data: DocData, value?: unknown) => void;
      delete: (docRef: { _path: string }) => void;
    }) => Promise<T>,
  ): Promise<T> {
    // Runs the body straight through: the in-memory store has no concurrency,
    // so there is nothing to retry or roll back.
    const transaction = {
      get: mockGetDoc,
      set: (docRef: { _path: string }, data: DocData, options?: { merge?: boolean; mergeFields?: string[] }) => {
        mockSetDoc(docRef, data, options);
      },
      update: (docRef: { _path: string }, data: DocData, value?: unknown) => {
        if (!firestoreData[docRef._path]) {
          throw new Error(`No document to update: ${docRef._path}`);
        }
        mockUpdateDoc(docRef, data, value);
      },
      delete: (docRef: { _path: string }) => { delete firestoreData[docRef._path]; },
    };
    return updateFunction(transaction);
  }

  return {
    query: vi.fn((parent, ...constraints) => ({ ...parent, _constraints: constraints })),
    where: vi.fn((field, operator, value) => ({
      type: 'where', field, operator, value,
    })),
    orderBy: vi.fn((field, direction) => ({ type: 'orderBy', field, direction })),
    limit: vi.fn((count) => ({ type: 'limit', count })),
    getCountFromServer: vi.fn(async (reference) => { const snapshot = await mockGetDocs(reference); return { data: () => ({ count: snapshot.docs.length }) }; }),
    collection: vi.fn(mockCollection),
    doc: vi.fn(mockDoc),
    setDoc: vi.fn(mockSetDoc),
    getDoc: vi.fn(mockGetDoc),
    getDocFromServer: vi.fn(mockGetDoc),
    getDocs: vi.fn(mockGetDocs),
    getDocsFromServer: vi.fn(mockGetDocs),
    FieldPath: class { constructor(public key: string) {} },
    updateDoc: vi.fn(mockUpdateDoc),
    onSnapshot: vi.fn(mockOnSnapshot),
    writeBatch: vi.fn(mockWriteBatch),
    runTransaction: vi.fn(mockRunTransaction),
    deleteField: vi.fn(() => DELETE_FIELD_SENTINEL),
    serverTimestamp: vi.fn(() => SERVER_TS_SENTINEL),
    initializeFirestore: vi.fn(() => ({})),
    enableNetwork: vi.fn(() => Promise.resolve()),
    Timestamp: MockTimestamp,
  };
});

const PROJECT_ID = 'demo-primitives';
const studyId = 'test-study';
const configSimple = testConfigSimple as StudyConfig;
const participantMetadata: ParticipantMetadata = {
  userAgent: 'test-user-agent',
  resolution: { width: 1920, height: 1080 },
  language: 'en-US',
  ip: '122.122.122.122',
};

beforeAll(() => {
  vi.stubEnv('VITE_FIREBASE_CONFIG', JSON.stringify({ projectId: PROJECT_ID }));
  vi.stubEnv('VITE_RECAPTCHAV3TOKEN', 'fake-recaptcha-token');

  const realFetch = globalThis.fetch.bind(globalThis);
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (url, init) => {
    const urlStr = url.toString();
    if (urlStr.startsWith('mock-storage://')) {
      const path = urlStr.slice('mock-storage://'.length);
      const data = storageObjects[path] ?? '';
      return new Response(data, { status: 200 });
    }
    return realFetch(url, init);
  });
});

afterAll(() => {
  vi.restoreAllMocks();
});

describe('Firebase App Check provider selection', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv('VITE_RECAPTCHAV3TOKEN', 'legacy-site-key');
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.stubEnv('VITE_FIREBASE_CONFIG', JSON.stringify({ projectId: PROJECT_ID }));
    vi.stubEnv('VITE_RECAPTCHAV3TOKEN', 'fake-recaptcha-token');
  });

  test.each([undefined, ''])('keeps v3 when the Enterprise key is %s', (enterpriseKey) => {
    vi.stubEnv('VITE_RECAPTCHA_ENTERPRISE_SITE_KEY', enterpriseKey);
    // Constructing the engine initializes App Check without contacting Firebase.
    const engine = new FirebaseStorageEngine(true);
    expect(engine).toBeDefined();
    expect(ReCaptchaV3Provider).toHaveBeenCalledExactlyOnceWith('legacy-site-key');
    expect(ReCaptchaEnterpriseProvider).not.toHaveBeenCalled();
    expect(initializeAppCheck).toHaveBeenCalledExactlyOnceWith(expect.anything(), {
      provider: expect.any(ReCaptchaV3Provider),
      isTokenAutoRefreshEnabled: true,
    });
  });

  test('uses the explicit Enterprise key instead of the legacy key', () => {
    vi.stubEnv('VITE_RECAPTCHA_ENTERPRISE_SITE_KEY', 'enterprise-site-key');
    const engine = new FirebaseStorageEngine(true);
    expect(engine).toBeDefined();
    expect(ReCaptchaEnterpriseProvider).toHaveBeenCalledExactlyOnceWith('enterprise-site-key');
    expect(ReCaptchaV3Provider).not.toHaveBeenCalled();
    expect(initializeAppCheck).toHaveBeenCalledExactlyOnceWith(expect.anything(), {
      provider: expect.any(ReCaptchaEnterpriseProvider),
      isTokenAutoRefreshEnabled: true,
    });
  });
});

describe.each([
  { TestEngine: FirebaseStorageEngine },
])('describe object $TestEngine', ({ TestEngine }) => {
  let storageEngine: FirebaseStorageEngine;

  beforeEach(async () => {
    storageEngine = new TestEngine(true);
    await storageEngine.connect();
    await storageEngine.initializeStudyDb(studyId);
    const sequenceArray = await generateSequenceArray(configSimple);
    await storageEngine.setSequenceArray(sequenceArray);
  });

  afterEach(async () => {
    Object.keys(firestoreData).forEach((k) => delete firestoreData[k]);
    Object.keys(storageObjects).forEach((k) => delete storageObjects[k]);
    Object.keys(localStore).forEach((k) => delete localStore[k]);
    authState.currentUser = null;
    // @ts-expect-error using protected method for testing
    await storageEngine.__testingReset();
  });

  test('_pushToStorage, _getFromStorage, and _deleteFromStorage work correctly', async () => {
    const sequenceArray = await generateSequenceArray(configSimple);
    const participantData = await storageEngine.initializeParticipantSession({}, configSimple, participantMetadata);
    const randomBuffer = { test: 1 };

    // @ts-expect-error using protected method for testing
    await storageEngine._pushToStorage('', 'sequenceArray', sequenceArray);
    // @ts-expect-error using protected method for testing
    const storedSequenceArray = await storageEngine._getFromStorage('', 'sequenceArray');
    expect(storedSequenceArray).toBeDefined();
    expect(storedSequenceArray).toEqual(sequenceArray);

    // @ts-expect-error using protected method for testing
    await storageEngine._pushToStorage('participants', 'participantData', participantData);
    // @ts-expect-error using protected method for testing
    const storedParticipantData = await storageEngine._getFromStorage('participants', 'participantData', studyId);
    expect(storedParticipantData).toBeDefined();
    expect((storedParticipantData as typeof participantData)!.participantId).toBe(participantData.participantId);

    // @ts-expect-error using protected method for testing
    await storageEngine._pushToStorage('testBlob', 'blob', randomBuffer);
    // @ts-expect-error using protected method for testing
    const storedBlob = await storageEngine._getFromStorage('testBlob', 'blob');
    expect(storedBlob).toBeDefined();
    expect(storedBlob).toBeInstanceOf(Object);
  });

  test('_cacheStorageObject calls updateMetadata without throwing', async () => {
    // Push something first so a ref exists
    // @ts-expect-error using protected method for testing
    await storageEngine._pushToStorage('', 'sequenceArray', []);
    // @ts-expect-error using protected method for testing
    await expect(storageEngine._cacheStorageObject('', 'sequenceArray')).resolves.not.toThrow();
  });

  test('fresh history reads bypass cached download URLs and preserve strict failures', async () => {
    const fetch = vi.fn().mockResolvedValue(new Response(JSON.stringify({ visit: 2 })));
    vi.stubGlobal('fetch', fetch);
    try {
      // @ts-expect-error using protected method for testing
      await storageEngine._pushToStorage('provenance/p', 'trial', { visit: 1 });
      // @ts-expect-error using protected method for testing
      expect(await storageEngine._getFromStorage('provenance/p', 'trial', undefined, true, true)).toEqual({ visit: 2 });
      expect(new URL((fetch.mock.calls[0][0] as Request).url).searchParams.has('__revisit_fresh')).toBe(true);
      fetch.mockResolvedValue(new Response('', { status: 503 }));
      // @ts-expect-error using protected method for testing
      await expect(storageEngine._getFromStorage('provenance/p', 'trial', undefined, true, true)).rejects.toThrow('Failed to read current participant history');
    } finally {
      vi.unstubAllGlobals();
    }
  });

  test('_cacheStorageObject skips screen recordings that may still be converted', async () => {
    vi.mocked(updateMetadata).mockClear();
    // @ts-expect-error using protected method for testing
    await storageEngine._cacheStorageObject('screenRecording/p1', 'task1');
    expect(updateMetadata).not.toHaveBeenCalled();
  });

  test('_getCurrentConfigHash and _setCurrentConfigHash work correctly', async () => {
    // @ts-expect-error using protected method for testing
    const initialHash = await storageEngine._getCurrentConfigHash();
    expect(initialHash).toBeNull();

    const configHash = await hash(JSON.stringify(configSimple));
    // @ts-expect-error using protected method for testing
    await storageEngine._setCurrentConfigHash(configHash);
    // @ts-expect-error using protected method for testing
    const updatedHash = await storageEngine._getCurrentConfigHash();
    expect(updatedHash).toBe(configHash);
  });

  test('getAllSequenceAssignments returns sequence assignment for participant', async () => {
    const participantSession = await storageEngine.initializeParticipantSession({}, configSimple, participantMetadata);
    const { participantId } = participantSession;

    const sequenceAssignments = await storageEngine.getAllSequenceAssignments(studyId);
    expect(sequenceAssignments).toBeDefined();

    const sequenceAssignment = sequenceAssignments.find((a) => a.participantId === participantId);
    expect(sequenceAssignment).toBeDefined();
    expect(sequenceAssignment!.participantId).toBe(participantId);
    expect(sequenceAssignment!.timestamp).toBeDefined();
    expect(sequenceAssignment!.rejected).toBe(false);
    expect(sequenceAssignment!.claimed).toBe(false);
    expect(sequenceAssignment!.completed).toBeNull();
    expect(sequenceAssignment!.createdTime).toBeDefined();
    expect(sequenceAssignment!.createdTime).equal(sequenceAssignment!.timestamp);
  });

  test('reads one sequence assignment by study and participant ID', async () => {
    const session = await storageEngine.initializeParticipantSession({}, configSimple, participantMetadata);
    expect((await storageEngine.getSequenceAssignment(studyId, session.participantId))?.participantId).toBe(session.participantId);
    expect(await storageEngine.getSequenceAssignment(studyId, 'missing')).toBeNull();
  });

  test('_completeCurrentParticipantRealtime updates sequence assignment', async () => {
    const participantSession = await storageEngine.initializeParticipantSession({}, configSimple, participantMetadata);
    const { participantId } = participantSession;

    let sequenceAssignments = await storageEngine.getAllSequenceAssignments(studyId);
    const sequenceAssignment = sequenceAssignments.find((a) => a.participantId === participantId);
    expect(sequenceAssignment!.completed).toBeNull();

    // @ts-expect-error using protected method for testing
    await storageEngine._completeCurrentParticipantRealtime();

    sequenceAssignments = await storageEngine.getAllSequenceAssignments(studyId);
    const updated = sequenceAssignments.find((a) => a.participantId === participantId);
    expect(updated!.completed).toBeDefined();
    expect(updated!.completed).toBeGreaterThanOrEqual(updated!.createdTime);
  });

  test('_getModes returns correct modes and _setMode updates correctly', async () => {
    const modes = await storageEngine.getModes(studyId);
    expect(modes).toBeDefined();
    expect(modes.dataSharingEnabled).toBe(true);
    expect(modes.dataCollectionEnabled).toBe(true);
    expect(modes.developmentModeEnabled).toBe(true);

    await storageEngine.setMode(studyId, 'dataCollectionEnabled', false);
    const updatedModes = await storageEngine.getModes(studyId);
    expect(updatedModes.dataSharingEnabled).toBe(true);
    expect(updatedModes.dataCollectionEnabled).toBe(false);
    expect(updatedModes.developmentModeEnabled).toBe(true);
  });

  test('storage disconnect is study-scoped and requires a signed-in listed admin', async () => {
    expect(await storageEngine.getStorageDisconnected(studyId)).toBe(false);
    await expect(storageEngine.setStorageDisconnected(studyId, true)).rejects.toThrow('verified administrator');

    authState.currentUser = { email: 'admin@example.com', uid: 'admin-uid' };
    firestoreData['user-management/authentication'] = { isEnabled: true };
    firestoreData['user-management/adminUsers'] = {
      adminUsersList: [{ email: 'admin@example.com', uid: 'admin-uid' }],
    };

    await storageEngine.setStorageDisconnected(studyId, true);
    expect(await storageEngine.getStorageDisconnected(studyId)).toBe(true);
    expect(await storageEngine.getStorageDisconnected('another-study')).toBe(false);
    await storageEngine.setStorageDisconnected(studyId, false);
    expect(await storageEngine.getStorageDisconnected(studyId)).toBe(false);
  });

  test('rejects a malformed saved storage setting', async () => {
    const prefix = import.meta.env.DEV ? 'dev-' : 'prod-';
    firestoreData[`${prefix}${studyId}/storage`] = { disconnected: 'true' };

    await expect(storageEngine.getStorageDisconnected(studyId)).rejects.toThrow('Invalid storage mode');
  });

  test('landing-page visibility reads and writes do not initialize modes', async () => {
    const storedBeforeRead = JSON.stringify(firestoreData);
    expect(await storageEngine.getStudyHiddenFromLandingPage(studyId)).toBe(false);
    expect(JSON.stringify(firestoreData)).toBe(storedBeforeRead);
    // @ts-expect-error inspecting persisted documents for testing
    const studyPath = `${storageEngine.collectionPrefix}${studyId}`;
    await storageEngine.setStudyHiddenFromLandingPage(studyId, true);
    expect(firestoreData[`${studyPath}/hideStudyFromLandingPage`]).toEqual({ hidden: true });
    expect(firestoreData[`${studyPath}/modes`]).toBeUndefined();
  });

  test('landing-page visibility is independent of modes and survives mode and stage updates', async () => {
    const existingModes = {
      dataCollectionEnabled: false,
      developmentModeEnabled: true,
      dataSharingEnabled: false,
    };
    // @ts-expect-error using protected method to seed an existing modes document
    await storageEngine._setModesDocument(studyId, existingModes);
    const storedBeforeRead = JSON.stringify(firestoreData);

    expect(await storageEngine.getStudyHiddenFromLandingPage(studyId)).toBe(false);
    expect(JSON.stringify(firestoreData)).toBe(storedBeforeRead);

    await storageEngine.setStudyHiddenFromLandingPage(studyId, true);
    expect(await storageEngine.getStudyHiddenFromLandingPage(studyId)).toBe(true);
    expect(await storageEngine.getModes(studyId)).toEqual(existingModes);

    await storageEngine.getStageData(studyId);
    expect(await storageEngine.getStudyHiddenFromLandingPage(studyId)).toBe(true);
    await storageEngine.setMode(studyId, 'developmentModeEnabled', false);
    await storageEngine.setCurrentStage(studyId, 'Pilot');
    await storageEngine.updateStageColor(studyId, 'Pilot', '#123456');
    expect(await storageEngine.getStudyHiddenFromLandingPage(studyId)).toBe(true);
    expect(await storageEngine.getModes(studyId)).not.toHaveProperty('hideStudyFromLandingPage');

    await storageEngine.setStudyHiddenFromLandingPage(studyId, false);
    expect(await storageEngine.getStudyHiddenFromLandingPage(studyId)).toBe(false);
    expect(await storageEngine.getModes(studyId)).toMatchObject({
      ...existingModes,
      developmentModeEnabled: false,
      stage: { currentStage: { stageName: 'Pilot', color: '#123456' } },
    });
  });

  test('landing-page visibility rejects cloud read and write failures', async () => {
    await storageEngine.getModes(studyId);
    vi.mocked(getDoc).mockRejectedValueOnce(new Error('read denied'));
    await expect(storageEngine.getStudyHiddenFromLandingPage(studyId)).rejects.toThrow('read denied');

    vi.mocked(setDoc).mockRejectedValueOnce(new Error('write denied'));
    await expect(storageEngine.setStudyHiddenFromLandingPage(studyId, true)).rejects.toThrow('write denied');
    expect(await storageEngine.getStudyHiddenFromLandingPage(studyId)).toBe(false);
  });

  test('setMode toggles each ReVISit mode independently', async () => {
    const initialModes = await storageEngine.getModes(studyId);
    expect(initialModes.dataCollectionEnabled).toBe(true);
    expect(initialModes.developmentModeEnabled).toBe(true);
    expect(initialModes.dataSharingEnabled).toBe(true);

    await storageEngine.setMode(studyId, 'dataCollectionEnabled', false);
    const after1 = await storageEngine.getModes(studyId);
    expect(after1.dataCollectionEnabled).toBe(false);
    expect(after1.developmentModeEnabled).toBe(true);
    expect(after1.dataSharingEnabled).toBe(true);

    await storageEngine.setMode(studyId, 'developmentModeEnabled', false);
    const after2 = await storageEngine.getModes(studyId);
    expect(after2.dataCollectionEnabled).toBe(false);
    expect(after2.developmentModeEnabled).toBe(false);
    expect(after2.dataSharingEnabled).toBe(true);

    await storageEngine.setMode(studyId, 'dataSharingEnabled', false);
    const after3 = await storageEngine.getModes(studyId);
    expect(after3.dataCollectionEnabled).toBe(false);
    expect(after3.developmentModeEnabled).toBe(false);
    expect(after3.dataSharingEnabled).toBe(false);
  });

  test('cleanupModes updates old modes to new modes', async () => {
    const oldModes = {
      studyNavigatorEnabled: true,
      analyticsInterfacePubliclyAccessible: true,
      dataCollectionEnabled: true,
    };
    const cleanedModes = {
      developmentModeEnabled: true,
      dataSharingEnabled: true,
      dataCollectionEnabled: true,
    };

    const sanitizedModes = cleanupModes(oldModes);
    expect(sanitizedModes).toBeDefined();
    expect(sanitizedModes).toEqual(cleanedModes);
    expect(sanitizedModes).not.toEqual(oldModes);

    const oldModesFalse = {
      studyNavigatorEnabled: false,
      analyticsInterfacePubliclyAccessible: false,
      dataCollectionEnabled: true,
    };
    const cleanedModesFalse = {
      developmentModeEnabled: false,
      dataSharingEnabled: false,
      dataCollectionEnabled: true,
    };
    const sanitizedModesFalse = cleanupModes(oldModesFalse);
    expect(sanitizedModesFalse).toEqual(cleanedModesFalse);
    expect(sanitizedModesFalse).not.toEqual(oldModesFalse);

    const alreadySanitized = cleanupModes(cleanedModes);
    expect(alreadySanitized).toEqual(cleanedModes);

    const emptySanitized = cleanupModes({});
    expect(emptySanitized).toEqual({});

    const extraModes = { testField1: true, testField2: false };
    const extraSanitized = cleanupModes({ ...extraModes, ...oldModes });
    expect(extraSanitized).not.toEqual(oldModes);
    expect(extraSanitized).not.toEqual(cleanedModes);
    expect(extraSanitized).toEqual({ ...extraModes, ...sanitizedModes });

    const mixedModes = { ...oldModes, ...cleanedModes };
    const mixedSanitized = cleanupModes(mixedModes);
    expect(mixedSanitized).toEqual(mixedModes);
  });

  test('_getSnapshotData is empty on initialization', async () => {
    // @ts-expect-error using protected value for testing
    const snapshotData = await storageEngine.getSnapshots(`${storageEngine.collectionPrefix}${studyId}`);
    expect(snapshotData).toBeDefined();
    expect(Object.keys(snapshotData).length).toBe(0);
  });

  test('_directoryExists returns false for non-existent directory', async () => {
    // @ts-expect-error using protected method for testing
    const exists = await storageEngine._directoryExists('missing-study');
    expect(exists).toBe(false);
  });

  test('_directoryExists returns true for existing directory', async () => {
    await storageEngine.initializeParticipantSession({}, configSimple, participantMetadata);
    // @ts-expect-error using protected method and value for testing
    const exists = await storageEngine._directoryExists(`${storageEngine.collectionPrefix}${studyId}`);
    expect(exists).toBe(true);
  });

  test('_copyDirectory copies directory and contents', async () => {
    // @ts-expect-error using protected value for testing
    const source = `${storageEngine.collectionPrefix}${studyId}`;
    // @ts-expect-error using protected value for testing
    const target = `${storageEngine.collectionPrefix}test-copy`;

    await storageEngine.initializeParticipantSession({}, configSimple, participantMetadata);
    // @ts-expect-error using protected method for testing
    expect(await storageEngine._directoryExists(source)).toBe(true);

    // @ts-expect-error using protected method for testing
    await storageEngine._copyDirectory(source, target);
    // @ts-expect-error using protected method for testing
    expect(await storageEngine._directoryExists(target)).toBe(true);

    // @ts-expect-error using protected method for testing
    await storageEngine._deleteDirectory(target);
    // @ts-expect-error using protected method for testing
    expect(await storageEngine._directoryExists(target)).toBe(false);
  });

  test('_copyRealtimeData copies realtime data', async () => {
    const targetId = 'test-realtime-copy';
    // @ts-expect-error using protected value for testing
    const source = `${storageEngine.collectionPrefix}${studyId}`;
    // @ts-expect-error using protected value for testing
    const target = `${storageEngine.collectionPrefix}${targetId}`;

    await storageEngine.initializeParticipantSession({}, configSimple, participantMetadata);

    const sourceAssignments1 = await storageEngine.getAllSequenceAssignments(studyId);
    expect(sourceAssignments1.length).toEqual(1);

    let targetAssignments = await storageEngine.getAllSequenceAssignments(targetId);
    expect(targetAssignments.length).toBe(0);

    // @ts-expect-error using protected method for testing
    await storageEngine._copyRealtimeData(source, target);

    const sourceAssignments2 = await storageEngine.getAllSequenceAssignments(studyId);
    expect(sourceAssignments2.length).toEqual(1);

    targetAssignments = await storageEngine.getAllSequenceAssignments(targetId);
    expect(targetAssignments.length).toEqual(1);
    expect(targetAssignments[0].participantId).toBe(sourceAssignments2[0].participantId);

    // @ts-expect-error using protected method for testing
    await storageEngine._deleteRealtimeData(target);

    targetAssignments = await storageEngine.getAllSequenceAssignments(targetId);
    expect(targetAssignments.length).toBe(0);
  });

  test('_addDirectoryNameToSnapshots, _removeDirectoryNameFromSnapshots, and _changeDirectoryNameInSnapshots work correctly', async () => {
    const directoryName = 'test-directory';

    // @ts-expect-error using protected method for testing
    const snap1 = await storageEngine.getSnapshots(`${storageEngine.collectionPrefix}${studyId}`);
    expect(snap1[directoryName]).not.toBeDefined();

    // @ts-expect-error using protected method for testing
    await storageEngine._addDirectoryNameToSnapshots(directoryName, studyId);

    const snap2 = await storageEngine.getSnapshots(studyId);
    expect(snap2[directoryName]).toBeDefined();
    expect(snap2[directoryName].name).toBe(directoryName);

    const newName = 'renamed-directory';
    // @ts-expect-error using protected method for testing
    await storageEngine._changeDirectoryNameInSnapshots(directoryName, newName, studyId);

    const snap3 = await storageEngine.getSnapshots(studyId);
    expect(snap3[directoryName]).toBeDefined();
    expect(snap3[directoryName].name).toBe(newName);
    expect(snap3[newName]).not.toBeDefined();

    // @ts-expect-error using protected method for testing
    await storageEngine._removeDirectoryNameFromSnapshots(directoryName, studyId);

    const snap4 = await storageEngine.getSnapshots(studyId);
    expect(snap4[directoryName]).not.toBeDefined();
  });
});
