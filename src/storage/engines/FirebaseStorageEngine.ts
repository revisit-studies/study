import { parse as hjsonParse } from 'hjson';
import sha256 from 'crypto-js/sha256';
import localforage from 'localforage';
import { v4 as uuidv4 } from 'uuid';
import { initializeApp } from 'firebase/app';
import {
  deleteObject, getBlob, getDownloadURL, getMetadata, getStorage, ref, uploadBytes, listAll, FirebaseStorage, updateMetadata, type StorageReference,
} from 'firebase/storage';
import {
  CollectionReference, DocumentData, Firestore, Query, Transaction, Timestamp, collection, deleteField, doc, enableNetwork, getDoc, getDocFromServer, getDocs, getDocsFromServer, initializeFirestore, onSnapshot, runTransaction, serverTimestamp, setDoc, updateDoc, getCountFromServer, limit, orderBy, query, where,
} from 'firebase/firestore';
import { ReCaptchaV3Provider, ReCaptchaEnterpriseProvider, initializeAppCheck } from '@firebase/app-check';
import {
  browserPopupRedirectResolver, getAuth, GoogleAuthProvider, onAuthStateChanged, signInAnonymously, signInWithPopup, signOut,
} from '@firebase/auth';
import {
  gzipText, isParticipantData, isWebKitBrowser, readStorageText, rebuildSequenceAllocator, retrySequenceAllocation,
} from './utils/storageEngineHelpers';
import {
  assertAutoTimeoutRestoreSupported, shouldValidateAutoTimeoutStage, assertAutoTimeoutStageSupported, StageAllocation, CloudStorageEngine, REVISIT_MODE, StorageObjectType, StorageObject, UserManagementData, SequenceAssignment, SnapshotDocContent, StoredUser, RuntimeStudySettings, cleanupModes, consumesCapacity, isStageParticipantLimitEnabled, ModesAndStageData, StageInfo, StageUpdates, StageData, applyStageUpdates, StageCapacityExceededError, getBetweenSubjectsCombinationKey, getConfigConditionKeys, getEligibleStageSequences, getLeastServedSequence, getStageAllocationFromAssignments, getStageParticipantCounts, assertAppendOnlyConditions, validateStageParticipantLimits, SequenceAssignmentAllocation, SequenceAllocator, ADMISSION_POLICY_LOCK_KEY, getInitializeParticipantLockKey, getParticipantLockKey, SNAPSHOT_DIRECTORY_SUFFIXES,
} from './types';
import type { ScreenRecordingLookup } from './types';
import { EditedText, TaglessEditedText } from '../../analysis/individualStudy/thinkAloud/types';
import { DISTINCT_COLOR_PALETTE } from '../../utils/colors';
import { StudyConfig } from '../../parser/types';
import { ParticipantData } from '../types';
import { SnapshotParticipantCounts } from './utils/snapshotParticipantCounts';
import { CONVERSION_STATUS_KEY, isScreenRecordingPath, isScreenRecordingReady } from './utils/screenRecordingConversion';
import { fetchFreshStorageObject } from './utils/fetchFreshStorageObject';
import {
  LOCK_LEASE_MS, LockHolder, isSameLockHolder, parseLockHolder, startLeaseClock,
} from './utils/lockLease';

type FirebaseStageAllocation = StageAllocation & { hasUnkeyedAssignments?: boolean };

type HeldLock = {
  document: ReturnType<typeof doc>;
  token: string;
  markLost: () => void;
  // The expiry write for older clients that started when the lock was taken.
  expiryWrite: Promise<void>;
};

// The locks that guard a participant's assignment and the allocation it updates.
// Admission operations that write an assignment also hold the participant's lock,
// except orphan cleanup, which fences on the admission lock itself.
function participantLockKeys(participantId: string) {
  return [getParticipantLockKey(participantId), getInitializeParticipantLockKey(participantId)];
}

// The lock that guards study settings, stages and the active config. This
// engine merges settings writes in transactions, so it never takes 'study-settings'.
const STUDY_LOCK_KEYS = [ADMISSION_POLICY_LOCK_KEY];

type AllocationState = {
  revision: number;
  nextCreationIndex: number;
  assignments: SequenceAssignment[];
  allocator: SequenceAllocator;
  hasAllocator: boolean;
};

// How long a lock release waits for the expiry write for older clients.
const LOCK_EXPIRY_WRITE_WAIT_MS = 2_000;

// Resolves when the promise settles or after ms, whichever comes first.
function settledWithin(promise: Promise<unknown>, ms: number) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  return Promise.race([
    promise,
    new Promise<void>((resolve) => { timer = setTimeout(resolve, ms); }),
  ]).finally(() => clearTimeout(timer));
}

export class FirebaseStorageEngine extends CloudStorageEngine {
  protected override hasAtomicSequenceReservation = true;

  private readonly serverClockId = uuidv4();

  private serverClockRead: Promise<{ serverNow: number; requestedAt: number }> | undefined;

  private assignmentReference(participantId: string) {
    return doc(collection(doc(this.studyCollection, 'sequenceAssignment'), 'sequenceAssignment'), participantId);
  }

  private stageAllocationReference(stage: string, studyCollection = this.studyCollection) {
    return doc(collection(doc(studyCollection, 'allocation'), 'stages'), sha256(stage).toString());
  }

  private async readAllocation(transaction: Transaction, studyCollection = this.studyCollection): Promise<AllocationState> {
    const revision = await transaction.get(doc(studyCollection, 'allocation'));
    const allocator = await transaction.get(doc(studyCollection, 'sequenceAssignmentAllocator'));
    // Every reservation/rejection/restoration writes this revision in its transaction.
    // A concurrent assignment change invalidates the query below and retries the
    // transaction. This lets the existing assignment collection remain authoritative
    // without trusting browser clocks or querying a collection through Transaction.get.
    const snapshot = await getDocsFromServer(collection(doc(studyCollection, 'sequenceAssignment'), 'sequenceAssignment'));
    const assignments = snapshot.docs.map((item) => {
      const data = item.data();
      return {
        ...data,
        timestamp: data.timestamp instanceof Timestamp ? data.timestamp.toMillis() : data.timestamp,
        createdTime: data.createdTime instanceof Timestamp ? data.createdTime.toMillis() : data.createdTime,
        completed: data.completed instanceof Timestamp ? data.completed.toMillis() : data.completed,
      } as SequenceAssignment;
    }).sort((a, b) => a.timestamp - b.timestamp);
    return {
      revision: revision.data()?.revision ?? 0,
      nextCreationIndex: Math.max((allocator.data() as SequenceAllocator | undefined)?.nextCreationIndex ?? 0, rebuildSequenceAllocator(assignments).nextCreationIndex),
      allocator: (allocator.data() as SequenceAllocator | undefined) ?? rebuildSequenceAllocator(assignments),
      hasAllocator: allocator.exists(),
      assignments,
    };
  }

  private writeAllocation(transaction: Transaction, state: AllocationState, stage: string, conditionKeys?: string[], studyCollection = this.studyCollection) {
    transaction.set(doc(studyCollection, 'allocation'), {
      revision: state.revision + 1,
      nextCreationIndex: state.nextCreationIndex,
    });
    if (state.hasAllocator) transaction.set(doc(studyCollection, 'sequenceAssignmentAllocator'), { ...state.allocator, nextCreationIndex: state.nextCreationIndex });
    const rowCounts: Record<string, number> = {};
    const counts: Record<string, number> = {};
    state.assignments.filter((assignment) => assignment.stage === stage && consumesCapacity(assignment)).forEach((assignment) => {
      if (assignment.sequenceKey) rowCounts[assignment.sequenceKey] = (rowCounts[assignment.sequenceKey] || 0) + 1;
      const key = assignment.betweenSubjectsCombinationKey;
      if (key !== undefined) counts[key] = (counts[key] || 0) + 1;
    });
    transaction.set(this.stageAllocationReference(stage, studyCollection), {
      count: getStageParticipantCounts(state.assignments)[stage] || 0,
      combinationCounts: counts,
      rowCounts,
      hasUnkeyedAssignments: state.assignments.some((assignment) => assignment.stage === stage && consumesCapacity(assignment)
        && !assignment.sequenceKey && assignment.sequenceIndex === undefined),
      ...(conditionKeys === undefined ? {} : { conditionKeys }),
    }, { mergeFields: ['count', 'combinationCounts', 'rowCounts', 'hasUnkeyedAssignments', ...(conditionKeys === undefined ? [] : ['conditionKeys'])] });
  }

