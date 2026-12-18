import {
  expect, test, beforeEach, describe, afterEach, vi,
} from 'vitest';
import { createClient } from '@supabase/supabase-js';
import { ParticipantMetadata, StudyConfig } from '../../parser/types';
import testConfigSimple from './testConfigSimple.json';
import { generateSequenceArray } from '../../utils/handleRandomSequences';
import { SupabaseStorageEngine } from '../engines/SupabaseStorageEngine';
import { cleanupModes } from '../engines/types';
import { hash } from '../engines/utils/storageEngineHelpers';

type RowData = Record<string, string | number | boolean | null | object>;

const revisitRows: RowData[] = [];
const storageFiles: Record<string, string> = {};
const localStore: Record<string, string | number | object | null> = {};
const metadataErrors = {
  select: false, upsert: false, insert: false, update: false,
};

// ── mocks ─────────────────────────────────────────────────────────────────────
vi.mock('@supabase/supabase-js', () => {
  function matchLike(value: string, pattern: string): boolean {
    const regexStr = `^${pattern
      .replace(/[.+^${}()|[\]\\]/g, '\\$&')
      .replace(/%/g, '.*')
      .replace(/_/g, '.')}$`;
    return new RegExp(regexStr).test(value);
  }

  function getFieldValue(obj: RowData, col: string): string | number | boolean | null | object | undefined {
    if (col.includes('->')) {
      const arrowIdx = col.indexOf('->');
      const parent = col.slice(0, arrowIdx);
      // `data->>field` extracts the field as text, so drop the extra '>'.
      const child = col.slice(arrowIdx + 2).replace(/^>/, '');
      const parentVal = obj[parent];
      return parentVal && typeof parentVal === 'object'
        ? (parentVal as RowData)[child]
        : undefined;
    }
    return obj[col];
  }

  function applyFilters(
    rows: Array<RowData>,
    filters: Array<{ col: string; val: string | number | boolean | null; type: 'eq' | 'neq' | 'is' | 'like' | 'not' | 'lt' | 'gt' }>,
  ): Array<RowData> {
    return rows.filter((row) => filters.every(({ col, val, type }) => {
      const colVal = getFieldValue(row, col);
      // PostgREST compares filter values as text, so `data->>rejected` matches
      // the string 'false' rather than the boolean.
      if (type === 'eq') return String(colVal) === String(val);
      if (type === 'neq') return String(colVal) !== String(val);
      if (type === 'is') return (colVal ?? null) === val;
      if (type === 'not') return colVal !== null && colVal !== undefined;
      if (type === 'lt') return colVal !== undefined && colVal !== null && colVal < val!;
      if (type === 'gt') return colVal !== undefined && colVal !== null && colVal > val!;
      return typeof colVal === 'string' && matchLike(colVal, String(val));
    }));
  }

  function makeQueryBuilder(getRows: () => Array<RowData>) {
    let op: 'select' | 'upsert' | 'insert' | 'update' | 'delete' | null = null;
    let payload: RowData | RowData[] | Partial<RowData> | null = null;
    const filters: Array<{ col: string; val: string | number | boolean | null; type: 'eq' | 'neq' | 'is' | 'like' | 'not' | 'lt' | 'gt' }> = [];
    let isSingle = false;
    let isMaybeSingle = false;
    let requestedCount = false;
    let headOnly = false;
    let resultLimit: number | undefined;
    let orderBy: { col: string; ascending: boolean } | undefined;

    const qb = {
      select(_fields?: string, opts?: { count?: string; head?: boolean }) { if (op === null) op = 'select'; requestedCount = opts?.count === 'exact'; headOnly = opts?.head === true; return qb; },
      upsert(row: RowData | RowData[]) { op = 'upsert'; payload = row; return qb; },
      insert(row: RowData | RowData[]) { op = 'insert'; payload = row; return qb; },
      update(obj: Partial<RowData>) { op = 'update'; payload = obj; return qb; },
      delete() { op = 'delete'; return qb; },
      eq(col: string, val: string | number | boolean | null) { filters.push({ col, val, type: 'eq' }); return qb; },
      lt(col: string, val: string | number | boolean | null) { filters.push({ col, val, type: 'lt' }); return qb; },
      gt(col: string, val: string | number | boolean | null) { filters.push({ col, val, type: 'gt' }); return qb; },
      neq(col: string, val: string | number | boolean | null) { filters.push({ col, val, type: 'neq' }); return qb; },
      is(col: string, val: string | number | boolean | null) { filters.push({ col, val, type: 'is' }); return qb; },
      like(col: string, val: string) { filters.push({ col, val, type: 'like' }); return qb; },
      not(col: string, _operator: string, val: string | number | boolean | null) { filters.push({ col, val, type: 'not' }); return qb; },
      order(col: string, options?: { ascending?: boolean }) {
        orderBy = { col, ascending: options?.ascending !== false };
        return qb;
      },
      limit(count: number) { resultLimit = count; return qb; },
      single() { isSingle = true; return qb; },
      maybeSingle() { isMaybeSingle = true; return qb; },
      then(
        resolve: (val: { data: RowData | RowData[] | null; error: { message: string; code?: string } | null; count?: number | null }) => void,
        reject?: (err: Error) => void,
      ) {
        Promise.resolve().then(() => {
          const rows = getRows();
          if ((op === 'select' && metadataErrors.select) || (op === 'upsert' && metadataErrors.upsert) || (op === 'insert' && metadataErrors.insert) || (op === 'update' && metadataErrors.update)) {
            metadataErrors.select = false;
            metadataErrors.upsert = false;
            metadataErrors.insert = false;
            metadataErrors.update = false;
            resolve({ data: null, error: { message: 'Permission denied' } });
            return;
          }
          if (op === 'select') {
            let matched = applyFilters(rows, filters);
            const count = requestedCount ? matched.length : null;
            if (orderBy) {
              const { col, ascending } = orderBy;
              matched = [...matched].sort((a, b) => String(getFieldValue(a, col) ?? '').localeCompare(String(getFieldValue(b, col) ?? '')) * (ascending ? 1 : -1));
            }
            if (resultLimit !== undefined) matched = matched.slice(0, resultLimit);
            if (headOnly) {
              resolve({ data: null, error: null, count });
              return;
            }
            // Return deep copies so later mutations to revisitRows don't alias into returned data
            if (isSingle || isMaybeSingle) {
              if (matched.length > 1 || (isSingle && matched.length === 0)) {
                resolve({ data: null, error: { message: 'Expected one row', code: 'PGRST116' } });
              } else if (matched.length === 0) {
                resolve({ data: null, error: null });
              } else {
                resolve({ data: JSON.parse(JSON.stringify(matched[0])), error: null, count });
              }
            } else {
              resolve({ data: JSON.parse(JSON.stringify(matched)), error: null, count });
            }
          } else if (op === 'upsert') {
            const toUpsert = (Array.isArray(payload)
              ? payload
              : [payload]) as Array<RowData>;
            toUpsert.forEach((row) => {
              const idx = rows.findIndex(
                (r) => r.studyId === row.studyId && r.docId === row.docId,
              );
              if (idx >= 0) {
                rows[idx] = {
                  ...row,
                  createdAt: (row.createdAt as string | undefined) ?? rows[idx].createdAt,
                };
              } else {
                rows.push({
                  ...row,
                  createdAt: (row.createdAt as string | undefined) ?? new Date().toISOString(),
                });
              }
            });
            resolve({ data: toUpsert, error: null });
          } else if (op === 'insert') {
            const toInsert = (Array.isArray(payload) ? payload : [payload]) as Array<RowData>;
            const conflict = toInsert.find((row) => rows.some(
              (existing) => existing.studyId === row.studyId && existing.docId === row.docId,
            ));
            if (conflict) {
              resolve({ data: null, error: { message: 'duplicate key value', code: '23505' } });
              return;
            }
            const inserted = toInsert.map((row) => ({
              ...row,
              createdAt: (row.createdAt as string | undefined) ?? new Date().toISOString(),
            }));
            rows.push(...inserted);
            resolve({
              data: isSingle
                ? JSON.parse(JSON.stringify(inserted[0]))
                : JSON.parse(JSON.stringify(inserted)),
              error: null,
            });
          } else if (op === 'update') {
            const matched = applyFilters(rows, filters);
            matched.forEach((row) => Object.assign(row, payload as RowData));
            resolve({ data: matched, error: null });
          } else if (op === 'delete') {
            const matched = applyFilters(rows, filters);
            matched.forEach((row) => {
              const idx = rows.indexOf(row);
              if (idx >= 0) rows.splice(idx, 1);
            });
            resolve({ data: matched, error: null });
          } else {
            resolve({ data: null, error: null });
          }
        }).catch(reject);
      },
    };
    return qb;
  }

  return {
    AuthError: class AuthError extends Error { },
    createClient: vi.fn(() => ({
      rpc: async (_name: string, args: { p_study_id: string; p_participant_id: string; p_assignment: RowData; p_token: string; p_created_at: string | null }) => {
        const lock = revisitRows.find((row) => row.studyId === args.p_study_id && row.docId === 'lock_participant-assignment')?.data as RowData | undefined;
        if (lock?.token !== args.p_token || Number(lock?.expiresAt) <= Date.now()) return { error: { message: 'Admission lease expired' } };
        if (args.p_assignment.claimedParticipantId) {
          const result = await makeQueryBuilder(() => revisitRows).update({
            data: {
              ...(revisitRows.find((row) => row.docId === `sequenceAssignment_${args.p_assignment.claimedParticipantId}`)?.data as RowData),
              claimed: true,
              sequenceIndex: args.p_assignment.sequenceIndex,
            },
          }).eq('studyId', args.p_study_id).eq('docId', `sequenceAssignment_${args.p_assignment.claimedParticipantId}`)
            .eq('data->rejected', true)
            .eq('data->claimed', false)
            .select('data');
          if (result.error || !(result.data as RowData[])?.length) return { error: result.error ?? { message: 'Reusable assignment unavailable' } };
        }
        return makeQueryBuilder(() => revisitRows).upsert({
          studyId: args.p_study_id, docId: `sequenceAssignment_${args.p_participant_id}`, data: args.p_assignment, ...(args.p_created_at ? { createdAt: args.p_created_at } : {}),
        });
      },
      from: (_table: string) => makeQueryBuilder(() => revisitRows),
      schema: (schemaName: string) => ({
        from: (_table: string) => makeQueryBuilder(() => {
          if (schemaName === 'storage') {
            return Object.keys(storageFiles).map((name) => ({ name, bucket_id: 'revisit' }));
          }
          return revisitRows;
        }),
      }),
      storage: {
        from: (_bucket: string) => ({
          download: async (path: string) => {
            if (path in storageFiles) {
              return { data: storageFiles[path], error: null };
            }
            return { data: null, error: { message: 'Object not found', status: 400, statusCode: '404' } };
          },
          upload: async (path: string, data: Blob | Buffer | string | object, _opts?: object) => {
            let text: string;
            if (data instanceof Blob) {
              text = await data.text();
            } else if (typeof Buffer !== 'undefined' && Buffer.isBuffer(data)) {
              text = (data as Buffer).toString();
            } else if (typeof data === 'string') {
              // Already a string (e.g. re-upload from _cacheStorageObject) — store as-is
              text = data;
            } else {
              text = JSON.stringify(data);
            }
            storageFiles[path] = text;
            return { data: { path }, error: null };
          },
          remove: async (paths: string[]) => {
            paths.forEach((p) => {
              delete storageFiles[p];
              // Also cascade-delete files under directory prefix
              const prefix = `${p}/`;
              Object.keys(storageFiles)
                .filter((k) => k.startsWith(prefix))
                .forEach((k) => { delete storageFiles[k]; });
            });
            return { data: paths, error: null };
          },
          list: async (path: string, { offset = 0, limit = 100 } = {}) => {
            const prefix = path.endsWith('/') ? path : `${path}/`;
            const keys = Object.keys(storageFiles).filter((k) => k.startsWith(prefix));
            const names = new Set(keys.map((k) => k.slice(prefix.length).split('/')[0]));
            return {
              data: [...names].sort().slice(offset, offset + limit).map((name) => ({
                name,
                id: Object.hasOwn(storageFiles, `${prefix}${name}`) ? `${prefix}${name}` : null,
              })),
              error: null,
            };
          },
          updateMetadata: async (_path: string, _metadata: object) => ({ data: {}, error: null }),
        }),
      },
      auth: {
        getUser: async () => ({ data: { user: { id: 'admin-uid', email: 'admin@example.com' } }, error: null }),
        getSession: async () => ({
          data: { session: { user: { id: 'mock-uid', email: null } } },
          error: null,
        }),
        signInAnonymously: async () => ({ data: { user: { id: 'mock-uid' } }, error: null }),
        onAuthStateChange: (callback: (event: string, session: object | null) => void) => {
          callback('SIGNED_IN', { user: { id: 'mock-uid', email: null } });
          return { data: { subscription: { unsubscribe: () => { } } } };
        },
        signOut: async () => ({ error: null }),
        signInWithOAuth: async () => ({ error: null }),
      },
    })),
  };
});

