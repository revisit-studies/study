import { expect, test, vi } from 'vitest';
import { initializeTrrack, Registry } from '@trrack/core';
import { getResumedProvenanceState } from '../../store/resumeProvenance';
import { makeSequenceAssignment, makeStudyConfig } from '../../tests/utils';
import { LocalStorageEngine } from '../engines/LocalStorageEngine';
import type { ParticipantData } from '../types';
import type { StoredAnswer, StoredProvenance } from '../../store/types';
import { createEmptyProvenance } from '../../store/provenance';
import { createGlobalStoreSubmission, GLOBAL_STORE_TASK } from '../../store/globalStoreProvenance';
import type { GlobalStoreGraph } from '../../store/globalStoreProvenance';
import type { StorageObject, StorageObjectType } from '../engines/types';

const answer: StoredAnswer = {
  identifier: 'purchase_0',
  componentName: 'purchase',
  trialOrder: '0',
  answer: { cost: 30 },
  startTime: 1,
  endTime: 10,
  incorrectAnswers: {},
  windowEvents: [],
  timedOut: false,
  helpButtonClickedCount: 0,
  parameters: {},
  correctAnswer: [],
  optionOrders: {},
  questionOrders: {},
};
const participant: ParticipantData = {
  participantId: 'participant',
  participantConfigHash: 'config',
  participantIndex: 1,
  sequence: {
    components: ['purchase'], order: 'fixed', orderPath: 'root', skip: [],
  },
  answers: {},
  searchParams: {},
  metadata: {
    userAgent: '', resolution: {}, language: '', ip: null,
  },
  rejected: false,
  participantTags: [],
  stage: 'DEFAULT',
};

class SubmissionStorage extends LocalStorageEngine {
  local = new Map<string, unknown>();

  failSnapshot = false;

  collectionEnabled = false;

  remoteWrite = vi.fn(async (_prefix: string, _type: string, _object: unknown) => undefined);

  constructor(local = new Map<string, unknown>()) {
    super(true);
    this.local = local;
    this.studyId = 'study';
    this.currentParticipantId = 'participant';
    this.participantData = structuredClone(participant);
    this.participantStore = {
      setItem: async (key: string, value: unknown) => {
        if (key.endsWith('/localParticipantData') && this.failSnapshot) throw new Error('Local storage full');
        this.local.set(key, structuredClone(value));
        return value;
      },
      getItem: async (key: string) => this.local.get(key) ?? null,
      removeItem: async (key: string) => { this.local.delete(key); },
      keys: async () => [...this.local.keys()],
    } as typeof this.participantStore;
  }

  async getModes() {
    return { dataCollectionEnabled: this.collectionEnabled, dataSharingEnabled: false, developmentModeEnabled: true };
  }

  switchParticipant() {
    this.currentParticipantId = 'next-participant';
    this.participantData = { ...structuredClone(participant), participantId: 'next-participant' };
  }

  pauseNextWrite(suffix: string) {
    const original = this.participantStore.setItem.bind(this.participantStore);
    let entered!: () => void;
    let release!: () => void;
    const paused = new Promise<void>((resolve) => { entered = resolve; });
    const gate = new Promise<void>((resolve) => { release = resolve; });
    this.participantStore.setItem = async (key, value) => {
      if (key.endsWith(suffix)) {
        this.participantStore.setItem = original;
        entered();
        await gate;
      }
      return original(key, value);
    };
    return { paused, release };
  }

  protected async _pushToStorage(prefix: string, type: string, object: unknown) { await this.remoteWrite(prefix, type, object); }
}

const submission = () => createGlobalStoreSubmission(undefined, { budget: { initialValue: 100 } }, answer, { budget: 70 }, [], {});

test('local snapshot failure leaves accepted answers and values unchanged, while a retry accepts once', async () => {
  const storage = new SubmissionStorage();
  const { graph } = submission();
  storage.failSnapshot = true;
  await expect(storage.saveGlobalStoreSubmission({ purchase_0: answer }, graph, 1, 'purchase_0', createEmptyProvenance())).rejects.toThrow('Local storage full');
  expect(storage.getCurrentParticipantDataSnapshot()?.answers).toEqual({});
  expect(storage.getCurrentParticipantDataSnapshot()?.globalStoreRevision).toBeUndefined();
  storage.failSnapshot = false;
  await storage.saveGlobalStoreSubmission({ purchase_0: answer }, graph, 1, 'purchase_0', createEmptyProvenance());
  expect(storage.getCurrentParticipantDataSnapshot()).toMatchObject({ globalVariables: { budget: 70 }, globalStoreRevision: 1, globalStoreHead: graph.current });
  expect((await storage.getProvenance(GLOBAL_STORE_TASK))?.globalStore?.current).toBe(graph.current);
  expect(storage.remoteWrite).not.toHaveBeenCalled();
});

test('collection-disabled submissions remain local and finalization locks their saved session', async () => {
  const storage = new SubmissionStorage();
  const { graph } = submission();
  await storage.saveGlobalStoreSubmission({ purchase_0: answer }, graph, 1, 'purchase_0', createEmptyProvenance());
  expect(await storage.finalizeParticipant()).toEqual({ status: 'complete' });
  expect(storage.getCurrentParticipantDataSnapshot()?.finalized).toBe(true);
  expect(storage.remoteWrite).not.toHaveBeenCalled();
  await expect(storage.saveGlobalStoreSubmission({ purchase_0: answer }, graph, 2, 'purchase_0', createEmptyProvenance())).rejects.toThrow('closed');
});