  protected override async _getSequence(
    conditions: string[] | undefined,
    bootstrapData: ModesAndStageData,
    config: StudyConfig,
    participantConfigHash: string,
    searchParams: Record<string, string> = {},
  ) {
    if (!bootstrapData.modes.dataCollectionEnabled) return super._getSequence(conditions, bootstrapData, config, participantConfigHash, searchParams);
    const sequences = (await bootstrapData.sequenceArray) ?? await this.getSequenceArray(await this._getCurrentConfigHash() ? participantConfigHash : undefined);
    if (!sequences?.length) throw new Error('Latin square not initialized');
    const participantId = this.currentParticipantId!;
    const conditionKeys = getConfigConditionKeys(config);
    const betweenSubjects = config.betweenSubjects || [];
    const reservationToken = uuidv4();
    const assignments = collection(doc(this.studyCollection, 'sequenceAssignment'), 'sequenceAssignment');
    const allocatorReference = doc(this.studyCollection, 'sequenceAssignmentAllocator');
    // Admission usually read this assignment alongside the participant record.
    // Trust that read only when it found none: an admin may have rejected a
    // found one since, and the older reuse path below does not check again.
    const existing = bootstrapData.existingAssignment === null
      ? null : await this._getSequenceAssignment(participantId);
    if (existing && !existing.rejected && !existing.initialization) {
      const allocation = await this._allocateSequenceAssignment(participantId, existing);
      const prefix = `${participantConfigHash}:`;
      const currentRow = existing.sequenceKey?.startsWith(prefix) ? sequences[Number(existing.sequenceKey.slice(prefix.length))]
        : existing.sequenceKey === undefined ? sequences[allocation.sequenceIndex % sequences.length] : undefined;
      if (!currentRow) throw new Error('The unfinished reservation uses a different study configuration. Please contact the study administrator.');
      return { currentRow, creationIndex: allocation.creationIndex + 1, stage: existing.stage };
    }
    let attempt = 0;
    return retrySequenceAllocation(async () => {
      // The first attempt can use the stage read moments ago at startup: the
      // transaction below re-reads modes and the stage allocation, so this is
      // only a hint for which documents to prepare. Retries read it afresh.
      attempt += 1;
      const { stageData } = attempt === 1 ? bootstrapData : await this.getModesAndStageData(this.studyId!);
      const [, allocatorSnapshot, candidates] = await Promise.all([
        this.getStageAllocation(stageData.currentStage.stageName, conditionKeys),
        getDoc(allocatorReference),
        Promise.all([0, Timestamp.fromMillis(0)].map((threshold) => getDocs(query(
          assignments,
          where('rejected', '==', true),
          where('claimed', '==', false),
          where('timestamp', '>=', threshold),
          orderBy('timestamp', 'asc'),
          limit(2),
        )))),
      ]);
      const seed = allocatorSnapshot.exists() ? allocatorSnapshot.data() as SequenceAllocator : await this.getSequenceAllocatorSeed(assignments);
      const candidate = candidates.flatMap((snapshot) => snapshot.docs).filter((item) => item.id !== participantId).sort((a, b) => {
        const left = a.data().timestamp; const right = b.data().timestamp;
        return (left instanceof Timestamp ? left.toMillis() : left) - (right instanceof Timestamp ? right.toMillis() : right);
      })[0];
      const sourceData = candidate?.data() as SequenceAssignment | undefined;
      const legacyIndex = sourceData && sourceData.sequenceIndex === undefined && sourceData.reusableSequenceIndex === undefined
        ? await this.getLegacySequenceIndex(assignments, sourceData.timestamp) : undefined;
      return this.transact(participantLockKeys(participantId), async (transaction) => {
        const modesReference = doc(this.studyCollection, 'modes');
        // Read everything in one round trip. The stage allocation is read for the
        // expected stage; if modes name another stage, read that one too. Every
        // read joins the transaction, so a concurrent change still forces a retry.
        const expectedStageName = stageData.currentStage.stageName;
        const [revision, modesSnapshot, ownSnapshot, allocatorSnapshotInTransaction, expectedStageSnapshot, sourceSnapshot] = await Promise.all([
          transaction.get(doc(this.studyCollection, 'allocation')),
          transaction.get(modesReference),
          transaction.get(this.assignmentReference(participantId)),
          transaction.get(allocatorReference),
          transaction.get(this.stageAllocationReference(expectedStageName)),
          candidate ? transaction.get(this.assignmentReference(candidate.id)) : Promise.resolve(undefined),
        ]);
        const modes = modesSnapshot.data();
        if (!modes?.dataCollectionEnabled) throw new Error('Study settings changed while joining. Please reload.');
        const stages = modes.stage as StageData;
        const stage = stages.allStages.find((item) => item.stageName === stages.currentStage.stageName)!;
        const own = ownSnapshot.data() as SequenceAssignment | undefined;
        const allocator = (allocatorSnapshotInTransaction.data() ?? seed) as SequenceAllocator;
        const stageSnapshot = stage.stageName === expectedStageName
          ? expectedStageSnapshot : await transaction.get(this.stageAllocationReference(stage.stageName));
        const source = sourceSnapshot?.data() as SequenceAssignment | undefined;
        if (!stageSnapshot.exists()) return null;
        const state = { rowCounts: {}, ...stageSnapshot.data() } as FirebaseStageAllocation;
        if (own && !own.rejected) {
          const prefix = `${participantConfigHash}:`;
          const row = own.sequenceKey?.startsWith(prefix) ? sequences[Number(own.sequenceKey.slice(prefix.length))]
            : own.sequenceKey === undefined && own.sequenceIndex !== undefined ? sequences[own.sequenceIndex % sequences.length] : undefined;
          if (!row || own.creationIndex === undefined) throw new Error('The unfinished reservation uses a different study configuration. Please contact the study administrator.');
          if (own.initialization && !own.initialization.complete) transaction.update(this.assignmentReference(participantId), { initialization: { pending: [...own.initialization.pending, reservationToken], complete: false } });
          return {
            currentRow: row, creationIndex: own.creationIndex + 1, stage: own.stage, reservationToken,
          };
        }
        if (!betweenSubjects.length && isStageParticipantLimitEnabled(stage) && state.count >= stage.maxParticipants) throw new StageCapacityExceededError(stage.stageName);
        if (!betweenSubjects.length && !state.hasUnkeyedAssignments && Object.values(state.rowCounts).reduce((total, count) => total + count, 0) !== state.count) {
          // Cache when legacy rows cannot be reconstructed, so each newcomer
          // does not repeat the same full-history scan with timeout disabled.
          const history = await this.readAllocation(transaction);
          state.hasUnkeyedAssignments = history.assignments.some((assignment) => assignment.stage === stage.stageName && consumesCapacity(assignment)
            && !assignment.sequenceKey && assignment.sequenceIndex === undefined);
          state.rowCounts = getStageAllocationFromAssignments(history.assignments, stage.stageName, {
            configHash: participantConfigHash, sequenceCount: sequences.length,
          }).rowCounts;
        }
        if (stage.conditionKeys?.length && JSON.stringify(stage.conditionKeys) !== JSON.stringify(conditionKeys) && await this.hasStageAssignments(stage.stageName)) assertAppendOnlyConditions(stage.conditionKeys || [], conditionKeys);
        const { eligible, targets } = getEligibleStageSequences(config, searchParams, sequences, stage, state, true);
        if (candidate && (!source?.rejected || source.claimed)) return null;
        const sequenceIndex = source ? source.reusableSequenceIndex ?? source.sequenceIndex ?? legacyIndex : allocator.availableSequenceIndexes?.[0] ?? allocator.nextSequenceIndex;
        if (sequenceIndex === undefined) throw new Error('Unable to determine sequence assignment index');
        const rowCounts = new Map(sequences.map((row, index) => [row, state.rowCounts[`${participantConfigHash}:${index}`] || 0]));
        const completeRowCounts = Object.values(state.rowCounts).reduce((total, count) => total + count, 0) === state.count;
        const row = betweenSubjects.length || completeRowCounts
          ? getLeastServedSequence(eligible, state.combinationCounts, targets, betweenSubjects, state.count, rowCounts)
          : eligible[sequenceIndex % eligible.length];
        const key = getBetweenSubjectsCombinationKey(row.parameters, betweenSubjects);
        const sequenceKey = `${participantConfigHash}:${sequences.indexOf(row)}`;
        const assignment: SequenceAssignment = {
          participantId,
          timestamp: Date.now(),
          createdTime: Date.now(),
          rejected: false,
          claimed: false,
          completed: null,
          total: 0,
          answered: [],
          isDynamic: false,
          stage: stage.stageName,
          ...(conditions ? { conditions } : {}),
          ...(source && candidate ? { claimedParticipantId: candidate.id } : {}),
          betweenSubjectsCombinationKey: key,
          sequenceKey,
          sequenceIndex,
          creationIndex: allocator.nextCreationIndex,
          initialization: { pending: [reservationToken], complete: false },
        };
        if (source && candidate) transaction.update(this.assignmentReference(candidate.id), { claimed: true, sequenceIndex });
        transaction.set(this.assignmentReference(participantId), { ...assignment, timestamp: source ? source.timestamp : serverTimestamp(), createdTime: serverTimestamp() });
        transaction.set(allocatorReference, {
          ...allocator,
          ...(allocator.availableSequenceIndexes ? { availableSequenceIndexes: source ? allocator.availableSequenceIndexes : allocator.availableSequenceIndexes.slice(1) } : {}),
          nextSequenceIndex: source || allocator.availableSequenceIndexes?.length ? allocator.nextSequenceIndex : allocator.nextSequenceIndex + 1,
          nextCreationIndex: allocator.nextCreationIndex + 1,
        });
        transaction.set(this.stageAllocationReference(stage.stageName), {
          ...stageSnapshot.data(),
          count: state.count + 1,
          combinationCounts: { ...state.combinationCounts, [key]: (state.combinationCounts[key] || 0) + 1 },
          rowCounts: { ...state.rowCounts, [sequenceKey]: (state.rowCounts[sequenceKey] || 0) + 1 },
          conditionKeys,
          hasUnkeyedAssignments: state.hasUnkeyedAssignments ?? false,
        });
        transaction.set(doc(this.studyCollection, 'allocation'), { revision: (revision.data()?.revision || 0) + 1, nextCreationIndex: allocator.nextCreationIndex + 1 });
        transaction.set(modesReference, { stage: { ...stages, allStages: stages.allStages.map((item) => (item.stageName === stage.stageName ? { ...item, conditionKeys } : item)) } }, { merge: true });
        return {
          currentRow: row, creationIndex: allocator.nextCreationIndex + 1, stage: stage.stageName, reservationToken,
        };
      });
    });
  }

  protected override async confirmParticipantReservation(participant: ParticipantData, reservationToken?: string, fromCache = false) {
    if (fromCache) {
      // Confirming a cached session never writes, so a single read is enough and
      // saves the transaction's commit round trip.
      // Read from the server: during a connection loss getDoc can answer from
      // the local cache, which may not show a reservation that has changed.
      const assignment = (await getDocFromServer(this.assignmentReference(participant.participantId))).data() as SequenceAssignment | undefined;
      if (!assignment?.initialization) return true;
      if (assignment.creationIndex === undefined || assignment.creationIndex + 1 !== participant.participantIndex) return false;
      // A cached first write does not prove that its upload succeeded.
      return assignment.initialization.complete;
    }
    return this.transact(participantLockKeys(participant.participantId), async (transaction) => {
      const reference = this.assignmentReference(participant.participantId);
      const assignment = (await transaction.get(reference)).data() as SequenceAssignment | undefined;
      if (!assignment?.initialization) return true;
      if (assignment.creationIndex === undefined || assignment.creationIndex + 1 !== participant.participantIndex) return false;
      if (assignment.initialization.complete) return true;
      if (fromCache) return false; // A cached first write does not prove that its upload succeeded.
      if (assignment.rejected || (reservationToken && !assignment.initialization.pending.includes(reservationToken))) return false;
      transaction.update(reference, { initialization: { pending: [], complete: true } });
      return true;
    });
  }

  protected override async releaseInitialSequenceAssignment(reservation?: { creationIndex: number; reservationToken?: string }) {
    // A failed transaction created no reservation. A failed upload may only remove
    // its own pending attempt, never a concurrent upload or a confirmed session.
    if (!reservation?.reservationToken || !this.currentParticipantId) return;
    try {
      await this.rejectAssignment(this.currentParticipantId, false, {
        creationIndex: reservation.creationIndex,
        reservationToken: reservation.reservationToken,
      });
    } catch (error) {
      console.warn('Error releasing the sequence assignment of a failed participant initialization:', error);
    }
  }

  private firestore: Firestore;

  private studyCollection: CollectionReference<DocumentData, DocumentData>;

  private storage: FirebaseStorage;

  protected participantStore = localforage.createInstance({
    name: 'revisit-firebase',
  });

  constructor(testing: boolean = false) {
    super('firebase', testing);

    const firebaseConfig = hjsonParse(import.meta.env.VITE_FIREBASE_CONFIG);
    const firebaseApp = initializeApp(firebaseConfig);
    // In WebKit, force long-polling instead of letting the SDK auto-detect the
    // transport. By default the WebChannel backchannel is held open in case the
    // backend has more data to send. Safari buffers that response rather than
    // delivering it incrementally, so listener data and write acknowledgements
    // only surface when the request eventually times out -- stalling study loads
    // by 30-50s and hanging the end-of-study upload for exactly 30s. Forcing
    // long-polling closes the request as soon as the backend sends data, but
    // each new listen or write then costs an extra round trip to reopen the
    // channel (see loadPerformance.spec.ts). Other engines stream the response,
    // so they keep the default transport. Note this cannot be combined with
    // experimentalAutoDetectLongPolling, which is enabled by default and does not
    // prevent the stall.
    this.firestore = initializeFirestore(firebaseApp, {
      experimentalForceLongPolling: isWebKitBrowser(typeof navigator === 'undefined' ? '' : navigator.userAgent),
    });
    this.studyCollection = collection(
      this.firestore,
      '_revisit',
    );
    this.storage = getStorage();

    // In dev, use an App Check debug token. Keep one that is already set, such
    // as a registered token the real-network load test injects.
    if (import.meta.env.DEV) {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      (window as any).FIREBASE_APPCHECK_DEBUG_TOKEN ??= true;
    }
    try {
      initializeAppCheck(firebaseApp, {
        // Opt in separately so existing deployments keep their v3 provider and key.
        provider: import.meta.env.VITE_RECAPTCHA_ENTERPRISE_SITE_KEY
          ? new ReCaptchaEnterpriseProvider(import.meta.env.VITE_RECAPTCHA_ENTERPRISE_SITE_KEY)
          : new ReCaptchaV3Provider(import.meta.env.VITE_RECAPTCHAV3TOKEN),
        isTokenAutoRefreshEnabled: true,
      });
    } catch {
      console.warn('Failed to initialize Firebase App Check');
    }
  }