vi.mock('localforage', () => ({
  default: {
    createInstance: vi.fn(() => ({
      getItem: vi.fn((key: string) => Promise.resolve(localStore[key] ?? null)),
      setItem: vi.fn((key: string, value: string | number | object | null) => {
        localStore[key] = value;
        return Promise.resolve(value);
      }),
      removeItem: vi.fn((key: string) => {
        delete localStore[key];
        return Promise.resolve();
      }),
    })),
  },
}));

const studyId = 'test-study';
const configSimple = testConfigSimple as StudyConfig;
const participantMetadata: ParticipantMetadata = {
  userAgent: 'test-user-agent',
  resolution: { width: 1920, height: 1080 },
  language: 'en-US',
  ip: '122.122.122.122',
};

describe.each([
  { TestEngine: SupabaseStorageEngine },
])('describe object $TestEngine', ({ TestEngine }) => {
  let storageEngine: SupabaseStorageEngine;

  beforeEach(async () => {
    storageEngine = new TestEngine(true);
    await storageEngine.connect();
    await storageEngine.initializeStudyDb(studyId);
    const sequenceArray = generateSequenceArray(configSimple);
    await storageEngine.setSequenceArray(
      sequenceArray,
    );
  });

  afterEach(async () => {
    metadataErrors.select = false;
    metadataErrors.upsert = false;
    metadataErrors.insert = false;
    metadataErrors.update = false;
    // @ts-expect-error using protected method for testing
    await storageEngine._testingReset(studyId);
    // @ts-expect-error using protected method for testing
    await storageEngine._testingReset('test-realtime-copy');
  });

  test('_pushToStorage, _getFromStorage, and _removeFromStorage work correctly', async () => {
    const sequenceArray = generateSequenceArray(configSimple);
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
    expect(storedParticipantData!.participantId).toBe(participantData.participantId);

    // @ts-expect-error using protected method for testing
    await storageEngine._pushToStorage('testBlob', 'blob', randomBuffer);
    // @ts-expect-error using protected method for testing
    const storedBlob = await storageEngine._getFromStorage('testBlob', 'blob');
    expect(storedBlob).toBeDefined();
    expect(storedBlob).toBeInstanceOf(Object);
  });

  test('mutable storage reads bypass caches while preserving SDK authorization and other requests', async () => {
    const clientFetch = vi.mocked(createClient).mock.calls.at(-1)?.[2]?.global?.fetch;
    expect(clientFetch).toBeDefined();
    const fetch = vi.fn().mockResolvedValue(new Response('{}'));
    vi.stubGlobal('fetch', fetch);
    try {
      const init = { headers: { Authorization: 'Bearer test', apikey: 'test-key' } };
      await clientFetch!('https://storage.example/storage/v1/object/revisit/study/provenance/p_trial', init);
      const request = fetch.mock.calls[0][0] as Request;
      expect(new URL(request.url).searchParams.has('__revisit_fresh')).toBe(true);
      expect(request.headers.get('Authorization')).toBe('Bearer test');
      expect(request.headers.get('apikey')).toBe('test-key');
      expect(fetch.mock.calls[0][1]).toEqual({ cache: 'no-store' });
      await clientFetch!('https://storage.example/rest/v1/revisit', init);
      expect(fetch).toHaveBeenLastCalledWith('https://storage.example/rest/v1/revisit', init);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  test('_verifyStudyDatabase throws error if not initialized', async () => {
    const uninitializedStorageEngine = new TestEngine();
    // @ts-expect-error using protected method for testing
    await expect(uninitializedStorageEngine.verifyStudyDatabase()).rejects.toThrow('Study database not initialized');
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

    const sequenceAssignment = sequenceAssignments.find((assignment) => assignment.participantId === participantId);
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
    expect(sequenceAssignments).toBeDefined();

    const sequenceAssignment = sequenceAssignments.find((assignment) => assignment.participantId === participantId);
    expect(sequenceAssignment).toBeDefined();
    expect(sequenceAssignment!.participantId).toBe(participantId);
    expect(sequenceAssignment!.completed).toBeNull();

    // @ts-expect-error using protected method for testing
    await storageEngine._completeCurrentParticipantRealtime();

    sequenceAssignments = await storageEngine.getAllSequenceAssignments(studyId);
    expect(sequenceAssignments).toBeDefined();

    const updatedSequenceAssignment = sequenceAssignments.find((assignment) => assignment.participantId === participantId);
    expect(updatedSequenceAssignment).toBeDefined();
    expect(updatedSequenceAssignment!.participantId).toBe(participantId);
    expect(updatedSequenceAssignment!.completed).toBeDefined();
    expect(updatedSequenceAssignment!.completed).toBeGreaterThanOrEqual(updatedSequenceAssignment!.createdTime);
  });

  test('_getModes returns correct modes and _setMode updates correctly', async () => {
    const modes = await storageEngine.getModes(studyId);
    expect(modes).toBeDefined();
    expect(modes.dataSharingEnabled).toBe(false);
    expect(modes.dataCollectionEnabled).toBe(true);
    expect(modes.developmentModeEnabled).toBe(true);

    await storageEngine.setMode(studyId, 'dataCollectionEnabled', false);
    const updatedModes = await storageEngine.getModes(studyId);
    expect(updatedModes).toBeDefined();
    expect(updatedModes.dataSharingEnabled).toBe(false);
    expect(updatedModes.dataCollectionEnabled).toBe(false);
    expect(updatedModes.developmentModeEnabled).toBe(true);
  });

  test('keeps both a mode change and a stage edit that overlap', async () => {
    await storageEngine.setCurrentStage(studyId, 'Pilot');

    await Promise.all([
      storageEngine.updateStage(studyId, 'Pilot', { maxParticipants: 7 }),
      storageEngine.setMode(studyId, 'dataCollectionEnabled', false),
    ]);

    expect((await storageEngine.getModes(studyId)).dataCollectionEnabled).toBe(false);
    expect((await storageEngine.getStageData(studyId)).allStages)
      .toContainEqual(expect.objectContaining({ stageName: 'Pilot', maxParticipants: 7 }));
  });

  test('stage lookup keeps the stage saved after its initial settings read', async () => {
    const designer = new SupabaseStorageEngine(true);
    await designer.connect();
    await designer.initializeStudyDb(studyId);
    const readModes = storageEngine.getModes.bind(storageEngine);
    const stageRead = vi.spyOn(storageEngine, 'getModes').mockImplementationOnce(async (id) => {
      const snapshot = await readModes(id);
      expect(snapshot.stage).toBeUndefined();
      await designer.setCurrentStage(studyId, 'LIVE');
      return snapshot;
    });

    try {
      const stageData = await storageEngine.getStageData(studyId);
      expect(stageData.currentStage.stageName).toBe('LIVE');
      expect((await designer.getModes(studyId)).stage).toEqual(stageData);
    } finally {
      stageRead.mockRestore();
    }
  });

  test('stores a study-scoped disconnect setting after administrator verification', async () => {
    expect(await storageEngine.getStorageDisconnected(studyId)).toBe(false);
    await expect(storageEngine.setStorageDisconnected(studyId, true)).rejects.toThrow('verified administrator');

    revisitRows.push({
      studyId: '',
      docId: 'user-management',
      data: {
        authentication: { isEnabled: true },
        adminUsers: { adminUsersList: [{ email: 'admin@example.com', uid: 'admin-uid' }] },
      },
    });

    await storageEngine.setStorageDisconnected(studyId, true);
    expect(await storageEngine.getStorageDisconnected(studyId)).toBe(true);
    expect(await storageEngine.getStorageDisconnected('another-study')).toBe(false);
    await storageEngine.setStorageDisconnected(studyId, false);
    expect(await storageEngine.getStorageDisconnected(studyId)).toBe(false);

    revisitRows.splice(revisitRows.findIndex((row) => row.studyId === '' && row.docId === 'user-management'), 1);
  });

  test('rejects a malformed saved storage setting', async () => {
    const prefix = import.meta.env.DEV ? 'dev-' : 'prod-';
    revisitRows.push({ studyId: `${prefix}${studyId}`, docId: 'storage', data: { disconnected: 'true' } });

    await expect(storageEngine.getStorageDisconnected(studyId)).rejects.toThrow('Invalid storage mode');
  });

  test('landing-page visibility reads and writes do not initialize modes', async () => {
    const storedBeforeRead = JSON.stringify(revisitRows);
    expect(await storageEngine.getStudyHiddenFromLandingPage(studyId)).toBe(false);
    expect(JSON.stringify(revisitRows)).toBe(storedBeforeRead);
    await storageEngine.setStudyHiddenFromLandingPage(studyId, true);
    expect(revisitRows.find((row) => row.docId === 'hideStudyFromLandingPage')?.data).toEqual({ hidden: true });
    expect(revisitRows.find((row) => row.docId === 'metadata')).toBeUndefined();
  });

  test('landing-page visibility is independent of modes and survives mode and stage updates', async () => {
    const existingModes = {
      dataCollectionEnabled: false,
      developmentModeEnabled: true,
      dataSharingEnabled: false,
    };
    // @ts-expect-error using protected method to seed an existing modes document
    await storageEngine._setModesDocument(studyId, existingModes);
    const storedBeforeRead = JSON.stringify(revisitRows);

    expect(await storageEngine.getStudyHiddenFromLandingPage(studyId)).toBe(false);
    expect(JSON.stringify(revisitRows)).toBe(storedBeforeRead);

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
    metadataErrors.select = true;
    await expect(storageEngine.getStudyHiddenFromLandingPage(studyId)).rejects.toThrow('Failed to get landing-page visibility');

    metadataErrors.select = false;
    metadataErrors.upsert = true;
    await expect(storageEngine.setStudyHiddenFromLandingPage(studyId, true)).rejects.toThrow('Failed to update landing-page visibility');
    metadataErrors.upsert = false;
    expect(await storageEngine.getStudyHiddenFromLandingPage(studyId)).toBe(false);
  });

  test('getModes rejects failed metadata initialization', async () => {
    metadataErrors.insert = true;
    await expect(storageEngine.getModes(studyId)).rejects.toThrow('Failed to update study metadata');
    metadataErrors.insert = false;
    expect(await storageEngine.getStudyHiddenFromLandingPage(studyId)).toBe(false);
    expect(await storageEngine.getModes(studyId)).toEqual({
      dataCollectionEnabled: true,
      developmentModeEnabled: true,
      dataSharingEnabled: false,
    });
  });

  test('getModes normalizes legacy settings without rewriting metadata', async () => {
    revisitRows.push({
      // @ts-expect-error using protected prefix to seed legacy metadata
      studyId: `${storageEngine.collectionPrefix}${studyId}`,
      docId: 'metadata',
      data: {
        dataCollectionEnabled: true,
        studyNavigatorEnabled: false,
        analyticsInterfacePubliclyAccessible: false,
      },
    });
    const storedBeforeRead = JSON.stringify(revisitRows);
    expect(await storageEngine.getModes(studyId)).toEqual({
      dataCollectionEnabled: true,
      developmentModeEnabled: false,
      dataSharingEnabled: false,
    });
    expect(JSON.stringify(revisitRows)).toBe(storedBeforeRead);
  });

  test('setMode toggles each ReVISit mode independently', async () => {
    const initialModes = await storageEngine.getModes(studyId);
    expect(initialModes.dataCollectionEnabled).toBe(true);
    expect(initialModes.developmentModeEnabled).toBe(true);
    expect(initialModes.dataSharingEnabled).toBe(false);

    await storageEngine.setMode(studyId, 'dataCollectionEnabled', false);
    const afterDataCollectionToggle = await storageEngine.getModes(studyId);
    expect(afterDataCollectionToggle.dataCollectionEnabled).toBe(false);
    expect(afterDataCollectionToggle.developmentModeEnabled).toBe(true);
    expect(afterDataCollectionToggle.dataSharingEnabled).toBe(false);

    await storageEngine.setMode(studyId, 'developmentModeEnabled', false);
    const afterDevelopmentToggle = await storageEngine.getModes(studyId);
    expect(afterDevelopmentToggle.dataCollectionEnabled).toBe(false);
    expect(afterDevelopmentToggle.developmentModeEnabled).toBe(false);
    expect(afterDevelopmentToggle.dataSharingEnabled).toBe(false);

    await storageEngine.setMode(studyId, 'dataSharingEnabled', true);
    const afterDataSharingToggle = await storageEngine.getModes(studyId);
    expect(afterDataSharingToggle.dataCollectionEnabled).toBe(false);
    expect(afterDataSharingToggle.developmentModeEnabled).toBe(false);
    expect(afterDataSharingToggle.dataSharingEnabled).toBe(true);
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
    expect(sanitizedModesFalse).toBeDefined();
    expect(sanitizedModesFalse).toEqual(cleanedModesFalse);
    expect(sanitizedModesFalse).not.toEqual(oldModesFalse);

    const alreadySanitizedModes = cleanupModes(cleanedModes);
    expect(alreadySanitizedModes).toBeDefined();
    expect(alreadySanitizedModes).toEqual(cleanedModes);

    const emptySanitizedModes = cleanupModes({});
    expect(emptySanitizedModes).toBeDefined();
    expect(emptySanitizedModes).toEqual({});

    const extraModes = {
      testField1: true,
      testField2: false,
    };

    const extraSanitizedModes = cleanupModes({ ...extraModes, ...oldModes });

    expect(extraSanitizedModes).toBeDefined();
    expect(extraSanitizedModes).not.toEqual(oldModes);
    expect(extraSanitizedModes).not.toEqual(cleanedModes);
    expect(extraSanitizedModes).toEqual({ ...extraModes, ...sanitizedModes });

    const mixedModes = {
      ...oldModes,
      ...cleanedModes,
    };

    const mixedSanitizedModes = cleanupModes(mixedModes);
    expect(mixedSanitizedModes).toBeDefined();
    expect(mixedSanitizedModes).toEqual(mixedModes);
  });

  /* Snapshots ----------------------------------------------------------- */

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
    const sourceExists = await storageEngine._directoryExists(source);
    expect(sourceExists).toBe(true);

    // @ts-expect-error using protected method for testing
    await storageEngine._copyDirectory(source, target);

    // @ts-expect-error using protected method for testing
    const targetExists = await storageEngine._directoryExists(target);
    expect(targetExists).toBe(true);

    // @ts-expect-error using protected method for testing
    await storageEngine._deleteDirectory(target);

    // @ts-expect-error using protected method for testing
    const targetDeleted = await storageEngine._directoryExists(target);
    expect(targetDeleted).toBe(false);
  });

  test.each([1, 1001])('_copyRealtimeData copies all %i assignments', async (assignmentCount) => {
    const targetId = 'test-realtime-copy';
    // @ts-expect-error using protected value for testing
    const source = `${storageEngine.collectionPrefix}${studyId}`;
    // @ts-expect-error using protected value for testing
    const target = `${storageEngine.collectionPrefix}test-realtime-copy`;

    const participant = await storageEngine.initializeParticipantSession({}, configSimple, participantMetadata);
    const first = revisitRows.find((row) => row.studyId === source && row.docId === `sequenceAssignment_${participant.participantId}`)!;
    for (let index = 1; index < assignmentCount; index += 1) {
      const participantId = `additional-${index.toString().padStart(4, '0')}`;
      revisitRows.push({
        ...first,
        docId: `sequenceAssignment_${participantId}`,
        data: {
          ...first.data as object, participantId, sequenceIndex: index, creationIndex: index,
        },
      });
    }

    const sourceSequenceAssignments1 = await storageEngine.getAllSequenceAssignments(studyId);
    expect(sourceSequenceAssignments1).toBeDefined();
    expect(sourceSequenceAssignments1).toHaveLength(assignmentCount);

    let targetSequenceAssignments = await storageEngine.getAllSequenceAssignments(targetId);
    expect(targetSequenceAssignments).toBeDefined();
    expect(targetSequenceAssignments.length).toBe(0);

    // @ts-expect-error using protected method for testing
    await storageEngine._copyRealtimeData(source, target);

    const sourceSequenceAssignments2 = await storageEngine.getAllSequenceAssignments(studyId);
    expect(sourceSequenceAssignments2).toBeDefined();
    expect(sourceSequenceAssignments2).toEqual(sourceSequenceAssignments1);

    targetSequenceAssignments = await storageEngine.getAllSequenceAssignments(targetId);
    expect(targetSequenceAssignments).toBeDefined();
    expect(targetSequenceAssignments).toEqual(sourceSequenceAssignments2);

    // @ts-expect-error using protected method for testing
    await storageEngine._deleteRealtimeData(target);

    targetSequenceAssignments = await storageEngine.getAllSequenceAssignments(targetId);
    expect(targetSequenceAssignments).toBeDefined();
    expect(targetSequenceAssignments.length).toBe(0);
  });

  test('_addDirectoryNameToSnapshots, _removeDirectoryNameFromSnapshots, and _changeDirectoryNameInSnapshots work correctly', async () => {
    const directoryName = 'test-directory';

    // @ts-expect-error using protected method for testing
    const snapshotData1 = await storageEngine.getSnapshots(`${storageEngine.collectionPrefix}${studyId}`);
    expect(snapshotData1).toBeDefined();
    expect(snapshotData1[directoryName]).not.toBeDefined();

    // @ts-expect-error using protected method for testing
    await storageEngine._addDirectoryNameToSnapshots(directoryName, studyId);

    const snapshotData2 = await storageEngine.getSnapshots(studyId);
    expect(snapshotData2).toBeDefined();
    expect(snapshotData2[directoryName]).toBeDefined();
    expect(snapshotData2[directoryName].name).toBe(directoryName);

    const newDirectoryName = 'renamed-directory';
    // @ts-expect-error using protected method for testing
    await storageEngine._changeDirectoryNameInSnapshots(directoryName, newDirectoryName, studyId);

    const updatedSnapshotData = await storageEngine.getSnapshots(studyId);
    expect(updatedSnapshotData).toBeDefined();
    expect(updatedSnapshotData[directoryName]).toBeDefined();
    expect(updatedSnapshotData[directoryName].name).toBe(newDirectoryName);
    expect(updatedSnapshotData[newDirectoryName]).not.toBeDefined();

    // @ts-expect-error using protected method for testing
    await storageEngine._removeDirectoryNameFromSnapshots(directoryName, studyId);

    const snapshotData3 = await storageEngine.getSnapshots(studyId);
    expect(snapshotData3).toBeDefined();
    expect(snapshotData3[directoryName]).not.toBeDefined();
  });
});
