import {
  expect, test, beforeEach, describe,
  afterEach,
  vi,
} from 'vitest';
import { initializeTrrack, Registry } from '@trrack/core';
import { ParticipantMetadata, StudyConfig } from '../../parser/types';
import testConfigSimple from './testConfigSimple.json';
import testConfigSimple2 from './testConfigSimple2.json';
import { generateSequenceArray } from '../../utils/handleRandomSequences';
import { hash } from '../engines/utils/storageEngineHelpers';
import { Sequence, StoredAnswer, TrrackedProvenance } from '../../store/types';
import { LocalStorageEngine } from '../engines/LocalStorageEngine';
import {
  SequenceAssignment, StorageEngine, StorageObject, StorageObjectType, getBetweenSubjectsCombinationKey,
} from '../engines/types';
import { filterSequenceByCondition } from '../../utils/handleConditionLogic';
import { getParticipantDataStatus } from '../participantStatus';
import { ParticipantData } from '../types';
import { createEmptyProvenance } from '../../store/provenance';
import { createGlobalStoreSubmission, GLOBAL_STORE_TASK } from '../../store/globalStoreProvenance';

const studyId = 'test-study';
const configSimple = testConfigSimple as StudyConfig;
const configSimple2 = testConfigSimple2 as StudyConfig;
const participantMetadata: ParticipantMetadata = {
  userAgent: 'test-user-agent',
  resolution: { width: 1920, height: 1080 },
  language: 'en-US',
  ip: '122.122.122.122',
};

const conditionalLatinSquareConfig: StudyConfig = {
  $schema: 'https://raw.githubusercontent.com/revisit-studies/study/v3.1.0/src/parser/StudyConfigSchema.json',
  studyMetadata: {
    title: 'Conditional Latin Square Test',
    version: '1.0.0',
    authors: ['Test Author'],
    description: 'A study config for testing conditional latin square balancing.',
    date: '2026-04-08',
    organizations: ['Test Organization'],
  },
  uiConfig: {
    contactEmail: 'test@test.com',
    logoPath: '',
    withProgressBar: true,
    withSidebar: true,
    numSequences: 1000,
  },
  components: {
    intro: {
      type: 'questionnaire',
      response: [],
    },
    colorA: {
      type: 'questionnaire',
      response: [],
    },
    colorB: {
      type: 'questionnaire',
      response: [],
    },
    colorC: {
      type: 'questionnaire',
      response: [],
    },
    colorD: {
      type: 'questionnaire',
      response: [],
    },
  },
  sequence: {
    order: 'fixed',
    components: [
      'intro',
      {
        id: 'color',
        conditional: true,
        order: 'latinSquare',
        components: ['colorA', 'colorB', 'colorC', 'colorD'],
      },
    ],
  },
};

function getConditionalBlockOrder(sequence: Sequence, condition: string): string[] {
  const filteredSequence = filterSequenceByCondition(sequence, condition);
  const conditionalBlock = filteredSequence.components.find(
    (component): component is Sequence => typeof component !== 'string' && component.id === condition,
  );

  if (!conditionalBlock) {
    throw new Error(`Conditional block "${condition}" not found in sequence`);
  }

  return conditionalBlock.components as string[];
}

function makeStoredAnswer(identifier: string, endTime: number): StoredAnswer {
  return {
    answer: { response: `answer-${endTime}` },
    identifier,
    componentName: 'intro',
    trialOrder: '0',
    incorrectAnswers: {},
    startTime: endTime - 10,
    endTime,
    windowEvents: [],
    timedOut: false,
    helpButtonClickedCount: 0,
    parameters: {},
    correctAnswer: [],
    optionOrders: {},
    questionOrders: {},
  };
}

class DelayedLocalStorageEngine extends LocalStorageEngine {
  private holdParticipantDataWrite = false;

  private releaseParticipantDataWrite: (() => void) | null = null;

  private participantDataWriteHeld = Promise.resolve();

  private resolveParticipantDataWriteHeld: (() => void) | null = null;

  private holdAssetUpload = false;

  private failHeldAssetUpload = false;

  private releaseAssetUpload: (() => void) | null = null;

  private assetUploadHeld = Promise.resolve();

  private audioSizes = new Map<string, number>();

  private resolveAssetUploadHeld: (() => void) | null = null;

  private failRealtimeCompletionAttempts = 0;

  constructor(testing: boolean = false) {
    super(testing);
    this.participantDataWriteDelayMs = 0;
  }

  holdNextParticipantDataWrite() {
    this.holdParticipantDataWrite = true;
    this.participantDataWriteHeld = new Promise<void>((resolve) => {
      this.resolveParticipantDataWriteHeld = resolve;
    });
  }

  releaseHeldParticipantDataWrite() {
    this.releaseParticipantDataWrite?.();
    this.releaseParticipantDataWrite = null;
  }

  waitForHeldParticipantDataWrite() {
    return this.participantDataWriteHeld;
  }

  holdNextAssetUpload(options: { fail?: boolean } = {}) {
    this.holdAssetUpload = true;
    this.failHeldAssetUpload = options.fail ?? false;
    this.assetUploadHeld = new Promise<void>((resolve) => {
      this.resolveAssetUploadHeld = resolve;
    });
  }

  releaseHeldAssetUpload() {
    this.releaseAssetUpload?.();
    this.releaseAssetUpload = null;
  }

  audioSize(participantId: string, task: string) {
    return this.audioSizes.get(`audio/${participantId}/${task}`);
  }

  waitForHeldAssetUpload() {
    return this.assetUploadHeld;
  }

  failNextRealtimeCompletionAttempt() {
    this.failRealtimeCompletionAttempts += 1;
  }

  protected override async _pushToStorage<T extends StorageObjectType>(
    prefix: string,
    type: T,
    objectToUpload: StorageObject<T>,
  ) {
    const isParticipantDataWrite = type === 'participantData' && prefix.startsWith('participants/');
    const isAssetUpload = objectToUpload instanceof Blob
      && (prefix.startsWith('audio/') || prefix.startsWith('screenRecording/') || prefix.startsWith('webcamRecording/'));

    if (isParticipantDataWrite && this.holdParticipantDataWrite) {
      this.holdParticipantDataWrite = false;
      this.resolveParticipantDataWriteHeld?.();
      this.resolveParticipantDataWriteHeld = null;
      await new Promise<void>((resolve) => {
        this.releaseParticipantDataWrite = resolve;
      });
    }

    if (isAssetUpload && this.holdAssetUpload) {
      const shouldFail = this.failHeldAssetUpload;
      this.holdAssetUpload = false;
      this.failHeldAssetUpload = false;
      this.resolveAssetUploadHeld?.();
      this.resolveAssetUploadHeld = null;

      await new Promise<void>((resolve, reject) => {
        this.releaseAssetUpload = () => {
          this.releaseAssetUpload = null;

          if (shouldFail) {
            reject(new Error('Asset upload failed'));
            return;
          }

          resolve();
        };
      });
    }

    if (isAssetUpload) {
      if (prefix.startsWith('audio/')) this.audioSizes.set(`${prefix}/${type}`, objectToUpload.size);
      return;
    }

    await super._pushToStorage(prefix, type, objectToUpload);
  }

  protected override async _completeCurrentParticipantRealtime() {
    if (this.failRealtimeCompletionAttempts > 0) {
      this.failRealtimeCompletionAttempts -= 1;
      throw new Error('Realtime completion update failed');
    }

    await super._completeCurrentParticipantRealtime();
  }
}

class FailingParticipantDataLocalStorageEngine extends LocalStorageEngine {
  private failNextParticipantDataWrite = false;

  private failNextProvenanceDataWrite = false;

  private failNextProgressDataWrite = false;

  constructor(testing: boolean = false) {
    super(testing);
    this.participantDataWriteDelayMs = 0;
  }

  failNextWrite() {
    this.failNextParticipantDataWrite = true;
  }

  failNextProvenanceWrite() {
    this.failNextProvenanceDataWrite = true;
  }

  failNextProgressWrite() {
    this.failNextProgressDataWrite = true;
  }

  getPersistedParticipantData(participantId: string) {
    return this._getFromStorage(`participants/${participantId}`, 'participantData');
  }

  protected override async _pushToStorage<T extends StorageObjectType>(
    prefix: string,
    type: T,
    objectToUpload: StorageObject<T>,
  ) {
    const isParticipantDataWrite = type === 'participantData' && prefix.startsWith('participants/');
    const isProvenanceWrite = prefix.startsWith('provenance/');
    if (isParticipantDataWrite && this.failNextParticipantDataWrite) {
      this.failNextParticipantDataWrite = false;
      throw new Error('Participant data upload failed');
    }
    if (isProvenanceWrite && this.failNextProvenanceDataWrite) {
      this.failNextProvenanceDataWrite = false;
      throw new Error('Provenance upload failed');
    }

    return super._pushToStorage(prefix, type, objectToUpload);
  }

  protected override async _updateSequenceAssignmentFields(
    participantId: string,
    updatedFields: Partial<SequenceAssignment>,
  ) {
    if (this.failNextProgressDataWrite) {
      this.failNextProgressDataWrite = false;
      throw new Error('Progress update failed');
    }

    return super._updateSequenceAssignmentFields(participantId, updatedFields);
  }
}

/** Fails every upload whose path starts with `offline`, and records the paths that succeed. */
class FlakyUploadLocalStorageEngine extends LocalStorageEngine {
  offline: string | undefined;

  uploaded: string[] = [];

  private databaseCheckFails = false;

  constructor(testing: boolean = false) {
    super(testing);
    this.participantDataWriteDelayMs = 0;
  }

  /** Keep saved answers waiting in this browser, as they do for a few seconds before each upload. */
  holdAnswers() {
    this.participantDataWriteDelayMs = 60_000;
  }

  async checkDatabase() {
    await this.verifyStudyDatabase();
  }

  failNextDatabaseCheck() {
    this.databaseCheckFails = true;
    // Expire the last successful check so the next write checks again.
    // @ts-expect-error reaching the throttled check directly
    this.__throttleVerifyStudyDatabase.cancel();
  }

  async getStoredParticipant(participantId: string) {
    return await this._getFromStorage(`participants/${participantId}`, 'participantData') as ParticipantData;
  }

  private async upload(path: string, write: () => Promise<void>) {
    if (this.offline !== undefined && path.startsWith(this.offline)) throw new Error('Upload failed');
    await write();
    this.uploaded.push(path);
  }

  protected override async _verifyStudyDatabase() {
    if (this.databaseCheckFails) {
      this.databaseCheckFails = false;
      throw new Error('Database check failed');
    }
    await super._verifyStudyDatabase();
  }

  protected override async _pushToStorage<T extends StorageObjectType>(prefix: string, type: T, objectToUpload: StorageObject<T>) {
    await this.upload(`${prefix}_${type}`, () => super._pushToStorage(prefix, type, objectToUpload));
  }

  protected override async _updateSequenceAssignmentFields(participantId: string, updatedFields: Partial<SequenceAssignment>) {
    await this.upload('progress', () => super._updateSequenceAssignmentFields(participantId, updatedFields));
  }
}