  protected async _getFromStorage<T extends StorageObjectType>(prefix: string, type: T, studyId?: string, strict = false, fresh = false) {
    const storageRef = ref(
      this.storage,
      `${this.collectionPrefix}${studyId || this.studyId}/${prefix}_${type}`,
    );

    let storageObj: StorageObject<T> = {} as StorageObject<T>;
    try {
      let blob: Blob;
      if (fresh) {
        const response = await fetchFreshStorageObject(await getDownloadURL(storageRef));
        if (!response.ok) throw Object.assign(new Error('Failed to read current participant history.'), { code: response.status === 404 ? 'storage/object-not-found' : 'storage/download-failed' });
        blob = await response.blob();
      } else {
        blob = await getBlob(storageRef);
      }
      storageObj = JSON.parse(await readStorageText(blob));
      if (type === 'participantData' && !isParticipantData(storageObj)) throw new Error('Invalid participant data');
    } catch (error) {
      // Only confirmed absence may trigger replacement, orphan cleanup, or a legacy fallback.
      if ((strict || type === 'sequenceArray' || type === 'participantData') && (error as { code?: string } | null)?.code !== 'storage/object-not-found') throw error;
      console.warn(
        `${prefix} does not have ${type} for ${this.collectionPrefix}${this.studyId}.`,
      );
    }

    return storageObj;
  }

  protected async _pushToStorage<T extends StorageObjectType>(prefix: string, type: T, objectToUpload: StorageObject<T>, studyId?: string) {
    const storageRef = ref(
      this.storage,
      `${this.collectionPrefix}${studyId ?? this.studyId}/${prefix}_${type}`,
    );

    if (objectToUpload instanceof Blob) {
      await uploadBytes(storageRef, objectToUpload);
    } else if (Object.keys(objectToUpload).length > 0) {
      const text = JSON.stringify(objectToUpload);
      const compressed = FirebaseStorageEngine.COMPRESSED_STORAGE_TYPES.has(type) ? await gzipText(text) : undefined;
      if (compressed) {
        // The browser decompresses objects stored with this Content-Encoding.
        await uploadBytes(storageRef, compressed, { contentType: 'application/json', contentEncoding: 'gzip' });
      } else {
        await uploadBytes(storageRef, new Blob([text], { type: 'application/json' }));
      }
    }
  }

  // The largest JSON objects, and very repetitive: every joining participant
  // downloads the sequence array (mostly identical rows), and every save
  // downloads and re-uploads the participant's record (answers and their
  // window events). Media is already compressed, and stays as uploaded.
  private static readonly COMPRESSED_STORAGE_TYPES = new Set<StorageObjectType>(['sequenceArray', 'participantData']);

  protected async _deleteFromStorage<T extends StorageObjectType>(
    prefix: string,
    type: T,
  ) {
    const storageRef = ref(
      this.storage,
      `${this.collectionPrefix}${this.studyId}/${prefix}_${type}`,
    );
    await deleteObject(storageRef);
  }

  protected override async _storageObjectExists<T extends StorageObjectType>(prefix: string, type: T, studyId?: string) {
    const storageRef = ref(
      this.storage,
      `${this.collectionPrefix}${studyId ?? this.studyId}/${prefix}_${type}`,
    );
    try {
      // Any real object is far larger. A tiny one may be an empty object such
      // as `{}`, so check its content, as the base check does.
      if ((await getMetadata(storageRef)).size > 16) return true;
    } catch (error) {
      if ((error as { code?: string } | null)?.code === 'storage/object-not-found') return false;
      // Otherwise fall back to reading the object rather than reporting it
      // missing, since a missing config is uploaded again.
    }
    return super._storageObjectExists(prefix, type, studyId);
  }

  protected async _cacheStorageObject<T extends StorageObjectType>(prefix: string, type: T) {
    // Screen recordings may still be replaced by the conversion function; caching the source for
    // a year would keep serving it after conversion. The function sets cache headers itself.
    if (isScreenRecordingPath(prefix)) {
      return;
    }

    const storageRef = ref(
      this.storage,
      `${this.collectionPrefix}${this.studyId}/${prefix}_${type}`,
    );
    await updateMetadata(storageRef, {
      cacheControl: 'public,max-age=31536000',
    });
  }

  protected async _verifyStudyDatabase() {
    // Throw an error if the db does not exist
    if (!this.studyCollection) {
      throw new Error('Study database not initialized');
    }
  }

  protected async _getCurrentConfigHash() {
    await this.verifyStudyDatabase();
    const configHashDoc = doc(
      this.studyCollection,
      'configHash',
    );
    const configHashDocData = await getDoc(configHashDoc);
    return configHashDocData.exists() ? configHashDocData.data().configHash as string : null;
  }

  protected async _setCurrentConfigHash(configHash: string) {
    await this.verifyStudyDatabase();
    const configHashDoc = doc(
      this.studyCollection,
      'configHash',
    );
    await this.fencedWrite(STUDY_LOCK_KEYS, (transaction) => { transaction.set(configHashDoc, { configHash }); }, () => setDoc(configHashDoc, { configHash }));
  }

  public async getAllSequenceAssignments(studyId: string) {
    const studyCollection = collection(
      this.firestore,
      `${this.collectionPrefix}${studyId}`,
    );
    const sequenceAssignmentDoc = doc(studyCollection, 'sequenceAssignment');
    const sequenceAssignmentCollection = collection(
      sequenceAssignmentDoc,
      'sequenceAssignment',
    );

    return this.readSequenceAssignments(sequenceAssignmentCollection);
  }

  protected async _getTimeoutCandidates(stage: string) {
    // Equality filters only: Firestore serves these by merging single-field
    // indexes, so existing deployments need no new composite index.
    return this.readSequenceAssignments(query(
      collection(doc(this.studyCollection, 'sequenceAssignment'), 'sequenceAssignment'),
      where('stage', '==', stage),
      where('rejected', '==', false),
      where('completed', '==', null),
    ));
  }

  private async readSequenceAssignments(source: Query<DocumentData>) {
    const sequenceAssignments = await getDocs(source);
    return sequenceAssignments.docs
      .map((d) => d.data())
      .map((data) => ({
        ...data,
        timestamp: data.timestamp instanceof Timestamp ? data.timestamp.toMillis() : data.timestamp,
        createdTime: data.createdTime instanceof Timestamp ? data.createdTime.toMillis() : data.createdTime,
        completed: data.completed instanceof Timestamp ? data.completed.toMillis() : data.completed,
        autoTimedOutAt: data.autoTimedOutAt instanceof Timestamp ? data.autoTimedOutAt.toMillis() : data.autoTimedOutAt,
      } as SequenceAssignment))
      .sort((a, b) => a.timestamp - b.timestamp);
  }

  public async getSequenceAssignment(studyId: string, participantId: string) {
    const studyCollection = collection(this.firestore, `${this.collectionPrefix}${studyId}`);
    const sequenceAssignmentDoc = doc(studyCollection, 'sequenceAssignment');
    const assignment = doc(collection(sequenceAssignmentDoc, 'sequenceAssignment'), participantId);
    const snapshot = await getDoc(assignment);
    if (!snapshot.exists()) return null;
    const data = snapshot.data();
    return {
      ...data,
      timestamp: data.timestamp instanceof Timestamp ? data.timestamp.toMillis() : data.timestamp,
      createdTime: data.createdTime instanceof Timestamp ? data.createdTime.toMillis() : data.createdTime,
      completed: data.completed instanceof Timestamp ? data.completed.toMillis() : data.completed,
    } as SequenceAssignment;
  }

  // Set up realtime listener for sequence assignments
  _setupSequenceAssignmentListener(studyId: string, callback: (assignments: SequenceAssignment[]) => void) {
    const studyCollection = collection(
      this.firestore,
      `${this.collectionPrefix}${studyId}`,
    );
    const sequenceAssignmentDoc = doc(studyCollection, 'sequenceAssignment');
    const sequenceAssignmentCollection = collection(
      sequenceAssignmentDoc,
      'sequenceAssignment',
    );

    return onSnapshot(sequenceAssignmentCollection, (snapshot) => {
      const assignments = snapshot.docs
        .map((d) => d.data())
        .map((data) => ({
          ...data,
          timestamp: data.timestamp instanceof Timestamp ? data.timestamp.toMillis() : data.timestamp,
          createdTime: data.createdTime instanceof Timestamp ? data.createdTime.toMillis() : data.createdTime,
          completed: data.completed instanceof Timestamp ? data.completed.toMillis() : data.completed,
          autoTimedOutAt: data.autoTimedOutAt instanceof Timestamp ? data.autoTimedOutAt.toMillis() : data.autoTimedOutAt,
        } as SequenceAssignment))
        .sort((a, b) => a.timestamp - b.timestamp);

      callback(assignments);
    });
  }

  protected async _createSequenceAssignment(participantId: string, sequenceAssignment: SequenceAssignment, withServerTimestamp: boolean = false) {
    if (this.studyId === undefined) {
      throw new Error('Study ID is not set');
    }

    const sequenceAssignmentDoc = doc(this.studyCollection, 'sequenceAssignment');
    const sequenceAssignmentCollection = collection(
      sequenceAssignmentDoc,
      'sequenceAssignment',
    );
    const participantSequenceAssignmentDoc = doc(
      sequenceAssignmentCollection,
      participantId,
    );

    await this.transact(participantLockKeys(participantId), async (transaction) => {
      const state = await this.readAllocation(transaction);
      const assignment = { ...sequenceAssignment };
      transaction.set(participantSequenceAssignmentDoc, {
        ...assignment,
        ...(withServerTimestamp ? { timestamp: serverTimestamp() } : {}),
        createdTime: serverTimestamp(),
      });
      state.assignments = state.assignments.filter((item) => item.participantId !== participantId).concat(assignment);
      state.nextCreationIndex += 1;
      this.writeAllocation(transaction, state, assignment.stage);
    });
  }

  protected async _updateSequenceAssignmentFields(participantId: string, updatedFields: Partial<SequenceAssignment>) {
    if (this.studyId === undefined) {
      throw new Error('Study ID is not set');
    }

    const sequenceAssignmentDoc = doc(this.studyCollection, 'sequenceAssignment');
    const sequenceAssignmentCollection = collection(
      sequenceAssignmentDoc,
      'sequenceAssignment',
    );
    const participantSequenceAssignmentDoc = doc(
      sequenceAssignmentCollection,
      participantId,
    );

    const firebaseUpdatedFields: Record<string, unknown> = { ...updatedFields };
    if (Object.hasOwn(updatedFields, 'conditions') && updatedFields.conditions === undefined) {
      firebaseUpdatedFields.conditions = deleteField();
    }
    if (Object.keys(firebaseUpdatedFields).length === 0) {
      return;
    }

    const changesAllocation = ['rejected', 'claimed', 'betweenSubjectsCombinationKey', 'sequenceKey', 'stage', 'timestamp']
      .some((field) => Object.hasOwn(updatedFields, field));
    if (changesAllocation) {
      await this.transact(participantLockKeys(participantId), async (transaction) => {
        const state = await this.readAllocation(transaction);
        const assignment = state.assignments.find((item) => item.participantId === participantId);
        if (!assignment) throw new Error('Participant sequence assignment not found');
        const previousStage = assignment.stage;
        Object.assign(assignment, updatedFields);
        transaction.update(participantSequenceAssignmentDoc, firebaseUpdatedFields);
        this.writeAllocation(transaction, state, assignment.stage);
        if (previousStage !== assignment.stage) this.writeAllocation(transaction, state, previousStage);
      });
      return;
    }
    await this.fencedWrite(
      participantLockKeys(participantId),
      (transaction) => { transaction.update(participantSequenceAssignmentDoc, firebaseUpdatedFields); },
      () => updateDoc(participantSequenceAssignmentDoc, firebaseUpdatedFields),
    );
  }

  // Firestore merges field updates and runs allocation changes in a
  // transaction, so a patch cannot erase a concurrent write without the lock.
  protected override async patchSequenceAssignment(participantId: string, updatedFields: Partial<SequenceAssignment>) {
    await this._updateSequenceAssignmentFields(participantId, updatedFields);
  }