test('a queued newer graph supersedes a failed older upload and retries reuse the accepted result', async () => {
  const storage = new SubmissionStorage();
  storage.collectionEnabled = true;
  const first = submission();
  const nextAnswer = {
    ...answer, identifier: 'purchase_1', trialOrder: '1', answer: { cost: 20 },
  };
  const next = createGlobalStoreSubmission(first.graph, { budget: { initialValue: 100 } }, nextAnswer, { budget: 50 }, [], {});
  let rejectFirst!: (error: Error) => void;
  storage.remoteWrite.mockImplementationOnce(() => new Promise((_, reject) => { rejectFirst = reject; }));
  const firstWrite = storage.saveProvenance({ ...createEmptyProvenance(), globalStore: first.graph }, GLOBAL_STORE_TASK);
  await vi.waitFor(() => expect(rejectFirst).toBeDefined());
  const nextWrite = storage.saveProvenance({ ...createEmptyProvenance(), globalStore: next.graph }, GLOBAL_STORE_TASK);
  const rejected = expect(firstWrite).rejects.toThrow('Disconnected');
  rejectFirst(new Error('Disconnected'));
  await rejected;
  await nextWrite;
  await expect(storage.retryFailedWrites()).resolves.toBeUndefined();
  expect(storage.remoteWrite.mock.calls.filter((call) => call[1] === GLOBAL_STORE_TASK).at(-1)?.[2]).toMatchObject({ globalStore: { current: next.graph.current } });
});

test('a rejected local revision never appears as an accepted submission in restored history', async () => {
  const storage = new SubmissionStorage();
  const first = submission();
  await storage.saveGlobalStoreSubmission({ purchase_0: answer }, first.graph, 1, 'purchase_0', createEmptyProvenance());
  const nextAnswer = {
    ...answer, identifier: 'purchase_1', trialOrder: '1', answer: { cost: 20 },
  };
  const next = createGlobalStoreSubmission(first.graph, { budget: { initialValue: 100 } }, nextAnswer, { budget: 50 }, [], {});
  storage.failSnapshot = true;
  await expect(storage.saveGlobalStoreSubmission({ purchase_0: answer, purchase_1: nextAnswer }, next.graph, 2, 'purchase_1', createEmptyProvenance())).rejects.toThrow();
  const restored = await storage.getProvenance(GLOBAL_STORE_TASK);
  expect(restored?.globalStore?.current).toBe(first.nodeId);
  expect(restored?.globalStore?.nodes[next.nodeId]).toBeUndefined();
  expect(storage.getCurrentParticipantDataSnapshot()?.globalVariables?.budget).toBe(70);
});

test('switching participants during submission preparation cannot accept the old result into the new session', async () => {
  const storage = new SubmissionStorage();
  let finishModes!: (modes: Awaited<ReturnType<SubmissionStorage['getModes']>>) => void;
  vi.spyOn(storage, 'getModes').mockImplementationOnce(() => new Promise((resolve) => { finishModes = resolve; }));
  const { graph } = submission();
  const pending = storage.saveGlobalStoreSubmission({ purchase_0: answer }, graph, 1, 'purchase_0', createEmptyProvenance());
  storage.switchParticipant();
  finishModes({ dataCollectionEnabled: false, dataSharingEnabled: false, developmentModeEnabled: true });
  await expect(pending).rejects.toThrow('session changed');
  expect(storage.getCurrentParticipantDataSnapshot()).toMatchObject({ participantId: 'next-participant', answers: {} });
  expect(storage.getCurrentParticipantDataSnapshot()?.globalStoreRevision).toBeUndefined();
  expect(storage.local.size).toBe(0);
});

class RecoveryStorage extends SubmissionStorage {
  completed = false;

  async connect() { this.connected = true; }

  async verifyStudyDatabase() { /* The test uses in-memory participant and asset stores. */ }

  async getCurrentParticipantId() { return this.currentParticipantId!; }

  protected async _getSequenceAssignment() { return makeSequenceAssignment({ completed: this.completed ? 1 : null }); }

  protected async _completeCurrentParticipantRealtime() { this.completed = true; }

  protected async _runWithLock<T>(_key: string, operation: () => Promise<T>) { return operation(); }
}

class RemoteRecoveryStorage extends RecoveryStorage {
  remote = new Map<string, unknown>();

  remoteRead = vi.fn(async (key: string): Promise<unknown> => this.remote.get(key) ?? null);

  cacheWrite = vi.fn(async (_prefix: string, _type: string) => undefined);

  remoteWrite = vi.fn(async (prefix: string, type: string, object: unknown) => { this.remote.set(`${prefix}/${type}`, structuredClone(object)); return undefined; });

  protected async _getFromStorage<T extends StorageObjectType>(prefix: string, type: T): Promise<StorageObject<T> | null> {
    return await this.remoteRead(`${prefix}/${type}`) as StorageObject<T> | null;
  }

  protected async _cacheStorageObject(prefix = '', type = '') { await this.cacheWrite(prefix, type); }
}

class InterleavedStorage extends RemoteRecoveryStorage {
  jobs: (() => Promise<void>)[] = [];

  manual = true;

  resume(snapshot: ParticipantData) { this.participantData = structuredClone(snapshot); }

  protected async _runWithLock<T>(_key: string, operation: () => Promise<T>): Promise<T> {
    if (!this.manual) return operation();
    return new Promise<T>((resolve, reject) => {
      this.jobs.push(async () => {
        try { resolve(await operation()); } catch (error) { reject(error); }
      });
    });
  }

  async runNext() { await this.jobs.shift()?.(); }
}

class SerializedStorage extends RemoteRecoveryStorage {
  private participantLock: Promise<void> = Promise.resolve();

  protected async _runWithLock<T>(_key: string, operation: () => Promise<T>): Promise<T> {
    const pending = this.participantLock.then(operation);
    this.participantLock = pending.then(() => undefined, () => undefined);
    return pending;
  }
}