describe.each([
  { TestEngine: LocalStorageEngine },
])('describe object $TestEngine', ({ TestEngine }) => {
  let storageEngine: StorageEngine;
  let sequenceArray: Sequence[];

  // Before test harness
  beforeEach(async () => {
    // Reset the storage engine before each test
    storageEngine = new TestEngine(true);
    await storageEngine.connect();
    await storageEngine.initializeStudyDb(studyId);
    sequenceArray = await generateSequenceArray(configSimple);
    await storageEngine.setSequenceArray(
      sequenceArray,
    );
  });

  afterEach(async () => {
    // @ts-expect-error using protected method for testing
    await storageEngine._testingReset(studyId);
  });

  // saveConfig and getAllConfigsFromHash tests
  test('blocks undoing a fully unkeyed legacy rejection while auto-timeout is enabled', async () => {
    await storageEngine.setCurrentStage(studyId, 'LEGACY', '#00AAFF');
    await storageEngine.initializeParticipantSession({}, configSimple, participantMetadata, 'legacy-restored');
    const assignment = (await storageEngine.getSequenceAssignment(studyId, 'legacy-restored'))!;
    delete assignment.sequenceKey;
    delete assignment.sequenceIndex;
    // @ts-expect-error Seed a fully unkeyed legacy assignment.
    await storageEngine._createSequenceAssignment('legacy-restored', assignment);
    await storageEngine.rejectParticipant('legacy-restored', 'review');
    await storageEngine.setAutoTimeoutMinutes(studyId, 1);
    const upload = vi.spyOn(storageEngine as unknown as { _pushToStorage: typeof storageEngine['_pushToStorage'] }, '_pushToStorage');
    await expect(storageEngine.undoRejectParticipant('legacy-restored')).rejects.toThrow('Create and activate a new stage');
    expect(upload).not.toHaveBeenCalled();
    expect((await storageEngine.getSequenceAssignment(studyId, 'legacy-restored'))?.rejected).toBe(true);
    expect((await storageEngine.getParticipantData('legacy-restored'))?.rejected).toMatchObject({ reason: 'review' });
    await storageEngine.setAutoTimeoutMinutes(studyId, undefined);
    await storageEngine.undoRejectParticipant('legacy-restored');
    expect((await storageEngine.getSequenceAssignment(studyId, 'legacy-restored'))?.rejected).toBe(false);
    expect((await storageEngine.getParticipantData('legacy-restored'))?.rejected).toBe(false);
  });

  test('requires a fresh stage for fully unkeyed legacy assignments', async () => {
    await storageEngine.setCurrentStage(studyId, 'LEGACY', '#00AAFF');
    const existing = await storageEngine.initializeParticipantSession({}, configSimple, participantMetadata, 'legacy-order');
    const assignment = (await storageEngine.getSequenceAssignment(studyId, existing.participantId))!;
    delete assignment.sequenceKey;
    delete assignment.sequenceIndex;
    // @ts-expect-error Seed a fully unkeyed legacy record without reading answers.
    await storageEngine._createSequenceAssignment(existing.participantId, assignment);
    await expect(storageEngine.setAutoTimeoutMinutes(studyId, 1)).rejects.toThrow('Create and activate a new stage');
    expect((await storageEngine.getModes(studyId)).autoTimeoutMinutes).toBeUndefined();
    await storageEngine.setMode(studyId, 'dataCollectionEnabled', false);
    await storageEngine.setAutoTimeoutMinutes(studyId, 1);
    await expect(storageEngine.setMode(studyId, 'dataCollectionEnabled', true)).rejects.toThrow('Create and activate a new stage');
    expect((await storageEngine.getModes(studyId)).dataCollectionEnabled).toBe(false);
    await storageEngine.setAutoTimeoutMinutes(studyId, undefined);
    await storageEngine.setMode(studyId, 'dataCollectionEnabled', true);
    // @ts-expect-error Simulate a setting persisted by an older version.
    await storageEngine._setModesDocument(studyId, { ...await storageEngine.getModes(studyId), stage: await storageEngine.getStageData(studyId), autoTimeoutMinutes: 1 });
    // Shell activates the deployed config before resuming saved participants.
    await storageEngine.saveConfig({ ...configSimple, studyMetadata: { ...configSimple.studyMetadata, title: 'Updated title' } });
    await storageEngine.saveConfig(configSimple);
    await storageEngine.setSequenceArray(generateSequenceArray(configSimple));
    // The newcomer is admitted, but the sweep refuses to time out the legacy row.
    await expect(storageEngine.initializeParticipantSession({}, configSimple, participantMetadata, 'newcomer')).resolves.toMatchObject({ participantId: 'newcomer' });
    await expect(storageEngine.releaseExpiredAssignments()).rejects.toThrow('Create and activate a new stage');
    expect((await storageEngine.getSequenceAssignment(studyId, existing.participantId))?.autoTimedOutAt).toBeUndefined();
    await expect(storageEngine.initializeParticipantSession({}, configSimple, participantMetadata, existing.participantId)).resolves.toMatchObject({ participantId: existing.participantId });
    await storageEngine.setAutoTimeoutMinutes(studyId, undefined);
    await storageEngine.setCurrentStage(studyId, 'FRESH', '#00FFAA');
    await storageEngine.setAutoTimeoutMinutes(studyId, 1);
    await expect(storageEngine.initializeParticipantSession({}, configSimple, participantMetadata, 'fresh-newcomer')).resolves.toMatchObject({ participantId: 'fresh-newcomer' });
    await expect(storageEngine.setCurrentStage(studyId, 'LEGACY', '#00AAFF')).rejects.toThrow('Create and activate a new stage');
  });

  test.each([
    { numSequences: 2, legacy: false },
    { numSequences: 8, legacy: false },
    { numSequences: 2, legacy: true },
  ])('replaces a timed-out Latin-square order ($numSequences rows, legacy: $legacy)', async ({ numSequences, legacy }) => {
    const config: StudyConfig = {
      ...configSimple,
      uiConfig: { ...configSimple.uiConfig, numSequences },
      betweenSubjects: [],
      components: { ...configSimple.components, secondComponent: configSimple.components.testComponent },
      sequence: { order: 'latinSquare', components: ['testComponent', 'secondComponent'] },
    };
    await storageEngine.saveConfig(config);
    const prepared = generateSequenceArray(config);
    await storageEngine.setSequenceArray(prepared);
    await storageEngine.setCurrentStage(studyId, 'LIMITED', '#00AAFF', 2);
    await storageEngine.initializeParticipantSession({}, config, participantMetadata, 'completed-order');
    expect(await storageEngine.finalizeParticipant()).toEqual({ status: 'complete' });
    if (legacy) {
      const assignment = (await storageEngine.getSequenceAssignment(studyId, 'completed-order'))!;
      delete assignment.sequenceKey;
      // @ts-expect-error Seed a completed legacy assignment without a row key.
      await storageEngine._createSequenceAssignment('completed-order', assignment);
    }
    const expired = await storageEngine.initializeParticipantSession({}, config, participantMetadata, 'expired-order');
    // @ts-expect-error protected backend mutation
    await storageEngine._markSequenceAssignmentTimedOut(expired.participantId, Date.now());
    const replacement = await storageEngine.initializeParticipantSession({}, config, participantMetadata, 'replacement-order');
    expect(replacement.sequence.components).toEqual(expired.sequence.components);
    expect(await storageEngine.finalizeParticipant()).toEqual({ status: 'complete' });
    await storageEngine.initializeParticipantSession({}, config, participantMetadata, expired.participantId);
    expect(await storageEngine.finalizeParticipant()).toEqual({ status: 'complete' });
    expect((await storageEngine.getSequenceAssignment(studyId, expired.participantId))?.rejected).toBe(false);
    // @ts-expect-error Verify that late completion does not reclaim capacity.
    const allocation = await storageEngine.getStageAllocation('LIMITED');
    expect(allocation.count).toBe(2);
    if (!legacy) expect(Object.values(allocation.rowCounts).sort()).toEqual([1, 1]);
  });

  test('an automatic timeout winning during manual timeout upload preserves late completion', async () => {
    await storageEngine.initializeParticipantSession({}, configSimple, participantMetadata, 'auto-expired');
    // @ts-expect-error protected upload boundary
    const upload = storageEngine._pushToStorage.bind(storageEngine);
    vi.spyOn(storageEngine as unknown as { _pushToStorage: typeof storageEngine['_pushToStorage'] }, '_pushToStorage').mockImplementationOnce(async (path, type, data) => {
      // @ts-expect-error protected backend mutation
      await storageEngine._markSequenceAssignmentTimedOut('auto-expired', Date.now());
      return upload(path, type, data);
    });
    await storageEngine.timeoutParticipant('auto-expired');
    const assignment = await storageEngine.getSequenceAssignment(studyId, 'auto-expired');
    expect(assignment?.autoTimedOutAt).toBeDefined();
    expect(assignment?.rejected).toBe(false);
    expect((await storageEngine.getParticipantData('auto-expired'))?.rejected).toBe(false);
    expect(await storageEngine.finalizeParticipant()).toEqual({ status: 'complete' });
    // Explicit rejection remains available for a participant whose allocation timed out.
    await storageEngine.rejectParticipant('auto-expired', 'Explicit rejection');
    expect((await storageEngine.getSequenceAssignment(studyId, 'auto-expired'))?.rejected).toBe(true);
  });

  test('saveConfig and getAllConfigsFromHash work correctly', async () => {
    const configHash = await hash(JSON.stringify(configSimple));
    await storageEngine.saveConfig(configSimple);

    let storedHashes = await storageEngine.getAllConfigsFromHash([configHash], studyId);
    expect(Object.keys(storedHashes).length).toBe(1);
    expect(storedHashes[configHash]).toBeDefined();
    expect(storedHashes[configHash]).toEqual(configSimple);

    // Save a new config with a different hash
    const configComplexHash = await hash(JSON.stringify(configSimple2));
    await storageEngine.saveConfig(configSimple2);
    storedHashes = await storageEngine.getAllConfigsFromHash([configHash, configComplexHash], studyId);
    expect(Object.keys(storedHashes).length).toBe(2);
    expect(storedHashes[configComplexHash]).toBeDefined();
    expect(storedHashes[configComplexHash]).toEqual(configSimple2);
  });

  test('saveConfig skips storage writes when the config hash is unchanged', async () => {
    await storageEngine.saveConfig(configSimple);

    const pushSpy = vi.spyOn(
      storageEngine as unknown as {
        _pushToStorage: StorageEngine['_pushToStorage'];
      },
      '_pushToStorage',
    );
    const deleteSpy = vi.spyOn(
      storageEngine as unknown as {
        _deleteFromStorage: StorageEngine['_deleteFromStorage'];
      },
      '_deleteFromStorage',
    );
    const setHashSpy = vi.spyOn(
      storageEngine as unknown as {
        _setCurrentConfigHash: StorageEngine['_setCurrentConfigHash'];
      },
      '_setCurrentConfigHash',
    );

    await storageEngine.saveConfig(configSimple);

    expect(pushSpy).not.toHaveBeenCalled();
    expect(deleteSpy).not.toHaveBeenCalled();
    expect(setHashSpy).not.toHaveBeenCalled();
  });

  test('saveConfig checks the existing blob without scanning assignments when the hash is unchanged', async () => {
    await storageEngine.saveConfig(configSimple);
    const configHash = await hash(JSON.stringify(configSimple));
    const getFromStorageSpy = vi.spyOn(
      storageEngine as unknown as { _getFromStorage: (...args: unknown[]) => Promise<unknown> },
      '_getFromStorage',
    );
    const assignmentsSpy = vi.spyOn(storageEngine, 'getAllSequenceAssignments');

    await storageEngine.saveConfig(configSimple);

    // The background check that the active config's object still exists.
    expect(getFromStorageSpy).toHaveBeenCalledExactlyOnceWith(`configs/${configHash}`, 'config', studyId);
    expect(assignmentsSpy).not.toHaveBeenCalled();
  });

  test('saving the active config skips the study-wide lock', async () => {
    await expect(storageEngine.saveConfig(configSimple)).resolves.toBe(true);
    const lockSpy = vi.spyOn(
      storageEngine as unknown as { _runWithLock: (...args: unknown[]) => Promise<unknown> },
      '_runWithLock',
    );

    await expect(storageEngine.saveConfig(configSimple)).resolves.toBe(false);

    expect(lockSpy).not.toHaveBeenCalled();
  });

  test('saving a changed config activates it under the lock', async () => {
    await storageEngine.saveConfig(configSimple);
    const lockSpy = vi.spyOn(
      storageEngine as unknown as { _runWithLock: (...args: unknown[]) => Promise<unknown> },
      '_runWithLock',
    );

    await expect(storageEngine.saveConfig(configSimple2)).resolves.toBe(true);

    expect(lockSpy).toHaveBeenCalledTimes(1);
    expect(await storageEngine.getCurrentConfigHash(studyId)).toBe(await hash(JSON.stringify(configSimple2)));
  });

  test('regression: saving an unchanged config repairs its missing active blob', async () => {
    await storageEngine.saveConfig(configSimple);
    const configHash = await hash(JSON.stringify(configSimple));
    // @ts-expect-error remove the archived blob while retaining the active pointer
    await storageEngine._deleteFromStorage(`configs/${configHash}`, 'config');

    // The repair runs after startup's fast path returns, off the participant's critical path.
    await expect(storageEngine.saveConfig(configSimple)).resolves.toBe(false);

    await vi.waitFor(async () => {
      expect((await storageEngine.getAllConfigsFromHash([configHash], studyId))[configHash]).toEqual(configSimple);
    });
    expect(await storageEngine.getCurrentConfigHash(studyId)).toBe(configHash);
  });

  test.each(['finalized cache', 'newer unuploaded cache', 'missing participant cache'] as const)(
    'regression: reopening a completed session reconciles its %s without publishing',
    async (cache) => {
      const definitions = { budget: { initialValue: 100 } };
      const config: StudyConfig = { ...configSimple, globalVariables: definitions };
      const { participantId } = await storageEngine.initializeParticipantSession({}, config, participantMetadata);
      const answer = { ...makeStoredAnswer('testComponent_0', 10), componentName: 'testComponent', answer: { cost: 30 } };
      const provenance = createEmptyProvenance();
      const first = createGlobalStoreSubmission(undefined, definitions, answer, { budget: 70 }, [], provenance);
      await storageEngine.saveGlobalStoreSubmission({ testComponent_0: answer }, first.graph, 1, 'testComponent_0', provenance);
      await storageEngine.flushPendingParticipantData();
      const stale = new TestEngine(true);
      await stale.connect();
      await stale.initializeStudyDb(studyId);
      await stale.initializeParticipantSession({}, config, participantMetadata, participantId);
      await stale.flushPendingParticipantData();
      expect(await storageEngine.finalizeParticipant()).toEqual({ status: 'complete' });

      if (cache === 'newer unuploaded cache') {
        const edited = { ...answer, answer: { cost: 60 } };
        const revised = createGlobalStoreSubmission(first.graph, definitions, edited, { budget: 40 }, [], provenance);
        await stale.saveGlobalStoreSubmission({ testComponent_0: edited }, revised.graph, 2, 'testComponent_0', provenance);
        await expect(stale.flushPendingParticipantData()).rejects.toThrow('completed');
      } else if (cache === 'missing participant cache') {
        // @ts-expect-error simulate a browser missing only its participant cache
        await storageEngine.removeCachedParticipantDataSnapshot(participantId);
      }

      const resumed = new TestEngine(true);
      await resumed.connect();
      await resumed.initializeStudyDb(studyId);
      const writes = vi.spyOn(resumed as unknown as { _pushToStorage: StorageEngine['_pushToStorage'] }, '_pushToStorage');
      const restored = await resumed.initializeParticipantSession({}, config, participantMetadata, participantId);
      await resumed.updateParticipantMetadata({ ...restored.metadata, ip: '192.0.2.1' });
      await resumed.addParticipantTags(['late-block']);
      expect(await resumed.finalizeParticipant()).toEqual({ status: 'complete' });
      expect(restored).toMatchObject({
        answers: { testComponent_0: answer }, globalStoreRevision: 1, finalized: true, participantTags: [],
      });
      expect(await resumed.getProvenance(GLOBAL_STORE_TASK)).toMatchObject({ globalStore: { current: first.graph.current } });
      expect(writes).not.toHaveBeenCalled();
      expect(resumed.getCurrentParticipantDataSnapshot()?.metadata).toEqual(participantMetadata);
    },
  );

  test.each(['submission', 'answers', 'global provenance', 'trial provenance', 'unsubmitted trial provenance'] as const)(
    'regression: another open session cannot publish %s after completion',
    async (publication) => {
      const definitions = { budget: { initialValue: 100 } };
      const config: StudyConfig = { ...configSimple, globalVariables: definitions };
      const { participantId } = await storageEngine.initializeParticipantSession({}, config, participantMetadata);
      const second = new TestEngine(true);
      const openSecondSession = async () => {
        await second.connect();
        await second.initializeStudyDb(studyId);
        await second.initializeParticipantSession({}, config, participantMetadata, participantId);
        await second.flushPendingParticipantData();
      };
      if (publication === 'unsubmitted trial provenance') await openSecondSession();
      const answer = { ...makeStoredAnswer('testComponent_0', 10), componentName: 'testComponent', answer: { cost: 30 } };
      const trrack = initializeTrrack({ registry: Registry.create(), initialState: { cost: 30 } });
      const provenance = { ...createEmptyProvenance(), stimulus: structuredClone(trrack.graph.backend) };
      const first = createGlobalStoreSubmission(undefined, definitions, answer, { budget: 70 }, [], provenance);
      await storageEngine.saveGlobalStoreSubmission({ testComponent_0: answer }, first.graph, 1, 'testComponent_0', provenance);
      await storageEngine.flushPendingParticipantData();

      if (publication !== 'unsubmitted trial provenance') await openSecondSession();
      expect(await storageEngine.finalizeParticipant()).toEqual({ status: 'complete' });
      expect(await storageEngine.finalizeParticipant()).toEqual({ status: 'complete' });

      const observer = new TestEngine(true);
      await observer.connect();
      await observer.initializeStudyDb(studyId);
      const persisted = await observer.getParticipantData(participantId);
      const originalHistory = await observer.getProvenance(GLOBAL_STORE_TASK, participantId, true);
      trrack.record({
        label: 'Edit', state: { cost: 60 }, eventType: 'edit', sideEffects: { do: [], undo: [] },
      });
      const revisedProvenance = { ...provenance, stimulus: trrack.graph.backend };
      const revisedAnswer = { ...answer, answer: { cost: 60 } };
      const revised = createGlobalStoreSubmission(first.graph, definitions, revisedAnswer, { budget: 40 }, [], revisedProvenance);

      if (publication === 'submission') {
        await second.saveGlobalStoreSubmission({ testComponent_0: revisedAnswer }, revised.graph, 2, 'testComponent_0', revisedProvenance);
        await expect(second.flushPendingParticipantData()).rejects.toThrow('completed');
      } else if (publication === 'answers') {
        await second.saveAnswers({ testComponent_0: revisedAnswer });
        await expect(second.flushPendingParticipantData()).rejects.toThrow('completed');
      } else {
        const task = publication === 'global provenance' ? GLOBAL_STORE_TASK : 'testComponent_0';
        const asset = publication === 'global provenance' ? { ...createEmptyProvenance(), globalStore: revised.graph } : revisedProvenance;
        await expect(second.saveProvenance(asset, task)).rejects.toThrow('completed');
      }

      expect(await observer.getParticipantData(participantId)).toEqual(persisted);
      expect(await observer.getProvenance(GLOBAL_STORE_TASK, participantId, true)).toEqual(originalHistory);
      expect(await observer.getProvenance('testComponent_0', participantId, true)).toEqual(provenance);
      expect(await observer.getParticipantCompletionStatus(participantId)).toBe(true);
      await expect(storageEngine.retryFailedWrites()).resolves.toBeUndefined();
    },
  );

  test('getCurrentParticipantId returns the current participant ID', async () => {
    const participantSession = await storageEngine.initializeParticipantSession({}, configSimple, participantMetadata);
    const { participantId } = participantSession;

    const currentParticipantId = await storageEngine.getCurrentParticipantId();
    expect(currentParticipantId).toBe(participantId);
  });

  test('getCurrentParticipantId returns value even if no participant session is initialized', async () => {
    const currentParticipantId = await storageEngine.getCurrentParticipantId();
    expect(currentParticipantId).toBeDefined();
  });

  test('peekCurrentParticipantId returns persisted IDs without creating a new one', async () => {
    expect(await storageEngine.peekCurrentParticipantId(studyId)).toBeUndefined();

    const participantSession = await storageEngine.initializeParticipantSession({}, configSimple, participantMetadata);

    expect(await storageEngine.peekCurrentParticipantId(studyId)).toBe(participantSession.participantId);
  });

  test('hasExistingParticipant finds the participants getCurrentParticipantId would reuse', async () => {
    expect(await storageEngine.hasExistingParticipant(studyId)).toBe(false);
    expect(await storageEngine.hasExistingParticipant(studyId, 'url-participant')).toBe(true);

    // A URL ID stays in memory without being stored, and is reused.
    await storageEngine.getCurrentParticipantId('url-participant');
    expect(await storageEngine.peekCurrentParticipantId(studyId)).toBeUndefined();
    expect(await storageEngine.hasExistingParticipant(studyId)).toBe(true);
  });

  // clearCurrentParticipantId tested in rejectParticipant test

  test('clearCurrentParticipantId forgets a study this engine was not initialized for', async () => {
    const participantSession = await storageEngine.initializeParticipantSession({}, configSimple, participantMetadata);
    expect(await storageEngine.peekCurrentParticipantId(studyId)).toBe(participantSession.participantId);

    const freshEngine = new TestEngine(true);
    await freshEngine.connect();
    await freshEngine.clearCurrentParticipantId(studyId);

    expect(await storageEngine.peekCurrentParticipantId(studyId)).toBeUndefined();
  });

  // _getSequence tested in rejectParticipant test

  // initializeParticipantSession test
  test('initializeParticipantSession makes data', async () => {
    const participantSession = await storageEngine.initializeParticipantSession({}, configSimple, participantMetadata);

    const participantId = await storageEngine.getCurrentParticipantId();
    expect(participantId).toBeDefined();

    const participantData = await storageEngine.getParticipantData(participantId);
    expect(participantData).toBeDefined();
    expect(participantData).toEqual(participantSession);
    expect(participantData!.participantId).toBe(participantId);
    expect(participantData!.participantId).toBe(participantSession.participantId);
    expect(participantData!.participantConfigHash).toEqual(await hash(JSON.stringify(configSimple)));
    expect(participantData!.sequence).toEqual(sequenceArray[0]);
    expect(participantData!.participantIndex).toEqual(1);
    expect(participantData!.answers).toEqual({});
    expect(participantData!.searchParams).toEqual({});
    expect(participantData!.conditions).toBeUndefined();
    expect(participantData!.metadata).toEqual(participantMetadata);
    expect(participantData!.rejected).toBe(false);
    expect(participantData!.participantTags).toEqual([]);
  });

  test.each([false, true])('concurrent duplicate rejection reserves one vacancy (legacy: %s)', async (legacy) => {
    await storageEngine.initializeParticipantSession({}, configSimple, participantMetadata, 'original');
    await storageEngine.flushPendingParticipantData();
    await storageEngine.rejectParticipant('original', 'review');
    await storageEngine.initializeParticipantSession({}, configSimple, participantMetadata, 'replacement');
    await storageEngine.flushPendingParticipantData();
    if (legacy) {
      const replacement = (await storageEngine.getAllSequenceAssignments(studyId))
        .find((assignment) => assignment.participantId === 'replacement')!;
      delete replacement.claimedParticipantId;
      // @ts-expect-error protected storage boundary
      await storageEngine._createSequenceAssignment('replacement', replacement, false);
    }
    await Promise.all([
      storageEngine.rejectParticipant('replacement', 'review'),
      storageEngine.rejectParticipant('replacement', 'review'),
    ]);
    await storageEngine.initializeParticipantSession({}, configSimple, participantMetadata, 'next-a');
    await storageEngine.initializeParticipantSession({}, configSimple, participantMetadata, 'next-b');
    const assignments = await storageEngine.getAllSequenceAssignments(studyId);
    expect(assignments.find((assignment) => assignment.participantId === 'replacement')?.reusableSequenceIndex).toBe(1);
    expect(assignments.find((assignment) => assignment.participantId === 'next-a')?.sequenceIndex).toBe(0);
    expect(assignments.find((assignment) => assignment.participantId === 'next-b')?.sequenceIndex).toBe(1);
  });

  test('undo rejection returns an unused replacement slot exactly once', async () => {
    const rows = [
      { ...sequenceArray[0], parameters: { row: 'first' } },
      { ...sequenceArray[0], parameters: { row: 'second' } },
    ];
    await storageEngine.setSequenceArray(rows);
    await storageEngine.initializeParticipantSession({}, configSimple, participantMetadata, 'original');
    await storageEngine.rejectParticipant('original', 'review');
    await storageEngine.initializeParticipantSession({}, configSimple, participantMetadata, 'replacement');
    await storageEngine.rejectParticipant('replacement', 'review');
    await storageEngine.undoRejectParticipant('replacement');
    await storageEngine.undoRejectParticipant('replacement');
    const next = await storageEngine.initializeParticipantSession({}, configSimple, participantMetadata, 'next');
    expect(next.sequence.parameters?.row).toBe('second');
    const following = await storageEngine.initializeParticipantSession({}, configSimple, participantMetadata, 'following');
    expect(following.sequence.parameters?.row).toBe('first');
  });

  test.each([false, true])('undo rejection preserves an unused slot across later allocations and rejections (legacy: %s)', async (legacy) => {
    const offset = legacy ? 1 : 0;
    if (legacy) {
      await storageEngine.initializeParticipantSession({}, configSimple, participantMetadata, 'legacy');
      const legacyAssignment = (await storageEngine.getAllSequenceAssignments(studyId))[0];
      delete legacyAssignment.sequenceIndex;
      delete legacyAssignment.creationIndex;
      // @ts-expect-error protected storage boundary
      await storageEngine._createSequenceAssignment('legacy', legacyAssignment);
    }
    await storageEngine.initializeParticipantSession({}, configSimple, participantMetadata, 'original');
    await storageEngine.rejectParticipant('original', 'review');
    await storageEngine.initializeParticipantSession({}, configSimple, participantMetadata, 'replacement');
    await storageEngine.rejectParticipant('replacement', 'review');
    await storageEngine.initializeParticipantSession({}, configSimple, participantMetadata, 'reuse-original');
    await storageEngine.undoRejectParticipant('replacement');
    await storageEngine.rejectParticipant('reuse-original', 'review');
    await storageEngine.initializeParticipantSession({}, configSimple, participantMetadata, 'reuse-again');
    await storageEngine.initializeParticipantSession({}, configSimple, participantMetadata, 'reuse-vacancy');
    await storageEngine.initializeParticipantSession({}, configSimple, participantMetadata, 'returned-slot');
    await storageEngine.initializeParticipantSession({}, configSimple, participantMetadata, 'fresh-slot');
    const assignments = await storageEngine.getAllSequenceAssignments(studyId);
    expect(assignments.find((assignment) => assignment.participantId === 'returned-slot'))
      .toMatchObject({ sequenceIndex: 1 + offset, creationIndex: 5 + offset });
    expect(assignments.find((assignment) => assignment.participantId === 'fresh-slot'))
      .toMatchObject({ sequenceIndex: 3 + offset, creationIndex: 6 + offset });
  });

  test('undo rejection does not return a replacement slot already claimed by another participant', async () => {
    await storageEngine.initializeParticipantSession({}, configSimple, participantMetadata, 'original');
    await storageEngine.rejectParticipant('original', 'review');
    await storageEngine.initializeParticipantSession({}, configSimple, participantMetadata, 'replacement');
    await storageEngine.rejectParticipant('replacement', 'review');
    await storageEngine.initializeParticipantSession({}, configSimple, participantMetadata, 'reuse-original');
    await storageEngine.initializeParticipantSession({}, configSimple, participantMetadata, 'reuse-replacement');
    await expect(storageEngine.undoRejectParticipant('replacement')).rejects.toThrow(/reassigned/);
    await storageEngine.initializeParticipantSession({}, configSimple, participantMetadata, 'next');
    const assignments = await storageEngine.getAllSequenceAssignments(studyId);
    expect(assignments.find((assignment) => assignment.participantId === 'next')?.sequenceIndex).toBe(2);
  });

  test('fresh participant startup does not scan all sequence assignments', async () => {
    const scanSpy = vi.spyOn(storageEngine, 'getAllSequenceAssignments');

    const participant = await storageEngine.initializeParticipantSession({}, configSimple, participantMetadata);
    expect(scanSpy).not.toHaveBeenCalled();

    await storageEngine.getParticipantCompletionStatus(participant.participantId);
    expect(scanSpy).not.toHaveBeenCalled();
  });

  test('participant bootstrap reuses prefetched modes and sequence array', async () => {
    const modesSpy = vi.spyOn(storageEngine, 'getModes');
    const sequenceSpy = vi.spyOn(storageEngine, 'getSequenceArray');
    const modesDocument = await storageEngine.getModes(studyId);
    const prefetchedSequenceArray = await storageEngine.getSequenceArray();
    modesSpy.mockClear();
    sequenceSpy.mockClear();

    await storageEngine.initializeParticipantSession(
      {},
      configSimple,
      participantMetadata,
      undefined,
      {
        modesDocument,
        sequenceArray: prefetchedSequenceArray!,
      },
    );

    expect(modesSpy).not.toHaveBeenCalled();
    expect(sequenceSpy).not.toHaveBeenCalled();
  });

  test('retains the initial participant color mode when resuming with a different preference', async () => {
    const session = await storageEngine.initializeParticipantSession({}, configSimple, { ...participantMetadata, colorMode: 'dark' });
    await storageEngine.flushPendingParticipantData();
    expect((await storageEngine.getParticipantData(session.participantId))?.metadata.colorMode).toBe('dark');
    const resumed = await storageEngine.initializeParticipantSession({}, configSimple, { ...participantMetadata, colorMode: 'light' });
    expect(resumed.metadata.colorMode).toBe('dark');
  });

  test('initializeParticipantSession rereads modes before adding a missing default stage', async () => {
    const readModesForUpdateSpy = vi.spyOn(
      storageEngine as unknown as { _readModesForUpdate: (id: string) => Promise<unknown> },
      '_readModesForUpdate',
    );

    await storageEngine.initializeParticipantSession({}, configSimple, participantMetadata);

    // Opaque settings backends merge the stage field under the settings lock,
    // which requires a fresh read instead of rewriting the earlier snapshot.
    expect(readModesForUpdateSpy).toHaveBeenCalled();
    expect((await storageEngine.getModes(studyId)).stage?.currentStage.stageName).toBe('DEFAULT');
  });

  test('initializeParticipantSession registers condition definitions for a new participant', async () => {
    await storageEngine.initializeParticipantSession({}, configSimple, participantMetadata);
    expect((await storageEngine.getStageData(studyId)).allStages[0].conditionKeys).toEqual(['[]']);
  });

  test('initializeParticipantSession sets conditions from searchParams condition', async () => {
    const participantSession = await storageEngine.initializeParticipantSession({ condition: 'color' }, configSimple, participantMetadata);

    const participantData = await storageEngine.getParticipantData(participantSession.participantId);
    expect(participantData).toBeDefined();
    expect(participantData!.conditions).toEqual(['color']);

    const sequenceAssignments = await storageEngine.getAllSequenceAssignments(studyId);
    const sequenceAssignment = sequenceAssignments.find((assignment) => assignment.participantId === participantSession.participantId);
    expect(sequenceAssignment).toBeDefined();
    expect(sequenceAssignment!.conditions).toEqual(['color']);
  });

  test('initializeParticipantSession balances conditional latin square sequence assignments over 1000 pulls', async () => {
    const latinSquareSequenceArray = generateSequenceArray(conditionalLatinSquareConfig);
    await storageEngine.setSequenceArray(latinSquareSequenceArray);

    const components = ['colorA', 'colorB', 'colorC', 'colorD'];
    const countsByPosition = Array.from({ length: components.length }, () => Object.fromEntries(
      components.map((component) => [component, 0]),
    ) as Record<string, number>);

    for (let i = 0; i < 200; i += 1) {
      // Sequential awaits are intentional here because each participant assignment depends on
      // the storage engine state from previous iterations.
      // eslint-disable-next-line no-await-in-loop
      const participantSession = await storageEngine.initializeParticipantSession(
        { condition: 'color' },
        conditionalLatinSquareConfig,
        participantMetadata,
      );
      const assignedOrder = getConditionalBlockOrder(participantSession.sequence, 'color');

      assignedOrder.forEach((component, position) => {
        countsByPosition[position][component] += 1;
      });

      // eslint-disable-next-line no-await-in-loop
      await storageEngine.clearCurrentParticipantId();
    }

    countsByPosition.forEach((positionCounts) => {
      components.forEach((component) => {
        expect(positionCounts[component]).toBe(50);
      });
    });
  });

  test('initializeParticipantSession assigns conditional latin square rows in queue order', async () => {
    const latinSquareSequenceArray = generateSequenceArray(conditionalLatinSquareConfig);
    await storageEngine.setSequenceArray(latinSquareSequenceArray);

    for (let i = 0; i < 20; i += 1) {
      // Sequential awaits are intentional here because each participant assignment depends on
      // the storage engine state from previous iterations.
      // eslint-disable-next-line no-await-in-loop
      const participantSession = await storageEngine.initializeParticipantSession(
        { condition: 'color' },
        conditionalLatinSquareConfig,
        participantMetadata,
      );

      const expectedOrder = getConditionalBlockOrder(latinSquareSequenceArray[i], 'color');
      const assignedOrder = getConditionalBlockOrder(participantSession.sequence, 'color');
      expect(assignedOrder).toEqual(expectedOrder);

      // eslint-disable-next-line no-await-in-loop
      await storageEngine.clearCurrentParticipantId();
    }
  });

  test('concurrent participant starts reserve unique sequence and creation indexes', async () => {
    const engines = Array.from({ length: 12 }, () => new TestEngine(true));
    await Promise.all(engines.map(async (engine) => {
      await engine.connect();
      await engine.initializeStudyDb(studyId);
    }));

    const sessions = await Promise.all(engines.map((engine, index) => (
      engine.initializeParticipantSession(
        {},
        configSimple,
        participantMetadata,
        `concurrent-${index}`,
      )
    )));
    const assignments = (await storageEngine.getAllSequenceAssignments(studyId))
      .filter((assignment) => assignment.participantId.startsWith('concurrent-'));

    expect(new Set(assignments.map((assignment) => assignment.sequenceIndex)).size).toBe(12);
    expect(assignments.map((assignment) => assignment.sequenceIndex).sort((a, b) => a! - b!))
      .toEqual(Array.from({ length: 12 }, (_, index) => index));
    expect(new Set(sessions.map((session) => session.participantIndex)).size).toBe(12);
  });

  test('allocator bootstraps legacy assignments without duplicating a sequence slot', async () => {
    const createAssignment = (
      storageEngine as unknown as {
        _createSequenceAssignment: (
          participantId: string,
          assignment: SequenceAssignment,
          withServerTimestamp: boolean,
        ) => Promise<void>;
      }
    )._createSequenceAssignment.bind(storageEngine);
    for (let index = 0; index < 5; index += 1) {
      // Sequential writes intentionally build a deterministic legacy assignment history.
      // eslint-disable-next-line no-await-in-loop
      await createAssignment(`legacy-${index}`, {
        participantId: `legacy-${index}`,
        timestamp: index,
        rejected: index === 1,
        claimed: false,
        completed: null,
        createdTime: index,
        total: 0,
        answered: [],
        isDynamic: false,
        stage: 'DEFAULT',
      }, false);
    }

    await storageEngine.initializeParticipantSession({}, configSimple, participantMetadata, 'legacy-replacement');
    await storageEngine.clearCurrentParticipantId();
    await storageEngine.initializeParticipantSession({}, configSimple, participantMetadata, 'post-legacy-participant');

    const assignments = await storageEngine.getAllSequenceAssignments(studyId);
    const replacement = assignments.find(
      (assignment) => assignment.participantId === 'legacy-replacement',
    );
    const appended = assignments.find(
      (assignment) => assignment.participantId === 'post-legacy-participant',
    );
    expect(replacement?.sequenceIndex).toBe(1);
    expect(appended?.sequenceIndex).toBe(5);
  });

  test('initializeParticipantSession omits conditions field in sequence assignment when empty', async () => {
    const participant = await storageEngine.initializeParticipantSession({}, configSimple, participantMetadata);
    const sequenceAssignmentPayload = (await storageEngine.getAllSequenceAssignments(studyId))
      .find((assignment) => assignment.participantId === participant.participantId)!;
    expect(Object.hasOwn(sequenceAssignmentPayload, 'conditions')).toBe(false);
  });

  test('updateStudyCondition only updates conditions in development mode', async () => {
    const participantSession = await storageEngine.initializeParticipantSession({}, configSimple, participantMetadata);

    expect(participantSession.conditions).toBeUndefined();

    await storageEngine.setMode(studyId, 'developmentModeEnabled', false);
    await expect(storageEngine.updateStudyCondition('size')).rejects.toThrow(
      'Cannot update study condition when development mode is disabled',
    );

    let participantData = await storageEngine.getParticipantData(participantSession.participantId);
    expect(participantData).toBeDefined();
    expect(participantData!.conditions).toBeUndefined();

    await storageEngine.setMode(studyId, 'developmentModeEnabled', true);

    await storageEngine.updateStudyCondition('size');

    participantData = await storageEngine.getParticipantData(participantSession.participantId);
    expect(participantData).toBeDefined();
    expect(participantData!.conditions).toEqual(['size']);

    const sequenceAssignments = await storageEngine.getAllSequenceAssignments(studyId);
    const sequenceAssignment = sequenceAssignments.find((assignment) => assignment.participantId === participantSession.participantId);
    expect(sequenceAssignment).toBeDefined();
    expect(sequenceAssignment!.conditions).toEqual(['size']);
  });

  test('updateStudyCondition clears conditions in sequence assignment when condition is unset', async () => {
    const participantSession = await storageEngine.initializeParticipantSession(
      { condition: 'color' },
      configSimple,
      participantMetadata,
    );

    await storageEngine.updateStudyCondition('');

    const sequenceAssignments = await storageEngine.getAllSequenceAssignments(studyId);
    const sequenceAssignment = sequenceAssignments.find((assignment) => assignment.participantId === participantSession.participantId);
    expect(sequenceAssignment).toBeDefined();
    expect(sequenceAssignment!.conditions).toBeUndefined();
    expect(Object.hasOwn(sequenceAssignment!, 'conditions')).toBe(false);
  });

  test('updateParticipantMetadata updates participant metadata', async () => {
    const participantSession = await storageEngine.initializeParticipantSession({}, configSimple, participantMetadata);
    const updatedMetadata = {
      ...participantMetadata,
      ip: '8.8.8.8',
    };

    await storageEngine.updateParticipantMetadata(updatedMetadata);

    expect(storageEngine.getCurrentParticipantDataSnapshot()!.metadata).toEqual(updatedMetadata);

    await storageEngine.flushPendingParticipantData();

    const participantData = await storageEngine.getParticipantData(participantSession.participantId);
    expect(participantData).toBeDefined();
    expect(participantData!.metadata).toEqual(updatedMetadata);
  });

  test('updateParticipantMetadata stays local when data collection is disabled', async () => {
    await storageEngine.getModes(studyId);
    await storageEngine.setMode(studyId, 'dataCollectionEnabled', false);

    const participantSession = await storageEngine.initializeParticipantSession({}, configSimple, participantMetadata);
    const updatedMetadata = {
      ...participantMetadata,
      ip: '8.8.8.8',
    };

    const pushSpy = vi.spyOn(
      storageEngine as unknown as {
        _pushToStorage: StorageEngine['_pushToStorage'];
      },
      '_pushToStorage',
    );

    await storageEngine.updateParticipantMetadata(updatedMetadata);

    expect(pushSpy).not.toHaveBeenCalled();
    expect(storageEngine.getCurrentParticipantDataSnapshot()!.metadata).toEqual(updatedMetadata);

    const participantData = await storageEngine.getParticipantData(participantSession.participantId);
    expect(participantData).toBeDefined();
    expect(participantData!.metadata).toEqual(updatedMetadata);
  });

  test('getConditionData includes default when participants have no explicit condition', async () => {
    await storageEngine.initializeParticipantSession({}, configSimple, participantMetadata);
    await storageEngine.clearCurrentParticipantId();
    await storageEngine.initializeParticipantSession({ condition: 'color' }, configSimple, participantMetadata);

    const conditionData = await storageEngine.getConditionData(studyId);
    expect(conditionData.allConditions).toEqual(['color', 'default']);
    expect(conditionData.conditionCounts).toEqual({ color: 1, default: 1 });
  });

  test('getConditionData excludes default when all participants have explicit conditions', async () => {
    await storageEngine.initializeParticipantSession({ condition: 'color' }, configSimple, participantMetadata);
    await storageEngine.clearCurrentParticipantId();
    await storageEngine.initializeParticipantSession({ condition: 'size' }, configSimple, participantMetadata);

    const conditionData = await storageEngine.getConditionData(studyId);
    expect(conditionData.allConditions).toEqual(['color', 'size']);
    expect(conditionData.conditionCounts).toEqual({ color: 1, size: 1 });
  });

  test('initializeParticipantSession with urlParticipantId', async () => {
    const urlParticipantId = 'url-participant-id';

    const participantData = await storageEngine.getParticipantData(urlParticipantId);
    expect(participantData).toBeNull();

    const participantSession = await storageEngine.initializeParticipantSession(
      {},
      configSimple,
      participantMetadata,
      urlParticipantId,
    );

    expect(participantSession.participantId).toBe(urlParticipantId);
  });

  // getAllParticipantIds tested in rejectParticipant test

  test('getParticipantData returns null for non-existent participant', async () => {
    const participantId = 'non-existent-participant';
    const participantData = await storageEngine.getParticipantData(participantId);
    expect(participantData).toBeNull();
  });

  test('getParticipantData returns data for existing participant', async () => {
    const participantSession = await storageEngine.initializeParticipantSession({}, configSimple, participantMetadata);
    const { participantId } = participantSession;

    const participantData = await storageEngine.getParticipantData(participantId);
    expect(participantData).toBeDefined();
    expect(participantData!.participantId).toBe(participantId);
  });

  // getParticipantTags, addParticipantTags, removeParticipantTags tests
  test('getParticipantTags returns empty array for new participant', async () => {
    await storageEngine.initializeParticipantSession({}, configSimple, participantMetadata);

    const tags = await storageEngine.getParticipantTags();
    expect(tags).toEqual([]);

    await storageEngine.addParticipantTags(['tag1', 'tag2']);
    const updatedTags = await storageEngine.getParticipantTags();
    expect(updatedTags).toEqual(['tag1', 'tag2']);

    // Add duplicate tags
    await storageEngine.addParticipantTags(['tag1', 'tag3']);
    const tagsAfterDuplicates = await storageEngine.getParticipantTags();
    expect(tagsAfterDuplicates).toEqual(['tag1', 'tag2', 'tag3']);

    await storageEngine.removeParticipantTags(['tag1', 'tag3']);
    const tagsAfterRemoval = await storageEngine.getParticipantTags();
    expect(tagsAfterRemoval).toEqual(['tag2']);

    await storageEngine.removeParticipantTags(['tag2']);
    const tagsAfterRemoval2 = await storageEngine.getParticipantTags();
    expect(tagsAfterRemoval2).toEqual([]);
  });

  test('rejectParticipant on participants allows ', async () => {
    const participantSession = await storageEngine.initializeParticipantSession({}, configSimple, participantMetadata);
    const { participantId: participantId1 } = participantSession;

    await storageEngine.rejectParticipant(participantId1, 'Participant rejected for testing');

    let sequenceAssignments = await storageEngine.getAllSequenceAssignments(studyId);
    expect(sequenceAssignments).toBeDefined();

    let sequenceAssignment1 = sequenceAssignments.find((assignment) => assignment.participantId === participantId1);
    expect(sequenceAssignment1).toBeDefined();
    expect(sequenceAssignment1!.rejected).toBe(true);
    expect(sequenceAssignment1!.claimed).toBe(false);

    // Initialize a new participant session
    await storageEngine.clearCurrentParticipantId();
    const newParticipantSession = await storageEngine.initializeParticipantSession({}, configSimple, participantMetadata);
    const participantId2 = newParticipantSession.participantId;
    expect(participantId2).not.toBe(participantId1);

    sequenceAssignments = await storageEngine.getAllSequenceAssignments(studyId);
    expect(sequenceAssignments).toBeDefined();

    let sequenceAssignment2 = sequenceAssignments.find((assignment) => assignment.participantId === participantId2);
    expect(sequenceAssignment2).toBeDefined();
    expect(sequenceAssignment2!.participantId).toBe(participantId2);
    expect(sequenceAssignment2!.timestamp).toBeDefined();
    expect(sequenceAssignment2!.timestamp).toEqual(sequenceAssignment1!.timestamp);
    expect(sequenceAssignment2!.rejected).toBe(false);
    expect(sequenceAssignment2!.claimed).toBe(false);
    expect(sequenceAssignment2!.createdTime).toBeDefined();
    expect(sequenceAssignment2!.createdTime).toBeGreaterThanOrEqual(sequenceAssignment1!.createdTime);

    expect(sequenceAssignment1!.participantId).toBe(participantId1);

    // Reject the new participant
    await storageEngine.rejectParticipant(participantId2, 'Participant rejected for testing');

    sequenceAssignments = await storageEngine.getAllSequenceAssignments(studyId);
    expect(sequenceAssignments).toBeDefined();
    sequenceAssignment2 = sequenceAssignments.find((assignment) => assignment.participantId === participantId2);
    expect(sequenceAssignment2).toBeDefined();
    expect(sequenceAssignment2!.timestamp).toBeGreaterThanOrEqual(sequenceAssignment1!.timestamp);

    // Check if the first rejected participant's sequence is available for reuse
    sequenceAssignment1 = sequenceAssignments.find((assignment) => assignment.participantId === participantId1);
    expect(sequenceAssignment1).toBeDefined();
    expect(sequenceAssignment1!.rejected).toBe(true);
    expect(sequenceAssignment1!.claimed).toBe(false);
    expect(sequenceAssignment1!.completed).toBeNull();

    // Make a new participant session
    await storageEngine.clearCurrentParticipantId();
    const { participantId: participantId3 } = await storageEngine.initializeParticipantSession({}, configSimple, participantMetadata);
    expect(participantId3).not.toBe(participantId1);
    expect(participantId3).not.toBe(participantId2);

    sequenceAssignments = await storageEngine.getAllSequenceAssignments(studyId);
    expect(sequenceAssignments).toBeDefined();
    const sequenceAssignment3 = sequenceAssignments.find((assignment) => assignment.participantId === participantId3);
    expect(sequenceAssignment3).toBeDefined();
    expect(sequenceAssignment3!.participantId).toBe(participantId3);
    expect(sequenceAssignment3!.timestamp).toEqual(sequenceAssignment1!.timestamp);
    expect(sequenceAssignment3!.rejected).toBe(false);
    expect(sequenceAssignment3!.claimed).toBe(false);
    expect(sequenceAssignment3!.createdTime).toBeDefined();
    expect(sequenceAssignment3!.createdTime).toBeGreaterThan(sequenceAssignment1!.createdTime);
    expect(sequenceAssignment3!.completed).toBeNull();

    // Ensure first rejected participant's sequence is claimed again
    sequenceAssignment1 = sequenceAssignments.find((assignment) => assignment.participantId === participantId1);
    expect(sequenceAssignment1).toBeDefined();
    expect(sequenceAssignment1!.participantId).toBe(participantId1);
    expect(sequenceAssignment1!.timestamp).toEqual(sequenceAssignment3!.timestamp);
    expect(sequenceAssignment1!.rejected).toBe(true);
    expect(sequenceAssignment1!.claimed).toBe(true);
    expect(sequenceAssignment1!.createdTime).toBeDefined();
    expect(sequenceAssignment1!.createdTime).toBeLessThanOrEqual(sequenceAssignment3!.createdTime);

    // Check that a new participant gets the other rejected sequence assignment
    await storageEngine.clearCurrentParticipantId();
    const { participantId: participantId4 } = await storageEngine.initializeParticipantSession({}, configSimple, participantMetadata);
    expect(participantId4).not.toBe(participantId1);
    expect(participantId4).not.toBe(participantId2);
    expect(participantId4).not.toBe(participantId3);
    sequenceAssignments = await storageEngine.getAllSequenceAssignments(studyId);
    expect(sequenceAssignments).toBeDefined();
    const sequenceAssignment4 = sequenceAssignments.find((assignment) => assignment.participantId === participantId4);
    expect(sequenceAssignment4).toBeDefined();
    expect(sequenceAssignment4!.participantId).toBe(participantId4);
    expect(sequenceAssignment4!.timestamp).toBeDefined();
    expect(sequenceAssignment4!.rejected).toBe(false);
    expect(sequenceAssignment4!.claimed).toBe(false);
    expect(sequenceAssignment4!.createdTime).toBeDefined();
    expect(sequenceAssignment4!.createdTime).toBeGreaterThanOrEqual(sequenceAssignment3!.createdTime);
    expect(sequenceAssignment4!.completed).toBeNull();
    expect(new Set([
      sequenceAssignment3!.sequenceIndex,
      sequenceAssignment4!.sequenceIndex,
    ]).size).toBe(2);

    // Check the length of sequence assignments
    sequenceAssignments = await storageEngine.getAllSequenceAssignments(studyId);
    expect(sequenceAssignments.find((assignment) => assignment.participantId === participantId1)).toBeDefined();
    expect(sequenceAssignments.find((assignment) => assignment.participantId === participantId2)).toBeDefined();
    expect(sequenceAssignments.find((assignment) => assignment.participantId === participantId3)).toBeDefined();
    expect(sequenceAssignments.find((assignment) => assignment.participantId === participantId4)).toBeDefined();

    const participantIds = await storageEngine.getAllParticipantIds();
    expect(participantIds).toBeDefined();
    expect(participantIds.length).toBe(4);
    expect(participantIds).toContain(participantId1);
    expect(participantIds).toContain(participantId2);
    expect(participantIds).toContain(participantId3);
    expect(participantIds).toContain(participantId4);
  });

  test('lazy auto-timeout frees an expired allocation without rejecting its participant data', async () => {
    vi.useFakeTimers();
    try {
      vi.setSystemTime(new Date('2026-01-01T00:00:00.000Z'));
      await storageEngine.setCurrentStage(studyId, 'LIMITED', '#ff0000', 1);
      await storageEngine.setAutoTimeoutMinutes(studyId, 1);
      const firstParticipant = await storageEngine.initializeParticipantSession({}, configSimple, participantMetadata);

      // The stage is full until the first participant's allocation expires.
      await storageEngine.clearCurrentParticipantId();
      await expect(storageEngine.initializeParticipantSession({}, configSimple, participantMetadata))
        .rejects.toThrow(/participant limit/);

      vi.setSystemTime(new Date('2026-01-01T00:01:00.000Z'));
      await storageEngine.clearCurrentParticipantId();
      const secondParticipant = await storageEngine.initializeParticipantSession({}, configSimple, participantMetadata);
      expect(secondParticipant.participantId).not.toBe(firstParticipant.participantId);

      const assignments = await storageEngine.getAllSequenceAssignments(studyId);
      const firstAssignment = assignments.find((assignment) => assignment.participantId === firstParticipant.participantId);
      expect(firstAssignment?.autoTimedOutAt).toBeDefined();
      expect(firstAssignment?.rejected).toBe(false);
      const participants = await storageEngine.getAllParticipantsData(studyId);
      expect(participants.find((participant) => participant.participantId === firstParticipant.participantId)?.rejected).toBe(false);
      // @ts-expect-error Inspect the stage allocation the next admission uses.
      expect((await storageEngine.getStageAllocation('LIMITED')).count).toBe(1);

      // Rejecting the timed-out participant frees nothing further.
      await storageEngine.rejectParticipant(firstParticipant.participantId, 'test source rejection');
      // @ts-expect-error Inspect the stage allocation the next admission uses.
      expect((await storageEngine.getStageAllocation('LIMITED')).count).toBe(1);
    } finally {
      vi.useRealTimers();
    }
  });

  test('a newcomer is admitted without waiting for the background timeout sweep', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      vi.setSystemTime(new Date('2026-01-01T00:00:00.000Z'));
      await storageEngine.setAutoTimeoutMinutes(studyId, 1);
      await storageEngine.initializeParticipantSession({}, configSimple, participantMetadata, 'abandoned');
      await storageEngine.releaseExpiredAssignments();
      vi.setSystemTime(new Date('2026-01-01T00:02:00.000Z'));
      let releaseTimeout!: () => void;
      const timeoutHeld = new Promise<void>((resolve) => { releaseTimeout = resolve; });
      // @ts-expect-error protected
      const mark = storageEngine._markSequenceAssignmentTimedOut.bind(storageEngine);
      vi.spyOn(storageEngine as unknown as { _markSequenceAssignmentTimedOut: typeof storageEngine['_markSequenceAssignmentTimedOut'] }, '_markSequenceAssignmentTimedOut').mockImplementationOnce(async (...args: [string, number, number?]) => {
        await timeoutHeld;
        return mark(...args);
      });

      await expect(storageEngine.initializeParticipantSession({}, configSimple, participantMetadata, 'newcomer'))
        .resolves.toMatchObject({ participantId: 'newcomer' });
      expect((await storageEngine.getSequenceAssignment(studyId, 'abandoned'))?.autoTimedOutAt).toBeUndefined();

      releaseTimeout();
      await storageEngine.releaseExpiredAssignments();
      expect((await storageEngine.getSequenceAssignment(studyId, 'abandoned'))?.autoTimedOutAt).toBeDefined();
    } finally {
      vi.useRealTimers();
    }
  });

  test('switching studies waits for a running sweep, which stays in its own study', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      vi.setSystemTime(new Date('2026-01-01T00:00:00.000Z'));
      const otherStudyId = 'other-study';
      await storageEngine.initializeStudyDb(otherStudyId);
      await storageEngine.setSequenceArray(generateSequenceArray(configSimple));
      await storageEngine.initializeParticipantSession({}, configSimple, participantMetadata, 'shared');
      await storageEngine.initializeStudyDb(studyId);
      await storageEngine.setAutoTimeoutMinutes(studyId, 1);
      await storageEngine.initializeParticipantSession({}, configSimple, participantMetadata, 'shared');
      await storageEngine.releaseExpiredAssignments();
      vi.setSystemTime(new Date('2026-01-01T00:02:00.000Z'));

      // Another study is opened while the sweep reads the clock.
      let switched: Promise<void> | undefined;
      const engineInternals = storageEngine as unknown as { _getServerTimeMs: () => Promise<number> };
      vi.spyOn(engineInternals, '_getServerTimeMs').mockImplementationOnce(async () => {
        switched = storageEngine.initializeStudyDb(otherStudyId);
        return Date.now();
      });
      await storageEngine.releaseExpiredAssignments();
      await switched;

      expect((await storageEngine.getSequenceAssignment(studyId, 'shared'))?.autoTimedOutAt).toBeDefined();
      expect((await storageEngine.getSequenceAssignment(otherStudyId, 'shared'))?.autoTimedOutAt).toBeUndefined();
    } finally {
      vi.useRealTimers();
    }
  });

  test('disabling the timeout during a sweep stops it before the next timeout', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      vi.setSystemTime(new Date('2026-01-01T00:00:00.000Z'));
      await storageEngine.setAutoTimeoutMinutes(studyId, 1);
      await storageEngine.initializeParticipantSession({}, configSimple, participantMetadata, 'first-expired');
      await storageEngine.initializeParticipantSession({}, configSimple, participantMetadata, 'second-expired');
      await storageEngine.releaseExpiredAssignments();
      vi.setSystemTime(new Date('2026-01-01T00:02:00.000Z'));

      let releaseTimeout!: () => void;
      const timeoutHeld = new Promise<void>((resolve) => { releaseTimeout = resolve; });
      let disabling: Promise<void> | undefined;
      const events: string[] = [];
      // @ts-expect-error protected
      const mark = storageEngine._markSequenceAssignmentTimedOut.bind(storageEngine);
      vi.spyOn(storageEngine as unknown as { _markSequenceAssignmentTimedOut: typeof storageEngine['_markSequenceAssignmentTimedOut'] }, '_markSequenceAssignmentTimedOut').mockImplementationOnce(async (...args: [string, number, number?]) => {
        disabling = storageEngine.setAutoTimeoutMinutes(studyId, undefined).then(() => { events.push('disabled'); });
        await timeoutHeld;
        const result = await mark(...args);
        events.push('timed out');
        return result;
      });
      const sweep = storageEngine.releaseExpiredAssignments();
      await vi.waitFor(() => expect(disabling).toBeDefined());
      releaseTimeout();
      await sweep;
      await disabling;
      // The disable waited for the timeout already being written.
      expect(events).toEqual(['timed out', 'disabled']);

      const timedOut = (await storageEngine.getAllSequenceAssignments(studyId)).filter((assignment) => assignment.autoTimedOutAt !== undefined);
      expect(timedOut).toHaveLength(1);
      expect((await storageEngine.getModes(studyId)).autoTimeoutMinutes).toBeUndefined();
    } finally {
      vi.useRealTimers();
    }
  });

  test('a sweep does not save a default stage', async () => {
    await storageEngine.setAutoTimeoutMinutes(studyId, 1);
    expect((await storageEngine.getModes(studyId)).stage).toBeUndefined();
    await storageEngine.releaseExpiredAssignments();
    expect((await storageEngine.getModes(studyId)).stage).toBeUndefined();
  });

  test('a sweep requested during another sweep gets its own pass', async () => {
    await storageEngine.setAutoTimeoutMinutes(studyId, 1);
    const candidates = vi.spyOn(storageEngine as unknown as { _getTimeoutCandidates: typeof storageEngine['_getTimeoutCandidates'] }, '_getTimeoutCandidates');
    await Promise.all([storageEngine.releaseExpiredAssignments(), storageEngine.releaseExpiredAssignments()]);
    expect(candidates).toHaveBeenCalledTimes(2);
  });

  test('a failed fallback sweep still reports the stage as full', async () => {
    await storageEngine.setCurrentStage(studyId, 'LIMITED', '#ff0000', 1);
    await storageEngine.setAutoTimeoutMinutes(studyId, 1);
    await storageEngine.initializeParticipantSession({}, configSimple, participantMetadata, 'occupying');
    await storageEngine.releaseExpiredAssignments();
    vi.spyOn(storageEngine as unknown as { _getTimeoutCandidates: typeof storageEngine['_getTimeoutCandidates'] }, '_getTimeoutCandidates').mockRejectedValue(new Error('backend unavailable'));
    await expect(storageEngine.initializeParticipantSession({}, configSimple, participantMetadata, 'turned-away'))
      .rejects.toThrow(/participant limit/);
  });

  test('a disabled participant limit admits past the saved maximum until it is re-enabled', async () => {
    await storageEngine.setCurrentStage(studyId, 'LIMITED', '#00AAFF', 1);
    await storageEngine.updateStage(studyId, 'LIMITED', { participantLimitEnabled: false });
    await storageEngine.initializeParticipantSession({}, configSimple, participantMetadata, 'first');
    await storageEngine.initializeParticipantSession({}, configSimple, participantMetadata, 'second');

    await storageEngine.updateStage(studyId, 'LIMITED', { maxParticipants: 3, participantLimitEnabled: true });
    await storageEngine.initializeParticipantSession({}, configSimple, participantMetadata, 'third');
    await expect(storageEngine.initializeParticipantSession({}, configSimple, participantMetadata, 'fourth'))
      .rejects.toThrow(/participant limit/);
  });

  test('admission continues after restoring an unkeyed legacy row with timeout disabled', async () => {
    await storageEngine.initializeParticipantSession({}, configSimple, participantMetadata, 'legacy-restored');
    await storageEngine.initializeParticipantSession({}, configSimple, participantMetadata, 'expired');
    await storageEngine.rejectParticipant('legacy-restored', 'test');
    // @ts-expect-error Simulate an assignment written before order keys existed.
    await storageEngine._updateSequenceAssignmentFields('legacy-restored', { sequenceKey: undefined, sequenceIndex: undefined });
    // @ts-expect-error Exercise the timeout operation without a wall-clock wait.
    await storageEngine._markSequenceAssignmentTimedOut('expired', Date.now());
    await storageEngine.undoRejectParticipant('legacy-restored');
    const history = vi.spyOn(storageEngine, 'getAllSequenceAssignments');
    await storageEngine.initializeParticipantSession({}, configSimple, participantMetadata, 'newcomer');
    const bootstrapReads = history.mock.calls.length;
    await storageEngine.initializeParticipantSession({}, configSimple, participantMetadata, 'next-newcomer');
    expect(history).toHaveBeenCalledTimes(bootstrapReads);
    expect(await storageEngine.getSequenceAssignment(studyId, 'legacy-restored')).toMatchObject({ rejected: false });
  });

  test('rejecting a restored timed-out replacement does not release its source twice', async () => {
    await storageEngine.initializeParticipantSession({}, configSimple, participantMetadata, 'source');
    await storageEngine.rejectParticipant('source', 'test');
    await storageEngine.initializeParticipantSession({}, configSimple, participantMetadata, 'replacement');
    // @ts-expect-error Exercise the timeout operation without a wall-clock wait.
    await storageEngine._markSequenceAssignmentTimedOut('replacement', Date.now());
    await storageEngine.rejectParticipant('replacement', 'test');
    expect(await storageEngine.getSequenceAssignment(studyId, 'source')).toMatchObject({ claimed: true });
    await storageEngine.undoRejectParticipant('replacement');
    await storageEngine.initializeParticipantSession({}, configSimple, participantMetadata, 'newcomer');
    await storageEngine.rejectParticipant('replacement', 'test again');
    expect(await storageEngine.getSequenceAssignment(studyId, 'source')).toMatchObject({ claimed: true });
    expect((await storageEngine.getSequenceAssignment(studyId, 'newcomer'))?.claimedParticipantId).not.toBe('source');
  });

  test('an expired enabled condition is released when only a disabled condition has room', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      vi.setSystemTime(new Date('2026-01-01T00:00:00Z'));
      const config: StudyConfig = { ...configSimple, factors: { group: ['A', 'B'] }, betweenSubjects: ['group'] };
      await storageEngine.saveConfig(config);
      await storageEngine.setSequenceArray(generateSequenceArray(config));
      const [a, b] = ['A', 'B'].map((group) => getBetweenSubjectsCombinationKey({ group }, ['group']));
      await storageEngine.setStageDesiredParticipants(studyId, 'DEFAULT', a, 1, { [a]: 1, [b]: 1 });
      await storageEngine.setStageCombinationEnabled(studyId, 'DEFAULT', b, false);
      await storageEngine.setAutoTimeoutMinutes(studyId, 1);
      await storageEngine.initializeParticipantSession({}, config, participantMetadata, 'expired');
      await storageEngine.releaseExpiredAssignments();
      vi.setSystemTime(new Date('2026-01-01T00:02:00Z'));
      await storageEngine.initializeParticipantSession({}, config, participantMetadata, 'newcomer');
      expect((await storageEngine.getSequenceAssignment(studyId, 'expired'))?.autoTimedOutAt).toBeDefined();
      expect((await storageEngine.getSequenceAssignment(studyId, 'newcomer'))?.betweenSubjectsCombinationKey).toBe(a);
      await storageEngine.releaseExpiredAssignments();
    } finally {
      vi.useRealTimers();
    }
  });
  test('restoring a rejected, timed-out participant succeeds after a newcomer reuses their slot', async () => {
    await storageEngine.setCurrentStage(studyId, 'LIMITED', '#ff0000', 1);
    await storageEngine.initializeParticipantSession({}, configSimple, participantMetadata, 'timed-out');
    // @ts-expect-error protected
    await storageEngine._markSequenceAssignmentTimedOut('timed-out', Date.now());
    await storageEngine.rejectParticipant('timed-out', 'test');
    await storageEngine.initializeParticipantSession({}, configSimple, participantMetadata, 'replacement');
    expect((await storageEngine.getSequenceAssignment(studyId, 'replacement'))?.claimedParticipantId).toBe('timed-out');

    await storageEngine.undoRejectParticipant('timed-out');
    const restored = await storageEngine.getSequenceAssignment(studyId, 'timed-out');
    expect(restored).toMatchObject({ rejected: false, claimed: true });
    expect(restored?.autoTimedOutAt).toBeDefined();
    expect((await storageEngine.getAllParticipantsData(studyId)).find((participant) => participant.participantId === 'timed-out')?.rejected).toBe(false);
    // @ts-expect-error protected
    expect((await storageEngine.getStageAllocation('LIMITED')).count).toBe(1);

    // Releasing the replacement's slot does not revive the restored participant's.
    await storageEngine.rejectParticipant('replacement', 'test');
    expect(await storageEngine.getSequenceAssignment(studyId, 'timed-out')).toMatchObject({ rejected: false, claimed: false });
    // @ts-expect-error protected
    expect((await storageEngine.getStageAllocation('LIMITED')).count).toBe(0);
  });

  test('a participant who finishes after timing out is completed late and does not retake a slot', async () => {
    vi.useFakeTimers();
    try {
      vi.setSystemTime(new Date('2026-01-01T00:00:00.000Z'));
      await storageEngine.setCurrentStage(studyId, 'LIMITED', '#ff0000', 1);
      await storageEngine.setAutoTimeoutMinutes(studyId, 1);
      const firstParticipant = await storageEngine.initializeParticipantSession({}, configSimple, participantMetadata);

      vi.setSystemTime(new Date('2026-01-01T00:01:00.000Z'));
      await storageEngine.clearCurrentParticipantId();
      await storageEngine.initializeParticipantSession({}, configSimple, participantMetadata);

      const engineInternals = storageEngine as unknown as {
        _updateSequenceAssignmentFields: (participantId: string, fields: Partial<SequenceAssignment>) => Promise<void>;
      };
      await engineInternals._updateSequenceAssignmentFields(firstParticipant.participantId, { completed: Date.now() });

      const participants = await storageEngine.getAllParticipantsData(studyId);
      const firstParticipantData = participants.find((participant) => participant.participantId === firstParticipant.participantId)!;
      expect(getParticipantDataStatus(firstParticipantData)).toBe('completedLate');
      // @ts-expect-error Inspect the stage allocation the next admission uses.
      expect((await storageEngine.getStageAllocation('LIMITED')).count).toBe(1);
    } finally {
      vi.useRealTimers();
    }
  });

  test('auto-timeouts use the backend clock rather than the participant browser clock', async () => {
    vi.useFakeTimers();
    try {
      vi.setSystemTime(new Date('2026-01-01T00:00:00.000Z'));
      await storageEngine.setAutoTimeoutMinutes(studyId, 10);
      const firstParticipant = await storageEngine.initializeParticipantSession({}, configSimple, participantMetadata);

      // The next participant's clock runs an hour fast. The backend clock has
      // only advanced a minute, so nothing may be timed out yet.
      const engineInternals = storageEngine as unknown as { _getServerTimeMs: () => Promise<number> };
      const serverTimeSpy = vi.spyOn(engineInternals, '_getServerTimeMs')
        .mockResolvedValue(new Date('2026-01-01T00:01:00.000Z').getTime());

      vi.setSystemTime(new Date('2026-01-01T01:00:00.000Z'));
      await storageEngine.clearCurrentParticipantId();
      await storageEngine.initializeParticipantSession({}, configSimple, participantMetadata);
      await storageEngine.releaseExpiredAssignments();
      expect(serverTimeSpy).toHaveBeenCalled();

      const assignments = await storageEngine.getAllSequenceAssignments(studyId);
      const firstAssignment = assignments.find((assignment) => assignment.participantId === firstParticipant.participantId);
      expect(firstAssignment?.autoTimedOutAt).toBeUndefined();
    } finally {
      vi.useRealTimers();
    }
  });

  test('setAutoTimeoutMinutes leaves a concurrently written stage untouched', async () => {
    await storageEngine.setCurrentStage(studyId, 'STAGE_A', '#ff0000');
    await storageEngine.setAutoTimeoutMinutes(studyId, 30);

    const modes = await storageEngine.getModes(studyId);
    expect(modes.autoTimeoutMinutes).toBe(30);
    expect(modes.stage?.currentStage.stageName).toBe('STAGE_A');
    expect(modes.dataCollectionEnabled).toBe(true);

    await storageEngine.setCurrentStage(studyId, 'STAGE_B', '#00ff00');
    const modesAfterStageChange = await storageEngine.getModes(studyId);
    expect(modesAfterStageChange.autoTimeoutMinutes).toBe(30);
    expect(modesAfterStageChange.stage?.currentStage.stageName).toBe('STAGE_B');

    await storageEngine.setAutoTimeoutMinutes(studyId, undefined);
    const modesAfterDisable = await storageEngine.getModes(studyId);
    expect(modesAfterDisable.autoTimeoutMinutes).toBeUndefined();
    expect(modesAfterDisable.stage?.currentStage.stageName).toBe('STAGE_B');
  });

  test('a settings read paused across a timeout save does not undo it', async () => {
    await storageEngine.getModes(studyId);
    const { studyDatabase } = storageEngine as unknown as { studyDatabase: LocalForage };
    const originalGetItem = studyDatabase.getItem.bind(studyDatabase);
    let paused = false;
    vi.spyOn(studyDatabase, 'getItem').mockImplementation(async (key: string) => {
      const value = await originalGetItem(key);
      if (!paused && key.endsWith(`${studyId}/modes`)) {
        // The save lands after this read but before the read returns.
        paused = true;
        await storageEngine.setAutoTimeoutMinutes(studyId, 30);
      }
      return value;
    });

    const staleModes = await storageEngine.getModes(studyId);
    vi.mocked(studyDatabase.getItem).mockRestore();

    expect(staleModes.autoTimeoutMinutes).toBeUndefined();
    expect((await storageEngine.getModes(studyId)).autoTimeoutMinutes).toBe(30);
  });

  test('getModes creates the default settings once and setMode updates them', async () => {
    const [first, second] = await Promise.all([storageEngine.getModes(studyId), storageEngine.getModes(studyId)]);
    expect(first).toEqual(second);
    await storageEngine.setMode(studyId, 'dataSharingEnabled', false);
    expect((await storageEngine.getModes(studyId)).dataSharingEnabled).toBe(false);
  });

  // rejectCurrentParticipant test

  // getParticipantStatusCounts test

  test('flushPendingParticipantData persists the newest queued answers snapshot', async () => {
    const participantSession = await storageEngine.initializeParticipantSession({}, configSimple, participantMetadata);

    const firstAnswers = {
      intro_0: {
        identifier: 'intro_0',
        componentName: 'intro',
        trialOrder: '0',
        answer: { response: 'first' },
        correctAnswer: [],
        incorrectAnswers: {},
        startTime: 10,
        endTime: 20,
        windowEvents: [],
        timedOut: false,
        helpButtonClickedCount: 0,
        parameters: {},
        optionOrders: {},
        questionOrders: {},
      },
    };
    const secondAnswers = {
      intro_0: {
        ...firstAnswers.intro_0,
        answer: { response: 'second' },
        endTime: 30,
      },
    };

    await storageEngine.saveAnswers(firstAnswers);
    await storageEngine.saveAnswers(secondAnswers);
    await storageEngine.flushPendingParticipantData();

    const participantData = await storageEngine.getParticipantData(participantSession.participantId);
    expect(participantData?.answers).toEqual(secondAnswers);
  });

  test('notifies subscribers when a queued participant data write fails', async () => {
    storageEngine = new FailingParticipantDataLocalStorageEngine(true);
    await storageEngine.connect();
    await storageEngine.initializeStudyDb(studyId);
    await storageEngine.initializeParticipantSession({}, configSimple, participantMetadata);

    const onWriteError = vi.fn();
    storageEngine.subscribeToParticipantDataWriteErrors(onWriteError);

    (storageEngine as FailingParticipantDataLocalStorageEngine).failNextWrite();
    await storageEngine.saveAnswers({
      intro_0: makeStoredAnswer('intro_0', 100),
    });

    await expect(storageEngine.flushPendingParticipantData()).rejects.toThrow('Participant data upload failed');
    expect(onWriteError).toHaveBeenCalledWith(expect.objectContaining({
      message: 'Participant data upload failed',
    }));
  });

  test('retryFailedWrites reconnects and fully persists the latest participant snapshot', async () => {
    const failingStorageEngine = new FailingParticipantDataLocalStorageEngine(true);
    storageEngine = failingStorageEngine;
    await storageEngine.connect();
    await storageEngine.initializeStudyDb(studyId);
    const participantSession = await storageEngine.initializeParticipantSession({}, configSimple, participantMetadata);
    const answers = {
      intro_0: makeStoredAnswer('intro_0', 100),
    };
    const progressData = {
      total: 2,
      answered: ['intro_0'],
      isDynamic: false,
    };

    failingStorageEngine.failNextWrite();
    failingStorageEngine.failNextProgressWrite();
    await storageEngine.saveAnswers(answers);
    await expect(storageEngine.updateProgressData(progressData)).rejects.toThrow('Progress update failed');
    await expect(storageEngine.flushPendingParticipantData()).rejects.toThrow('Participant data upload failed');

    await storageEngine.retryFailedWrites();

    const persistedParticipant = await failingStorageEngine.getPersistedParticipantData(participantSession.participantId);
    expect(persistedParticipant).toEqual(expect.objectContaining({ answers }));
    const sequenceAssignments = await storageEngine.getAllSequenceAssignments(studyId);
    const sequenceAssignment = sequenceAssignments.find(
      (assignment) => assignment.participantId === participantSession.participantId,
    );
    expect(sequenceAssignment).toEqual(expect.objectContaining(progressData));
  });

  test('retryFailedWrites persists failed progress before resolving', async () => {
    const failingStorageEngine = new FailingParticipantDataLocalStorageEngine(true);
    storageEngine = failingStorageEngine;
    await storageEngine.connect();
    await storageEngine.initializeStudyDb(studyId);
    const participantSession = await storageEngine.initializeParticipantSession({}, configSimple, participantMetadata);
    const progressData = {
      total: 4,
      answered: ['intro_0', 'trial_0'],
      isDynamic: false,
    };
    const onWriteError = vi.fn();
    storageEngine.subscribeToParticipantDataWriteErrors(onWriteError);

    failingStorageEngine.failNextProgressWrite();
    await expect(storageEngine.updateProgressData(progressData)).rejects.toThrow('Progress update failed');
    expect(onWriteError).toHaveBeenCalledWith(expect.objectContaining({
      message: 'Progress update failed',
    }));

    await storageEngine.retryFailedWrites();

    const sequenceAssignments = await storageEngine.getAllSequenceAssignments(studyId);
    const sequenceAssignment = sequenceAssignments.find(
      (assignment) => assignment.participantId === participantSession.participantId,
    );
    expect(sequenceAssignment).toEqual(expect.objectContaining(progressData));
  });

  test('retryFailedWrites retries failed provenance before resolving', async () => {
    const failingStorageEngine = new FailingParticipantDataLocalStorageEngine(true);
    storageEngine = failingStorageEngine;
    await storageEngine.connect();
    await storageEngine.initializeStudyDb(studyId);
    const participantSession = await storageEngine.initializeParticipantSession({}, configSimple, participantMetadata);
    const provenanceGraph = {
      root: 'root',
      current: 'root',
      nodes: {
        root: {
          id: 'root',
          createdOn: 10,
          children: [],
        },
      },
    } as unknown as TrrackedProvenance;
    const storedProvenanceToRetry = {
      aboveStimulus: undefined,
      belowStimulus: undefined,
      sidebar: undefined,
      stimulus: provenanceGraph,
    };

    failingStorageEngine.failNextProvenanceWrite();
    await expect(storageEngine.saveProvenance(storedProvenanceToRetry, 'intro_0')).rejects.toThrow('Provenance upload failed');

    await storageEngine.retryFailedWrites();

    const storedProvenance = await storageEngine.getProvenance('intro_0', participantSession.participantId);
    expect(storedProvenance).toEqual(expect.objectContaining({ stimulus: provenanceGraph }));
  });

  test('saveAnswers strips inline provenance and stores it as a task asset', async () => {
    const participantSession = await storageEngine.initializeParticipantSession({}, configSimple, participantMetadata);
    const identifier = 'intro_0';
    const provenanceGraph = {
      root: 'root',
      current: 'root',
      nodes: {
        root: {
          id: 'root',
          createdOn: 10,
          children: [],
        },
      },
    } as unknown as TrrackedProvenance;
    const answerWithProvenance = {
      ...makeStoredAnswer(identifier, 100),
      provenanceGraph: {
        aboveStimulus: undefined,
        belowStimulus: undefined,
        sidebar: undefined,
        stimulus: provenanceGraph,
      },
    };

    await storageEngine.saveAnswers({
      [identifier]: answerWithProvenance,
    });
    await storageEngine.flushPendingParticipantData();

    const participantData = await storageEngine.getParticipantData(participantSession.participantId);
    expect(participantData).toBeDefined();
    expect('provenanceGraph' in participantData!.answers[identifier]).toBe(false);

    const storedProvenance = await storageEngine.getProvenance(identifier, participantSession.participantId);
    expect(storedProvenance).toEqual({
      aboveStimulus: undefined,
      belowStimulus: undefined,
      sidebar: undefined,
      stimulus: provenanceGraph,
    });
  });

  test('saveProvenance with null/undefined deletes existing provenance asset', async () => {
    storageEngine = new LocalStorageEngine(true);
    await storageEngine.connect();
    await storageEngine.initializeStudyDb(studyId);
    sequenceArray = await generateSequenceArray(configSimple);
    const participantSession = await storageEngine.initializeParticipantSession({}, configSimple, participantMetadata);
    const identifier = 'intro_0';

    // First, save a provenance asset
    const provenanceGraph = {
      root: 'root',
      current: 'root',
      nodes: {
        root: {
          id: 'root',
          createdOn: 10,
          children: [],
        },
      },
    } as unknown as TrrackedProvenance;
    await storageEngine.saveProvenance({
      aboveStimulus: undefined,
      belowStimulus: undefined,
      sidebar: undefined,
      stimulus: provenanceGraph,
    }, identifier);

    // Verify it was saved
    let storedProvenance = await storageEngine.getProvenance(identifier, participantSession.participantId);
    expect(storedProvenance).toEqual({
      aboveStimulus: undefined,
      belowStimulus: undefined,
      sidebar: undefined,
      stimulus: provenanceGraph,
    });

    // Now save with null — should delete the existing asset
    await storageEngine.saveProvenance(null, identifier);

    // Verify it was deleted
    storedProvenance = await storageEngine.getProvenance(identifier, participantSession.participantId);
    expect(storedProvenance).toBeNull();
  });

  test('saveAnswers coalesces to the latest answer and finalizeParticipant persists completion after delayed writes', async () => {
    storageEngine = new DelayedLocalStorageEngine(true);
    await storageEngine.connect();
    await storageEngine.initializeStudyDb(studyId);
    sequenceArray = await generateSequenceArray(configSimple);
    await storageEngine.setSequenceArray(sequenceArray);
    await storageEngine.initializeParticipantSession({}, configSimple, participantMetadata);

    const delayedStorageEngine = storageEngine as DelayedLocalStorageEngine;
    const identifier = 'intro_0';

    delayedStorageEngine.holdNextParticipantDataWrite();
    await storageEngine.saveAnswers({
      [identifier]: makeStoredAnswer(identifier, 100),
    });

    const firstWritePromise = storageEngine.flushPendingParticipantData();
    await delayedStorageEngine.waitForHeldParticipantDataWrite();

    await storageEngine.saveAnswers({
      [identifier]: makeStoredAnswer(identifier, 200),
    });

    const finalizePromise = storageEngine.finalizeParticipant();

    delayedStorageEngine.releaseHeldParticipantDataWrite();

    await firstWritePromise;

    const finalizeResult = await finalizePromise;
    expect(finalizeResult.status).toBe('complete');

    const participantData = await storageEngine.getParticipantData();
    expect(participantData).toBeDefined();
    expect(participantData!.answers[identifier].endTime).toBe(200);

    const sequenceAssignments = await storageEngine.getAllSequenceAssignments(studyId);
    const sequenceAssignment = sequenceAssignments.find(
      (assignment) => assignment.participantId === participantData!.participantId,
    );
    expect(sequenceAssignment?.completed).not.toBeNull();
  });

  test('initializeParticipantSession recovers the latest local participant data while remote writes are pending', async () => {
    storageEngine = new DelayedLocalStorageEngine(true);
    await storageEngine.connect();
    await storageEngine.initializeStudyDb(studyId);
    sequenceArray = await generateSequenceArray(configSimple);
    await storageEngine.setSequenceArray(sequenceArray);
    await storageEngine.initializeParticipantSession({}, configSimple, participantMetadata);

    const delayedStorageEngine = storageEngine as DelayedLocalStorageEngine;
    const identifier = 'intro_0';

    delayedStorageEngine.holdNextParticipantDataWrite();
    await storageEngine.saveAnswers({
      [identifier]: makeStoredAnswer(identifier, 100),
    });

    await delayedStorageEngine.waitForHeldParticipantDataWrite();

    const recoveredStorageEngine = new LocalStorageEngine(true);
    await recoveredStorageEngine.connect();
    await recoveredStorageEngine.initializeStudyDb(studyId);

    const recoveredParticipantSession = await recoveredStorageEngine.initializeParticipantSession(
      {},
      configSimple,
      participantMetadata,
    );

    expect(recoveredParticipantSession.answers[identifier].endTime).toBe(100);

    delayedStorageEngine.releaseHeldParticipantDataWrite();
    await storageEngine.flushPendingParticipantData();

    // @ts-expect-error using protected method for testing
    await recoveredStorageEngine._testingReset(studyId);
  });

  test('updateProgressData preserves completion when progress is updated after completion', async () => {
    const participantSession = await storageEngine.initializeParticipantSession({}, configSimple, participantMetadata);
    const { participantId } = participantSession;
    const identifier = 'intro_0';

    await storageEngine.saveAnswers({
      [identifier]: makeStoredAnswer(identifier, 100),
    });
    await storageEngine.flushPendingParticipantData();

    const finalizeResult = await storageEngine.finalizeParticipant();
    expect(finalizeResult.status).toBe('complete');

    let sequenceAssignments = await storageEngine.getAllSequenceAssignments(studyId);
    let sequenceAssignment = sequenceAssignments.find((assignment) => assignment.participantId === participantId);
    expect(sequenceAssignment).toBeDefined();
    expect(sequenceAssignment!.completed).not.toBeNull();
    const completedTime = sequenceAssignment!.completed;

    await storageEngine.updateProgressData({
      total: 29,
      answered: ['intro', 'late-progress'],
      isDynamic: false,
    });

    sequenceAssignments = await storageEngine.getAllSequenceAssignments(studyId);
    sequenceAssignment = sequenceAssignments.find((assignment) => assignment.participantId === participantId);
    expect(sequenceAssignment).toBeDefined();
    expect(sequenceAssignment!.completed).toBe(completedTime);
    expect(sequenceAssignment!.total).toBe(29);
    expect(sequenceAssignment!.answered).toEqual(['intro', 'late-progress']);
  });

  test('finalizeParticipant completes when there are no answered questions', async () => {
    const participantSession = await storageEngine.initializeParticipantSession({}, configSimple, participantMetadata);

    const finalizeResult = await storageEngine.finalizeParticipant();
    expect(finalizeResult.status).toBe('complete');

    const participantData = await storageEngine.getParticipantData(participantSession.participantId);
    expect(participantData).toBeDefined();

    const sequenceAssignments = await storageEngine.getAllSequenceAssignments(studyId);
    const sequenceAssignment = sequenceAssignments.find((assignment) => assignment.participantId === participantSession.participantId);
    expect(sequenceAssignment).toBeDefined();
    expect(sequenceAssignment!.completed).not.toBeNull();
  });

  test('getWaveformPeaks returns null when no peaks are cached', async () => {
    const { participantId } = await storageEngine.initializeParticipantSession({}, configSimple, participantMetadata);
    expect(await storageEngine.getWaveformPeaks('intro_0', participantId)).toBeNull();
  });

  test('saveWaveformPeaks caches peaks that getWaveformPeaks returns', async () => {
    const { participantId } = await storageEngine.initializeParticipantSession({}, configSimple, participantMetadata);
    const waveformPeaks = { peaks: [[0.1, -0.2, 0.3], [0.2, -0.1, 0]], duration: 12.5 };

    await storageEngine.saveWaveformPeaks(waveformPeaks, 'intro_0', participantId);

    expect(await storageEngine.getWaveformPeaks('intro_0', participantId)).toEqual(waveformPeaks);
    expect(await storageEngine.getWaveformPeaks('intro_1', participantId)).toBeNull();
  });

  test('saveAudioRecording clears cached waveform peaks for that task only', async () => {
    const { participantId } = await storageEngine.initializeParticipantSession({}, configSimple, participantMetadata);
    const waveformPeaks = { peaks: [[0.1, 0.2]], duration: 3 };
    await storageEngine.saveWaveformPeaks(waveformPeaks, 'intro_0', participantId);
    await storageEngine.saveWaveformPeaks(waveformPeaks, 'intro_1', participantId);

    await storageEngine.saveAudioRecording(new Blob(['new audio'], { type: 'audio/webm' }), 'intro_0');

    expect(await storageEngine.getWaveformPeaks('intro_0', participantId)).toBeNull();
    expect(await storageEngine.getWaveformPeaks('intro_1', participantId)).toEqual(waveformPeaks);
  });

  test.each([
    ['a non-object', 'peaks'],
    ['missing peaks', { duration: 10 }],
    ['non-array peaks', { peaks: 'nope', duration: 10 }],
    ['no channels', { peaks: [], duration: 10 }],
    ['an empty channel', { peaks: [[]], duration: 10 }],
    ['a non-array channel', { peaks: [[0.1], 'nope'], duration: 10 }],
    ['a non-numeric value', { peaks: [[0.1, 'oops']], duration: 10 }],
    ['an out-of-range value', { peaks: [[0.1, 1.1]], duration: 10 }],
    ['a non-finite value', { peaks: [[0.1, null]], duration: 10 }],
    ['channels of different lengths', { peaks: [[0.1, 0.2], [0.3]], duration: 10 }],
    ['missing duration', { peaks: [[0.1, 0.2]] }],
    ['a non-numeric duration', { peaks: [[0.1, 0.2]], duration: 'ten' }],
    ['a zero duration', { peaks: [[0.1, 0.2]], duration: 0 }],
    ['a negative duration', { peaks: [[0.1, 0.2]], duration: -5 }],
  ])('getWaveformPeaks treats cached peaks with %s as a miss', async (_label, malformed) => {
    const { participantId } = await storageEngine.initializeParticipantSession({}, configSimple, participantMetadata);
    // @ts-expect-error using protected method to store malformed cache data
    await storageEngine._pushToStorage(`audio/${participantId}_intro_0`, 'waveform.peaks.json', malformed);

    expect(await storageEngine.getWaveformPeaks('intro_0', participantId)).toBeNull();
  });

  test('getScreenRecordingUrl and getWebcamRecordingUrl return a URL for the saved recording', async () => {
    const { participantId } = await storageEngine.initializeParticipantSession({}, configSimple, participantMetadata);
    await storageEngine.saveScreenRecording(new Blob(['screen'], { type: 'video/webm' }), 'intro_0');
    await storageEngine.saveWebcamRecording(new Blob(['webcam'], { type: 'video/webm' }), 'intro_0');

    const screenUrl = await storageEngine.getScreenRecordingUrl('intro_0', participantId);
    const webcamUrl = await storageEngine.getWebcamRecordingUrl('intro_0', participantId);

    expect(screenUrl).toEqual(expect.any(String));
    expect(webcamUrl).toEqual(expect.any(String));
    expect(screenUrl).not.toBe(webcamUrl);
  });

  test.each([false, true])('keeps the newer audio take when an earlier write is delayed (fails: %s)', async (fail) => {
    const delayedStorageEngine = new DelayedLocalStorageEngine(true);
    storageEngine = delayedStorageEngine;
    await storageEngine.connect();
    await storageEngine.initializeStudyDb(studyId);
    sequenceArray = await generateSequenceArray(configSimple);
    await storageEngine.setSequenceArray(sequenceArray);
    const { participantId } = await storageEngine.initializeParticipantSession({}, configSimple, participantMetadata);
    const task = 'intro_0';
    const replacement = new Blob(['replacement audio']);

    delayedStorageEngine.holdNextAssetUpload({ fail });
    const partial = storageEngine.saveAudioRecording(new Blob(['partial']), task).catch(() => undefined);
    await delayedStorageEngine.waitForHeldAssetUpload();
    const retry = storageEngine.saveAudioRecording(replacement, task);
    try {
      await storageEngine.saveAudioRecording(new Blob(['another trial']), 'intro_1');
      expect(delayedStorageEngine.audioSize(participantId, task)).toBeUndefined();
    } finally {
      delayedStorageEngine.releaseHeldAssetUpload();
      await Promise.all([partial, retry]);
    }

    await storageEngine.retryFailedWrites();
    expect(delayedStorageEngine.audioSize(participantId, task)).toBe(replacement.size);
  });

  describe('failed uploads', () => {
    const identifier = 'intro_0';
    const interactionHistory = {
      aboveStimulus: undefined,
      belowStimulus: undefined,
      sidebar: undefined,
      stimulus: { root: 'root', current: 'root', nodes: { root: { id: 'root', createdOn: 10, children: [] } } } as unknown as TrrackedProvenance,
    };
    const progress = { total: 2, answered: [identifier], isDynamic: false };
    let engine: FlakyUploadLocalStorageEngine;
    let participantId: string;

    // Each entry saves one kind of participant upload and names the stored object it writes.
    const uploads = {
      answers: { path: () => `participants/${participantId}_participantData`, save: () => engine.saveAnswers({ [identifier]: makeStoredAnswer(identifier, 100) }) },
      'interaction history': { path: () => `provenance/${participantId}_${identifier}`, save: () => engine.saveProvenance(interactionHistory, identifier) },
      progress: { path: () => 'progress', save: () => engine.updateProgressData(progress) },
      audio: { path: () => `audio/${participantId}_${identifier}`, save: () => engine.saveAudioRecording(new Blob(['audio']), identifier) },
      screen: { path: () => `screenRecording/${participantId}_${identifier}`, save: () => engine.saveScreenRecording(new Blob(['screen']), identifier) },
      webcam: { path: () => `webcamRecording/${participantId}_${identifier}`, save: () => engine.saveWebcamRecording(new Blob(['webcam']), identifier) },
    };
    const kinds = Object.keys(uploads) as (keyof typeof uploads)[];
    const saveAnswer = (target: StorageEngine, endTime: number) => target.saveAnswers({ [identifier]: makeStoredAnswer(identifier, endTime) });
    // The same participant in a reloaded page or a second tab: storage is shared, but memory is not.
    const openAnotherTab = async () => {
      const tab = new FlakyUploadLocalStorageEngine(true);
      await tab.connect();
      await tab.initializeStudyDb(studyId);
      await tab.initializeParticipantSession({}, configSimple, participantMetadata, participantId);
      tab.uploaded.length = 0;
      return tab;
    };
    const isCompleted = async () => (await engine.getSequenceAssignment(studyId, participantId))!.completed !== null;

    beforeEach(async () => {
      engine = new FlakyUploadLocalStorageEngine(true);
      storageEngine = engine;
      await engine.connect();
      await engine.initializeStudyDb(studyId);
      ({ participantId } = await engine.initializeParticipantSession({}, configSimple, participantMetadata));
      engine.uploaded.length = 0;
    });

    test.each(kinds)('finalizeParticipant never completes without the %s, however many attempts fail', async (kind) => {
      const { path, save } = uploads[kind];
      engine.offline = path();
      await save().catch(() => undefined);

      for (let attempt = 0; attempt < 4; attempt += 1) {
        // eslint-disable-next-line no-await-in-loop
        expect(await engine.finalizeParticipant()).toEqual({ status: 'error', message: 'Upload failed' });
      }
      expect(await isCompleted()).toBe(false);

      engine.offline = undefined;
      expect(await engine.finalizeParticipant()).toEqual({ status: 'complete' });
      expect(engine.uploaded).toContain(path());
      expect(await isCompleted()).toBe(true);
    });

    test.each(kinds.filter((kind) => kind !== 'answers'))('saving a later task\'s answers uploads the failed %s', async (kind) => {
      const { path, save } = uploads[kind];
      engine.offline = path();
      await expect(save()).rejects.toThrow('Upload failed');
      engine.offline = undefined;

      await engine.saveAnswers({ [identifier]: makeStoredAnswer(identifier, 100) });

      await vi.waitFor(() => expect(engine.uploaded).toContain(path()));
    });

    test.each(['failed to upload', 'were still waiting to upload'])('answers that %s before a reload are uploaded before completing', async (reason) => {
      if (reason === 'failed to upload') {
        engine.offline = uploads.answers.path();
        await saveAnswer(engine, 100);
        await expect(engine.flushPendingParticipantData()).rejects.toThrow('Upload failed');
      } else {
        engine.holdAnswers();
        await saveAnswer(engine, 100);
      }
      expect((await engine.getStoredParticipant(participantId)).answers).toEqual({});

      const reloaded = await openAnotherTab();
      reloaded.offline = uploads.answers.path();
      expect((await reloaded.finalizeParticipant()).status).toBe('error');
      expect(await isCompleted()).toBe(false);

      reloaded.offline = undefined;
      expect(await reloaded.finalizeParticipant()).toEqual({ status: 'complete' });
      expect((await reloaded.getStoredParticipant(participantId)).answers[identifier].endTime).toBe(100);
    });

    test('does not upload answers again when the stored copy is already up to date', async () => {
      await saveAnswer(engine, 100);
      await engine.flushPendingParticipantData();

      const reloaded = await openAnotherTab();

      expect(await reloaded.finalizeParticipant()).toEqual({ status: 'complete' });
      expect(reloaded.uploaded).not.toContain(uploads.answers.path());
    });

    test.each(['failed', 'waiting'])('a %s save in an older tab does not replace the answers completed in another tab', async (state) => {
      if (state === 'failed') engine.offline = uploads.answers.path();
      else engine.holdAnswers();
      await saveAnswer(engine, 100);
      if (state === 'failed') await expect(engine.flushPendingParticipantData()).rejects.toThrow('Upload failed');
      const newerTab = await openAnotherTab();
      await saveAnswer(newerTab, 200);
      expect(await newerTab.finalizeParticipant()).toEqual({ status: 'complete' });

      engine.offline = undefined;
      expect(await engine.finalizeParticipant()).toEqual({ status: 'complete' });
      await engine.flushPendingParticipantData();
      await engine.retryFailedWrites();

      expect(engine.uploaded).toEqual([]);
      expect((await engine.getStoredParticipant(participantId)).answers[identifier].endTime).toBe(200);
    });

    test.each(kinds)('finishes after data collection is turned off, even if the %s never uploaded', async (kind) => {
      const { path, save } = uploads[kind];
      engine.offline = path();
      await save().catch(() => undefined);
      await engine.setMode(studyId, 'dataCollectionEnabled', false);

      expect(await engine.finalizeParticipant()).toEqual({ status: 'complete' });
    });

    test('saving an automatic block tag retries a failed recording', async () => {
      const { path, save } = uploads.audio;
      engine.offline = path();
      await expect(save()).rejects.toThrow('Upload failed');
      engine.offline = undefined;

      await engine.addParticipantTags(['block-id']);

      await vi.waitFor(() => expect(engine.uploaded).toContain(path()));
    });

    test('a retry includes answers this browser is still saving', async () => {
      engine.offline = uploads.answers.path();
      await saveAnswer(engine, 100);
      await expect(engine.flushPendingParticipantData()).rejects.toThrow('Upload failed');
      engine.offline = undefined;
      engine.holdAnswers();

      const saving = saveAnswer(engine, 200);
      await engine.retryFailedWrites();

      expect((await engine.getStoredParticipant(participantId)).answers[identifier].endTime).toBe(200);
      await saving;
    });

    test('answers waiting to upload are not written to a study opened in the same tab', async () => {
      engine.holdAnswers();
      await saveAnswer(engine, 100);

      await engine.initializeStudyDb('other-study');
      await engine.flushPendingParticipantData();

      expect(engine.uploaded).toEqual([]);
    });

    test('an upload queued behind another is not written to a study opened in the same tab', async () => {
      const queued = expect(engine.updateProgressData(progress)).rejects.toThrow('study changed');
      // @ts-expect-error switching studies before the queued upload starts
      engine.studyId = 'other-study';
      await queued;

      expect(engine.uploaded).toEqual([]);
    });

    test('reports the database as connected again once a check succeeds', async () => {
      engine.failNextDatabaseCheck();
      await expect(engine.checkDatabase()).rejects.toThrow('Database check failed');
      expect(engine.isConnected()).toBe(false);

      await engine.checkDatabase();

      expect(engine.isConnected()).toBe(true);
    });

    test('retries every failed recording, not only the last one', async () => {
      engine.offline = `audio/${participantId}_`;
      await expect(engine.saveAudioRecording(new Blob(['first']), 'intro_0')).rejects.toThrow('Upload failed');
      await expect(engine.saveAudioRecording(new Blob(['second']), 'intro_1')).rejects.toThrow('Upload failed');
      engine.offline = undefined;

      expect(await engine.finalizeParticipant()).toEqual({ status: 'complete' });
      expect(engine.uploaded).toEqual(expect.arrayContaining([`audio/${participantId}_intro_0`, `audio/${participantId}_intro_1`]));
    });

    test('newer answers replace a failed upload instead of being overwritten by it', async () => {
      const { path, save } = uploads.answers;
      engine.offline = path();
      await save();
      await expect(engine.flushPendingParticipantData()).rejects.toThrow('Upload failed');
      engine.offline = undefined;

      await engine.saveAnswers({ [identifier]: makeStoredAnswer(identifier, 200) });
      await engine.flushPendingParticipantData();

      expect(engine.uploaded.filter((stored) => stored === path())).toHaveLength(1);
      expect((await engine.getStoredParticipant(participantId)).answers[identifier].endTime).toBe(200);
    });

    test('a failed recording neither blocks nor uploads into the next participant session', async () => {
      const { path, save } = uploads.screen;
      engine.offline = path();
      await expect(save()).rejects.toThrow('Upload failed');
      engine.offline = undefined;
      await engine.clearCurrentParticipantId();
      await engine.initializeParticipantSession({}, configSimple, participantMetadata, 'next-participant');

      expect(await engine.finalizeParticipant()).toEqual({ status: 'complete' });
      expect(engine.uploaded.some((stored) => stored.startsWith('screenRecording/'))).toBe(false);
    });

    test('a failed database check does not fail the retries that follow it', async () => {
      const { path, save } = uploads.answers;
      await save();
      engine.failNextDatabaseCheck();
      await expect(engine.flushPendingParticipantData()).rejects.toThrow('Database check failed');

      await engine.flushPendingParticipantData();

      expect(engine.uploaded).toContain(path());
    });

    test('a participant tag added during a failed database check is still saved', async () => {
      engine.failNextDatabaseCheck();
      await expect(engine.addParticipantTags(['block-id'])).rejects.toThrow('Database check failed');

      expect(await engine.finalizeParticipant()).toEqual({ status: 'complete' });
      expect((await engine.getStoredParticipant(participantId)).participantTags).toEqual(['block-id']);
    });
  });

  test('finalizeParticipant waits for an asset upload still in progress', async () => {
    const delayedStorageEngine = new DelayedLocalStorageEngine(true);
    storageEngine = delayedStorageEngine;
    await storageEngine.connect();
    await storageEngine.initializeStudyDb(studyId);
    await storageEngine.initializeParticipantSession({}, configSimple, participantMetadata);

    delayedStorageEngine.holdNextAssetUpload();
    const upload = storageEngine.saveAudioRecording(new Blob(['audio'], { type: 'audio/webm' }), 'intro_0');
    await delayedStorageEngine.waitForHeldAssetUpload();
    const onFinalized = vi.fn();
    const finalizing = storageEngine.finalizeParticipant().then(onFinalized);
    await new Promise((resolve) => { setTimeout(resolve, 20); });
    expect(onFinalized).not.toHaveBeenCalled();

    delayedStorageEngine.releaseHeldAssetUpload();
    await Promise.all([upload, finalizing]);
    expect(onFinalized).toHaveBeenCalledWith({ status: 'complete' });
  });

  test('finalizeParticipant succeeds after a transient realtime completion failure', async () => {
    storageEngine = new DelayedLocalStorageEngine(true);
    await storageEngine.connect();
    await storageEngine.initializeStudyDb(studyId);
    sequenceArray = await generateSequenceArray(configSimple);
    await storageEngine.setSequenceArray(sequenceArray);
    const participantSession = await storageEngine.initializeParticipantSession({}, configSimple, participantMetadata);

    const delayedStorageEngine = storageEngine as DelayedLocalStorageEngine;
    const identifier = 'intro_0';

    await storageEngine.saveAnswers({
      [identifier]: makeStoredAnswer(identifier, 100),
    });
    await storageEngine.flushPendingParticipantData();

    delayedStorageEngine.failNextRealtimeCompletionAttempt();

    const firstFinalizeResult = await storageEngine.finalizeParticipant();
    expect(firstFinalizeResult.status).toBe('error');
    expect(firstFinalizeResult.message).toContain('Realtime completion update failed');

    const retryFinalizeResult = await storageEngine.finalizeParticipant();
    expect(retryFinalizeResult.status).toBe('complete');

    const participantData = await storageEngine.getParticipantData(participantSession.participantId);
    expect(participantData).toBeDefined();

    const sequenceAssignments = await storageEngine.getAllSequenceAssignments(studyId);
    const sequenceAssignment = sequenceAssignments.find(
      (assignment) => assignment.participantId === participantSession.participantId,
    );
    expect(sequenceAssignment).toBeDefined();
    expect(sequenceAssignment!.completed).not.toBeNull();
  });

  test('finalizeParticipant waits for a high-latency asset upload before completing', async () => {
    storageEngine = new DelayedLocalStorageEngine(true);
    await storageEngine.connect();
    await storageEngine.initializeStudyDb(studyId);
    sequenceArray = await generateSequenceArray(configSimple);
    await storageEngine.setSequenceArray(sequenceArray);
    await storageEngine.initializeParticipantSession({}, configSimple, participantMetadata);

    const delayedStorageEngine = storageEngine as DelayedLocalStorageEngine;
    const identifier = 'intro_0';

    await storageEngine.saveAnswers({
      [identifier]: makeStoredAnswer(identifier, 100),
    });
    await storageEngine.flushPendingParticipantData();

    delayedStorageEngine.holdNextAssetUpload();

    const assetUploadPromise = storageEngine.saveAudioRecording(
      new Blob(['audio'], { type: 'audio/webm' }),
      identifier,
    );
    await delayedStorageEngine.waitForHeldAssetUpload();

    const finalizePromise = storageEngine.finalizeParticipant();
    let finalizeSettled = false;
    finalizePromise.finally(() => {
      finalizeSettled = true;
    });

    await Promise.resolve();
    expect(finalizeSettled).toBe(false);

    delayedStorageEngine.releaseHeldAssetUpload();

    await assetUploadPromise;

    const finalizeResult = await finalizePromise;
    expect(finalizeResult.status).toBe('complete');
  });

  test('finalizeParticipant waits for a stopping recorder and the upload it starts', async () => {
    storageEngine = new DelayedLocalStorageEngine(true);
    await storageEngine.connect();
    await storageEngine.initializeStudyDb(studyId);
    sequenceArray = await generateSequenceArray(configSimple);
    await storageEngine.setSequenceArray(sequenceArray);
    await storageEngine.initializeParticipantSession({}, configSimple, participantMetadata);

    const delayedStorageEngine = storageEngine as DelayedLocalStorageEngine;
    const identifier = 'intro_0';

    await storageEngine.saveAnswers({
      [identifier]: makeStoredAnswer(identifier, 100),
    });
    await storageEngine.flushPendingParticipantData();

    delayedStorageEngine.holdNextAssetUpload();

    let recorderStopped!: () => void;
    storageEngine.trackRecorderStop(new Promise((resolve) => { recorderStopped = resolve; }));
    const finalizePromise = storageEngine.finalizeParticipant();
    let finalizeSettled = false;
    finalizePromise.finally(() => {
      finalizeSettled = true;
    });

    await new Promise((resolve) => { setTimeout(resolve, 20); });
    expect(finalizeSettled).toBe(false);
    const lateAssetUploadPromise = storageEngine.saveAudioRecording(
      new Blob(['audio'], { type: 'audio/webm' }),
      identifier,
    );
    recorderStopped();

    await delayedStorageEngine.waitForHeldAssetUpload();
    expect(finalizeSettled).toBe(false);

    delayedStorageEngine.releaseHeldAssetUpload();

    await lateAssetUploadPromise;

    const finalizeResult = await finalizePromise;
    expect(finalizeResult.status).toBe('complete');
  });

  test('saveWebcamRecording persists a webcam asset for the current participant', async () => {
    await storageEngine.initializeParticipantSession({}, configSimple, participantMetadata);

    await expect(
      storageEngine.saveWebcamRecording(new Blob(['webcam'], { type: 'video/webm' }), 'intro_0'),
    ).resolves.toBeUndefined();
  });

  // getAudio and saveAudio untestable due to browser-specific implementation

  test('getSequenceArray returns the sequence array', async () => {
    const sequences = await storageEngine.getSequenceArray();
    expect(sequences).toEqual(sequenceArray);
  });

  test('getSequenceArray returns empty array if no sequences are set', async () => {
    const emptyStorageEngine = new LocalStorageEngine();
    await emptyStorageEngine.connect();
    await emptyStorageEngine.initializeStudyDb('test-study-empty');
    const sequences = await emptyStorageEngine.getSequenceArray();
    expect(sequences).toEqual(null);
  });

  test('setSequenceArray sets the sequence array', async () => {
    const newSequenceArray: Sequence[] = [
      {
        id: 'test-block',
        orderPath: 'root-0',
        order: 'fixed',
        components: ['component-1', 'component-2'],
        skip: [
          {
            name: 'component-1',
            check: 'responses',
            to: 'end',
          },
        ],
      },
    ];
    await storageEngine.setSequenceArray(newSequenceArray);
    const sequences = await storageEngine.getSequenceArray();
    expect(sequences).toEqual(newSequenceArray);
  });

  test('setSequenceArray throws error if not connected', async () => {
    const disconnectedStorageEngine = new LocalStorageEngine();
    await expect(disconnectedStorageEngine.setSequenceArray([])).rejects.toThrow('Study database not initialized');
  });

  // createSnapshot, restoreSnapshot, renameSnapshot, removeSnapshotOrLive, getSnapshots tests
  test('createSnapshot, restoreSnapshot, renameSnapshot, removeSnapshotOrLive, getSnapshots work correctly', async () => {
    const actionResponse1 = await storageEngine.createSnapshot('non-existent', false);
    expect(actionResponse1).toBeDefined();
    expect(actionResponse1.status).toBe('FAILED');
    expect(actionResponse1.error).toBeDefined();
    expect(actionResponse1.error!.message).toBe('There is currently no data in your study. A snapshot could not be created.');
    expect(actionResponse1.error!.title).toBe('Failed to Create Snapshot.');
    expect(actionResponse1.notifications).not.toBeDefined();

    await storageEngine.initializeParticipantSession({}, configSimple, participantMetadata);

    const actionResponse2 = await storageEngine.createSnapshot(studyId, false);
    expect(actionResponse2).toBeDefined();
    expect(actionResponse2.status).toBe('SUCCESS');
    expect(actionResponse2.error).not.toBeDefined();
    expect(actionResponse2.notifications).toBeDefined();
    expect(actionResponse2.notifications!.length).toBe(1);
    expect(actionResponse2.notifications![0].title).toBe('Success!');
    expect(actionResponse2.notifications![0].message).toBe('Successfully created snapshot');
    expect(actionResponse2.notifications![0].color).toBe('green');

    // Get the snapshot list
    let snapshots = await storageEngine.getSnapshots(studyId);
    expect(snapshots).toBeDefined();
    expect(Object.keys(snapshots).length).toBe(1);
    expect(Object.values(snapshots)[0].name).toBeDefined();

    // Rename the snapshot
    const snapshotKey = Object.keys(snapshots)[0];
    const newSnapshotName = 'renamed-snapshot';
    const renameResponse = await storageEngine.renameSnapshot(snapshotKey, newSnapshotName, studyId);
    expect(renameResponse).toBeDefined();
    expect(renameResponse.status).toBe('SUCCESS');
    expect(renameResponse.error).not.toBeDefined();
    expect(renameResponse.notifications).toBeDefined();
    expect(renameResponse.notifications!.length).toBe(1);
    expect(renameResponse.notifications![0].title).toBe('Success!');
    expect(renameResponse.notifications![0].message).toBe('Successfully renamed snapshot.');
    expect(renameResponse.notifications![0].color).toBe('green');

    // Remove the snapshot
    const removeResponse = await storageEngine.removeSnapshotOrLive(Object.keys(snapshots)[0], studyId);
    expect(removeResponse).toBeDefined();
    expect(removeResponse.status).toBe('SUCCESS');
    expect(removeResponse.error).not.toBeDefined();
    expect(removeResponse.notifications).toBeDefined();
    expect(removeResponse.notifications!.length).toBe(1);
    expect(removeResponse.notifications![0].title).toBe('Success!');
    expect(removeResponse.notifications![0].message).toBe('Successfully deleted snapshot or live data.');
    expect(removeResponse.notifications![0].color).toBe('green');

    snapshots = await storageEngine.getSnapshots(studyId);
    expect(snapshots).toBeDefined();
    expect(Object.keys(snapshots).length).toBe(0);

    const actionResponse3 = await storageEngine.createSnapshot(studyId, true);
    expect(actionResponse3).toBeDefined();
    expect(actionResponse3.status).toBe('SUCCESS');
    expect(actionResponse3.error).not.toBeDefined();
    expect(actionResponse3.notifications).toBeDefined();
    expect(actionResponse3.notifications!.length).toBe(2);
    expect(actionResponse3.notifications![0].title).toBe('Success!');
    expect(actionResponse3.notifications![0].message).toBe('Successfully deleted live data.');
    expect(actionResponse3.notifications![0].color).toBe('green');
    expect(actionResponse3.notifications![1].title).toBe('Success!');
    expect(actionResponse3.notifications![1].message).toBe('Successfully created snapshot');
    expect(actionResponse3.notifications![1].color).toBe('green');

    // Get the snapshot list
    snapshots = await storageEngine.getSnapshots(studyId);
    expect(snapshots).toBeDefined();
    expect(Object.keys(snapshots).length).toBe(1);
    expect(Object.values(snapshots)[0].name).toBeDefined();

    // Restore the snapshot
    const snapshotName = Object.keys(snapshots)[0];
    const restoreResponse = await storageEngine.restoreSnapshot(studyId, snapshotName);
    expect(restoreResponse).toBeDefined();
    expect(restoreResponse.status).toBe('SUCCESS');
    expect(restoreResponse.error).not.toBeDefined();
    expect(restoreResponse.notifications).toBeDefined();
    expect(restoreResponse.notifications!.length).toBe(2);
    expect(restoreResponse.notifications![0].title).toBe('Failed to Create Snapshot.');
    expect(restoreResponse.notifications![0].message).toBe('There is currently no data in your study. A snapshot could not be created.');
    expect(restoreResponse.notifications![0].color).toBe('yellow');
    expect(restoreResponse.notifications![1].title).toBe('Success!');
    expect(restoreResponse.notifications![1].message).toBe('Successfully restored snapshot to live data.');
    expect(restoreResponse.notifications![1].color).toBe('green');
  });
});