  protected async _getSequenceAssignment(participantId: string) {
    if (this.studyId === undefined) {
      throw new Error('Study ID is not set');
    }

    const sequenceAssignmentDoc = doc(this.studyCollection, 'sequenceAssignment');
    const sequenceAssignmentCollection = collection(
      sequenceAssignmentDoc,
      'sequenceAssignment',
    );
    const participantSequenceAssignmentDoc = doc(
      sequenceAssignmentCollection,
      participantId,
    );

    const participantSequenceAssignment = await getDoc(participantSequenceAssignmentDoc);
    if (!participantSequenceAssignment.exists()) {
      return null;
    }

    const data = participantSequenceAssignment.data();
    return {
      ...data,
      timestamp: data.timestamp instanceof Timestamp ? data.timestamp.toMillis() : data.timestamp,
      createdTime: data.createdTime instanceof Timestamp ? data.createdTime.toMillis() : data.createdTime,
      completed: data.completed instanceof Timestamp ? data.completed.toMillis() : data.completed,
      autoTimedOutAt: data.autoTimedOutAt instanceof Timestamp ? data.autoTimedOutAt.toMillis() : data.autoTimedOutAt,
    } as SequenceAssignment;
  }

  // Releases still in flight, by lock key. A later acquire of the same key in
  // this browser waits for its release instead of polling the held lock.
  private lockReleases = new Map<string, Promise<void>>();

  // Locks this engine holds, by key. Writes made while one is held are fenced on it.
  private heldLocks = new Map<string, HeldLock>();

  /**
   * Runs a Firestore transaction that commits only while this engine still
   * holds those of the given locks it held. Checking the lease before writing
   * cannot stop a client that pauses past its lease from writing over the
   * client that took the lock over. Firestore rejects this commit instead,
   * because the takeover changed a lock document the transaction read. Only the
   * locks that guard the written data are read, so releasing an unrelated lock
   * does not make the transaction retry.
   */
  private async transact<T>(lockKeys: readonly string[], update: (transaction: Transaction) => Promise<T>): Promise<T> {
    // A lock read before this browser's expiry write for it commits would make
    // this transaction conflict and back off for about a second.
    const expiryWrites = lockKeys.flatMap((key) => this.heldLocks.get(key)?.expiryWrite ?? []);
    if (expiryWrites.length > 0) await settledWithin(Promise.all(expiryWrites), LOCK_EXPIRY_WRITE_WAIT_MS);
    return runTransaction(this.firestore, async (transaction) => {
      const locks = lockKeys.flatMap((key) => {
        const lock = this.heldLocks.get(key);
        return lock ? [[key, lock] as const] : [];
      });
      // Read the locks alongside the update's own reads, so the fence adds no round trip.
      const fence = Promise.all(locks.map(([, lock]) => transaction.get(lock.document)));
      fence.catch(() => {});
      const result = await update(transaction);
      // A lock this engine released meanwhile belonged to another operation, not this write.
      const lost = (await fence).flatMap((snapshot, index) => {
        const [key, lock] = locks[index];
        const stillHeld = this.heldLocks.get(key) === lock;
        return !stillHeld || (snapshot.data() as { token?: string } | undefined)?.token === lock.token ? [] : [lock];
      });
      if (lost.length > 0) {
        lost.forEach((lock) => lock.markLost());
        throw new Error('Study update lock was lost');
      }
      return result;
    });
  }

  /** Makes a plain write, fenced on the given locks this engine holds. */
  private async fencedWrite(lockKeys: readonly string[], write: (transaction: Transaction) => void, unfenced: () => Promise<void>) {
    if (!lockKeys.some((key) => this.heldLocks.has(key))) {
      await unfenced();
      return;
    }
    await this.transact(lockKeys, async (transaction) => { write(transaction); });
  }

  /** Resolves once every lock release this engine started has finished. */
  override async settleLockReleases() {
    await Promise.all(this.lockReleases.values());
  }

  /**
   * Writes the lease's real expiry, derived from the committed acquiredAt, for
   * clients from before acquiredAt existed. Without it, a lock whose release
   * never arrives (a closed tab) would block those clients until a current
   * client took it over. Runs in the background, so taking the lock still costs
   * no extra round trips, and only touches the lease it was started for.
   */
  private publishLegacyLockExpiry(lockDocument: ReturnType<typeof doc>, token: string): Promise<void> {
    return runTransaction(this.firestore, async (transaction) => {
      const data = (await transaction.get(lockDocument)).data() as { token?: string; acquiredAt?: unknown } | undefined;
      const holder = parseLockHolder(data);
      if (!holder || data?.token !== token || data.acquiredAt === undefined) return;
      transaction.update(lockDocument, { expiresAt: holder.expiresAt });
    }).catch((error) => {
      console.warn('Failed to publish the study lock expiry for older clients:', error);
    });
  }

  // The last queued operation on each lock key in this browser, settled or not.
  private lockQueues = new Map<string, Promise<unknown>>();

  /**
   * Runs operations on one key in this browser one at a time. Writes are fenced
   * by key, so a second operation taking over a stalled first one's lease would
   * let the first commit stale writes under the second one's token.
   */
  protected async _runWithLock<T>(lockKey: string, operation: () => Promise<T>) {
    const run = (this.lockQueues.get(lockKey) ?? Promise.resolve()).then(() => this.runWithStudyLock(lockKey, operation));
    const settled = run.catch(() => {});
    this.lockQueues.set(lockKey, settled);
    try {
      return await run;
    } finally {
      if (this.lockQueues.get(lockKey) === settled) this.lockQueues.delete(lockKey);
    }
  }

  private async runWithStudyLock<T>(lockKey: string, operation: () => Promise<T>) {
    if (this.studyId === undefined) {
      throw new Error('Study ID is not set');
    }

    // Equal keys still coordinate across browsers; unrelated keys must not
    // invalidate one another's Firestore transactions.
    const lockDocument = doc(collection(doc(this.studyCollection, 'locks'), 'keys'), sha256(lockKey).toString());
    const token = uuidv4();
    const lockData = () => ({
      token,
      // The backend stamps the lease start at commit, so taking or renewing a
      // lock needs no clock reads.
      acquiredAt: serverTimestamp(),
      // Older clients only understand expiresAt. Until the real expiry is
      // published below, give them one that never passes, so they cannot take
      // over a live lock. New clients ignore it in favor of acquiredAt.
      expiresAt: Number.MAX_SAFE_INTEGER,
    });
    // Our lease starts before the transaction that commits acquiredAt, so it
    // always ends before the backend lease that other browsers check.
    let leaseStartedAt = startLeaseClock();
    const leaseExpired = () => leaseStartedAt() >= LOCK_LEASE_MS;

    await this.lockReleases.get(lockKey);
    // Takes the lock if it is free. Otherwise reports the holder, so the
    // caller can check its lease against the server clock outside the transaction.
    const tryAcquire = (staleHolder?: LockHolder) => runTransaction(this.firestore, async (transaction) => {
      const holder = parseLockHolder((await transaction.get(lockDocument)).data());
      if (holder && !(staleHolder && isSameLockHolder(holder, staleHolder))) return holder;
      transaction.set(lockDocument, lockData());
      return null;
    });

    for (let attempt = 0; ; attempt += 1) {
      leaseStartedAt = startLeaseClock();
      // eslint-disable-next-line no-await-in-loop
      const holder = await tryAcquire();
      if (!holder) break;
      // Someone holds the lock. Read the server clock only now: a stamp taken
      // before our commit can only make the expiry check more cautious.
      // eslint-disable-next-line no-await-in-loop
      const { serverNow } = await this.readServerClock();
      if (holder.expiresAt <= serverNow) {
        leaseStartedAt = startLeaseClock();
        // The takeover only commits if the holder did not renew in the meantime.
        // eslint-disable-next-line no-await-in-loop
        if (!await tryAcquire(holder)) break;
      }
      if (attempt >= 299) {
        throw new Error('Timed out while waiting for a study update to finish');
      }
      // eslint-disable-next-line no-await-in-loop
      await new Promise<void>((resolve) => {
        setTimeout(resolve, 100);
      });
    }
    // The release waits briefly for this write: two transactions on the lock document
    // at once would conflict, and the loser backs off for about a second.
    let expiryWrite = this.publishLegacyLockExpiry(lockDocument, token);

    let lockRefreshError: unknown;
    let lockLost = false;
    const heldLock: HeldLock = {
      document: lockDocument,
      token,
      markLost: () => { lockLost = true; },
      expiryWrite,
    };
    this.heldLocks.set(lockKey, heldLock);
    const refreshLock = async () => {
      const refreshStartedAt = startLeaseClock();
      await runTransaction(this.firestore, async (transaction) => {
        const snapshot = await transaction.get(lockDocument);
        const existingLock = snapshot.data() as { token?: string } | undefined;
        if (existingLock?.token !== token) {
          lockLost = true;
          throw new Error('Study update lock was lost');
        }
        transaction.set(lockDocument, lockData());
      });
      leaseStartedAt = refreshStartedAt;
      lockRefreshError = undefined;
      expiryWrite = this.publishLegacyLockExpiry(lockDocument, token);
    };
    const refreshTimer = setInterval(() => {
      refreshLock().catch((error) => {
        lockRefreshError ??= error;
      });
    }, LOCK_LEASE_MS / 3);

    try {
      if (leaseExpired()) throw new Error('Study update lock expired before the operation started');
      const result = await operation();
      // A transient refresh failure does not undo a successful operation while
      // our last acknowledged lease is still valid. Confirmed loss still fails.
      if (lockLost || leaseExpired()) {
        throw lockRefreshError || new Error('Study update lock was lost');
      }
      return result;
    } finally {
      clearInterval(refreshTimer);
      this.heldLocks.delete(lockKey);
      // Release without making the caller wait for it. Other browsers see the
      // lock free one round trip later; a lost release still expires with its lease.
      // A hung expiry write must not keep the lock held, or the study from finishing.
      const release = settledWithin(expiryWrite, LOCK_EXPIRY_WRITE_WAIT_MS).then(() => runTransaction(this.firestore, async (transaction) => {
        const snapshot = await transaction.get(lockDocument);
        const existingLock = snapshot.data() as { token?: string } | undefined;
        if (existingLock?.token === token) {
          transaction.delete(lockDocument);
        }
      })).catch((error) => {
        console.warn('Failed to release study update lock:', error);
      }).finally(() => {
        if (this.lockReleases.get(lockKey) === release) this.lockReleases.delete(lockKey);
      });
      this.lockReleases.set(lockKey, release);
    }
  }

  protected async _completeCurrentParticipantRealtime() {
    await this.verifyStudyDatabase();
    if (!this.currentParticipantId) {
      throw new Error('Participant not initialized');
    }
    if (!this.studyId) {
      throw new Error('Study ID is not set');
    }

    const sequenceAssignmentDoc = doc(this.studyCollection, 'sequenceAssignment');
    const sequenceAssignmentCollection = collection(
      sequenceAssignmentDoc,
      'sequenceAssignment',
    );
    const participantSequenceAssignmentDoc = doc(
      sequenceAssignmentCollection,
      this.currentParticipantId,
    );
    await this.transact(participantLockKeys(this.currentParticipantId), async (transaction) => {
      const assignment = await transaction.get(participantSequenceAssignmentDoc);
      if (assignment.data()?.rejected) throw new Error('This participant has been timed out or rejected');
      transaction.update(participantSequenceAssignmentDoc, { completed: serverTimestamp() });
    });
  }

  protected async _rejectParticipantRealtime(participantId: string, onlyIncomplete = false) {
    return this.rejectAssignment(participantId, onlyIncomplete);
  }