test.each([0, 1])('a superseded revision %s tag write does not report a false save conflict', async (revision) => {
  const storage = new SerializedStorage();
  storage.collectionEnabled = true;
  storage.remote.set('participants/participant/participantData', structuredClone(participant));
  let release!: () => void;
  let started!: () => void;
  const entered = new Promise<void>((resolve) => { started = resolve; });
  const gate = new Promise<void>((resolve) => { release = resolve; });
  let firstParticipantWrite = true;
  storage.remoteWrite.mockImplementation(async (prefix, type, value) => {
    if (type === 'participantData' && firstParticipantWrite) {
      firstParticipantWrite = false;
      started();
      await gate;
    }
    storage.remote.set(`${prefix}/${type}`, structuredClone(value));
    return undefined;
  });
  const errors = vi.fn();
  storage.subscribeToParticipantDataWriteErrors(errors);
  const initialTags = storage.addParticipantTags(['initial']);
  await entered;
  let tagged!: Promise<unknown>;
  const queueTag = async () => {
    tagged = storage.addParticipantTags(['next-block']).catch((error) => error);
    await vi.waitFor(() => expect(storage.getCurrentParticipantDataSnapshot()?.participantTags).toContain('next-block'));
  };
  if (revision === 0) await queueTag();
  const first = submission();
  await storage.saveGlobalStoreSubmission({ purchase_0: answer }, first.graph, 1, 'purchase_0', createEmptyProvenance());
  if (revision === 1) await queueTag();
  await storage.updateParticipantMetadata({ ...participant.metadata, ip: '127.0.0.99' });
  const later = {
    ...answer, identifier: 'purchase_1', trialOrder: '1', answer: { cost: 20 },
  };
  const second = createGlobalStoreSubmission(first.graph, { budget: 100 }, later, { budget: 50 }, [], {});
  await storage.saveGlobalStoreSubmission({ purchase_0: answer, purchase_1: later }, second.graph, 2, 'purchase_1', createEmptyProvenance());
  release();
  await initialTags;
  const tagResult = await tagged;
  await storage.flushPendingParticipantData();
  expect(errors).not.toHaveBeenCalled();
  expect(tagResult).toBeUndefined();
  expect(storage.remote.get('participants/participant/participantData')).toMatchObject({
    globalStoreRevision: 2,
    globalStoreHead: second.graph.current,
    participantTags: ['initial', 'next-block'],
    metadata: { ip: '127.0.0.99' },
    answers: { purchase_0: answer, purchase_1: later },
  });
});

async function cachedRecovery() {
  const original = new RecoveryStorage();
  const retained = { ...createEmptyProvenance(), stimulus: initializeTrrack({ registry: Registry.create(), initialState: { visit: 1 } }).graph.backend };
  const first = createGlobalStoreSubmission(undefined, { budget: 100 }, answer, { budget: 70 }, [], retained);
  await original.saveGlobalStoreSubmission({ purchase_0: answer }, first.graph, 1, 'purchase_0', retained);
  const storage = new RemoteRecoveryStorage(original.local);
  storage.collectionEnabled = true;
  storage.remote.set('participants/participant/participantData', structuredClone(participant));
  return { storage, first, retained };
}

function revisedPurchase(graph: GlobalStoreGraph, retained: StoredProvenance, cost: number) {
  const trrack = initializeTrrack({ registry: Registry.create(), initialState: {} });
  trrack.importObject(structuredClone(retained.stimulus!));
  trrack.record({
    label: 'Purchase', eventType: 'purchase', state: { cost }, sideEffects: { do: [], undo: [] },
  });
  const provenance = { ...retained, stimulus: trrack.graph.backend };
  const revisedAnswer = { ...answer, answer: { cost } };
  return { provenance, revisedAnswer, graph: createGlobalStoreSubmission(graph, { budget: 100 }, revisedAnswer, { budget: 100 - cost }, [], provenance).graph };
}

test.each(['submission', 'recovery'] as const)('an interleaved %s cannot overwrite the winning submission interaction nodes', async (mode) => {
  const { storage, first, retained } = await cachedRecovery();
  const snapshot = [...storage.local].find(([key]) => key.endsWith('/localParticipantData'))![1] as ParticipantData;
  const a = new InterleavedStorage(new Map(storage.local));
  const b = new InterleavedStorage(new Map(storage.local));
  a.remote = storage.remote;
  b.remote = storage.remote;
  a.collectionEnabled = true;
  b.collectionEnabled = true;
  a.resume(snapshot);
  b.resume(snapshot);
  a.remote.set('participants/participant/participantData', snapshot);
  a.remote.set(`provenance/participant/${GLOBAL_STORE_TASK}`, { ...createEmptyProvenance(), globalStore: first.graph });
  a.remote.set('provenance/participant/purchase_0', retained);
  const winning = revisedPurchase(first.graph, retained, 10);
  await a.saveGlobalStoreSubmission({ purchase_0: winning.revisedAnswer }, winning.graph, 2, 'purchase_0', winning.provenance);
  if (mode === 'submission') {
    const competing = revisedPurchase(first.graph, retained, 20);
    await b.saveGlobalStoreSubmission({ purchase_0: competing.revisedAnswer }, competing.graph, 2, 'purchase_0', competing.provenance);
  } else {
    const initializing = b.initializeParticipantSession({}, makeStudyConfig(), participant.metadata);
    // Finish the locked startup read before interleaving the recovered uploads.
    await vi.waitFor(() => expect(b.jobs.length).toBeGreaterThan(0));
    await b.runNext();
    await initializing;
  }
  await vi.waitFor(() => { expect(a.jobs.length).toBeGreaterThan(0); expect(b.jobs.length).toBeGreaterThan(0); });
  // Alternate complete lock acquisitions, the ordering that previously split matching graphs.
  await a.runNext();
  await b.runNext();
  await a.runNext();
  await b.runNext();
  a.manual = false;
  b.manual = false;
  await Promise.allSettled([a.flushPendingParticipantData(), b.flushPendingParticipantData()]);
  expect(a.remote.get(`provenance/participant/${GLOBAL_STORE_TASK}`)).toMatchObject({ globalStore: { current: winning.graph.current } });
  const uploaded = a.remote.get('provenance/participant/purchase_0') as typeof retained;
  expect(uploaded.stimulus!.nodes[winning.provenance.stimulus.current]).toBeDefined();
});

test('an older bundle cannot clear a newer visit pending trial asset', async () => {
  const { storage, first, retained } = await cachedRecovery();
  const a = new InterleavedStorage(new Map(storage.local));
  a.remote = storage.remote;
  a.collectionEnabled = true;
  const snapshot = [...storage.local].find(([key]) => key.endsWith('/localParticipantData'))![1] as ParticipantData;
  a.resume(snapshot);
  a.remote.set('participants/participant/participantData', snapshot);
  a.remote.set(`provenance/participant/${GLOBAL_STORE_TASK}`, { ...createEmptyProvenance(), globalStore: first.graph });
  const earlier = revisedPurchase(first.graph, retained, 10);
  const later = revisedPurchase(earlier.graph, earlier.provenance, 5);
  await a.saveGlobalStoreSubmission({ purchase_0: earlier.revisedAnswer }, earlier.graph, 2, 'purchase_0', earlier.provenance);
  await a.saveGlobalStoreSubmission({ purchase_0: later.revisedAnswer }, later.graph, 3, 'purchase_0', later.provenance);
  await vi.waitFor(() => expect(a.jobs.length).toBeGreaterThan(0));
  await a.runNext();
  await vi.waitFor(() => expect(a.jobs.length).toBeGreaterThan(0));
  // A recovery of the now-published earlier boundary may replace unreferenced future nodes.
  a.remote.set('provenance/participant/purchase_0', earlier.provenance);
  await a.runNext();
  a.manual = false;
  await a.flushPendingParticipantData();
  const uploaded = a.remote.get('provenance/participant/purchase_0') as typeof retained;
  expect(uploaded.stimulus!.nodes[later.provenance.stimulus.current]).toBeDefined();
  expect(a.remote.get('participants/participant/participantData')).toMatchObject({ globalStoreHead: later.graph.current });
});

test.each(['newer', 'conflicting', 'finalized'] as const)('cached recovery adopts %s remote progress and discards stale local trial provenance without uploading', async (kind) => {
  const { storage, first, retained: original } = await cachedRecovery();
  const retained = { ...createEmptyProvenance(), stimulus: initializeTrrack({ registry: Registry.create(), initialState: { visit: 2 } }).graph.backend };
  const revisedAnswer = { ...answer, answer: { cost: 10 } };
  const revised = createGlobalStoreSubmission(kind === 'newer' ? first.graph : undefined, { budget: 100 }, revisedAnswer, { budget: 90 }, [], retained);
  const selected = kind === 'finalized' ? first.graph : revised.graph;
  const remote = {
    ...participant, answers: { purchase_0: kind === 'finalized' ? answer : revisedAnswer }, globalStoreRevision: kind === 'newer' ? 2 : 1, globalStoreHead: selected.current, globalVariables: { budget: kind === 'finalized' ? 70 : 90 }, finalized: kind === 'finalized',
  };
  storage.remote.set('participants/participant/participantData', remote);
  storage.remote.set(`provenance/participant/${GLOBAL_STORE_TASK}`, { ...createEmptyProvenance(), globalStore: selected });
  storage.remote.set('provenance/participant/purchase_0', kind === 'finalized' ? original : retained);
  expect(await storage.initializeParticipantSession({}, makeStudyConfig(), participant.metadata)).toEqual(remote);
  await storage.flushPendingParticipantData();
  expect(await storage.getProvenance('purchase_0')).toEqual(kind === 'finalized' ? original : retained);
  expect(storage.remoteWrite).not.toHaveBeenCalled();
});

test('newer cached acceptance still recovers its uploads when cloud progress is behind', async () => {
  const { storage, first } = await cachedRecovery();
  expect((await storage.initializeParticipantSession({}, makeStudyConfig(), participant.metadata)).globalStoreRevision).toBe(1);
  expect(await storage.finalizeParticipant()).toEqual({ status: 'complete' });
  expect(storage.remote.get('participants/participant/participantData')).toMatchObject({ globalStoreRevision: 1, globalStoreHead: first.graph.current });
  expect(storage.remote.get(`provenance/participant/${GLOBAL_STORE_TASK}`)).toMatchObject({ globalStore: { current: first.graph.current } });
  expect(storage.cacheWrite).not.toHaveBeenCalled();
});

test('retained trial provenance can retry after this browser accepts and publishes a later trial', async () => {
  const { storage, first, retained } = await cachedRecovery();
  await storage.initializeParticipantSession({}, makeStudyConfig(), participant.metadata);
  await storage.flushPendingParticipantData();
  await vi.waitFor(() => expect(storage.remote.has('provenance/participant/purchase_0')).toBe(true));
  storage.remote.delete('provenance/participant/purchase_0');
  storage.remoteWrite.mockImplementation(async (prefix, type, object) => {
    if (type === 'purchase_0') throw new Error('Trial temporarily offline');
    storage.remote.set(`${prefix}/${type}`, structuredClone(object));
    return undefined;
  });
  await expect(storage.saveProvenance(retained, 'purchase_0')).rejects.toThrow('temporarily offline');
  storage.remoteWrite.mockImplementation(async (prefix, type, object) => {
    storage.remote.set(`${prefix}/${type}`, structuredClone(object));
    return undefined;
  });
  const laterAnswer = {
    ...answer, identifier: 'purchase_1', trialOrder: '1', answer: { cost: 20 },
  };
  const next = createGlobalStoreSubmission(first.graph, { budget: 100 }, laterAnswer, { budget: 50 }, [], retained);
  await storage.saveGlobalStoreSubmission({ purchase_0: answer, purchase_1: laterAnswer }, next.graph, 2, 'purchase_1', retained);
  await storage.flushPendingParticipantData();
  await vi.waitFor(() => expect(storage.remote.get(`provenance/participant/${GLOBAL_STORE_TASK}`)).toMatchObject({ globalStore: { current: next.graph.current } }));
  await expect(storage.retryFailedWrites()).resolves.toBeUndefined();
  expect(storage.remote.get('provenance/participant/purchase_0')).toEqual(retained);
});