  private async rejectAssignment(participantId: string, onlyIncomplete: boolean, failedInitialization?: { creationIndex: number; reservationToken: string }) {
    if (!this.studyId) throw new Error('Study ID is not set');
    // Orphan cleanup rejects under the admission lock alone. A failed
    // initialization's rollback runs under its own lock, so the admission lock
    // must not block it from releasing the slot.
    const lockKeys = failedInitialization ? participantLockKeys(participantId) : [...participantLockKeys(participantId), ADMISSION_POLICY_LOCK_KEY];
    return this.transact(lockKeys, async (transaction) => {
      const state = await this.readAllocation(transaction);
      const assignment = state.assignments.find((item) => item.participantId === participantId);
      if (!assignment) throw new Error('Failed to retrieve sequence assignment for current participant');
      const current = await transaction.get(this.assignmentReference(participantId));
      const currentAssignment = current.data() as SequenceAssignment;
      if (failedInitialization) {
        const { initialization } = currentAssignment;
        if (currentAssignment.creationIndex === undefined || currentAssignment.creationIndex + 1 !== failedInitialization.creationIndex
          || !initialization || initialization.complete
          || !initialization.pending.includes(failedInitialization.reservationToken)) return false;
        const pending = initialization.pending.filter((token) => token !== failedInitialization.reservationToken);
        if (pending.length) {
          transaction.update(this.assignmentReference(participantId), { initialization: { pending, complete: false } });
          return false;
        }
      }
      if (onlyIncomplete && (currentAssignment.completed !== null || currentAssignment.autoTimedOutAt !== undefined)) return false;
      if (assignment.rejected) return true;
      const source = assignment.claimedParticipantId
        ? state.assignments.find((item) => item.participantId === assignment.claimedParticipantId)
        : state.assignments.find((item) => item.claimed && item.timestamp === assignment.timestamp);
      if (source && assignment.autoTimedOutAt === undefined) {
        state.hasAllocator = true;
        assignment.reusableSequenceIndex = state.allocator.nextSequenceIndex;
        state.allocator.nextSequenceIndex += 1;
        source.claimed = false;
        // A timed-out source stays timed out rather than becoming rejected.
        if (source.autoTimedOutAt === undefined) source.rejected = true;
        transaction.update(this.assignmentReference(source.participantId), source.autoTimedOutAt === undefined
          ? { claimed: false, rejected: true }
          : { claimed: false });
      }
      assignment.rejected = true;
      assignment.timestamp = Date.now();
      transaction.update(this.assignmentReference(participantId), { rejected: true, timestamp: assignment.timestamp, ...(assignment.reusableSequenceIndex === undefined ? {} : { reusableSequenceIndex: assignment.reusableSequenceIndex }) });
      this.writeAllocation(transaction, state, assignment.stage);
      return true;
    });
  }

  protected async _undoRejectParticipantRealtime(participantId: string) {
    if (!this.studyId) throw new Error('Study ID is not set');
    await this.transact(participantLockKeys(participantId), async (transaction) => {
      const state = await this.readAllocation(transaction);
      const assignment = state.assignments.find((item) => item.participantId === participantId);
      if (!assignment) throw new Error('Failed to retrieve sequence assignment for current participant');
      if (!assignment.rejected) return;
      if (assignment.autoTimedOutAt !== undefined) {
        // A timed-out participant holds no slot, so restoring one leaves slot
        // ownership, including any replacement reusing theirs, untouched.
        transaction.update(this.assignmentReference(participantId), { rejected: false });
        return;
      }
      if (assignment.claimed) throw new Error('Cannot undo rejection after the participant slot has been reassigned');
      const modes = (await transaction.get(doc(this.studyCollection, 'modes'))).data() as RuntimeStudySettings | undefined;
      assertAutoTimeoutRestoreSupported(assignment, modes);
      const source = state.assignments.find((item) => item.participantId === assignment.claimedParticipantId);
      if (source?.claimed) throw new Error('Cannot restore a participant whose original slot has been reassigned');
      if (source) {
        source.claimed = true;
        transaction.update(this.assignmentReference(source.participantId), { claimed: true });
        assignment.timestamp = source.timestamp;
      }
      assignment.rejected = false;
      if (assignment.reusableSequenceIndex !== undefined) {
        state.allocator.availableSequenceIndexes = [...new Set([...(state.allocator.availableSequenceIndexes || []), assignment.reusableSequenceIndex])].sort((a, b) => a - b);
        delete assignment.reusableSequenceIndex;
      }
      transaction.update(this.assignmentReference(participantId), { rejected: false, timestamp: assignment.timestamp, reusableSequenceIndex: deleteField() });
      this.writeAllocation(transaction, state, assignment.stage);
    });
  }

  protected async _claimSequenceAssignment(participantId: string) {
    await this.verifyStudyDatabase();
    if (!this.currentParticipantId) {
      throw new Error('Participant not initialized');
    }
    if (!this.studyId) {
      throw new Error('Study ID is not set');
    }

    const sequenceAssignmentDoc = doc(this.studyCollection, 'sequenceAssignment');
    const sequenceAssignmentCollection = collection(
      sequenceAssignmentDoc,
      'sequenceAssignment',
    );
    const participantSequenceAssignmentDoc = doc(
      sequenceAssignmentCollection,
      participantId,
    );

    await this.transact(participantLockKeys(participantId), async (transaction) => {
      const state = await this.readAllocation(transaction);
      transaction.update(participantSequenceAssignmentDoc, { claimed: true });
      transaction.set(doc(this.studyCollection, 'allocation'), {
        revision: state.revision + 1, nextCreationIndex: state.nextCreationIndex,
      });
    });
  }

  protected async _getServerTimeMs(): Promise<number> {
    return (await this.readServerClock()).serverNow;
  }

  // Concurrent callers share one clock read. A read overlapping another
  // unacknowledged clock write from this browser sees that write's pending
  // serverTimestamp() as null. Joiners get a slightly older time, so leases
  // start when the shared request began, not when the caller joined.
  private readServerClock() {
    if (!this.serverClockRead) {
      const requestedAt = performance.now();
      this.serverClockRead = this.fetchServerTimeMs()
        .then((serverNow) => ({ serverNow, requestedAt }))
        .finally(() => { this.serverClockRead = undefined; });
    }
    return this.serverClockRead;
  }

  private async fetchServerTimeMs(): Promise<number> {
    await this.verifyStudyDatabase();
    // Firestore has no clock to query, so stamp a document with the server's
    // time and read the committed value back. Each engine uses its own document
    // so independent browsers don't write one study-wide clock hotspot.
    const serverTimeDocument = doc(collection(doc(this.studyCollection, 'serverTime'), 'clients'), this.serverClockId);
    await setDoc(serverTimeDocument, { readAt: serverTimestamp() }, { merge: true });
    const snapshot = await getDoc(serverTimeDocument);
    const readAt = snapshot.data()?.readAt;
    if (!(readAt instanceof Timestamp)) {
      throw new Error('Failed to read the server clock');
    }
    return readAt.toMillis();
  }

  // The timeout transaction rechecks the settings and retries if they change, so
  // the admission-policy lock the base version takes is not needed here.
  protected override async releaseExpiredAssignment(_studyId: string, participantId: string, serverNow: number, deadline: number) {
    return await this._markSequenceAssignmentTimedOut(participantId, serverNow, deadline) ? 'released' as const : 'skipped' as const;
  }

  protected async _markSequenceAssignmentTimedOut(participantId: string, timedOutAt: number, deadline?: number): Promise<boolean> {
    if (!this.studyId) {
      throw new Error('Study ID is not set');
    }

    // The timeout releases the slot, so it shares the allocation transaction that
    // keeps the stage counts in step with the assignments.
    return await this.transact(participantLockKeys(participantId), async (transaction) => {
      const assignmentSnapshot = await transaction.get(this.assignmentReference(participantId));
      if (!assignmentSnapshot.exists()) {
        throw new Error(`Sequence assignment for participant ${participantId} not found`);
      }
      const assignment = assignmentSnapshot.data() as SequenceAssignment;
      const storedCreatedTime = assignmentSnapshot.data()!.createdTime;
      const createdTime = storedCreatedTime instanceof Timestamp ? storedCreatedTime.toMillis() : storedCreatedTime;
      if (
        (deadline !== undefined && (!Number.isFinite(createdTime) || createdTime > deadline))
        || assignment.completed !== null
        || assignment.rejected
        || assignment.autoTimedOutAt !== undefined
      ) {
        return false;
      }
      if (deadline !== undefined) {
        // Stage changes do not take the admission lock on Firebase, so a sweep
        // rechecks the settings here: a concurrent stage or timeout change makes
        // this transaction retry instead of landing after the change.
        const modes = (await transaction.get(doc(this.studyCollection, 'modes'))).data() as RuntimeStudySettings | undefined;
        const timeoutMinutes = modes?.dataCollectionEnabled ? modes.autoTimeoutMinutes : undefined;
        if (timeoutMinutes === undefined
          || (modes?.stage?.currentStage.stageName ?? 'DEFAULT') !== assignment.stage
          || createdTime > timedOutAt - timeoutMinutes * 60_000) {
          return false;
        }
      }
      const allocationReference = doc(this.studyCollection, 'allocation');
      const revision = await transaction.get(allocationReference);
      const stageReference = this.stageAllocationReference(assignment.stage);
      const stageSnapshot = await transaction.get(stageReference);
      let allocation: StageAllocation;
      if (stageSnapshot.exists()) {
        allocation = { rowCounts: {}, ...stageSnapshot.data() } as StageAllocation;
      } else {
        // Bootstrap only this stage once, rather than rereading every stage's
        // assignment history for each expired participant.
        const assignments = await getDocsFromServer(query(
          collection(doc(this.studyCollection, 'sequenceAssignment'), 'sequenceAssignment'),
          where('stage', '==', assignment.stage),
        ));
        allocation = getStageAllocationFromAssignments(assignments.docs.map((item) => item.data() as SequenceAssignment), assignment.stage);
      }

      const combinationCounts = { ...allocation.combinationCounts };
      const rowCounts = { ...allocation.rowCounts };
      const key = assignment.betweenSubjectsCombinationKey;
      if (key !== undefined) combinationCounts[key] = Math.max(0, (combinationCounts[key] || 0) - 1);
      if (assignment.sequenceKey) rowCounts[assignment.sequenceKey] = Math.max(0, (rowCounts[assignment.sequenceKey] || 0) - 1);
      transaction.update(this.assignmentReference(participantId), { autoTimedOutAt: serverTimestamp() });
      transaction.set(allocationReference, { revision: (revision.data()?.revision || 0) + 1 }, { merge: true });
      transaction.set(stageReference, { count: Math.max(0, allocation.count - 1), combinationCounts, rowCounts }, {
        mergeFields: ['count', 'combinationCounts', 'rowCounts'],
      });
      return true;
    });
  }

  async initializeAnonymousAuth() {
    const auth = getAuth();
    await auth.authStateReady();

    if (auth.currentUser) {
      return true;
    }

    try {
      await signInAnonymously(auth);
      return !!auth.currentUser;
    } catch (error) {
      const errorMessage = 'Firebase anonymous sign-in failed. Please ensure Anonymous Authentication is enabled in your Firebase Console.';
      console.error(errorMessage, error);
      return false;
    }
  }

  async checkAuthReadiness() {
    const isReady = await this.initializeAnonymousAuth();
    if (!isReady) {
      this.connected = false;
      throw new Error('FirebaseAuthError: Login failed with firebase');
    }
    this.connected = true;
  }

  async initializeStudyDb(studyId: string) {
    await this.finishTimeoutSweepsBeforeSwitching(studyId);
    try {
      // Create or retrieve database for study
      this.studyCollection = collection(
        this.firestore,
        `${this.collectionPrefix}${studyId}`,
      );
      this.studyId = studyId;
    } catch {
      console.warn('Failed to connect to Firebase.');
    }
  }