test('a failed trial bundle does not publish its projection and a later acceptance retries all required trial assets', async () => {
  const { storage, first, retained } = await cachedRecovery();
  storage.remoteWrite.mockImplementation(async (prefix, type, object) => {
    if (type === 'purchase_0') throw new Error('Trial upload offline');
    storage.remote.set(`${prefix}/${type}`, structuredClone(object));
    return undefined;
  });
  await storage.initializeParticipantSession({}, makeStudyConfig(), participant.metadata);
  expect((await storage.finalizeParticipant()).status).toBe('error');
  expect(storage.remote.get(`provenance/participant/${GLOBAL_STORE_TASK}`)).toBeUndefined();
  expect(storage.remote.get('participants/participant/participantData')).not.toHaveProperty('globalStoreHead');
  storage.remoteWrite.mockImplementation(async (prefix, type, object) => {
    storage.remote.set(`${prefix}/${type}`, structuredClone(object));
    return undefined;
  });
  const later = {
    ...answer, identifier: 'purchase_1', trialOrder: '1', answer: { cost: 20 },
  };
  const next = createGlobalStoreSubmission(first.graph, { budget: 100 }, later, { budget: 50 }, [], retained);
  await storage.saveGlobalStoreSubmission({ purchase_0: answer, purchase_1: later }, next.graph, 2, 'purchase_1', retained);
  await storage.retryFailedWrites();
  expect(await storage.finalizeParticipant()).toEqual({ status: 'complete' });
  expect(storage.remote.get('provenance/participant/purchase_0')).toEqual(retained);
  expect(storage.remote.get('provenance/participant/purchase_1')).toEqual(retained);
  expect(storage.remote.get(`provenance/participant/${GLOBAL_STORE_TASK}`)).toMatchObject({ globalStore: { current: next.graph.current } });
});

test('answers queued behind a slow upload are not published if their global-store history fails in the meantime', async () => {
  const { storage, first, retained } = await cachedRecovery();
  let releaseFirst!: () => void;
  const gate = new Promise<void>((resolve) => { releaseFirst = resolve; });
  let historyOffline = false;
  let historyFailures = 0;
  storage.remoteWrite.mockImplementation(async (prefix, type, object) => {
    if (type === GLOBAL_STORE_TASK && historyOffline) {
      historyFailures += 1;
      throw new Error('History offline');
    }
    if (type === 'participantData') await gate;
    storage.remote.set(`${prefix}/${type}`, structuredClone(object));
    return undefined;
  });
  await storage.initializeParticipantSession({}, makeStudyConfig(), participant.metadata);
  const firstUpload = storage.flushPendingParticipantData();
  await vi.waitFor(() => expect(storage.remoteWrite).toHaveBeenCalledWith(expect.anything(), 'participantData', expect.anything()));

  historyOffline = true;
  const later = {
    ...answer, identifier: 'purchase_1', trialOrder: '1', answer: { cost: 20 },
  };
  const next = createGlobalStoreSubmission(first.graph, { budget: 100 }, later, { budget: 50 }, [], retained);
  await storage.saveGlobalStoreSubmission({ purchase_0: answer, purchase_1: later }, next.graph, 2, 'purchase_1', retained);
  const secondUpload = expect(storage.flushPendingParticipantData()).rejects.toThrow('History offline');
  await vi.waitFor(() => expect(historyFailures).toBeGreaterThan(0));
  await new Promise((resolve) => { setTimeout(resolve, 0); });
  releaseFirst();
  await firstUpload;
  await secondUpload;

  expect(storage.remote.get('participants/participant/participantData')).toMatchObject({ globalStoreRevision: 1 });
});

test.each(['data collection is turned off', 'another tab completes the study'])('a failed global-store save does not stop the participant from finishing after %s', async (change) => {
  const { storage } = await cachedRecovery();
  storage.remoteWrite.mockRejectedValue(new Error('Offline'));
  await storage.initializeParticipantSession({}, makeStudyConfig(), participant.metadata);
  expect((await storage.finalizeParticipant()).status).toBe('error');

  if (change === 'data collection is turned off') storage.collectionEnabled = false;
  else storage.completed = true;

  expect(await storage.finalizeParticipant()).toEqual({ status: 'complete' });
  expect(storage.getCurrentParticipantDataSnapshot()?.finalized).toBe(true);
});

test('recovery cannot publish cached progress when the remote read fails', async () => {
  const { storage } = await cachedRecovery();
  storage.remoteRead.mockRejectedValue(new Error('Offline'));
  await expect(storage.initializeParticipantSession({}, makeStudyConfig(), participant.metadata)).rejects.toThrow('Offline');
  expect(storage.remoteWrite).not.toHaveBeenCalled();
  expect([...storage.local.values()].some((value) => (value as ParticipantData)?.globalStoreRevision === 1)).toBe(true);
});

test('a remote advance after initialization blocks queued participant and history retries', async () => {
  const { storage, first, retained } = await cachedRecovery();
  storage.remoteWrite.mockRejectedValue(new Error('Offline'));
  await storage.initializeParticipantSession({}, makeStudyConfig(), participant.metadata);
  await expect(storage.flushPendingParticipantData()).rejects.toThrow('Offline');
  const next = createGlobalStoreSubmission(first.graph, { budget: 100 }, { ...answer, answer: { cost: 10 } }, { budget: 90 }, [], retained);
  const remote = { ...participant, globalStoreRevision: 2, globalStoreHead: next.graph.current };
  storage.remote.set('participants/participant/participantData', remote);
  storage.remote.set(`provenance/participant/${GLOBAL_STORE_TASK}`, { ...createEmptyProvenance(), globalStore: next.graph });
  storage.remoteWrite.mockReset();
  await expect(storage.retryFailedWrites()).rejects.toThrow(/newer|another|reload/i);
  expect(storage.remoteWrite).not.toHaveBeenCalled();
});

test('newer uploaded history protects its trial assets before the participant snapshot is published', async () => {
  const { storage, first, retained } = await cachedRecovery();
  const next = createGlobalStoreSubmission(first.graph, { budget: 100 }, { ...answer, answer: { cost: 10 } }, { budget: 90 }, [], retained);
  storage.remote.set('participants/participant/participantData', { ...participant, globalStoreRevision: 1, globalStoreHead: first.graph.current });
  storage.remote.set(`provenance/participant/${GLOBAL_STORE_TASK}`, { ...createEmptyProvenance(), globalStore: next.graph });
  await storage.initializeParticipantSession({}, makeStudyConfig(), participant.metadata);
  await expect(storage.flushPendingParticipantData()).rejects.toThrow(/newer|another|reload/i);
  await expect(storage.saveProvenance(retained, 'purchase_0')).rejects.toThrow(/newer|another|reload/i);
  expect(storage.remoteWrite).not.toHaveBeenCalled();
});

test.each([
  ['metadata', false], ['metadata', true], ['submission', false], ['submission', true],
] as const)('%s finishing last preserves metadata and accepted progress with collection=%s', async (delayed, collectionEnabled) => {
  const storage = new RecoveryStorage();
  storage.collectionEnabled = collectionEnabled;
  const { graph } = submission();
  const pause = storage.pauseNextWrite(delayed === 'metadata' ? '/localParticipantData' : '/localProvenance/purchase_0');
  const metadata = { ...participant.metadata, ip: '127.0.0.99' };
  const saveMetadata = () => storage.updateParticipantMetadata(metadata);
  const saveSubmission = () => storage.saveGlobalStoreSubmission({ purchase_0: answer }, graph, 1, 'purchase_0', createEmptyProvenance());
  const first = delayed === 'metadata' ? saveMetadata() : saveSubmission();
  await pause.paused;
  const second = delayed === 'metadata' ? saveSubmission() : saveMetadata();
  // Let the unblocked operation finish its in-memory writes before releasing the first.
  await new Promise((resolve) => { setTimeout(resolve, 0); });
  pause.release();
  await Promise.all([first, second]);
  const expected = {
    metadata, answers: { purchase_0: answer }, globalStoreRevision: 1, globalStoreHead: graph.current,
  };
  expect(storage.getCurrentParticipantDataSnapshot()).toMatchObject(expected);
  const cached = [...storage.local].find(([key]) => key.endsWith('/localParticipantData'))![1];
  expect(cached).toMatchObject(expected);
  if (collectionEnabled) {
    await storage.flushPendingParticipantData();
    expect(storage.remoteWrite.mock.calls.filter((call) => call[1] === 'participantData').at(-1)?.[2]).toMatchObject(expected);
  }
});

test.each(['draft', 'submission'])('a delayed %s write cannot replace accepted answers with Check Answer progress', async (delayed) => {
  const storage = new RecoveryStorage();
  storage.collectionEnabled = true;
  const { graph } = submission();
  const pause = storage.pauseNextWrite(delayed === 'draft' ? '/localParticipantData' : '/localProvenance/purchase_0');
  const draft = { ...answer, answer: { cost: 10 }, endTime: -1 };
  const saveDraft = () => storage.saveAnswers({ purchase_0: draft });
  const saveSubmission = () => storage.saveGlobalStoreSubmission({ purchase_0: answer }, graph, 1, 'purchase_0', createEmptyProvenance());
  const first = delayed === 'draft' ? saveDraft() : saveSubmission();
  await pause.paused;
  const second = delayed === 'draft' ? saveSubmission() : saveDraft();
  await new Promise((resolve) => { setTimeout(resolve, 0); });
  pause.release();
  await Promise.all([first, second]);
  const expected = { answers: { purchase_0: answer }, globalStoreRevision: 1 };
  expect(storage.getCurrentParticipantDataSnapshot()).toMatchObject(expected);
  expect([...storage.local].find(([key]) => key.endsWith('/localParticipantData'))![1]).toMatchObject(expected);
  await storage.flushPendingParticipantData();
  expect(storage.remoteWrite.mock.calls.filter((call) => call[1] === 'participantData').at(-1)?.[2]).toMatchObject(expected);
});

test.each(['tag', 'submission'])('a delayed %s write preserves automatic block tags and accepted progress', async (delayed) => {
  const storage = new RecoveryStorage();
  storage.collectionEnabled = true;
  const { graph } = submission();
  const pause = storage.pauseNextWrite(delayed === 'tag' ? '/localParticipantData' : '/localProvenance/purchase_0');
  const saveTags = () => storage.addParticipantTags(['block-id']);
  const saveSubmission = () => storage.saveGlobalStoreSubmission({ purchase_0: answer }, graph, 1, 'purchase_0', createEmptyProvenance());
  const first = delayed === 'tag' ? saveTags() : saveSubmission();
  await pause.paused;
  const second = delayed === 'tag' ? saveSubmission() : saveTags();
  await new Promise((resolve) => { setTimeout(resolve, 0); });
  pause.release();
  await Promise.all([first, second]);
  const expected = { participantTags: ['block-id'], answers: { purchase_0: answer }, globalStoreRevision: 1 };
  expect(storage.getCurrentParticipantDataSnapshot()).toMatchObject(expected);
  expect([...storage.local].find(([key]) => key.endsWith('/localParticipantData'))![1]).toMatchObject(expected);
  await storage.flushPendingParticipantData();
  expect(storage.remoteWrite.mock.calls.filter((call) => call[1] === 'participantData').at(-1)?.[2]).toMatchObject(expected);
});