  async connect() {
    try {
      await enableNetwork(this.firestore);
      this.connected = await this.initializeAnonymousAuth();
    } catch {
      this.connected = false;
      console.warn('Failed to connect to Firebase');
    }
  }

  async getStorageDisconnected(studyId: string) {
    const storageDoc = await getDoc(doc(this.firestore, `${this.collectionPrefix}${studyId}`, 'storage'));
    if (!storageDoc.exists()) return false;
    const { disconnected } = storageDoc.data();
    if (typeof disconnected !== 'boolean') throw new Error('Invalid storage mode');
    return disconnected;
  }

  protected async _setStorageDisconnected(studyId: string, disconnected: boolean) {
    await setDoc(doc(this.firestore, `${this.collectionPrefix}${studyId}`, 'storage'), { disconnected }, { merge: true });
  }

  protected async getAuthenticatedUser() {
    const user = getAuth().currentUser;
    return user ? { email: user.email, uid: user.uid } : null;
  }

  async getModes(studyId: string) {
    const revisitModesDoc = doc(
      this.firestore,
      `${this.collectionPrefix}${studyId}`,
      'modes',
    );
    const revisitModesData = await getDoc(revisitModesDoc);

    if (revisitModesData.exists()) {
      // Normalize legacy fields in memory. An ordinary read must not rewrite
      // a stale copy over a setting saved by another session.
      return cleanupModes(revisitModesData.data() as RuntimeStudySettings) as RuntimeStudySettings;
    }

    // Create the defaults in a transaction, so a document another session
    // created meanwhile is kept rather than replaced.
    return await runTransaction(this.firestore, async (transaction) => {
      const current = await transaction.get(revisitModesDoc);
      if (current.exists()) return cleanupModes(current.data() as RuntimeStudySettings) as RuntimeStudySettings;
      const defaultModes = {
        dataCollectionEnabled: true,
        developmentModeEnabled: true,
        dataSharingEnabled: true,
      };
      transaction.set(revisitModesDoc, defaultModes);
      return defaultModes;
    });
  }

  protected async _setMode(studyId: string, mode: REVISIT_MODE, value: boolean) {
    // Only enabling data collection can start auto-timeouts, which needs the
    // assignment history to validate. Other toggles are single-field merges.
    if (mode === 'dataCollectionEnabled' && value) {
      await this._updateModesFields(studyId, { [mode]: value });
      return;
    }
    const modesDoc = doc(this.firestore, `${this.collectionPrefix}${studyId}`, 'modes');
    await this.fencedWrite(
      STUDY_LOCK_KEYS,
      (transaction) => { transaction.set(modesDoc, { [mode]: value }, { merge: true }); },
      () => setDoc(modesDoc, { [mode]: value }, { merge: true }),
    );
  }

  private async updateModesAtomically(studyId: string, update: (modes: Record<string, unknown>) => Record<string, unknown> | Promise<Record<string, unknown>>, configHash?: string) {
    const studyCollection = collection(this.firestore, `${this.collectionPrefix}${studyId}`);
    const reference = doc(studyCollection, 'modes');
    return this.transact(STUDY_LOCK_KEYS, async (transaction) => {
      const current = (await transaction.get(reference)).data() || {
        dataCollectionEnabled: true, developmentModeEnabled: true, dataSharingEnabled: true,
      };
      const next = await update(current);
      if (next === current && configHash === undefined) return current;
      const state = await this.readAllocation(transaction, studyCollection);
      const stageData = next.stage as StageData | undefined;
      if (shouldValidateAutoTimeoutStage(current as RuntimeStudySettings, next as RuntimeStudySettings)) {
        assertAutoTimeoutStageSupported(state.assignments, stageData?.currentStage.stageName ?? 'DEFAULT');
      }
      const previous = current.stage as StageData | undefined;
      const stageStates = stageData ? await Promise.all(stageData.allStages.map((stage) => (
        transaction.get(this.stageAllocationReference(stage.stageName, studyCollection))
      ))) : [];
      previous?.allStages.forEach((stage) => {
        if (state.assignments.some((assignment) => assignment.stage === stage.stageName)
          && !stageData?.allStages.some((candidate) => candidate.stageName === stage.stageName)) {
          throw new Error('A stage with assignments cannot be removed');
        }
      });
      stageData?.allStages.forEach((stage, index) => {
        validateStageParticipantLimits(stage, state.assignments, previous?.allStages.find((item) => item.stageName === stage.stageName));
        if (state.assignments.some((assignment) => assignment.stage === stage.stageName)) {
          const knownKeys = previous?.allStages.find((item) => item.stageName === stage.stageName)?.conditionKeys || [];
          assertAppendOnlyConditions([...knownKeys, ...(stageStates[index].data()?.conditionKeys || [])], stage.conditionKeys || []);
        }
      });
      transaction.set(reference, next, { merge: true });
      if (configHash !== undefined) transaction.set(doc(studyCollection, 'configHash'), { configHash });
      return next;
    });
  }

  protected override async updateModes(
    studyId: string,
    update: (modes: RuntimeStudySettings) => RuntimeStudySettings | Promise<RuntimeStudySettings>,
  ): Promise<RuntimeStudySettings> {
    const modes = await this.updateModesAtomically(studyId, (current) => update(current as RuntimeStudySettings));
    return cleanupModes(modes) as RuntimeStudySettings;
  }

  protected override async activateConfig(configHash: string, keys: string[]) {
    await this.updateModesAtomically(this.studyId!, (modes) => {
      const data = modes.stage as StageData;
      return { ...modes, stage: applyStageUpdates(data, data.currentStage.stageName, { conditionKeys: keys }) };
    }, configHash);
  }

  protected override async changeStagePolicy(studyId: string, stageName: string, update: (stage: StageInfo) => StageUpdates | Promise<StageUpdates>) {
    await this.updateModesAtomically(studyId, async (modes) => {
      const data = modes.stage as StageData | undefined;
      const stage = data?.allStages.find((item) => item.stageName === stageName);
      if (!stage || !data) throw new Error(`Stage ${stageName} not found`);
      return { ...modes, stage: applyStageUpdates(data, stageName, await update(stage)) };
    });
  }

  protected override async updateStageUnlocked(studyId: string, stageName: string, updates: StageUpdates) {
    await this.changeStagePolicy(studyId, stageName, () => updates);
  }

  override async setCurrentStage(studyId: string, stageName: string, color = DISTINCT_COLOR_PALETTE[0], maxParticipants?: number) {
    await this.updateModesAtomically(studyId, (modes) => {
      const stage = modes.stage as StageData | undefined;
      const allStages = stage?.allStages || [{ stageName: 'DEFAULT', color: DISTINCT_COLOR_PALETTE[0] }];
      return {
        ...modes,
        stage: {
          currentStage: { stageName, color },
          allStages: allStages.some((item) => item.stageName === stageName) ? allStages : [
            ...allStages, { stageName, color, ...(maxParticipants === undefined ? {} : { maxParticipants }) },
          ],
        },
      };
    });
  }

  protected async _setModesDocument(studyId: string, modesDocument: Record<string, unknown>): Promise<void> {
    await this.updateModesAtomically(studyId, (current) => ({ ...current, ...modesDocument }));
  }

  protected async _updateModesFields(studyId: string, fields: Partial<RuntimeStudySettings>): Promise<void> {
    // Only the given fields change, so a concurrent stage or mode update is not
    // overwritten from a stale copy. The stage transaction also validates any
    // stage change against the current assignments.
    const fieldUpdates = Object.fromEntries(
      Object.entries(fields).map(([field, value]) => [field, value === undefined ? deleteField() : value]),
    );
    await this.updateModesAtomically(studyId, (current) => ({ ...current, ...fieldUpdates }));
  }

  async getStudyHiddenFromLandingPage(studyId: string): Promise<boolean> {
    const visibility = await getDoc(doc(this.firestore, `${this.collectionPrefix}${studyId}`, 'hideStudyFromLandingPage'));
    return visibility.data()?.hidden === true;
  }

  async setStudyHiddenFromLandingPage(studyId: string, hidden: boolean): Promise<void> {
    await setDoc(doc(this.firestore, `${this.collectionPrefix}${studyId}`, 'hideStudyFromLandingPage'), { hidden });
  }

  protected async _getAudioUrl(
    task: string,
    participantId: string,
  ): Promise<string | null> {
    const storage = getStorage();
    const audioRef = ref(storage, `${this.collectionPrefix}${this.studyId}/audio/${participantId}_${task}`);

    try {
      return await getDownloadURL(audioRef);
    } catch {
      console.warn(`Audio for task ${task} and participant ${participantId} not found.`);
      return null;
    }
  }

  protected async _getScreenRecordingUrl(
    task: string,
    participantId: string,
  ): Promise<string | null> {
    return (await this.getScreenRecordingLookup(task, participantId)).url;
  }

  async getScreenRecordingLookup(task: string, participantId: string): Promise<ScreenRecordingLookup> {
    const storage = getStorage();
    const screenRecordingRef = ref(storage, `${this.collectionPrefix}${this.studyId}/screenRecording/${participantId}_${task}`);

    try {
      // Don't expose the original upload while the conversion function may still replace it.
      const { customMetadata, timeCreated } = await getMetadata(screenRecordingRef);
      if (!isScreenRecordingReady(customMetadata, timeCreated)) {
        return { url: null, pending: true };
      }
      return { url: await getDownloadURL(screenRecordingRef), pending: false };
    } catch {
      console.warn(`Screen recording for task ${task} and participant ${participantId} not found.`);
      return { url: null, pending: false };
    }
  }

  protected async _getWebcamRecordingUrl(
    task: string,
    participantId: string,
  ): Promise<string | null> {
    const storage = getStorage();
    const webcamRecordingRef = ref(storage, `${this.collectionPrefix}${this.studyId}/webcamRecording/${participantId}_${task}`);

    try {
      return await getDownloadURL(webcamRecordingRef);
    } catch {
      console.warn(`Webcam recording for task ${task} and participant ${participantId} not found.`);
      return null;
    }
  }

  protected async _getTranscriptUrl(
    task: string,
    participantId: string,
  ): Promise<string | null> {
    const storage = getStorage();
    const transcriptRef = ref(storage, `${this.collectionPrefix}${this.studyId}/audio/${participantId}_${task}.wav_transcription.txt`);

    try {
      return await getDownloadURL(transcriptRef);
    } catch {
      console.warn(`Transcript for task ${task} and participant ${participantId} not found.`);
      return null;
    }
  }

  protected async _testingReset() {
    throw new Error('Testing reset not implemented for FirebaseStorageEngine');
  }

  async getSnapshots(studyId: string) {
    try {
      const snapshotsDoc = doc(this.firestore, `${this.collectionPrefix}${studyId}`, 'snapshots');
      const snapshotsData = await getDoc(snapshotsDoc);

      if (snapshotsData.exists()) {
        return snapshotsData.data() as SnapshotDocContent;
      }
      return {};
    } catch (error) {
      console.error('Error listing collections with prefix:', error);
      throw error;
    }
  }

  protected async _directoryExists(directoryPath: string) {
    try {
      const directoryRef = ref(this.storage, directoryPath);
      const directorySnapshot = await listAll(directoryRef);
      return directorySnapshot.items.length > 0 || directorySnapshot.prefixes.length > 0;
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
    } catch (error: any) {
      if (error.code === 'storage/object-not-found') {
        return false;
      }
      console.error('Error checking if directory exists:', error);
      throw error;
    }
  }

  private async listDirectoryFiles(directory: StorageReference, recursive: boolean): Promise<StorageReference[]> {
    const { items, prefixes } = await listAll(directory);
    if (!recursive) return items;

    const children = await Promise.all(prefixes.map((prefix) => this.listDirectoryFiles(prefix, true)));
    return [...items, ...children.flat()];
  }