test('regression: finalization drains an in-flight metadata cache write before completing', async () => {
  const storage = new RemoteRecoveryStorage();
  storage.collectionEnabled = true;
  storage.remote.set('participants/participant/participantData', structuredClone(participant));
  const { graph } = submission();
  await storage.saveGlobalStoreSubmission({ purchase_0: answer }, graph, 1, 'purchase_0', createEmptyProvenance());
  await storage.flushPendingParticipantData();
  const errors = vi.fn();
  storage.subscribeToParticipantDataWriteErrors(errors);
  const metadata = { ...participant.metadata, ip: '192.0.2.1' };
  const pause = storage.pauseNextWrite('/localParticipantData');
  vi.useFakeTimers();
  const updating = storage.updateParticipantMetadata(metadata);
  await pause.paused;
  const finishing = storage.finalizeParticipant();
  try {
    await vi.advanceTimersByTimeAsync(0);
    expect(storage.completed).toBe(false);
  } finally {
    pause.release();
    try {
      await updating;
      await vi.runAllTimersAsync();
      await finishing;
    } finally {
      vi.useRealTimers();
    }
  }
  expect(await finishing).toEqual({ status: 'complete' });
  await expect(storage.flushPendingParticipantData()).resolves.toBeUndefined();
  expect(storage.remote.get('participants/participant/participantData')).toMatchObject({ metadata, globalStoreRevision: 1 });
  expect(errors).not.toHaveBeenCalled();
});

test.each(['metadata', 'finalization'])('a delayed %s write preserves accepted progress and respects completed metadata', async (delayed) => {
  const storage = new RecoveryStorage();
  const { graph } = submission();
  await storage.saveGlobalStoreSubmission({ purchase_0: answer }, graph, 1, 'purchase_0', createEmptyProvenance());
  const pause = storage.pauseNextWrite('/localParticipantData');
  const metadata = { ...participant.metadata, ip: '127.0.0.99' };
  const saveMetadata = () => storage.updateParticipantMetadata(metadata);
  const finalize = () => storage.finalizeParticipant();
  const first = delayed === 'metadata' ? saveMetadata() : finalize();
  await pause.paused;
  const second = delayed === 'metadata' ? finalize() : saveMetadata();
  await new Promise((resolve) => { setTimeout(resolve, 0); });
  pause.release();
  await Promise.all([first, second]);
  const expected = {
    metadata: delayed === 'metadata' ? metadata : participant.metadata,
    finalized: true,
    answers: { purchase_0: answer },
    globalStoreRevision: 1,
  };
  expect(storage.getCurrentParticipantDataSnapshot()).toMatchObject(expected);
  expect([...storage.local].find(([key]) => key.endsWith('/localParticipantData'))![1]).toMatchObject(expected);
});

test('queued local updates cannot write into a replacement participant session', async () => {
  const storage = new RecoveryStorage();
  const { graph } = submission();
  const pause = storage.pauseNextWrite('/localProvenance/purchase_0');
  const submissionWrite = storage.saveGlobalStoreSubmission({ purchase_0: answer }, graph, 1, 'purchase_0', createEmptyProvenance());
  await pause.paused;
  const metadataWrite = storage.updateParticipantMetadata({ ...participant.metadata, ip: '127.0.0.99' });
  const results = Promise.allSettled([submissionWrite, metadataWrite]);
  await new Promise((resolve) => { setTimeout(resolve, 0); });
  storage.switchParticipant();
  pause.release();
  expect((await results).map((result) => result.status)).toEqual(['rejected', 'rejected']);
  expect(storage.getCurrentParticipantDataSnapshot()).toMatchObject({ participantId: 'next-participant', metadata: participant.metadata, answers: {} });
});

test('reload restores failed uploads for accepted history, including invalidated trials, before completion', async () => {
  const storage = new RecoveryStorage();
  storage.collectionEnabled = true;
  storage.remoteWrite.mockRejectedValue(new Error('Offline'));
  const retained = { ...createEmptyProvenance(), stimulus: initializeTrrack({ registry: Registry.create(), initialState: {} }).graph.backend };
  const definitions = { budget: { initialValue: 100 } };
  const first = createGlobalStoreSubmission(undefined, definitions, answer, { budget: 70 }, [], retained);
  await storage.saveGlobalStoreSubmission({ purchase_0: answer }, first.graph, 1, 'purchase_0', retained);
  const laterAnswer = {
    ...answer, identifier: 'purchase_1', trialOrder: '1', answer: { cost: 20 },
  };
  const later = createGlobalStoreSubmission(first.graph, definitions, laterAnswer, { budget: 50 }, [], retained);
  await storage.saveGlobalStoreSubmission({ purchase_0: answer, purchase_1: laterAnswer }, later.graph, 2, 'purchase_1', retained);
  const revisedAnswer = { ...answer, answer: { cost: 10 } };
  const revised = createGlobalStoreSubmission(later.graph, definitions, revisedAnswer, { budget: 90 }, [], retained);
  await storage.saveGlobalStoreSubmission({ purchase_0: revisedAnswer }, revised.graph, 3, 'purchase_0', retained);
  expect((await storage.finalizeParticipant()).status).toBe('error');

  const reloaded = new RecoveryStorage(storage.local);
  reloaded.collectionEnabled = true;
  reloaded.remoteWrite.mockRejectedValue(new Error('Still offline'));
  const restored = await reloaded.initializeParticipantSession({}, makeStudyConfig(), participant.metadata);
  expect(restored.globalStoreHead).toBe(revised.graph.current);
  expect((await reloaded.finalizeParticipant()).status).toBe('error');
  expect(reloaded.completed).toBe(false);
  reloaded.remoteWrite.mockResolvedValue(undefined);
  await reloaded.retryFailedWrites();
  expect(await reloaded.finalizeParticipant()).toEqual({ status: 'complete' });
  expect(reloaded.completed).toBe(true);
  const writes = reloaded.remoteWrite.mock.calls;
  expect(writes.filter((call) => call[1] === GLOBAL_STORE_TASK).at(-1)?.[2]).toMatchObject({ globalStore: { current: revised.graph.current } });
  expect(writes.some((call) => call[1] === 'purchase_0')).toBe(true);
  expect(writes.some((call) => call[1] === 'purchase_1')).toBe(true);
});