  protected async _copyDirectory(sourceDir: string, targetDir: string, recursive = false) {
    const files = await this.listDirectoryFiles(ref(this.storage, sourceDir), recursive);
    const copies = await Promise.allSettled(files.map((fileRef) => {
      const targetFilePath = fileRef.fullPath.replace(sourceDir, targetDir);
      return this._copyFile(fileRef.fullPath, targetFilePath);
    }));
    const failure = copies.find((copy) => copy.status === 'rejected');
    if (failure) throw failure.reason;
    return files.map((file) => file.fullPath);
  }

  protected async _deleteDirectory(directoryPath: string, recursive = false) {
    const files = await this.listDirectoryFiles(ref(this.storage, directoryPath), recursive);
    await this.deleteFiles(files);
  }

  private async deleteFiles(files: StorageReference[]) {
    const deletions = await Promise.allSettled(files.map((fileRef) => deleteObject(fileRef)));
    const failure = deletions.find((deletion) => deletion.status === 'rejected');
    if (failure) throw failure.reason;
  }

  protected override async _deleteSnapshotStorage(target: string, backedUpPaths?: readonly string[]) {
    if (!backedUpPaths) return super._deleteSnapshotStorage(target);

    const listLiveFiles = async () => (await Promise.all(SNAPSHOT_DIRECTORY_SUFFIXES.map((suffix) => (
      this.listDirectoryFiles(ref(this.storage, `${target}${suffix}`), suffix !== '')
    )))).flat();
    const backedUp = new Set(backedUpPaths);
    const files = await listLiveFiles();
    if (files.some((file) => !backedUp.has(file.fullPath))) return false;

    // Delete the checked paths only. A fresh listing could include uploads that were never backed up.
    await this.deleteFiles(files);
    return (await listLiveFiles()).length === 0;
  }

  protected async _copyRealtimeData(sourceCollectionName: string, targetCollectionName: string) {
    const source = collection(this.firestore, sourceCollectionName);
    const target = collection(this.firestore, targetCollectionName);
    await runTransaction(this.firestore, async (transaction) => {
      const sourceState = await this.readAllocation(transaction, source);
      const targetState = await this.readAllocation(transaction, target);
      const assignments = new Map(targetState.assignments.map((assignment) => [assignment.participantId, assignment]));
      sourceState.assignments.forEach((assignment) => assignments.set(assignment.participantId, assignment));
      targetState.assignments = [...assignments.values()];
      const rebuilt = rebuildSequenceAllocator(targetState.assignments);
      const occupied = new Set(targetState.assignments.filter((assignment) => !assignment.claimed).map((assignment) => (assignment.rejected ? assignment.reusableSequenceIndex ?? assignment.sequenceIndex : assignment.sequenceIndex)));
      targetState.allocator = {
        nextSequenceIndex: Math.max(sourceState.allocator.nextSequenceIndex, targetState.allocator.nextSequenceIndex, rebuilt.nextSequenceIndex),
        nextCreationIndex: Math.max(sourceState.allocator.nextCreationIndex, targetState.allocator.nextCreationIndex, rebuilt.nextCreationIndex),
        ...(sourceState.allocator.availableSequenceIndexes || targetState.allocator.availableSequenceIndexes ? {
          availableSequenceIndexes: [...new Set([...(sourceState.allocator.availableSequenceIndexes || []), ...(targetState.allocator.availableSequenceIndexes || [])])].filter((index) => !occupied.has(index)).sort((a, b) => a - b),
        } : {}),
      };
      targetState.hasAllocator = true;
      targetState.nextCreationIndex = targetState.allocator.nextCreationIndex;
      const targetAssignments = collection(doc(target, 'sequenceAssignment'), 'sequenceAssignment');
      transaction.set(doc(target, 'sequenceAssignment'), {});
      sourceState.assignments.forEach((assignment) => {
        transaction.set(doc(targetAssignments, assignment.participantId), assignment);
      });
      [...new Set(targetState.assignments.map((assignment) => assignment.stage))].forEach((stage) => {
        this.writeAllocation(transaction, targetState, stage, undefined, target);
      });
    });
  }

  protected async _deleteRealtimeData(sourceCollectionName: string) {
    const source = collection(this.firestore, sourceCollectionName);
    await runTransaction(this.firestore, async (transaction) => {
      const state = await this.readAllocation(transaction, source);
      const stages = [...new Set(state.assignments.map((assignment) => assignment.stage))];
      const assignments = collection(doc(source, 'sequenceAssignment'), 'sequenceAssignment');
      state.assignments.forEach((assignment) => transaction.delete(doc(assignments, assignment.participantId)));
      transaction.delete(doc(source, 'sequenceAssignment'));
      state.assignments = [];
      state.nextCreationIndex = 0;
      state.allocator = { nextCreationIndex: 0, nextSequenceIndex: 0 };
      stages.forEach((stage) => this.writeAllocation(transaction, state, stage, undefined, source));
      transaction.delete(doc(source, 'sequenceAssignmentAllocator'));
      transaction.delete(doc(source, 'configHash'));
    });
  }

  // Function to add collection name to metadata
  protected async _addDirectoryNameToSnapshots(
    directoryName: string,
    studyId: string,
    participantCounts?: SnapshotParticipantCounts,
  ) {
    try {
      const snapshotDoc = doc(this.firestore, `${this.collectionPrefix}${studyId}`, 'snapshots');
      const snapshotMetadata = participantCounts
        ? { name: directoryName, participantCounts }
        : { name: directoryName };
      await setDoc(
        snapshotDoc,
        { [directoryName]: snapshotMetadata } as SnapshotDocContent,
        { merge: true },
      );
    } catch (error) {
      console.error('Error adding collection to metadata:', error);
      throw error;
    }
  }

  protected async _removeDirectoryNameFromSnapshots(directoryName: string, studyId: string) {
    try {
      const snapshotDoc = doc(this.firestore, `${this.collectionPrefix}${studyId}`, 'snapshots');
      const snapshotData = await getDoc(snapshotDoc);

      if (snapshotData.exists()) {
        const metadata = snapshotData.data();
        if (metadata[directoryName]) {
          delete metadata[directoryName];
          await setDoc(snapshotDoc, metadata);
        } else {
          console.warn(`${directoryName} does not exist in metadata.`);
        }
      } else {
        console.warn('No metadata found.');
      }
    } catch (error) {
      console.error('Error removing collection from metadata:', error);
      throw error;
    }
  }

  protected async _changeDirectoryNameInSnapshots(oldName: string, newName: string, studyId: string) {
    const snapshotDoc = doc(this.firestore, `${this.collectionPrefix}${studyId}`, 'snapshots');
    const snapshotData = await getDoc(snapshotDoc);
    const existingMetadata = snapshotData.exists()
      ? (snapshotData.data() as SnapshotDocContent)[oldName] ?? { name: oldName }
      : { name: oldName };
    await setDoc(
      snapshotDoc,
      { [oldName]: { ...existingMetadata, name: newName } },
      { merge: true },
    );
  }

  protected async _updateSnapshotParticipantCounts(
    snapshotName: string,
    studyId: string,
    participantCounts: SnapshotParticipantCounts,
  ) {
    const snapshotDoc = doc(this.firestore, `${this.collectionPrefix}${studyId}`, 'snapshots');
    const snapshotData = await getDoc(snapshotDoc);
    const existingMetadata = snapshotData.exists()
      ? (snapshotData.data() as SnapshotDocContent)[snapshotName]
      : undefined;

    if (!existingMetadata) {
      throw new Error(`Snapshot with name ${snapshotName} does not exist`);
    }

    await setDoc(
      snapshotDoc,
      { [snapshotName]: { ...existingMetadata, participantCounts } },
      { merge: true },
    );
  }

  private async _copyFile(sourceFilePath: string, targetFilePath: string) {
    const sourceFileRef = ref(this.storage, sourceFilePath);
    const targetFileRef = ref(this.storage, targetFilePath);
    const isRecording = isScreenRecordingPath(sourceFilePath.slice(sourceFilePath.indexOf('/') + 1));
    const download = async () => {
      const sourceFileURL = await getDownloadURL(sourceFileRef);
      const response = await (isRecording ? fetchFreshStorageObject(sourceFileURL) : fetch(sourceFileURL));
      if (!response.ok) throw new Error(`Could not download ${sourceFilePath}: HTTP ${response.status}`);
      return response.blob();
    };

    if (!isRecording) {
      await uploadBytes(targetFileRef, await download());
      return;
    }

    const readRecording = async () => {
      const { generation: originalGeneration } = await getMetadata(sourceFileRef);
      const blob = await download();
      const { generation, customMetadata } = await getMetadata(sourceFileRef);
      return generation === originalGeneration ? { blob, customMetadata } : undefined;
    };
    // Conversion replaces the bytes and status together. Retry if it finished during the download.
    const recording = await readRecording() ?? await readRecording();
    if (!recording) throw new Error(`Screen recording changed while copying ${sourceFilePath}`);

    // Only copy the conversion marker. An unmarked recording can be converted after restore.
    const status = recording.customMetadata?.[CONVERSION_STATUS_KEY];
    let customMetadata: Record<string, string> | undefined;
    if (status === 'converted' || status === 'failed') {
      customMetadata = { [CONVERSION_STATUS_KEY]: status };
    } else if (recording.customMetadata?.converted === 'true') {
      customMetadata = { converted: 'true' };
    }
    await uploadBytes(targetFileRef, recording.blob, { customMetadata });
  }

  // Gets data from the user-management collection based on the inputted string
  async getUserManagementData(key: 'authentication'): Promise<{ isEnabled: boolean } | undefined>;

  async getUserManagementData(key: 'adminUsers'): Promise<{ adminUsersList: StoredUser[] } | undefined>;

  async getUserManagementData(
    key: 'authentication' | 'adminUsers',
  ): Promise<{ isEnabled: boolean } | { adminUsersList: StoredUser[] } | undefined> {
    if (Object.keys(this.userManagementData).length === 0) {
      // Get the user-management collection in Firestore
      const userManagementCollection = collection(
        this.firestore,
        'user-management',
      );
      // Grabs all user-management data and returns data based on key
      const querySnapshot = await getDocs(userManagementCollection);
      // Converts querySnapshot data to Object
      const docsObject = Object.fromEntries(
        querySnapshot.docs.map((queryDoc) => [queryDoc.id, queryDoc.data()]),
      );
      this.userManagementData = docsObject as UserManagementData;
    }
    if (key in this.userManagementData) {
      // Type narrowing to ensure correct return type
      if (key === 'authentication') {
        const value = this.userManagementData[key];
        if (value && typeof value === 'object' && 'isEnabled' in value) {
          return value as { isEnabled: boolean };
        }
      } else if (key === 'adminUsers') {
        const value = this.userManagementData[key];
        if (value && typeof value === 'object' && 'adminUsersList' in value) {
          return value as { adminUsersList: StoredUser[] };
        }
      }
    }
    return undefined;
  }

  protected async _updateAdminUsersList(adminUsers: { adminUsersList: StoredUser[] }) {
    await setDoc(
      doc(this.firestore, 'user-management', 'adminUsers'),
      {
        adminUsersList: adminUsers.adminUsersList,
      },
    );
  }

  async changeAuth(bool: boolean) {
    await setDoc(doc(this.firestore, 'user-management', 'authentication'), {
      isEnabled: bool,
    });
  }

  async addAdminUser(user: StoredUser) {
    const adminUsers = await this.getUserManagementData('adminUsers');
    if (adminUsers?.adminUsersList) {
      const adminList = adminUsers.adminUsersList;
      const isInList = adminList.find(
        (storedUser: StoredUser) => storedUser.email === user.email,
      );
      if (!isInList) {
        adminList.push({ email: user.email, uid: user.uid });
        await setDoc(doc(this.firestore, 'user-management', 'adminUsers'), {
          adminUsersList: adminList,
        });
      }
    } else {
      await setDoc(doc(this.firestore, 'user-management', 'adminUsers'), {
        adminUsersList: [{ email: user.email, uid: user.uid }],
      });
    }
  }

  async removeAdminUser(email: string) {
    const adminUsers = await this.getUserManagementData('adminUsers');
    if (adminUsers?.adminUsersList && adminUsers.adminUsersList.length > 1) {
      if (
        adminUsers.adminUsersList.find(
          (storedUser: StoredUser) => storedUser.email === email,
        )
      ) {
        adminUsers.adminUsersList = adminUsers?.adminUsersList.filter(
          (storedUser: StoredUser) => storedUser.email !== email,
        );
        await setDoc(doc(this.firestore, 'user-management', 'adminUsers'), {
          adminUsersList: adminUsers?.adminUsersList,
        });
      }
    }
  }

  async login() {
    const provider = new GoogleAuthProvider();
    const auth = getAuth();
    signInWithPopup(auth, provider, browserPopupRedirectResolver);

    return {
      email: auth.currentUser?.email || null,
      uid: auth.currentUser?.uid || null,
    };
  }

  unsubscribe(callback: (cloudUser: StoredUser | null) => Promise<void>) {
    const auth = getAuth();
    const unsubscribe = onAuthStateChanged(auth, async (cloudUser) => await callback(cloudUser));
    return () => unsubscribe();
  }

  async logout() {
    const auth = getAuth();
    await signOut(auth);
  }

  async getTranscription(taskName: string, participantId: string) {
    return await this._getFromStorage(`audio/${participantId}_${taskName}.wav`, 'transcription.txt');
  }

  async getEditedTranscript(participantId: string, authEmail: string, task: string) {
    const transcript = await this._getFromStorage(`audio/transcriptAndTags/${authEmail}/${participantId}/${task}`, 'editedText');

    if (Array.isArray(transcript)) {
      const tags = await this.getTags('text');

      if (tags) {
        // loop over the transcript and merge the tags
        transcript.forEach((line) => {
          line.selectedTags = line.selectedTags.map((tag) => {
            const matchingTag = tags.find((t) => t.id === tag.id);
            return matchingTag!;
          });
        });
      }

      return transcript as EditedText[];
    }

    this.saveEditedTranscript(participantId, authEmail, task, []);
    return [];
  }

  async saveEditedTranscript(participantId: string, authEmail: string, task: string, editedText: EditedText[]) {
    const taglessTranscript = editedText.map((line) => ({ ...line, selectedTags: line.selectedTags.filter((tag) => tag !== undefined) })) as TaglessEditedText[];

    return this._pushToStorage(`audio/transcriptAndTags/${authEmail}/${participantId}/${task}`, 'editedText', taglessTranscript);
  }

  private async getSequenceAllocatorSeed(sequenceAssignments: CollectionReference<DocumentData>): Promise<SequenceAllocator> {
    const [totalAssignments, claimedAssignments] = await Promise.all([
      getCountFromServer(sequenceAssignments),
      getCountFromServer(query(sequenceAssignments, where('claimed', '==', true))),
    ]);
    return {
      nextSequenceIndex: totalAssignments.data().count - claimedAssignments.data().count,
      nextCreationIndex: totalAssignments.data().count,
    };
  }

  private async getLegacySequenceIndex(sequenceAssignments: CollectionReference<DocumentData>, timestamp: number | Timestamp) {
    const milliseconds = timestamp instanceof Timestamp ? timestamp.toMillis() : timestamp;
    // Legacy records contain both numeric milliseconds and Firestore timestamps.
    const counts = await Promise.all([milliseconds, Timestamp.fromMillis(milliseconds)].map((threshold) => (
      getCountFromServer(query(
        sequenceAssignments,
        where('rejected', '==', false),
        where('timestamp', '<', threshold),
      ))
    )));
    return counts.reduce((total, count) => total + count.data().count, 0);
  }

  protected async _allocateSequenceAssignment(
    participantId: string,
    sequenceAssignment: SequenceAssignment,
  ): Promise<SequenceAssignmentAllocation> {
    return retrySequenceAllocation(() => this.tryAllocateSequenceAssignment(participantId, sequenceAssignment));
  }

  private async tryAllocateSequenceAssignment(
    participantId: string,
    sequenceAssignment: SequenceAssignment,
  ): Promise<SequenceAssignmentAllocation | null> {
    await this.verifyStudyDatabase();
    if (this.studyId === undefined) {
      throw new Error('Study ID is not set');
    }

    const sequenceAssignmentDoc = doc(this.studyCollection, 'sequenceAssignment');
    const sequenceAssignmentCollection = collection(
      sequenceAssignmentDoc,
      'sequenceAssignment',
    );
    const participantSequenceAssignmentDoc = doc(sequenceAssignmentCollection, participantId);
    const allocatorDoc = doc(this.studyCollection, 'sequenceAssignmentAllocator');

    const [existingAssignmentSnapshot, existingAllocatorSnapshot] = await Promise.all([
      getDoc(participantSequenceAssignmentDoc),
      getDoc(allocatorDoc),
    ]);
    const existingAssignment = existingAssignmentSnapshot.exists()
      ? existingAssignmentSnapshot.data() as SequenceAssignment
      : null;
    if (existingAssignment) {
      if (
        existingAssignment.sequenceIndex !== undefined
        && existingAssignment.creationIndex !== undefined
      ) {
        return {
          sequenceIndex: existingAssignment.sequenceIndex,
          creationIndex: existingAssignment.creationIndex,
        };
      }

      const [sequenceIndex, creationCount] = await Promise.all([
        this.getLegacySequenceIndex(sequenceAssignmentCollection, existingAssignment.timestamp),
        getCountFromServer(query(
          sequenceAssignmentCollection,
          where('createdTime', '<', existingAssignment.createdTime),
        )),
      ]);
      return {
        sequenceIndex,
        creationIndex: creationCount.data().count,
      };
    }

    const allocatorSeedPromise = existingAllocatorSnapshot.exists()
      ? Promise.resolve(existingAllocatorSnapshot.data() as SequenceAllocator)
      : this.getSequenceAllocatorSeed(sequenceAssignmentCollection);
    const [allocatorSeed, reusableSnapshots] = await Promise.all([
      allocatorSeedPromise,
      Promise.all([0, Timestamp.fromMillis(0)].map((threshold) => getDocs(query(
        sequenceAssignmentCollection,
        where('rejected', '==', true),
        where('claimed', '==', false),
        where('timestamp', '>=', threshold),
        orderBy('timestamp', 'asc'),
        limit(1),
      )))),
    ]);
    const reusableDocument = reusableSnapshots.flatMap((snapshot) => snapshot.docs).sort((a, b) => {
      const aTimestamp = a.data().timestamp;
      const bTimestamp = b.data().timestamp;
      return (aTimestamp instanceof Timestamp ? aTimestamp.toMillis() : aTimestamp)
        - (bTimestamp instanceof Timestamp ? bTimestamp.toMillis() : bTimestamp);
    })[0];
    const reusableData = reusableDocument?.data() as SequenceAssignment | undefined;
    let legacyReusableIndex: number | undefined;
    if (
      reusableData
      && reusableData.reusableSequenceIndex === undefined
      && reusableData.sequenceIndex === undefined
    ) {
      legacyReusableIndex = await this.getLegacySequenceIndex(
        sequenceAssignmentCollection,
        reusableData.timestamp,
      );
    }

    return this.transact(participantLockKeys(participantId), async (transaction) => {
      const [currentAssignmentSnapshot, allocatorSnapshot, reusableAssignmentSnapshot] = await Promise.all([
        transaction.get(participantSequenceAssignmentDoc),
        transaction.get(allocatorDoc),
        reusableDocument ? transaction.get(doc(sequenceAssignmentCollection, reusableDocument.id)) : null,
      ]);

      if (currentAssignmentSnapshot.exists()) {
        const currentAssignment = currentAssignmentSnapshot.data() as SequenceAssignment;
        if (
          currentAssignment.sequenceIndex === undefined
          || currentAssignment.creationIndex === undefined
        ) {
          throw new Error('Existing sequence assignment is missing allocator metadata');
        }
        return {
          sequenceIndex: currentAssignment.sequenceIndex,
          creationIndex: currentAssignment.creationIndex,
        };
      }

      const allocator = allocatorSnapshot.exists()
        ? allocatorSnapshot.data() as typeof allocatorSeed
        : allocatorSeed;
      const reusableAssignment = reusableAssignmentSnapshot?.exists()
        ? reusableAssignmentSnapshot.data() as SequenceAssignment
        : undefined;
      const canReuse = reusableAssignment?.rejected && !reusableAssignment.claimed;
      if (reusableDocument && !canReuse) {
        // Another start claimed our candidate; select the next vacancy before reserving a fresh slot.
        return null;
      }
      const sequenceIndex = canReuse
        ? reusableAssignment.reusableSequenceIndex
          ?? reusableAssignment.sequenceIndex
          ?? legacyReusableIndex
        : allocator.availableSequenceIndexes?.[0] ?? allocator.nextSequenceIndex;
      if (sequenceIndex === undefined || sequenceIndex < 0) {
        throw new Error('Unable to determine sequence assignment index');
      }
      const creationIndex = allocator.nextCreationIndex;

      if (canReuse && reusableDocument) {
        transaction.update(doc(sequenceAssignmentCollection, reusableDocument.id), {
          claimed: true,
          sequenceIndex,
        });
      }
      transaction.set(participantSequenceAssignmentDoc, {
        ...sequenceAssignment,
        ...(canReuse && reusableDocument ? {
          timestamp: reusableAssignment.timestamp,
          claimedParticipantId: reusableDocument.id,
        } : { timestamp: serverTimestamp() }),
        createdTime: serverTimestamp(),
        sequenceIndex,
        creationIndex,
      });
      transaction.set(allocatorDoc, {
        ...allocator,
        ...(allocator.availableSequenceIndexes ? {
          availableSequenceIndexes: canReuse
            ? allocator.availableSequenceIndexes
            : allocator.availableSequenceIndexes.slice(1),
        } : {}),
        nextSequenceIndex: canReuse || allocator.availableSequenceIndexes?.length
          ? allocator.nextSequenceIndex
          : allocator.nextSequenceIndex + 1,
        nextCreationIndex: allocator.nextCreationIndex + 1,
      });

      return { sequenceIndex, creationIndex };
    });
  }

  protected override async hasStageAssignments(stage: string): Promise<boolean> {
    const assignments = collection(doc(this.studyCollection, 'sequenceAssignment'), 'sequenceAssignment');
    const result = await getCountFromServer(query(assignments, where('stage', '==', stage)));
    return result.data().count > 0;
  }

  protected override async getStageAllocation(stage: string, conditionKeys: string[] = []): Promise<StageAllocation> {
    const reference = this.stageAllocationReference(stage);
    const existing = await getDoc(reference);
    if (existing.exists()) return { rowCounts: {}, ...existing.data() } as StageAllocation;
    // These counts need not exclude auto-timeouts: every timeout updates its
    // stage's allocation document in the same transaction, creating it if
    // needed, so a stage without one has no timed-out assignments.
    const assignments = collection(doc(this.studyCollection, 'sequenceAssignment'), 'sequenceAssignment');
    const counts = await Promise.all([undefined, ...conditionKeys].map((key) => getCountFromServer(query(
      assignments,
      where('stage', '==', stage),
      where('rejected', '==', false),
      ...(key === undefined ? [] : [where('betweenSubjectsCombinationKey', '==', key)]),
    ))));
    const initial = {
      count: counts[0].data().count, combinationCounts: Object.fromEntries(conditionKeys.map((key, index) => [key, counts[index + 1].data().count])), rowCounts: {}, conditionKeys,
    };
    return runTransaction(this.firestore, async (transaction) => {
      const current = await transaction.get(reference);
      if (current.exists()) return { rowCounts: {}, ...current.data() } as StageAllocation;
      transaction.set(reference, initial);
      return initial;
    });
  }
}