test('recovered local acceptance republishes participant data before normal finalization without a manual retry', async () => {
  const storage = new RecoveryStorage();
  storage.collectionEnabled = true;
  storage.remoteWrite.mockRejectedValue(new Error('Offline'));
  const retained = { ...createEmptyProvenance(), stimulus: initializeTrrack({ registry: Registry.create(), initialState: {} }).graph.backend };
  const { graph } = createGlobalStoreSubmission(undefined, { budget: { initialValue: 100 } }, answer, { budget: 70 }, [], retained);
  await storage.saveGlobalStoreSubmission({ purchase_0: answer }, graph, 1, 'purchase_0', retained);
  expect((await storage.finalizeParticipant()).status).toBe('error');
  const reloaded = new RecoveryStorage(storage.local);
  reloaded.collectionEnabled = true;
  await reloaded.initializeParticipantSession({}, makeStudyConfig(), participant.metadata);
  expect(await reloaded.finalizeParticipant()).toEqual({ status: 'complete' });
  expect(reloaded.remoteWrite.mock.calls.find((call) => call[1] === 'participantData')?.[2]).toMatchObject({
    globalStoreHead: graph.current, globalStoreRevision: 1, answers: { purchase_0: answer },
  });
});

test('independent legacy graphs remain replayable across three visits and global-store finalization', async () => {
  const { storage, first, retained } = await cachedRecovery();
  await storage.initializeParticipantSession({}, makeStudyConfig(), participant.metadata);
  await storage.flushPendingParticipantData();
  const visits = [retained.stimulus!];
  let globalGraph = first.graph;
  for (const visit of [2, 3]) {
    const stimulus = initializeTrrack({ registry: Registry.create(), initialState: { visit } }).graph.backend;
    visits.push(structuredClone(stimulus));
    const fresh = { ...createEmptyProvenance(), stimulus };
    const revisedAnswer = { ...answer, answer: { cost: visit * 10 } };
    globalGraph = createGlobalStoreSubmission(globalGraph, { budget: 100 }, revisedAnswer, { budget: 100 - visit * 10 }, [], fresh).graph;
    // Each visit must finish saving before the next one starts.
    // eslint-disable-next-line no-await-in-loop
    await storage.saveGlobalStoreSubmission({ purchase_0: revisedAnswer }, globalGraph, visit, 'purchase_0', fresh);
    // eslint-disable-next-line no-await-in-loop
    await expect(storage.flushPendingParticipantData()).resolves.toBeUndefined();
  }
  expect(await storage.finalizeParticipant()).toEqual({ status: 'complete' });
  const saved = storage.remote.get('provenance/participant/purchase_0') as StoredProvenance;
  visits.forEach((visit, index) => {
    expect(getResumedProvenanceState({ ...saved.stimulus!, current: visit.current })).toEqual({ visit: index + 1 });
  });
});

test('a missing historical source rejects a revision before accepting its answers', async () => {
  const { storage, first } = await cachedRecovery();
  await storage.initializeParticipantSession({}, makeStudyConfig(), participant.metadata);
  await storage.flushPendingParticipantData();
  const missing = initializeTrrack({ registry: Registry.create(), initialState: { visit: 2 } }).graph.backend;
  const changed = { ...answer, answer: { cost: 60 } };
  const second = createGlobalStoreSubmission(first.graph, { budget: 100 }, changed, { budget: 40 }, [], { stimulus: missing });
  await expect(storage.saveGlobalStoreSubmission({ purchase_0: changed }, second.graph, 2, 'purchase_0', createEmptyProvenance()))
    .rejects.toThrow('The accepted interaction state is missing.');
  expect(storage.getCurrentParticipantDataSnapshot()).toMatchObject({ globalStoreRevision: 1, answers: { purchase_0: answer } });
});

test('a cloud download outage does not prevent local acceptance of a self-contained submission', async () => {
  const storage = new RemoteRecoveryStorage();
  storage.collectionEnabled = true;
  storage.remoteRead.mockRejectedValue(new Error('Cloud download unavailable'));
  const { graph } = submission();
  await expect(storage.saveGlobalStoreSubmission({ purchase_0: answer }, graph, 1, 'purchase_0', createEmptyProvenance()))
    .resolves.toBeUndefined();
  expect(storage.getCurrentParticipantDataSnapshot()).toMatchObject({ globalStoreRevision: 1, answers: { purchase_0: answer } });
  await expect(storage.flushPendingParticipantData()).rejects.toThrow('Cloud download unavailable');
});

test('a caller without a local trial asset downloads the historical graph before accepting a fresh visit', async () => {
  const { storage, first } = await cachedRecovery();
  await storage.initializeParticipantSession({}, makeStudyConfig(), participant.metadata);
  await storage.flushPendingParticipantData();
  const resumed = new InterleavedStorage();
  resumed.manual = false;
  resumed.collectionEnabled = true;
  resumed.remote = storage.remote;
  resumed.resume(storage.getCurrentParticipantDataSnapshot()!);
  const fresh = { ...createEmptyProvenance(), stimulus: initializeTrrack({ registry: Registry.create(), initialState: { visit: 2 } }).graph.backend };
  const second = createGlobalStoreSubmission(first.graph, { budget: 100 }, answer, { budget: 70 }, [], fresh);
  await resumed.saveGlobalStoreSubmission({ purchase_0: answer }, second.graph, 2, 'purchase_0', fresh);
  expect(resumed.remoteRead).toHaveBeenCalledWith('provenance/participant/purchase_0');
  await expect(resumed.flushPendingParticipantData()).resolves.toBeUndefined();
});
