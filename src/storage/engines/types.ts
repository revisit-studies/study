import localforage from 'localforage';
import throttle from 'lodash.throttle';
import { v4 as uuidv4 } from 'uuid';
import { resolveBetweenSubjectsFactorLevels } from '../../parser/libraryParser';
import { GLOBAL_STORE_TASK, getGlobalStoreNodeState, getGlobalStoreNodeStates } from '../../store/globalStoreProvenance';
import type { GlobalStoreGraph } from '../../store/globalStoreProvenance';
import { StudyConfig } from '../../parser/types';
import { DISTINCT_COLOR_PALETTE } from '../../utils/colors';
import { ParticipantMetadata, Sequence, StoredProvenance } from '../../store/types';
import { ParticipantData, ParticipantDataWithStatus } from '../types';
import {
  countParticipantStatuses, getSequenceAssignmentStatus, statusConsumesCapacity,
} from '../participantStatus';
import { hash, isParticipantData } from './utils/storageEngineHelpers';
import { shouldPreferCachedParticipantData } from './utils/participantDataRecovery';
import { RevisitNotification } from '../../utils/notifications';
import { getConditionParticipantCounts, parseConditionParam } from '../../utils/handleConditionLogic';
import {
  ParticipantTags, Tag, TaglessEditedText, TranscribedAudio,
} from '../../analysis/individualStudy/thinkAloud/types';
import {
  createEmptyProvenance, hasProvenanceSource, mergeStoredProvenance, normalizeStoredProvenance,
  splitProvenanceFromAnswers,
} from '../../store/provenance';
import {
  SnapshotParticipantCounts,
  calculateSnapshotParticipantCounts,
} from './utils/snapshotParticipantCounts';
import { getStageCombinationTargets } from './utils/stageAllocation';
import { getSequencesMatchingUrlFactors, hasBetweenSubjectsUrlParams } from '../../utils/betweenSubjectsUrl';

export interface StoredUser {
  email: string | null,
  uid: string | null,
}

export interface UserWrapped {
  user: StoredUser | null,
  determiningStatus: boolean,
  isAdmin: boolean,
  adminVerification: boolean
}

export type SequenceAssignment = {
  participantId: string;
  timestamp: number; // Use Timestamp for Firebase, number for local storage
  rejected: boolean;
  claimed: boolean;
  claimedParticipantId?: string; // The original rejected participant whose slot this assignment is reusing.
  completed: number | null;
  /** The time this allocation stopped consuming capacity. Unlike rejection, the participant may still finish. */
  autoTimedOutAt?: number;
  createdTime: number;
  total: number; // Total number of questions/steps
  answered: string[]; // Number of answered questions
  isDynamic: boolean; // Whether the study contains dynamic blocks
  stage: string; // The stage of the participant in the study
  conditions?: string[]; // The study condition(s) assigned to this participant.
  betweenSubjectsCombinationKey?: string; // The between-subjects combination assigned to this participant.
  creationIndex?: number; // Stable zero-based participant creation order.
  sequenceIndex?: number; // Stable zero-based allocator slot.
  reusableSequenceIndex?: number;
  initialization?: { pending: string[]; complete: boolean }; // Overlapping first uploads share one reservation.
  sequenceKey?: string; // Config hash and prepared row index, used to balance active task orders.
};

export type REVISIT_MODE = 'dataCollectionEnabled' | 'developmentModeEnabled' | 'dataSharingEnabled';

export type RuntimeStudySettings = Record<REVISIT_MODE, boolean> & {
  stage?: StageData;
  /** Undefined disables lazy participant timeouts. */
  autoTimeoutMinutes?: number;
};

/** The study's runtime settings without the stage data stored alongside them. */
export type StudyModes = Omit<RuntimeStudySettings, 'stage'>;

export function cleanupModes(modes: Record<string, unknown>): Record<REVISIT_MODE, boolean> {
  const cleanedModes: Record<string, unknown> = { ...modes };

  if ('studyNavigatorEnabled' in modes && !('developmentModeEnabled' in modes)) {
    cleanedModes.developmentModeEnabled = modes.studyNavigatorEnabled;
    delete cleanedModes.studyNavigatorEnabled;
  }

  if ('analyticsInterfacePubliclyAccessible' in modes && !('dataSharingEnabled' in modes)) {
    cleanedModes.dataSharingEnabled = modes.analyticsInterfacePubliclyAccessible;
    delete cleanedModes.analyticsInterfacePubliclyAccessible;
  }

  return cleanedModes as Record<REVISIT_MODE, boolean>;
}

export interface StageInfo {
  stageName: string;
  color: string;
  /** Maximum number of non-rejected participants allowed in this stage. Undefined means unlimited. */
  maxParticipants?: number;
  /** Whether the saved maximum is enforced. Undefined preserves the legacy behavior of enabling any defined maximum. */
  participantLimitEnabled?: boolean;
  /** Condition definitions registered for this stage; append-only after its first assignment. */
  conditionKeys?: string[];
  /** Disabled between-subjects condition keys. Undefined means every condition is enabled. */
  disabledBetweenSubjectsCombinations?: string[];
  /** Legacy manual target participant-count overrides for individual between-subjects conditions. */
  desiredParticipantsByCombination?: Record<string, number>;
  /** The active participant allocation strategy. Stages created before this field existed infer manual mode from legacy overrides. */
  participantAssignmentMode?: 'even' | 'manual';
  /** Saved manual condition allocations, retained while the stage is using even allocation. */
  manualDesiredParticipantsByCombination?: Record<string, number>;
}

/** The fields of a {@link StageInfo} that an admin can change. An omitted field is left alone and a null clears it. */
export interface StageUpdates {
  color?: string;
  conditionKeys?: string[];
  maxParticipants?: number | null;
  participantLimitEnabled?: boolean | null;
  disabledBetweenSubjectsCombinations?: string[] | null;
  desiredParticipantsByCombination?: Record<string, number> | null;
  participantAssignmentMode?: 'even' | 'manual' | null;
  manualDesiredParticipantsByCombination?: Record<string, number> | null;
}

export function isStageParticipantLimitEnabled(
  stage: StageInfo,
): stage is StageInfo & { maxParticipants: number } {
  return stage.maxParticipants !== undefined && stage.participantLimitEnabled !== false;
}

export function applyStageUpdates(data: StageData, stageName: string, updates: StageUpdates): StageData {
  if (!data.allStages.some((stage) => stage.stageName === stageName)) throw new Error(`Stage ${stageName} not found`);
  return {
    currentStage: data.currentStage.stageName === stageName && updates.color !== undefined
      ? { ...data.currentStage, color: updates.color } : data.currentStage,
    allStages: data.allStages.map((stage) => {
      if (stage.stageName !== stageName) return stage;
      const next = { ...stage } as StageInfo & Record<string, unknown>;
      Object.entries(updates).forEach(([key, value]) => {
        if (value === null) delete next[key];
        else if (value !== undefined) next[key] = value;
      });
      return next;
    }),
  };
}

export class StageCapacityExceededError extends Error {
  constructor(public readonly stageName: string) {
    super(`The ${stageName} stage has reached its participant limit`);
    this.name = 'StageCapacityExceededError';
  }
}

type CombinationTimeoutScope = { stageName: string; combinationKeys: Set<string> };

export class RequestedFactorsUnavailableError extends Error {
  constructor(public readonly timeoutScope?: CombinationTimeoutScope) {
    super('No more participants can join with the factor values specified in this link. Please contact the study organizer.');
    this.name = 'RequestedFactorsUnavailableError';
  }
}

export class StageNoAvailableConditionsError extends Error {
  constructor(public readonly stageName: string) {
    super(`The ${stageName} stage has no enabled between-subjects conditions`);
    this.name = 'StageNoAvailableConditionsError';
  }
}

export class StageOnlyDisabledConditionsHaveCapacityError extends Error {
  constructor(public readonly stageName: string) {
    super(`The ${stageName} stage only has capacity in disabled between-subjects conditions`);
    this.name = 'StageOnlyDisabledConditionsHaveCapacityError';
  }
}

export class StageConditionCapacityExceededError extends Error {
  constructor(public readonly stageName: string) {
    super(`The participant's between-subjects condition in the ${stageName} stage has reached its participant limit`);
    this.name = 'StageConditionCapacityExceededError';
  }
}

export interface StageData {
  currentStage: StageInfo;
  allStages: StageInfo[];
}

export type ModesAndStageData = {
  modes: StudyModes;
  stageData: StageData;
  // Only reserving a new slot needs it, so startup may pass it still loading.
  sequenceArray?: Sequence[] | Promise<Sequence[]>;
  // The participant's assignment as read under the admission lock, or null
  // when it has none. Undefined means the engine must read it.
  existingAssignment?: SequenceAssignment | null;
};

// Reuse the orders prepared during startup. Admission still rechecks policy
// under its own lock rather than trusting the earlier modes snapshot.
export type ParticipantSessionBootstrapData = {
  modesDocument: Record<REVISIT_MODE, boolean> & { stage?: StageData };
  // May still be loading: a returning participant never waits for it.
  sequenceArray: Sequence[] | Promise<Sequence[]>;
};

export interface ConditionData {
  allConditions: string[];
  conditionCounts: Record<string, number>;
}

const defaultStageColor = DISTINCT_COLOR_PALETTE[0];

/** Whether an allocation still counts against the study's participant limits. */
export function consumesCapacity(assignment: SequenceAssignment) {
  return statusConsumesCapacity(getSequenceAssignmentStatus(assignment));
}

// Admission and stage policy changes share one lock so a participant cannot be
// committed against a stage configuration that changed mid-assignment.
export const ADMISSION_POLICY_LOCK_KEY = 'participant-assignment';

// Participant IDs must not collide with shared policy or settings lock keys.
export function getParticipantLockKey(participantId: string) {
  return `participant:${participantId}`;
}

// Serializes starts of the same participant on engines with atomic reservation.
export function getInitializeParticipantLockKey(participantId: string) {
  return `initialize-participant-${participantId}`;
}

export function getStageParticipantCounts(sequenceAssignments: SequenceAssignment[]) {
  return sequenceAssignments.reduce<Record<string, number>>((counts, assignment) => {
    if (consumesCapacity(assignment)) {
      counts[assignment.stage] = (counts[assignment.stage] || 0) + 1;
    }
    return counts;
  }, Object.create(null) as Record<string, number>);
}

export function getBetweenSubjectsCombinationKey(
  parameters: Record<string, unknown> | undefined,
  factorNames: string[],
) {
  return JSON.stringify(factorNames.map((factorName) => [factorName, parameters?.[factorName]]));
}

export function getConfigConditionKeys(config: StudyConfig) {
  const factors = config.betweenSubjects || [];
  const combinations = factors.reduce<Record<string, unknown>[]>((rows, factor) => {
    const levels = resolveBetweenSubjectsFactorLevels(factor, config.factors || {}) || [];
    return rows.flatMap((row) => levels.map((level) => ({ ...row, [factor]: level })));
  }, [{}]);
  return combinations.map((parameters) => getBetweenSubjectsCombinationKey(parameters, factors));
}

export function assertAppendOnlyConditions(previousKeys: string[], nextKeys: string[]) {
  if (previousKeys.some((key) => !nextKeys.includes(key))) {
    throw new Error('Conditions cannot be removed or renamed after participants have joined this stage. Disable recruitment or start a new stage.');
  }
}

export function validateStageParticipantLimits(stage: StageInfo, assignments: SequenceAssignment[], previousStage?: StageInfo) {
  const active = assignments.filter((assignment) => assignment.stage === stage.stageName && consumesCapacity(assignment));
  if (isStageParticipantLimitEnabled(stage)
    && (stage.maxParticipants !== previousStage?.maxParticipants || !previousStage || !isStageParticipantLimitEnabled(previousStage))
    && stage.maxParticipants < active.length) {
    throw new Error(`The stage maximum cannot be below the ${active.length} participants already assigned`);
  }
  const targets = stage.participantAssignmentMode === 'even'
    ? undefined
    : stage.manualDesiredParticipantsByCombination ?? stage.desiredParticipantsByCombination;
  const counts: Record<string, number> = {};
  active.forEach((assignment) => {
    if (assignment.betweenSubjectsCombinationKey) {
      const key = assignment.betweenSubjectsCombinationKey;
      counts[key] = (counts[key] || 0) + 1;
    }
  });
  const previousTargets = previousStage?.participantAssignmentMode === 'even'
    ? undefined : previousStage?.manualDesiredParticipantsByCombination ?? previousStage?.desiredParticipantsByCombination;
  Object.entries(targets || {}).forEach(([key, target]) => {
    if (target !== previousTargets?.[key] && target < (counts[key] || 0)) {
      throw new Error(`The condition target cannot be below the ${counts[key]} participants already assigned`);
    }
  });
}

export function isSequenceEnabledForStage(
  sequence: Sequence,
  stage: StageInfo,
  betweenSubjects: string[],
) {
  const disabledCombinations = stage.disabledBetweenSubjectsCombinations;
  if (!disabledCombinations) {
    return true;
  }

  return !disabledCombinations.includes(
    getBetweenSubjectsCombinationKey(sequence.parameters, betweenSubjects),
  );
}

export function getDesiredParticipantCountsByCombination(
  stage: StageInfo,
  sequenceArray: Sequence[],
  betweenSubjects: string[],
) {
  if (!isStageParticipantLimitEnabled(stage) || betweenSubjects.length === 0) {
    return undefined;
  }

  const combinationKeys = [...new Set(sequenceArray.map((sequence) => (
    getBetweenSubjectsCombinationKey(sequence.parameters, betweenSubjects)
  )))];
  const participantAssignmentMode = stage.participantAssignmentMode
    ?? (stage.desiredParticipantsByCombination ? 'manual' : 'even');
  const manuallySpecifiedCounts = participantAssignmentMode === 'manual'
    ? (stage.manualDesiredParticipantsByCombination ?? stage.desiredParticipantsByCombination)
    : undefined;

  return getStageCombinationTargets(
    stage.maxParticipants,
    combinationKeys,
    manuallySpecifiedCounts,
    stage.disabledBetweenSubjectsCombinations,
  );
}

export function getEligibleStageSequences(
  config: StudyConfig,
  searchParams: Record<string, string>,
  sequences: Sequence[],
  stage: StageInfo,
  state: StageAllocation,
  dataCollectionEnabled: boolean,
) {
  const betweenSubjects = config.betweenSubjects || [];
  const matching = getSequencesMatchingUrlFactors(config, searchParams, sequences);
  const stageFull = dataCollectionEnabled && isStageParticipantLimitEnabled(stage) && state.count >= stage.maxParticipants;
  if (stageFull && !matching) throw new StageCapacityExceededError(stage.stageName);
  const enabled = (matching ?? sequences).filter((row) => isSequenceEnabledForStage(row, stage, betweenSubjects));
  if (!enabled.length) {
    if (matching) throw new RequestedFactorsUnavailableError();
    throw new StageNoAvailableConditionsError(stage.stageName);
  }
  // Targets are calculated across the entire stage, including combinations this link does not select.
  const targets = getDesiredParticipantCountsByCombination(stage, sequences, betweenSubjects);
  const combinationKey = (row: Sequence) => getBetweenSubjectsCombinationKey(row.parameters, betweenSubjects);
  const limits = dataCollectionEnabled ? targets : undefined;
  const hasCapacity = (row: Sequence) => {
    if (!limits) return true;
    const key = combinationKey(row);
    return (state.combinationCounts[key] || 0) < limits[key];
  };
  const eligible = enabled.filter(hasCapacity);
  if (matching && limits && !eligible.length) {
    const positiveTargets = new Set(enabled.map(combinationKey).filter((key) => limits[key] > 0));
    if (!positiveTargets.size) throw new RequestedFactorsUnavailableError();
    if (!stageFull) throw new RequestedFactorsUnavailableError({ stageName: stage.stageName, combinationKeys: positiveTargets });
  }
  if (stageFull) throw new StageCapacityExceededError(stage.stageName);
  if (!eligible.length) {
    if (sequences.some((row) => !isSequenceEnabledForStage(row, stage, betweenSubjects) && hasCapacity(row))) throw new StageOnlyDisabledConditionsHaveCapacityError(stage.stageName);
    throw new StageCapacityExceededError(stage.stageName);
  }
  return { eligible, targets };
}

// Chooses a sequence from the between-subjects condition furthest from its
// target, so new participants top up the condition that is behind. Conditions with
// a target are compared by the fraction of that target already filled, so unequal
// targets fill in proportion rather than largest-first; without targets the raw
// participant count is used.
export function getLeastServedSequence(
  sequences: Sequence[],
  combinationCounts: Record<string, number>,
  desiredParticipantCountsByCombination: Record<string, number> | undefined,
  betweenSubjects: string[],
  intentIndex: number,
  sequenceCounts: Map<Sequence, number>,
) {
  const combinationKeys = [...new Set(sequences.map((sequence) => (
    getBetweenSubjectsCombinationKey(sequence.parameters, betweenSubjects)
  )))];
  const servedFractions = combinationKeys.map((combinationKey) => {
    const count = combinationCounts[combinationKey] || 0;
    const desiredCount = desiredParticipantCountsByCombination?.[combinationKey];

    return desiredCount ? count / desiredCount : count;
  });
  const leastServedFraction = Math.min(...servedFractions);

  const leastServedKeys = combinationKeys.filter((_, index) => servedFractions[index] === leastServedFraction);
  const combinationKey = leastServedKeys[intentIndex % leastServedKeys.length];
  const combinationSequences = sequences.filter((sequence) => (
    getBetweenSubjectsCombinationKey(sequence.parameters, betweenSubjects) === combinationKey
  ));
  // Released allocations free a particular row, so choose the least-used active
  // row rather than advancing past the order that needs a replacement.
  return combinationSequences.reduce((leastUsed, sequence) => (
    sequenceCounts.get(sequence)! < sequenceCounts.get(leastUsed)! ? sequence : leastUsed
  ));
}

// Waveform peaks computed from a participant's task audio, cached so replays can skip decoding.
export interface WaveformPeaks {
  peaks: number[][]; // One array per channel, values in [-1, 1].
  duration: number; // Seconds; waveSurfer.load() needs it when peaks are provided.
}

const WAVEFORM_PEAKS_TYPE = 'waveform.peaks.json';

function getWaveformPeaksPrefix(taskName: string, participantId: string) {
  return `audio/${participantId}_${taskName}`;
}

// Cached peaks come from storage, so anything malformed is treated as a cache miss.
function isValidWaveformPeaks(value: unknown): value is WaveformPeaks {
  if (!value || typeof value !== 'object') return false;
  const { peaks, duration } = value as Partial<WaveformPeaks>;
  if (typeof duration !== 'number' || !Number.isFinite(duration) || duration <= 0) return false;
  if (!Array.isArray(peaks) || peaks.length === 0) return false;
  const channelLength = Array.isArray(peaks[0]) ? peaks[0].length : 0;
  if (channelLength === 0) return false;
  return peaks.every((channel) => Array.isArray(channel)
    && channel.length === channelLength
    && channel.every((n) => typeof n === 'number' && Number.isFinite(n) && n >= -1 && n <= 1));
}

export type StorageObjectType = 'sequenceArray' | 'participantData' | 'config' | string;
export type StorageObject<T extends StorageObjectType> =
  T extends 'sequenceArray'
  ? Sequence[]
  : T extends 'participantData'
  ? ParticipantData
  : T extends 'config'
  ? StudyConfig
  : T extends 'transcription.txt'
  ? TranscribedAudio
  : T extends 'editedText'
  ? TaglessEditedText[]
  : T extends 'participantTags'
  ? ParticipantTags
  : T extends 'tags'
  ? Tag[]
  : T extends typeof WAVEFORM_PEAKS_TYPE
  ? WaveformPeaks
  : Blob; // Fallback for any random string

interface CloudStorageEngineError {
  title: string;
  message: string;
  details?: string;
}

// Success response always has list of notifications which are then presented to user. Notifications can contain pieces which are individual errors from upstream functions.
interface ActionResponseSuccess {
  status: 'SUCCESS';
  error?: undefined;
  notifications?: RevisitNotification[];
}

// Failed responses never take notifications, only report error. Notifications will be handled in downstream functions.
interface ActionResponseFailed {
  status: 'FAILED';
  error: CloudStorageEngineError;
  notifications?: undefined;
}

export type ActionResponse =
  | ActionResponseSuccess
  | ActionResponseFailed;

// Represents snapshot metadata keyed by the snapshot storage directory name.
export type SnapshotDocContent = Record<string, {
  name: string;
  participantCounts?: SnapshotParticipantCounts;
}>;

export const SNAPSHOT_DIRECTORY_SUFFIXES = ['/configs', '/participants', '/audio', '/screenRecording', '/webcamRecording', '/provenance', ''];

const EMPTY_SNAPSHOT_ERROR = {
  message: 'There is currently no data in your study. A snapshot could not be created.',
  title: 'Failed to Create Snapshot.',
};

export type FinalizeParticipantResult = {
  status: 'complete' | 'retry' | 'error';
  message?: string;
  retryable?: boolean;
};

function normalizeError(error: unknown) {
  return error instanceof Error ? error : new Error(String(error));
}

function cloneParticipantDataSnapshot(participantData: ParticipantData) {
  return structuredClone(participantData);
}

type GlobalStoreProgress = Pick<ParticipantData, 'globalStoreRevision' | 'globalStoreHead' | 'finalized' | 'rejected'>;

function isStaleGlobalStoreSnapshot(snapshot: GlobalStoreProgress, remote: GlobalStoreProgress) {
  const revision = snapshot.globalStoreRevision ?? 0;
  const remoteRevision = remote.globalStoreRevision ?? 0;
  return remoteRevision > revision
    || (remoteRevision === revision && remoteRevision > 0 && remote.globalStoreHead !== snapshot.globalStoreHead)
    || (!!remote.finalized && !snapshot.finalized)
    || (remote.rejected && !snapshot.rejected);
}

type AssetRetryOperation = () => Promise<unknown>;

type ProgressData = { total: number; answered: string[]; isDynamic: boolean };

type ProgressDataWrite = {
  participantId: string;
  progressData: ProgressData;
};

export type StageAllocation = { count: number; combinationCounts: Record<string, number>; rowCounts: Record<string, number> };

export type SequenceRowContext = { configHash: string; sequenceCount: number };

export class LegacyAutoTimeoutStageError extends Error {
  constructor() {
    super('This stage contains legacy assignments without saved order information. Create and activate a new stage before enabling auto-timeout.');
    this.name = 'LegacyAutoTimeoutStageError';
  }
}

export function shouldValidateAutoTimeoutStage(previous: RuntimeStudySettings, next: RuntimeStudySettings): boolean {
  return next.dataCollectionEnabled && typeof next.autoTimeoutMinutes === 'number'
    && (next.autoTimeoutMinutes !== previous.autoTimeoutMinutes || !previous.dataCollectionEnabled
      || next.stage?.currentStage.stageName !== previous.stage?.currentStage.stageName);
}

export function assertAutoTimeoutStageSupported(assignments: SequenceAssignment[], stage: string): void {
  if (assignments.some((assignment) => assignment.stage === stage && consumesCapacity(assignment)
    && !assignment.sequenceKey && assignment.sequenceIndex === undefined)) {
    throw new LegacyAutoTimeoutStageError();
  }
}

export function assertAutoTimeoutRestoreSupported(assignment: SequenceAssignment, modes: RuntimeStudySettings | undefined): void {
  if (modes?.dataCollectionEnabled && modes.autoTimeoutMinutes !== undefined) {
    assertAutoTimeoutStageSupported([{ ...assignment, rejected: false }], modes.stage?.currentStage.stageName ?? 'DEFAULT');
  }
}

export function getStageAllocationFromAssignments(all: SequenceAssignment[], stage: string, sequenceRows?: SequenceRowContext): StageAllocation {
  // Rejected and auto-timed-out assignments have released their slot.
  const assignments = all.filter((assignment) => assignment.stage === stage && consumesCapacity(assignment));
  const combinationCounts: Record<string, number> = {};
  const rowCounts: Record<string, number> = {};
  assignments.forEach((assignment) => {
    if (assignment.betweenSubjectsCombinationKey) combinationCounts[assignment.betweenSubjectsCombinationKey] = (combinationCounts[assignment.betweenSubjectsCombinationKey] || 0) + 1;
    const sequenceKey = assignment.sequenceKey || (sequenceRows && assignment.sequenceIndex !== undefined
      ? `${sequenceRows.configHash}:${assignment.sequenceIndex % sequenceRows.sequenceCount}`
      : undefined);
    if (sequenceKey) rowCounts[sequenceKey] = (rowCounts[sequenceKey] || 0) + 1;
  });
  return { count: assignments.length, combinationCounts, rowCounts };
}

export type ScreenRecordingLookup = { url: string | null; pending: boolean };

export abstract class StorageEngine {
  protected engine: 'localStorage' | 'supabase' | 'firebase';

  protected testing: boolean;

  protected cloudEngine: boolean = false;

  protected connected = false;

  protected abstract participantStore: ReturnType<typeof localforage.createInstance>;

  protected collectionPrefix = import.meta.env.DEV ? 'dev-' : 'prod-';

  protected studyId: string | undefined;

  protected currentParticipantId: string | undefined;

  protected participantData: ParticipantData | undefined;

  protected participantDataWriteDelayMs = 3000;

  private pendingParticipantDataWrite:
    | { participantId: string; snapshot: ParticipantData; cache: boolean }
    | undefined;

  private pendingParticipantDataWriteTimer: ReturnType<typeof setTimeout> | null = null;

  private provenanceWriteChains = new Map<string, Promise<unknown>>();

  private globalStorePendingTrials = new Map<string, Map<string, number>>();

  private participantDataWriteChain: Promise<void> = Promise.resolve();

  private localParticipantDataUpdateChain: Promise<void> = Promise.resolve();

  private participantDataWriteError: Error | null = null;

  private participantDataWriteErrorListeners = new Set<(error: Error) => void>();

  private participantRejectionListeners = new Set<() => void>();

  private pendingAssetUploads = new Map<string, Promise<void>>();

  private pendingAssetOperations = new Set<Promise<unknown>>();

  private audioWriteChains = new Map<string, Promise<unknown>>();

  private failedAssetUploads = new Map<string, Error>();

  private failedAssetRetryOperations = new Map<string, AssetRetryOperation>();

  private pendingProgressDataWrite: ProgressDataWrite | undefined;

  private assetUploadActivityVersion = 0;

  constructor(engine: typeof this.engine, testing: boolean) {
    this.engine = engine;
    this.testing = testing;
  }

  isConnected() {
    return this.connected;
  }

  getEngine() {
    return this.engine;
  }

  isCloudEngine() {
    return this.cloudEngine;
  }

  subscribeToParticipantDataWriteErrors(callback: (error: Error) => void) {
    this.participantDataWriteErrorListeners.add(callback);

    return () => {
      this.participantDataWriteErrorListeners.delete(callback);
    };
  }

  subscribeToCurrentParticipantRejection(callback: () => void) {
    this.participantRejectionListeners.add(callback);

    return () => {
      this.participantRejectionListeners.delete(callback);
    };
  }

  /*
  * PRIMITIVE METHODS
  * These methods are provided by the storage engine implementation and are used by the higher-level methods.
  */
  /* Storage ------------------------------------------------------------- */
  // Gets an object from the storage engine. The object is identified by its type and studyId.
  protected abstract _getFromStorage<T extends StorageObjectType>(prefix: string, type: T, studyId?: string, strict?: boolean, fresh?: boolean): Promise<StorageObject<T> | null>;

  // Pushes an object to the storage engine. The object is identified by its type and studyId,
  // which defaults to the engine's current study.
  protected abstract _pushToStorage<T extends StorageObjectType>(prefix: string, type: T, objectToUpload: StorageObject<T>, studyId?: string): Promise<void>;

  // Deletes an object from the storage engine. The object is identified by its type and studyId.
  protected abstract _deleteFromStorage<T extends StorageObjectType>(prefix: string, type: T): Promise<void>;

  // Caches an object in the storage engine (using cache headers) to avoid fetching it from the server every time.
  protected abstract _cacheStorageObject<T extends StorageObjectType>(prefix: string, type: T): Promise<void>;

  // Whether a non-empty object is stored. Engines that can check metadata
  // override this so the check does not download the object.
  protected async _storageObjectExists<T extends StorageObjectType>(prefix: string, type: T, studyId?: string): Promise<boolean> {
    const stored = await this._getFromStorage(prefix, type, studyId);
    return !!stored && Object.keys(stored).length > 0;
  }

  /* Realtime database --------------------------------------------------- */
  // Verifies that the realtime study database and storage is set up correctly.
  protected abstract _verifyStudyDatabase(): Promise<void>;

  // Gets the current config hash from the storage engine using the engine's realtime database.
  protected abstract _getCurrentConfigHash(): Promise<string | null>;

  // Sets the current config hash in the storage engine using the engine's realtime database.
  protected abstract _setCurrentConfigHash(configHash: string): Promise<void>;

  /* General/Realtime ---------------------------------------------------- */
  // Gets all sequence assignments for the given studyId. The sequence assignments are sorted ascending by timestamp.
  public abstract getAllSequenceAssignments(studyId: string): Promise<SequenceAssignment[]>;

  // Reads one participant's assignment without loading every participant in the study.
  public abstract getSequenceAssignment(studyId: string, participantId: string): Promise<SequenceAssignment | null>;

  // Reads at least every unfinished, unrejected assignment in the stage, so the
  // timeout sweep that runs on each admission does not load the full history.
  // Engines may return extra rows when their backend cannot filter them out.
  protected abstract _getTimeoutCandidates(stage: string): Promise<SequenceAssignment[]>;

  // Creates a sequence assignment for the given participantId and sequenceAssignment. Cloud storage engines should use the realtime database to create the sequence assignment and should use the server to prevent race conditions (i.e. using server timestamps).
  protected abstract _createSequenceAssignment(participantId: string, sequenceAssignment: SequenceAssignment, withServerTimestamp: boolean): Promise<void>;

  // Updates specific top-level fields in an existing sequence assignment without modifying timestamp fields.
  // This operation is a shallow patch (no deep merge for nested objects).
  protected abstract _updateSequenceAssignmentFields(
    participantId: string,
    updatedFields: Partial<SequenceAssignment>,
  ): Promise<void>;

  // Gets a single sequence assignment for the given participantId.
  protected abstract _getSequenceAssignment(participantId: string): Promise<SequenceAssignment | null>;

  // Sets the participant to completed in the sequence assignments in the realtime database.
  protected abstract _completeCurrentParticipantRealtime(): Promise<void>;

  // Rejects the participant in the realtime database sequence assignments. This must also reverse any claimed sequence assignments.
  protected abstract _rejectParticipantRealtime(participantId: string, onlyIncomplete?: boolean): Promise<void | boolean>;

  // Unrejects the participant in the realtime database sequence assignments. This must also reverse any claimed sequence assignments.
  protected abstract _undoRejectParticipantRealtime(participantId: string): Promise<void>;

  // Helper function to claim a sequence assignment of the given participant in the realtime database.
  protected abstract _claimSequenceAssignment(participantId: string): Promise<void>;

  /**
   * Atomically marks an eligible assignment as timed out. Returns false when a
   * concurrent completion, rejection, or timeout made the assignment ineligible.
   * Sweeps supply their deadline so a fresh reservation at the same ID survives.
   */
  protected abstract _markSequenceAssignmentTimedOut(participantId: string, timedOutAt: number, deadline?: number): Promise<boolean>;

  /**
   * The backend's current time in milliseconds. Timeout eligibility must never
   * be decided from a participant's browser clock: this code runs when a new
   * participant opens the study, so a clock that runs fast would time out
   * active participants and a clock that runs slow would leave stale
   * assignments consuming capacity.
   */
  protected abstract _getServerTimeMs(): Promise<number>;

  // Runs an operation while holding a lock for the given study or the active study. This is used for
  // operations whose correctness depends on multiple reads and writes, such as assigning
  // the final available participant slot or rejecting a participant with a pending save.
  protected abstract _runWithLock<T>(lockKey: string, operation: () => Promise<T>, studyId?: string): Promise<T>;

  /** Waits for lock releases still committing in the background, if the engine has any. */
  async settleLockReleases(): Promise<void> {
    // Engines that release locks before returning have nothing to wait for.
  }

  // Sets up the study database (firestore, indexedDB, etc.) for the given studyId. Also sets the studyId in the storage engine.
  abstract initializeStudyDb(studyId: string): Promise<void>;

  // Connects to the storage engine. This method might not need to do anything for some storage engines, but it is required for consistency.
  // It should set the `connected` property to true if the connection is successful.
  abstract connect(): Promise<void>;

  // Gets the modes for the given studyId. The modes are stored as a record with the mode name as the key and a boolean value indicating whether the mode is enabled or not.
  abstract getModes(studyId: string): Promise<RuntimeStudySettings>;

  // Read modes for an access decision without creating a missing Supabase record.
  async getAccessModes(studyId: string): Promise<(Record<REVISIT_MODE, boolean> & { stage?: StageData }) | null> {
    return this.getModes(studyId);
  }

  // Sets the mode for the given studyId. The mode is stored as a record with the mode name as the key and a boolean value indicating whether the mode is enabled or not.
  // Modes share one document with the stage data, and stage edits rewrite that whole
  // document, so mode changes hold the same lock to keep either write from replacing
  // the other with a stale value.
  async setMode(studyId: string, mode: REVISIT_MODE, value: boolean): Promise<void> {
    await this._runWithLock(ADMISSION_POLICY_LOCK_KEY, async () => {
      await this._setMode(studyId, mode, value);
    });
  }

  // Engine primitive for setMode. Callers must hold the admission policy lock.
  protected abstract _setMode(studyId: string, mode: REVISIT_MODE, value: boolean): Promise<void>;

  async setAutoTimeoutMinutes(studyId: string, minutes: number | undefined): Promise<void> {
    if (minutes !== undefined && (!Number.isInteger(minutes) || minutes < 1)) {
      throw new Error('Auto-timeout must be a whole number of minutes greater than zero');
    }
    // Write only this field. Rewriting the whole settings document from a copy
    // read earlier would drop a stage or mode update that landed in between.
    // Coordinate enabling with rejection restoration and its rollback, so a
    // legacy assignment cannot become active after the compatibility check.
    await this._runWithLock(ADMISSION_POLICY_LOCK_KEY, () => this._updateModesFields(studyId, { autoTimeoutMinutes: minutes }));
  }

  // Gets the landing-page visibility for the given studyId. This method is used to check whether the study is hidden from the landing page or not.
  abstract getStudyHiddenFromLandingPage(studyId: string): Promise<boolean>;

  // Sets the landing-page visibility for the given studyId. This method is used to control whether the study is hidden from the landing page or not.
  abstract setStudyHiddenFromLandingPage(studyId: string, hidden: boolean): Promise<void>;

  // Protected helper: Sets the full modes document (including stage data and mode flags)
  protected abstract _setModesDocument(studyId: string, modesDocument: RuntimeStudySettings): Promise<void>;

  /**
   * Protected helper: merges the given settings fields into the stored document
   * without touching the fields it was not given. A field set to `undefined` is
   * removed from the stored document.
   *
   * Backends that store the settings as one opaque value cannot merge, so this
   * default serializes the read-modify-write behind the settings lock. A backend
   * that can merge field by field should override it and skip the lock.
   */
  protected async _updateModesFields(studyId: string, fields: Partial<RuntimeStudySettings>): Promise<void> {
    await this.updateModes(studyId, (modes) => {
      const updatedModes: Record<string, unknown> = { ...modes };
      Object.entries(fields).forEach(([field, value]) => {
        if (value === undefined) {
          delete updatedModes[field];
        } else {
          updatedModes[field] = value;
        }
      });
      return updatedModes as RuntimeStudySettings;
    });
  }

  // Returns the settings with either the existing stage or the newly stored default.
  protected async _initializeDefaultStage(studyId: string, defaultStage: StageData): Promise<RuntimeStudySettings> {
    return this.updateModes(studyId, (modes) => (modes.stage ? modes : { ...modes, stage: defaultStage }));
  }

  protected async updateModes(
    studyId: string,
    update: (modes: RuntimeStudySettings) => RuntimeStudySettings | Promise<RuntimeStudySettings>,
  ): Promise<RuntimeStudySettings> {
    return this._runWithLock('study-settings', async () => {
      const modes = await this._readModesForUpdate(studyId);
      const settings = await update(modes);
      if (settings === modes) return modes;
      if (shouldValidateAutoTimeoutStage(modes, settings)) {
        assertAutoTimeoutStageSupported(await this.getAllSequenceAssignments(studyId), settings.stage?.currentStage.stageName ?? 'DEFAULT');
      }
      await this._setModesDocument(studyId, settings);
      return settings;
    }, studyId);
  }

  // An engine whose `getModes` acquires the settings lock must override this
  // to read settings while already holding that lock.
  protected async _readModesForUpdate(studyId: string): Promise<RuntimeStudySettings> {
    return await this.getModes(studyId);
  }

  // Gets the audio URL for the given task and participantId. This method is used to fetch the audio file from the storage engine.
  protected abstract _getAudioUrl(task: string, participantId?: string): Promise<string | null>;

  // Gets the screen recording URL for the given task and participantId. This method is used to fetch the screen recording video file from the storage engine.
  protected abstract _getScreenRecordingUrl(task: string, participantId?: string): Promise<string | null>;

  // Gets the webcam recording URL for the given task and participantId.
  protected abstract _getWebcamRecordingUrl(task: string, participantId?: string): Promise<string | null>;

  // Gets the transcript URL for the given task and participantId. (Optional - not all storage engines need to implement this, only if they generate transcripts).
  protected _getTranscriptUrl?(task: string, participantId?: string): Promise<string | null>;

  // Resets the entire study database for testing purposes. This is used to reset the study database to a clean state for testing.
  protected abstract _testingReset(studyId: string): Promise<void>;

  /* Snapshots ----------------------------------------------------------- */
  // Gets the snapshot doc for the given studyId.
  abstract getSnapshots(studyId: string, strict?: boolean): Promise<SnapshotDocContent>;

  // Checks if the storage directory to see if the given path exists.
  protected abstract _directoryExists(path: string): Promise<boolean>;

  protected async _snapshotTargetExists(path: string): Promise<boolean> {
    return this._directoryExists(path);
  }

  // Cloud engines report the source paths they copied for backup-based cleanup.
  protected abstract _copyDirectory(source: string, target: string, recursive?: boolean): Promise<string[] | void>;

  // Deletes a storage directory. Firebase only traverses subdirectories when requested.
  protected abstract _deleteDirectory(path: string, recursive?: boolean): Promise<void>;

  // Copies the realtime data from the source to the target. This is used by createSnapshot to copy the realtime data associated with a snapshot.
  protected abstract _copyRealtimeData(source: string, target: string): Promise<void>;

  // Deletes the realtime data for the given target. This is used by removeSnapshotOrLive to delete the realtime data associated with a snapshot or live data.
  protected abstract _deleteRealtimeData(path: string): Promise<void>;

  // Adds a directory name to the metadata. This is used by createSnapshot
  protected abstract _addDirectoryNameToSnapshots(
    directoryName: string,
    studyId: string,
    participantCounts?: SnapshotParticipantCounts,
  ): Promise<void>;

  // Removes a snapshot from the metadata. This is used by removeSnapshotOrLive
  protected abstract _removeDirectoryNameFromSnapshots(directoryName: string, studyId: string): Promise<void>;

  // Updates a snapshot in the metadata. This is used by renameSnapshot
  protected abstract _changeDirectoryNameInSnapshots(oldName: string, newName: string, studyId: string): Promise<void>;

  // Updates participant status count metadata for an existing snapshot.
  protected abstract _updateSnapshotParticipantCounts(
    snapshotName: string,
    studyId: string,
    participantCounts: SnapshotParticipantCounts,
  ): Promise<void>;

  /*
  * THROTTLED METHODS
  * These methods are used to throttle the calls to the storage engine's methods that can be called frequently.
  */
  private __throttleVerifyStudyDatabase = throttle(
    () => new Promise<void>((resolve, reject) => {
      this._verifyStudyDatabase()
        .then(() => {
          resolve();
        })
        .catch((e) => {
          this.connected = false;
          console.error('Error verifying study database:', e);
          reject(e);
        });
    }),
    10000,
  );

  /*
  * HIGHER-LEVEL METHODS
  * These methods are used by the application to interact with the storage engine and provide consistent behavior across different storage engines.
  * They are built on top of the primitive methods and provide a more user-friendly interface.
  */
  // Verify study database using provided primitive from storage engine with a throttle of 10 seconds.
  protected async verifyStudyDatabase() {
    return await this.__throttleVerifyStudyDatabase();
  }

  private getParticipantDataSnapshotStorageKey(participantId: string) {
    if (!this.studyId) {
      throw new Error('Study ID is not set');
    }

    return `${this.collectionPrefix}${this.studyId}/participants/${participantId}/localParticipantData`;
  }

  private async cacheParticipantDataSnapshot(snapshot: ParticipantData, participantId?: string, required = false) {
    const targetParticipantId = participantId || this.currentParticipantId;
    if (!this.studyId || !targetParticipantId) {
      return;
    }

    try {
      await this.participantStore.setItem(
        this.getParticipantDataSnapshotStorageKey(targetParticipantId),
        cloneParticipantDataSnapshot(snapshot),
      );
    } catch (error) {
      if (required) throw error;
      console.warn('Failed to cache participant data locally:', error);
    }
  }

  /** Serialize local acceptance and background updates without waiting for cloud writes. */
  private async updateParticipantDataLocally<T>(
    studyId: string | undefined,
    participantId: string | undefined,
    update: (assertCurrentSession: () => void) => Promise<T>,
  ) {
    const assertCurrentSession = () => {
      if (this.studyId !== studyId || this.currentParticipantId !== participantId) throw new Error('The participant session changed before its data could be saved.');
    };
    const pending = this.localParticipantDataUpdateChain.then(() => {
      assertCurrentSession();
      return update(assertCurrentSession);
    });
    this.localParticipantDataUpdateChain = pending.then(() => undefined, () => undefined);
    return pending;
  }

  private async getCachedParticipantDataSnapshot(participantId?: string) {
    const targetParticipantId = participantId || this.currentParticipantId;
    if (!this.studyId || !targetParticipantId) {
      return null;
    }

    try {
      const cachedParticipantData = await this.participantStore.getItem<ParticipantData>(
        this.getParticipantDataSnapshotStorageKey(targetParticipantId),
      );

      return isParticipantData(cachedParticipantData) ? cachedParticipantData : null;
    } catch (error) {
      console.warn('Failed to read cached participant data:', error);
      return null;
    }
  }

  private async removeCachedParticipantDataSnapshot(participantId?: string) {
    const targetParticipantId = participantId || this.currentParticipantId;
    if (!this.studyId || !targetParticipantId) {
      return;
    }

    try {
      await this.participantStore.removeItem(
        this.getParticipantDataSnapshotStorageKey(targetParticipantId),
      );
    } catch (error) {
      console.warn('Failed to remove cached participant data:', error);
    }
  }

  protected async getModesAndStageData(
    studyId: string,
    existingModesDocument?: RuntimeStudySettings,
  ): Promise<ModesAndStageData> {
    const { stage, ...modes } = existingModesDocument ?? await this.getModes(studyId);
    if (stage) {
      return { modes, stageData: stage };
    }

    const defaultStageData: StageData = {
      currentStage: { stageName: 'DEFAULT', color: defaultStageColor },
      allStages: [{ stageName: 'DEFAULT', color: defaultStageColor }],
    };

    const { stage: storedStage, ...storedModes } = await this._initializeDefaultStage(studyId, defaultStageData);
    return { modes: storedModes, stageData: storedStage! };
  }

  private clearPendingParticipantDataWriteTimer() {
    if (this.pendingParticipantDataWriteTimer) {
      clearTimeout(this.pendingParticipantDataWriteTimer);
      this.pendingParticipantDataWriteTimer = null;
    }
  }

  private recordParticipantDataWriteError(error: unknown) {
    const normalizedError = normalizeError(error);
    this.participantDataWriteError = normalizedError;

    this.participantDataWriteErrorListeners.forEach((listener) => {
      listener(normalizedError);
    });
  }

  private consumeParticipantDataWriteError() {
    const error = this.participantDataWriteError;
    this.participantDataWriteError = null;
    return error;
  }

  private async assertGlobalStoreUploadCurrent(
    participantId: string,
    snapshot: GlobalStoreProgress,
    remoteParticipant?: ParticipantData | null,
    incomingHistory?: GlobalStoreGraph,
  ) {
    const remote = remoteParticipant === undefined
      ? await this._getFromStorage(`participants/${participantId}`, 'participantData', undefined, true, true)
      : remoteParticipant;
    if (snapshot.globalStoreRevision === undefined && (!isParticipantData(remote) || remote.globalStoreRevision === undefined)) return;
    // Finalization marks the assignment under this same participant lock; its
    // completion is authoritative even when another browser still has an open session.
    const assignment = await this._getSequenceAssignment(participantId);
    if (assignment && assignment.completed !== null) throw new Error('This participant has already completed the study. Reload before continuing.');
    const conflict = () => new Error('This session has newer progress in another browser. Reload before continuing.');
    if (isParticipantData(remote) && isStaleGlobalStoreSnapshot(snapshot, remote)) throw conflict();
    if (!snapshot.globalStoreRevision) return;

    // History can finish uploading before its participant snapshot. Protect that interval too.
    const uploaded = await this.parseProvenanceStorageObject(await this._getFromStorage(`provenance/${participantId}`, GLOBAL_STORE_TASK, undefined, true, true));
    if (!uploaded?.globalStore) return;
    if (!incomingHistory && uploaded.globalStore.current === snapshot.globalStoreHead) return;
    const local = incomingHistory ?? (await this.participantStore.getItem<StoredProvenance>(
      this.localProvenanceKey(`${GLOBAL_STORE_TASK}/${snapshot.globalStoreRevision}`, participantId),
    ))?.globalStore;
    if (!local?.nodes[uploaded.globalStore.current]) throw conflict();
  }

  private async enqueueParticipantDataWrite(
    participantId: string,
    snapshot: ParticipantData,
    cache: boolean,
  ) {
    const { studyId } = this;
    const publicationKey = `${studyId}/${participantId}/${GLOBAL_STORE_TASK}`;
    const write = async () => {
      this.participantDataWriteError = null;
      try {
        if (snapshot.globalStoreRevision !== undefined) await this.provenanceWriteChains.get(publicationKey);
        await this._runWithLock(getParticipantLockKey(participantId), async () => {
          // An admin can reject a participant in another browser while this
          // client still has a debounced full-record write pending. The same
          // lock is held by rejectParticipant, so the check and write cannot
          // race with a rejection.
          const latestParticipant = await this._getFromStorage(
            `participants/${participantId}`,
            'participantData',
            undefined,
            true,
            snapshot.globalStoreRevision !== undefined,
          );
          if (isParticipantData(latestParticipant) && latestParticipant.rejected) {
            if (participantId === this.currentParticipantId) {
              this.participantData = latestParticipant;
              this.clearPendingParticipantDataWriteTimer();
              this.pendingParticipantDataWrite = undefined;
              await this.cacheParticipantDataSnapshot(latestParticipant, participantId);
              this.participantRejectionListeners.forEach((listener) => listener());
            }
            return false;
          }

          const current = this.participantData;
          // A newer local acceptance includes earlier tag/metadata mutations and supersedes this projection.
          if (this.studyId === studyId && this.currentParticipantId === participantId && current?.participantId === participantId
            && (current.globalStoreRevision ?? 0) > (snapshot.globalStoreRevision ?? 0)) return false;

          await this.assertGlobalStoreUploadCurrent(participantId, snapshot, latestParticipant);

          await this._pushToStorage(
            `participants/${participantId}`,
            'participantData',
            snapshot,
          );
          if (cache && snapshot.globalStoreRevision === undefined) {
            await this._cacheStorageObject(`participants/${participantId}`, 'participantData');
          }
          return true;
        });
      } catch (error) {
        this.recordParticipantDataWriteError(error);
        throw this.participantDataWriteError;
      }
    };

    const queuedWrite = this.participantDataWriteChain
      .catch(() => undefined)
      .then(write);

    this.participantDataWriteChain = queuedWrite
      .then(() => undefined)
      .catch(() => undefined);

    return queuedWrite;
  }

  private scheduleParticipantDataWrite(snapshot: ParticipantData, cache: boolean = false) {
    if (!this.currentParticipantId) {
      throw new Error('Participant not initialized');
    }

    this.pendingParticipantDataWrite = {
      participantId: this.currentParticipantId,
      snapshot: cloneParticipantDataSnapshot(snapshot),
      cache,
    };

    this.clearPendingParticipantDataWriteTimer();
    this.pendingParticipantDataWriteTimer = setTimeout(() => {
      const pendingWrite = this.pendingParticipantDataWrite;
      this.pendingParticipantDataWrite = undefined;
      this.pendingParticipantDataWriteTimer = null;

      if (!pendingWrite) {
        return;
      }

      this.enqueueParticipantDataWrite(
        pendingWrite.participantId,
        pendingWrite.snapshot,
        pendingWrite.cache,
      ).catch(() => undefined);
    }, this.participantDataWriteDelayMs);
  }

  protected async persistCurrentParticipantData(
    options: { immediate?: boolean; cache?: boolean } = {},
    update?: (participant: ParticipantData) => void,
  ) {
    if (!this.currentParticipantId || this.participantData === undefined) {
      throw new Error('Participant not initialized');
    }
    if (this.participantData.finalized) return;

    const { studyId, currentParticipantId } = this;
    const { immediate = false, cache = false } = options;
    await this.verifyStudyDatabase();
    let cloudWrite: Promise<void> | undefined;
    await this.updateParticipantDataLocally(studyId, currentParticipantId, async (assertCurrentSession) => {
      if (this.participantData!.finalized) return;
      update?.(this.participantData!);
      const snapshot = cloneParticipantDataSnapshot(this.participantData!);
      await this.cacheParticipantDataSnapshot(snapshot, currentParticipantId);
      assertCurrentSession();
      if (immediate) {
        this.clearPendingParticipantDataWriteTimer();
        this.pendingParticipantDataWrite = undefined;
        cloudWrite = this.enqueueParticipantDataWrite(currentParticipantId, snapshot, cache);
      } else {
        this.scheduleParticipantDataWrite(snapshot, cache);
      }
    });
    await cloudWrite;
  }

  async flushPendingParticipantData() {
    this.clearPendingParticipantDataWriteTimer();

    if (this.pendingParticipantDataWrite) {
      const pendingWrite = this.pendingParticipantDataWrite;
      this.pendingParticipantDataWrite = undefined;
      await this.enqueueParticipantDataWrite(
        pendingWrite.participantId,
        pendingWrite.snapshot,
        pendingWrite.cache,
      );
    }

    await this.participantDataWriteChain;

    const error = this.consumeParticipantDataWriteError();
    if (error) {
      throw error;
    }
  }

  async retryFailedWrites() {
    if (this.participantData?.finalized) return;
    await this.connect();
    if (!this.isConnected()) {
      throw new Error(`Failed to reconnect to ${this.getEngine()} storage engine`);
    }

    if (this.participantData?.globalStoreRevision !== undefined) {
      const queueKey = `${this.studyId}/${this.currentParticipantId}/${GLOBAL_STORE_TASK}`;
      await this.provenanceWriteChains.get(queueKey)?.catch(() => undefined);
      const assetKey = `provenance/${GLOBAL_STORE_TASK}`;
      const retry = this.failedAssetRetryOperations.get(assetKey);
      if (retry) {
        const publication = this.trackAssetOperation(assetKey, retry);
        this.provenanceWriteChains.set(queueKey, publication);
        await publication;
      }
    }
    await this.persistCurrentParticipantData({ immediate: true });

    const { pendingProgressDataWrite } = this;
    if (pendingProgressDataWrite) {
      await this.updateProgressData(
        pendingProgressDataWrite.progressData,
        pendingProgressDataWrite.participantId,
      );
    }

    const failedAssetRetryOperations = [...this.failedAssetRetryOperations.entries()];
    await Promise.all(failedAssetRetryOperations.map(
      ([assetKey, operation]) => this.trackAssetOperation(assetKey, operation),
    ));

    const assetUploadError = await this.waitForPendingAssetUploads();
    if (assetUploadError) {
      throw assetUploadError;
    }
  }

  private recordAssetUploadError(assetKey: string, error: unknown) {
    this.failedAssetUploads.set(assetKey, normalizeError(error));
  }

  private clearAssetUploadError(assetKey: string) {
    this.failedAssetUploads.delete(assetKey);
  }

  private getAssetUploadError() {
    return this.failedAssetUploads.values().next().value || null;
  }

  private noteAssetUploadActivity() {
    this.assetUploadActivityVersion += 1;
  }

  private async waitForAssetUploadIdleWindow() {
    await new Promise<void>((resolve) => {
      setTimeout(resolve, 0);
    });
  }

  private trackAssetOperation<T>(assetKey: string, operation: () => Promise<T>) {
    this.noteAssetUploadActivity();
    // Microphone recovery can save multiple takes to one audio asset. Commit them in recording order.
    const isAudio = assetKey.startsWith('audio/');
    const previousWrite = isAudio ? this.audioWriteChains.get(assetKey) : undefined;
    const start = () => {
      this.clearAssetUploadError(assetKey);
      this.failedAssetRetryOperations.delete(assetKey);
      return operation();
    };

    const operationPromise = (previousWrite ? previousWrite.then(start, start) : start())
      .catch((error) => {
        const normalizedError = normalizeError(error);
        if (!isAudio || this.audioWriteChains.get(assetKey) === operationPromise) {
          this.recordAssetUploadError(assetKey, normalizedError);
          this.failedAssetRetryOperations.set(assetKey, operation);
        }
        throw normalizedError;
      })
      .finally(() => {
        if (isAudio && this.audioWriteChains.get(assetKey) === operationPromise) {
          this.audioWriteChains.delete(assetKey);
        }
        this.pendingAssetOperations.delete(operationPromise);
        this.noteAssetUploadActivity();
      });

    if (isAudio) this.audioWriteChains.set(assetKey, operationPromise);
    this.pendingAssetOperations.add(operationPromise);

    return operationPromise;
  }

  private async waitForPendingAssetUploads(): Promise<Error | null> {
    const uploadPromises = [
      ...this.pendingAssetUploads.values(),
      ...this.pendingAssetOperations,
    ];
    if (uploadPromises.length === 0) {
      const activityVersion = this.assetUploadActivityVersion;
      await this.waitForAssetUploadIdleWindow();

      if (
        this.pendingAssetUploads.size === 0
        && this.pendingAssetOperations.size === 0
        && this.assetUploadActivityVersion === activityVersion
      ) {
        return this.getAssetUploadError();
      }

      return this.waitForPendingAssetUploads();
    }

    await Promise.allSettled(uploadPromises);

    return this.waitForPendingAssetUploads();
  }

  async getStageData(studyId: string): Promise<StageData> {
    const { stageData } = await this.getModesAndStageData(studyId);
    return stageData;
  }

  async getConditionData(studyId: string): Promise<ConditionData> {
    const sequenceAssignments = await this.getAllSequenceAssignments(studyId);
    const conditionCounts = getConditionParticipantCounts(sequenceAssignments);

    return {
      allConditions: Object.keys(conditionCounts).sort(),
      conditionCounts,
    };
  }

  // Setting current stage
  async setCurrentStage(
    studyId: string,
    stageName: string,
    color: string = defaultStageColor,
    maxParticipants?: number,
  ): Promise<void> {
    // The modes document holds every stage, so a read-modify-write of one stage
    // would otherwise drop a concurrent admin's edit to a different stage.
    await this._runWithLock(ADMISSION_POLICY_LOCK_KEY, async () => {
      await this.setCurrentStageUnlocked(studyId, stageName, color, maxParticipants);
    });
  }

  private async setCurrentStageUnlocked(
    studyId: string,
    stageName: string,
    color: string,
    maxParticipants?: number,
  ): Promise<void> {
    const modesDoc = await this.getModes(studyId);

    // Initialize if doesn't exist or invalid
    if (!modesDoc.stage) {
      modesDoc.stage = {
        currentStage: { stageName: 'DEFAULT', color: defaultStageColor },
        allStages: [{ stageName: 'DEFAULT', color: defaultStageColor }],
      };
    }

    // Check if stage already exists in allStages
    const existingStageIndex = modesDoc.stage.allStages.findIndex(
      (s) => s.stageName === stageName,
    );

    if (existingStageIndex === -1) {
      modesDoc.stage.allStages.push({
        stageName,
        color,
        ...(maxParticipants === undefined ? {} : { maxParticipants }),
      });
    }

    modesDoc.stage.currentStage = { stageName, color };

    await this._updateModesFields(studyId, { stage: modesDoc.stage });
  }

  // Updating stage color
  async updateStageColor(studyId: string, stageName: string, color: string): Promise<void> {
    await this.updateStage(studyId, stageName, { color });
  }

  protected async changeStagePolicy(studyId: string, stageName: string, update: (stage: StageInfo) => StageUpdates | Promise<StageUpdates>) {
    await this._runWithLock(ADMISSION_POLICY_LOCK_KEY, async () => {
      const stage = (await this.getModes(studyId)).stage?.allStages.find((item) => item.stageName === stageName);
      if (!stage) throw new Error(`Stage ${stageName} not found`);
      await this.updateStageUnlocked(studyId, stageName, await update(stage));
    });
  }

  async updateStage(studyId: string, stageName: string, updates: StageUpdates): Promise<void> {
    await this.changeStagePolicy(studyId, stageName, () => updates);
  }

  async setStageCombinationEnabled(studyId: string, stageName: string, combinationKey: string, enabled: boolean) {
    await this.changeStagePolicy(studyId, stageName, (stage) => {
      const disabled = stage.disabledBetweenSubjectsCombinations || [];
      const next = enabled ? disabled.filter((key) => key !== combinationKey) : [...new Set([...disabled, combinationKey])];
      return { disabledBetweenSubjectsCombinations: next.length ? next : null };
    });
  }

  async setStageParticipantAssignmentMode(studyId: string, stageName: string, mode: 'even' | 'manual', combinationKeys: string[]) {
    await this.changeStagePolicy(studyId, stageName, (stage) => {
      if (mode === 'even') return { participantAssignmentMode: mode };
      const targets = getStageCombinationTargets(
        stage.maxParticipants,
        combinationKeys,
        stage.manualDesiredParticipantsByCombination ?? stage.desiredParticipantsByCombination,
        stage.disabledBetweenSubjectsCombinations,
      );
      if (!targets) throw new Error('Set a stage maximum before assigning participants manually');
      return {
        participantAssignmentMode: mode,
        manualDesiredParticipantsByCombination: targets,
        maxParticipants: Object.values(targets).reduce((total, count) => total + count, 0),
      };
    });
  }

  async setStageDesiredParticipants(studyId: string, stageName: string, combinationKey: string, desiredParticipants: number, initialDesiredParticipants: Record<string, number>) {
    await this.changeStagePolicy(studyId, stageName, async (stage) => {
      const configHash = await this._getCurrentConfigHash();
      const config = configHash ? await this._getFromStorage(`configs/${configHash}`, 'config', studyId) : undefined;
      if (configHash && !config?.sequence) throw new Error('The active study configuration could not be loaded. Please try again.');
      const keys = config?.sequence ? getConfigConditionKeys(config) : stage.conditionKeys ?? Object.keys(initialDesiredParticipants);
      if ((configHash || stage.conditionKeys) && !keys.includes(combinationKey)) throw new Error('This condition is no longer available. Please reload the study settings.');
      const saved = stage.manualDesiredParticipantsByCombination ?? stage.desiredParticipantsByCombination;
      const effective = getStageCombinationTargets(stage.maxParticipants, keys, saved, stage.disabledBetweenSubjectsCombinations) ?? initialDesiredParticipants;
      const targets = {
        ...Object.fromEntries(keys.map((key) => [key, effective[key] ?? 0])),
        [combinationKey]: desiredParticipants,
      };
      return {
        participantAssignmentMode: 'manual',
        manualDesiredParticipantsByCombination: targets,
        maxParticipants: Object.values(targets).reduce((total, count) => total + count, 0),
        conditionKeys: keys,
      };
    });
  }

  protected async updateStageUnlocked(studyId: string, stageName: string, updates: StageUpdates): Promise<void> {
    const modes = await this.getModes(studyId);
    if (!modes.stage) throw new Error('Stage data not initialized');
    const data = applyStageUpdates(modes.stage, stageName, updates);
    const assignments = await this.getAllSequenceAssignments(studyId);
    const stage = data.allStages.find((item) => item.stageName === stageName)!;
    validateStageParticipantLimits(stage, assignments, modes.stage.allStages.find((item) => item.stageName === stageName));
    if (assignments.some((assignment) => assignment.stage === stageName)) {
      assertAppendOnlyConditions(modes.stage.allStages.find((item) => item.stageName === stageName)!.conditionKeys || [], stage.conditionKeys || []);
    }
    // Write only the stage, so a concurrently saved setting such as the
    // auto-timeout is not replaced with the copy read above.
    await this._updateModesFields(studyId, { stage: data });
  }

  protected async validateStageConditions(studyId: string, keys: string[]) {
    const { stageData } = await this.getModesAndStageData(studyId);
    const stage = stageData.allStages.find((candidate) => candidate.stageName === stageData.currentStage.stageName)!;
    const assignments = await this.getAllSequenceAssignments(studyId);
    if (assignments.some((assignment) => assignment.stage === stage.stageName)) {
      assertAppendOnlyConditions(stage.conditionKeys || [], keys);
    }
    return stage;
  }

  private async registerStageConditions(studyId: string, keys: string[]) {
    const stage = await this.validateStageConditions(studyId, keys);
    if (JSON.stringify(stage.conditionKeys) !== JSON.stringify(keys)) {
      await this.updateStageUnlocked(studyId, stage.stageName, { conditionKeys: keys });
    }
  }

  /**
   * Stores and activates the study config if it is not already the active one.
   * Resolves to true when the config was not already active when this call
   * started. This call or a concurrent one may then have changed the stage's
   * condition keys, so callers must re-read modes afterwards.
   */
  async saveConfig(config: StudyConfig): Promise<boolean> {
    const { studyId } = this;
    if (!studyId) throw new Error('Study ID is not set');
    const configHash = await hash(JSON.stringify(config));
    // Fast path, taken on every participant load after the first one per
    // deploy. The active hash is written only after its config upload succeeds
    // (see activateConfig), so a match means the config is already stored and
    // the study-wide lock, which would queue every arriving participant, is not
    // needed.
    if (await this._getCurrentConfigHash() === configHash) {
      // The engine may have switched studies while the hash was read, so the
      // repair targets the study this call started for.
      this.repairMissingConfig(config, configHash, studyId);
      return false;
    }
    return this.saveConfigLocked(config, configHash);
  }

  private async saveConfigLocked(config: StudyConfig, configHash: string) {
    return this._runWithLock(ADMISSION_POLICY_LOCK_KEY, async () => {
      if (!this.studyId) throw new Error('Study ID is not set');
      const currentConfigHash = await this._getCurrentConfigHash();
      // Another session may have activated this config while we waited for the
      // lock. Modes read before that are stale, so still report a change.
      if (currentConfigHash === configHash && await this._storageObjectExists(`configs/${configHash}`, 'config')) return true;
      const keys = getConfigConditionKeys(config);
      await this.validateStageConditions(this.studyId, keys);
      await this._pushToStorage(`configs/${configHash}`, 'config', config);
      await this._cacheStorageObject(`configs/${configHash}`, 'config');
      // Failed uploads must not advance the append-only condition definitions.
      await this.activateConfig(configHash, keys);
      return true;
    });
  }

  // Background config repair, awaited by test resets before they clear storage.
  protected configRepair: Promise<void> = Promise.resolve();

  // A config object deleted by hand from storage used to be re-uploaded by the
  // next participant. Keep that repair, off the participant's startup path. It
  // only restores the content-addressed object, for the study it was started
  // for: it never activates a config or changes stage settings, so a later
  // activation or a switch to another study cannot be undone by it.
  private repairMissingConfig(config: StudyConfig, configHash: string, studyId: string) {
    this.configRepair = this._storageObjectExists(`configs/${configHash}`, 'config', studyId)
      .then(async (stored) => {
        if (stored) return;
        await this._pushToStorage(`configs/${configHash}`, 'config', config, studyId);
      })
      .catch((error) => console.warn('Failed to verify the stored study config:', error));
  }

  protected async activateConfig(configHash: string, keys: string[]) {
    await this.registerStageConditions(this.studyId!, keys);
    if (await this._getCurrentConfigHash() !== configHash) await this._setCurrentConfigHash(configHash);
  }

  // Gets all configs from the storage engine based on the provided temporary hashes and studyId.
  async getAllConfigsFromHash(tempHashes: string[], studyId: string) {
    const allConfigs = tempHashes.map(async (singleHash) => [singleHash, await this._getFromStorage(`configs/${singleHash}`, 'config', studyId)]);
    const configs = (await Promise.all(allConfigs)) as [string, StudyConfig][];
    return Object.fromEntries(configs);
  }

  async getCurrentConfigHash(studyId: string) {
    await this.initializeStudyDb(studyId);
    return this._getCurrentConfigHash();
  }

  // Gets the current participant ID from the URL, local persistence, or generates a new one if none exists.
  // Keep `hasExistingParticipant` in step with the order used here.
  async getCurrentParticipantId(urlParticipantId?: string) {
    // Prioritize urlParticipantId and avoid persisting it across pages.
    if (urlParticipantId) {
      this.currentParticipantId = urlParticipantId;
      return urlParticipantId;
    }

    if (this.currentParticipantId) {
      return this.currentParticipantId;
    }

    if (!this.studyId) {
      throw new Error('Study ID is not set');
    }

    const storageKey = `${this.collectionPrefix}${this.studyId}/currentParticipantId`;
    const storedParticipantId = await this.participantStore.getItem<string>(storageKey);
    if (storedParticipantId) {
      this.currentParticipantId = storedParticipantId;
      return storedParticipantId;
    }

    this.currentParticipantId = uuidv4();
    this.generatedParticipantId = this.currentParticipantId;
    await this.participantStore.setItem(storageKey, this.currentParticipantId);
    return this.currentParticipantId;
  }

  // Returns the current participant ID if it already exists in memory or persistence without creating a new one.
  async peekCurrentParticipantId(studyId?: string) {
    const studyIdToUse = studyId || this.studyId;
    if (studyIdToUse) {
      const storageKey = `${this.collectionPrefix}${studyIdToUse}/currentParticipantId`;
      return await this.participantStore.getItem<string>(storageKey) || undefined;
    }

    return this.currentParticipantId;
  }

  // Whether `getCurrentParticipantId` would return an existing participant instead of creating
  // one, checking the same sources in the same order, without creating or storing anything.
  async hasExistingParticipant(studyId: string, urlParticipantId?: string) {
    if (urlParticipantId || this.currentParticipantId) return true;
    return !!await this.peekCurrentParticipantId(studyId);
  }

  // Clears the current participant ID from persistence and resets the currentParticipantId property.
  // Pass studyId to clear a study this engine has not been initialized for.
  async clearCurrentParticipantId(studyId?: string) {
    this.currentParticipantId = undefined;
    const studyIdToUse = studyId || this.studyId;
    if (!studyIdToUse) {
      throw new Error('Study ID is not set');
    }

    const storageKey = `${this.collectionPrefix}${studyIdToUse}/currentParticipantId`;
    await this.participantStore.removeItem(storageKey);
  }

  // This function is one of the most critical functions in the storage engine.
  // It uses the notion of sequence intents and assignments to determine the current sequence for the participant.
  // It handles rejected participants and allows for reusing a rejected participant's sequence.
  protected async _getSequence(
    conditions: string[] | undefined,
    bootstrapData: ModesAndStageData,
    config: StudyConfig,
    participantConfigHash: string,
    searchParams: Record<string, string> = {},
  ) {
    if (!this.currentParticipantId || !this.studyId) throw new Error('Participant not initialized');
    const { modes, stageData } = bootstrapData;
    const stage = stageData.allStages.find((item) => item.stageName === stageData.currentStage.stageName)!;
    const sequences = (await bootstrapData.sequenceArray)
      ?? await this.getSequenceArray(await this._getCurrentConfigHash() ? participantConfigHash : undefined);
    if (!sequences?.length) throw new Error('Latin square not initialized');
    const existing = modes.dataCollectionEnabled ? await this._getSequenceAssignment(this.currentParticipantId) : null;
    if (existing && !existing.rejected) {
      const allocation = await this._allocateSequenceAssignment(this.currentParticipantId, existing);
      const prefix = `${participantConfigHash}:`;
      const currentRow = existing.sequenceKey?.startsWith(prefix) ? sequences[Number(existing.sequenceKey.slice(prefix.length))]
        : existing.sequenceKey === undefined ? sequences[allocation.sequenceIndex % sequences.length] : undefined;
      if (!currentRow) throw new Error('The unfinished reservation uses a different study configuration. Please contact the study administrator.');
      return { currentRow, creationIndex: allocation.creationIndex + 1, stage: existing.stage };
    }
    const betweenSubjects = config.betweenSubjects || [];
    const keys = getConfigConditionKeys(config);
    const state = await this.getStageAllocation(stage.stageName, keys, modes.dataCollectionEnabled && betweenSubjects.length === 0
      ? { configHash: participantConfigHash, sequenceCount: sequences.length } : undefined);
    if (JSON.stringify(stage.conditionKeys) !== JSON.stringify(keys)) {
      // The designer may have switched stages since startup read the settings.
      await this.updateModes(this.studyId, async (settings) => {
        const storedStageData = settings.stage;
        const storedStage = storedStageData?.allStages.find((item) => item.stageName === stage.stageName);
        if (!storedStageData || !storedStage) throw new Error(`Stage ${stage.stageName} not found`);
        if (JSON.stringify(storedStage.conditionKeys) === JSON.stringify(keys)) return settings;
        if (storedStage.conditionKeys?.length && await this.hasStageAssignments(stage.stageName)) {
          assertAppendOnlyConditions(storedStage.conditionKeys, keys);
        }
        return { ...settings, stage: applyStageUpdates(storedStageData, stage.stageName, { conditionKeys: keys }) };
      });
    }
    const { eligible, targets } = getEligibleStageSequences(config, searchParams, sequences, stage, state, modes.dataCollectionEnabled);
    if (!modes.dataCollectionEnabled) return { currentRow: eligible[Math.floor(Math.random() * eligible.length)], creationIndex: 1 };
    const rowCounts = new Map(sequences.map((row, index) => [row, state.rowCounts[`${participantConfigHash}:${index}`] || 0]));
    const balancedRow = betweenSubjects.length ? getLeastServedSequence(eligible, state.combinationCounts, targets, betweenSubjects, state.count, rowCounts) : undefined;
    const timestamp = Date.now();
    const allocation = await this._allocateSequenceAssignment(this.currentParticipantId, {
      participantId: this.currentParticipantId,
      timestamp,
      createdTime: timestamp,
      rejected: false,
      claimed: false,
      completed: null,
      total: 0,
      answered: [],
      isDynamic: false,
      stage: stage.stageName,
      ...(conditions ? { conditions } : {}),
      ...(balancedRow ? {
        betweenSubjectsCombinationKey: getBetweenSubjectsCombinationKey(balancedRow.parameters, betweenSubjects),
        sequenceKey: `${participantConfigHash}:${sequences.indexOf(balancedRow)}`,
      } : {}),
    });
    const completeRowCounts = Object.values(state.rowCounts).reduce((total, count) => total + count, 0) === state.count;
    const currentRow = balancedRow ?? (completeRowCounts
      ? getLeastServedSequence(eligible, state.combinationCounts, targets, betweenSubjects, state.count, rowCounts)
      : eligible[allocation.sequenceIndex % eligible.length]);
    if (!balancedRow) {
      await this.patchSequenceAssignment(this.currentParticipantId, {
        sequenceKey: `${participantConfigHash}:${sequences.indexOf(currentRow)}`,
        betweenSubjectsCombinationKey: getBetweenSubjectsCombinationKey(currentRow.parameters, betweenSubjects),
      });
    }
    return { currentRow, creationIndex: allocation.creationIndex + 1 };
  }

  private timeoutSweeps: Promise<void> = Promise.resolve();

  /**
   * Times out expired assignments in the current study's current stage. This is
   * safe outside the admission lock: each engine rechecks eligibility and moves
   * the stage counts with the write, and a timeout only ever frees capacity.
   * Sweeps in this session run one at a time, so a call made during a sweep
   * gets its own pass, with current settings, once that sweep finishes.
   * Resolves to the number of participants released, at most `limit`.
   */
  async releaseExpiredAssignments(limit = Infinity, scope?: CombinationTimeoutScope): Promise<number> {
    const studyId = this.studyId!;
    const sweep = this.timeoutSweeps.then(() => this.timeoutExpiredAssignments(studyId, limit, scope));
    this.timeoutSweeps = sweep.then(() => undefined, () => undefined);
    return sweep;
  }

  // The engine is shared across studies and engines read `this.studyId` while a
  // timeout writes, so switching to another study waits for this session's sweeps.
  protected async finishTimeoutSweepsBeforeSwitching(studyId: string) {
    while (this.studyId !== undefined && studyId !== this.studyId) {
      const pending = this.timeoutSweeps;
      // eslint-disable-next-line no-await-in-loop
      await pending;
      if (pending === this.timeoutSweeps) return;
    }
  }

  // A timeout sweep only needs to read the settings, even before a stage exists.
  private async readTimeoutSettings(studyId: string) {
    const modes = await this.getModes(studyId);
    return {
      timeoutMinutes: modes.dataCollectionEnabled ? modes.autoTimeoutMinutes : undefined,
      stage: modes.stage?.currentStage.stageName ?? 'DEFAULT',
    };
  }

  private async timeoutExpiredAssignments(studyId: string, limit: number, scope?: CombinationTimeoutScope): Promise<number> {
    const { timeoutMinutes, stage } = await this.readTimeoutSettings(studyId);
    if (timeoutMinutes === undefined || (scope && scope.stageName !== stage)) {
      return 0;
    }

    const assignments = await this._getTimeoutCandidates(stage);
    assertAutoTimeoutStageSupported(assignments, stage);

    // `createdTime` is written by the backend in the cloud engines, so the
    // deadline it is compared against has to come from the backend too.
    const serverNow = await this._getServerTimeMs();
    const deadline = serverNow - timeoutMinutes * 60_000;
    const matchesScope = (assignment: SequenceAssignment) => !scope || scope.combinationKeys.has(assignment.betweenSubjectsCombinationKey ?? '');
    const expiredAssignments = assignments.filter((assignment) => (
      assignment.stage === stage
      && matchesScope(assignment)
      && consumesCapacity(assignment)
      && assignment.completed === null
      && Number.isFinite(assignment.createdTime)
      && assignment.createdTime <= deadline
    ));

    // Each engine rechecks eligibility in the same operation that writes, so a
    // participant who finished or was rejected in the meantime keeps their slot.
    // Stop at the first failed mutation; a later sweep retries the rest.
    let released = 0;
    for (const assignment of expiredAssignments) {
      if (released >= limit) break;
      // Concurrent sweeps share a backlog, so skip rows already settled before
      // paying for the timeout write's locks.
      // eslint-disable-next-line no-await-in-loop
      const latest = await this._getSequenceAssignment(assignment.participantId);
      if (latest && matchesScope(latest) && consumesCapacity(latest) && latest.completed === null && latest.stage === stage) {
        // eslint-disable-next-line no-await-in-loop
        const result = await this.releaseExpiredAssignment(studyId, assignment.participantId, serverNow, deadline, { timeoutMinutes, stage });
        if (result === 'stopped') break;
        if (result === 'released') released += 1;
      }
    }
    return released;
  }

  // Times out one expired assignment. Settings changes hold the admission-policy
  // lock, so recheck them under it: a timeout cannot land after a designer
  // disables, changes, or moves it. Engines whose timeout write rechecks the
  // settings itself override this.
  protected async releaseExpiredAssignment(
    studyId: string,
    participantId: string,
    serverNow: number,
    deadline: number,
    settings: { timeoutMinutes: number; stage: string },
  ): Promise<'released' | 'skipped' | 'stopped'> {
    return this._runWithLock(ADMISSION_POLICY_LOCK_KEY, async () => {
      const current = await this.readTimeoutSettings(studyId);
      if (this.studyId !== studyId || current.timeoutMinutes !== settings.timeoutMinutes || current.stage !== settings.stage) return 'stopped';
      return await this._markSequenceAssignmentTimedOut(participantId, serverNow, deadline) ? 'released' : 'skipped';
    });
  }

  // Patches an assignment without erasing a completion, rejection, or timeout
  // written concurrently. Some engines rewrite the whole record, so by default
  // the patch holds the participant lock; engines whose field updates are
  // atomic override this. Callers that already hold the participant lock call
  // `_updateSequenceAssignmentFields` directly.
  protected async patchSequenceAssignment(
    participantId: string,
    updatedFields: Partial<SequenceAssignment>,
  ) {
    await this._runWithLock(getParticipantLockKey(participantId), async () => {
      await this._updateSequenceAssignmentFields(participantId, updatedFields);
    });
  }

  // Releases a sequence assignment created for the current participant during a
  // failed initialization. Rejecting the assignment frees the stage slot and
  // lets the next participant claim it, and reverses any slot this assignment
  // claimed from an earlier rejection. Failures here are swallowed: the caller
  // is already reporting the initialization error it is rolling back.
  protected async releaseInitialSequenceAssignment(_reservation?: { creationIndex: number; reservationToken?: string }) {
    if (!this.currentParticipantId) {
      return;
    }

    try {
      const assignment = await this._getSequenceAssignment(this.currentParticipantId);
      if (!assignment || assignment.rejected) {
        return;
      }
      await this._rejectParticipantRealtime(this.currentParticipantId);
    } catch (error) {
      console.warn('Error releasing the sequence assignment of a failed participant initialization:', error);
    }
  }

  // Rejects a sequence assignment that is still active although its participant
  // record was never written. Callers must hold the admission policy lock and have
  // checked that the participant record is missing, so the assignment cannot
  // belong to an initialization that is still in progress.
  protected async releaseOrphanedSequenceAssignment(participantId: string) {
    const assignment = await this._getSequenceAssignment(participantId);
    if (assignment && consumesCapacity(assignment)) {
      await this._rejectParticipantRealtime(participantId);
    }
  }

  protected hasAtomicSequenceReservation = false;

  // Set when the last initializeParticipantSession stored a new participant
  // record. Only used to label load timings: completion is still checked.
  private newlyCreatedParticipant: { studyId: string; participantId: string } | undefined;

  // The modes under which the last initializeParticipantSession admitted a
  // participant, so the participant store saves answers exactly when admission
  // reserved a place for them.
  private admissionModes: { studyId: string; participantId: string; modes: StudyModes } | undefined;

  // A participant ID generated by this engine, which therefore has no stored record yet.
  private generatedParticipantId?: string;

  protected async prepareParticipantReservation(participantId: string) {
    return this._getSequenceAssignment(participantId);
  }

  // Cloud backends can confirm the reservation before exposing a persisted session.
  protected async confirmParticipantReservation(_participant: ParticipantData, _reservationToken?: string, _fromCache = false): Promise<boolean> {
    return true;
  }

  private async getParticipantSessionSnapshot(participantId: string) {
    return this._runWithLock(getParticipantLockKey(participantId), async () => {
      const assignment = await this._getSequenceAssignment(participantId);
      const latest = await this._getFromStorage(`participants/${participantId}`, 'participantData', undefined, true, true);
      return isParticipantData(latest) && assignment && assignment.completed !== null
        ? { ...latest, finalized: true } : latest;
    });
  }

  // Initializes or resumes a participant session for the given studyId. This will create a new participant data object if it does not exist, or update the existing one.
  async initializeParticipantSession(
    searchParams: Record<string, string>,
    config: StudyConfig,
    metadata: ParticipantMetadata,
    urlParticipantId?: string,
    bootstrapData?: ParticipantSessionBootstrapData,
  ) {
    this.newlyCreatedParticipant = undefined;
    this.admissionModes = undefined;
    await this.verifyStudyDatabase();

    // Ensure that we have a participantId
    await this.getCurrentParticipantId(urlParticipantId);
    if (!this.currentParticipantId) {
      throw new Error('Participant not initialized');
    }

    let cachedParticipant = await this.getCachedParticipantDataSnapshot(this.currentParticipantId);
    if (cachedParticipant?.rejected) {
      // An admin may have restored the participant since this browser learned
      // about the rejection. A rejected cache must not permanently block saves.
      const current = await this._getFromStorage(`participants/${this.currentParticipantId}`, 'participantData');
      if (isParticipantData(current)) {
        cachedParticipant = current;
        await this.cacheParticipantDataSnapshot(current, this.currentParticipantId);
      }
    }
    if (cachedParticipant && (cachedParticipant.globalStoreRevision !== undefined || config.globalVariables !== undefined)
      // A startup snapshot that says collection is off may predate a Study
      // Designer enabling it, so only an enabled snapshot skips the fresh read.
      && (bootstrapData?.modesDocument?.dataCollectionEnabled || (await this.getModes(this.studyId!)).dataCollectionEnabled)) {
      const remote = await this.getParticipantSessionSnapshot(this.currentParticipantId);
      if (isParticipantData(remote) && (remote.finalized || isStaleGlobalStoreSnapshot(cachedParticipant, remote))) {
        // Trial assets have logical keys, so an older local copy must not shadow the new history.
        const prefix = this.localProvenanceKey('', this.currentParticipantId);
        const keys = await this.participantStore.keys();
        await Promise.all(keys.filter((key) => key.startsWith(prefix)).map((key) => this.participantStore.removeItem(key)));
        cachedParticipant = remote;
        await this.cacheParticipantDataSnapshot(remote, this.currentParticipantId, true);
      }
    }
    if (cachedParticipant && await this.confirmParticipantReservation(cachedParticipant, undefined, true)) {
      this.participantData = cachedParticipant;
      await this.restoreGlobalStoreUploads(cachedParticipant);
      return cachedParticipant;
    }

    // Check if the participant has already been initialized. An ID this browser
    // just generated cannot have a stored record yet; the read inside the lock
    // below still covers another tab that picked up the same new ID.
    let participant = this.generatedParticipantId === this.currentParticipantId ? null : await this._getFromStorage(
      `participants/${this.currentParticipantId}`,
      'participantData',
    );
    if (isParticipantData(participant) && (participant.globalStoreRevision !== undefined || config.globalVariables !== undefined)) {
      participant = await this.getParticipantSessionSnapshot(this.currentParticipantId);
    }

    if (this.studyId === undefined) {
      throw new Error('Study ID is not set');
    }

    if (isParticipantData(participant) && await this.confirmParticipantReservation(participant)) {
      // Participant already initialized
      this.participantData = participant;
      await this.cacheParticipantDataSnapshot(participant, this.currentParticipantId);
      return participant;
    }

    let autoTimeoutEnabled = false;
    let participantCreated = false;
    let participantModes: StudyModes | undefined;
    let sequenceArray = bootstrapData?.sequenceArray;
    const initializeParticipant = async (): Promise<ParticipantData> => {
      // The reservation starts from the participant's current assignment. Read
      // it alongside the participant record, which it does not depend on, so
      // both cost one round trip. Both reads happen under this lock, and atomic
      // engines reread the assignment in their reservation transaction before
      // writing. A found record makes this read unnecessary, so its failure
      // only matters if the reservation uses it.
      const assignmentRead = this.prepareParticipantReservation(this.currentParticipantId!).then(
        (assignment) => ({ assignment }),
        (error: unknown) => ({ error }),
      );
      // Another session may have completed initialization while this session waited
      // for the lock, so always read the participant record again inside it.
      let existingParticipant = await this._getFromStorage(
        `participants/${this.currentParticipantId}`,
        'participantData',
      );
      if (isParticipantData(existingParticipant) && (existingParticipant.globalStoreRevision !== undefined || config.globalVariables !== undefined)) {
        existingParticipant = await this.getParticipantSessionSnapshot(this.currentParticipantId!);
      }
      if (isParticipantData(existingParticipant) && await this.confirmParticipantReservation(existingParticipant)) {
        await this.cacheParticipantDataSnapshot(existingParticipant, this.currentParticipantId);
        return existingParticipant;
      }

      // Engines without atomic reservation must recheck policy under their
      // admission lock. Atomic engines re-read modes inside the reservation
      // transaction, so the startup snapshot can prepare it, but only when it
      // leads into that transaction: a snapshot showing data collection off
      // would skip it. Read settings afresh when there's no stage in the snapshot.
      const startupModes = bootstrapData?.modesDocument;
      const reuseStartupModes = !this.cloudEngine
        || (this.hasAtomicSequenceReservation && !!startupModes?.dataCollectionEnabled && !!startupModes.stage);
      const { modes, stageData } = await this.getModesAndStageData(
        this.studyId!,
        reuseStartupModes ? startupModes : undefined,
      );
      // A previous attempt can leave an active assignment with no participant
      // record when both its participant write and its own cleanup failed. Release
      // it before counting, so the participant's abandoned slot cannot keep them
      // out of the stage, and the retry below assigns them afresh.
      const assignmentResult = await assignmentRead;
      // The assignment only matters while data is collected. Otherwise nothing
      // is written, so a failed read must not stop the participant.
      if ('error' in assignmentResult && modes.dataCollectionEnabled) throw assignmentResult.error;
      const existingReservation = 'error' in assignmentResult ? undefined : assignmentResult.assignment;
      const currentStage = stageData.currentStage.stageName;
      autoTimeoutEnabled = modes.dataCollectionEnabled && modes.autoTimeoutMinutes !== undefined;
      const currentStageInfo = stageData.allStages.find((stage) => stage.stageName === currentStage);
      if (!this.hasAtomicSequenceReservation && modes.dataCollectionEnabled && (!existingReservation || existingReservation.rejected) && currentStageInfo && isStageParticipantLimitEnabled(currentStageInfo)
        && !hasBetweenSubjectsUrlParams(config, searchParams)) {
        const stageParticipantCounts = await this.getStageAllocation(currentStage, getConfigConditionKeys(config));
        if (stageParticipantCounts.count >= currentStageInfo.maxParticipants) {
          throw new StageCapacityExceededError(currentStage);
        }
      }

      const participantConfigHash = await hash(JSON.stringify(config));
      const parsedConditions = parseConditionParam(searchParams.condition);
      const conditions = parsedConditions.length > 0 ? parsedConditions : undefined;
      let sequence: { currentRow: Sequence; creationIndex: number; stage?: string; reservationToken?: string };
      try {
        sequence = await this._getSequence(conditions, {
          modes, stageData, sequenceArray, existingAssignment: existingReservation,
        }, config, participantConfigHash, searchParams);
      } catch (error) {
        // _getSequence writes the sequence assignment before it picks a row, so a
        // later failure leaves an assignment that occupies a stage slot with no
        // participant record for an admin to reject. Release it here, while the
        // assignment lock is still held, so the slot stays recoverable.
        await this.releaseInitialSequenceAssignment();
        throw error;
      }
      const { currentRow, creationIndex } = sequence;
      const participantData: ParticipantData = {
        participantId: this.currentParticipantId!,
        participantConfigHash,
        sequence: currentRow,
        participantIndex: creationIndex,
        answers: {},
        searchParams,
        conditions,
        metadata,
        rejected: false,
        participantTags: [],
        stage: sequence.stage ?? currentStage,
        createdTime: Date.now(),
      };

      this.participantData = participantData;
      let participantRecordPersisted = false;
      try {
        if (modes.dataCollectionEnabled) {
          // Do not expose a session until its participant record and assignment
          // both exist. Otherwise a failed first write can strand a capacity slot
          // and leave only a browser-local participant snapshot.
          await this.persistCurrentParticipantData({ immediate: true });
          participantRecordPersisted = true;
          if (!await this.confirmParticipantReservation(participantData, sequence.reservationToken)) {
            throw new Error('The participant reservation changed while joining. Please reload.');
          }
          // A completed assignment can be reused when its participant record is
          // missing. That participant was not created by this load.
          participantCreated = !existingReservation || existingReservation.completed === null;
        } else {
          await this.cacheParticipantDataSnapshot(participantData, this.currentParticipantId);
        }
      } catch (error) {
        // After an acknowledged upload, retain the place if confirmation fails.
        // A retry can confirm the stored record; releasing it would undercount.
        if (!participantRecordPersisted) await this.releaseInitialSequenceAssignment(sequence);
        await this.removeCachedParticipantDataSnapshot(this.currentParticipantId);
        this.participantData = undefined;
        throw error;
      }

      // These modes decided whether to reserve a place and store the record.
      // A new atomic reservation aborts if data collection changed since this
      // read. Reusing an existing reservation skips that check, but these modes
      // still say whether the record was stored.
      participantModes = modes;
      return participantData;
    };

    // Atomic reservation engines own admission in the database transaction.
    // Serialize starts for the same participant without blocking other participants
    // on a slow upload. Admission itself remains transactional.
    const admit = () => (this.hasAtomicSequenceReservation
      ? this._runWithLock(getInitializeParticipantLockKey(this.currentParticipantId!), initializeParticipant)
      : this._runWithLock(ADMISSION_POLICY_LOCK_KEY, initializeParticipant));
    // Engines without atomic reservation admit under the study-wide lock, so
    // wait for a sequence array still loading before taking it, rather than
    // holding up every other joining participant meanwhile.
    if (!this.hasAtomicSequenceReservation) sequenceArray = await sequenceArray;
    let initializedParticipant: ParticipantData | undefined;
    while (!initializedParticipant) {
      try {
        // eslint-disable-next-line no-await-in-loop
        initializedParticipant = await admit();
      } catch (error) {
        const timeoutScope = error instanceof RequestedFactorsUnavailableError ? error.timeoutScope : undefined;
        if (!timeoutScope && !(error instanceof StageCapacityExceededError || error instanceof StageOnlyDisabledConditionsHaveCapacityError)) throw error;
        // Expired participants are released lazily, so the stage may only be full
        // of them. Release one at a time and retry, so this participant waits only
        // as long as needed, and turn them away once nothing more can be released.
        let released = 0;
        try {
          // eslint-disable-next-line no-await-in-loop
          released = await this.releaseExpiredAssignments(1, timeoutScope);
        } catch (sweepError) {
          console.warn('Failed to release expired participant allocations:', sweepError);
        }
        if (released === 0) throw error;
      }
    }

    // Release other expired participants without delaying this one.
    if (autoTimeoutEnabled) {
      this.releaseExpiredAssignments()
        .catch((sweepError) => console.warn('Failed to release expired participant allocations:', sweepError));
    }

    this.participantData = initializedParticipant;
    if (participantCreated) this.newlyCreatedParticipant = { studyId: this.studyId!, participantId: initializedParticipant.participantId };
    if (participantModes) this.admissionModes = { studyId: this.studyId!, participantId: initializedParticipant.participantId, modes: participantModes };
    return initializedParticipant;
  }

  // Gets all participant IDs for the given studyId
  async getAllParticipantIds(studyId?: string) {
    const studyIdToUse = studyId ?? this.studyId;
    if (studyIdToUse === undefined) {
      throw new Error('Study ID is not set');
    }
    const sequenceAssignments = await this.getAllSequenceAssignments(studyIdToUse);
    return sequenceAssignments.map((assignment) => assignment.participantId);
  }

  async saveTags(tags: Tag[], tagType: string) {
    await this._pushToStorage(`audio/transcriptAndTags/${tagType}`, 'tags', tags);
  }

  async getTags(tagType: string) {
    return await this._getFromStorage(`audio/transcriptAndTags/${tagType}`, 'tags');
  }

  async getParticipantAndTaskTags(authEmail: string, participantId: string, createIfMissing = false) {
    const tags = await this._getFromStorage(`audio/transcriptAndTags/${authEmail}/${participantId}`, 'participantTags');

    if (tags?.participantTags) {
      return tags;
    }

    const emptyTags: ParticipantTags = { participantTags: [], taskTags: {} };

    if (createIfMissing) {
      await this.saveAllParticipantAndTaskTags(authEmail, participantId, emptyTags);
    }

    return emptyTags;
  }

  // Returns cached waveform peaks for a task's audio, or null when none are cached or the cache is invalid.
  async getWaveformPeaks(taskName: string, participantId: string): Promise<WaveformPeaks | null> {
    const cached = await this._getFromStorage(getWaveformPeaksPrefix(taskName, participantId), WAVEFORM_PEAKS_TYPE);
    return isValidWaveformPeaks(cached) ? cached : null;
  }

  // Caches waveform peaks for a task's audio so later replays can skip decoding it.
  async saveWaveformPeaks(waveformPeaks: WaveformPeaks, taskName: string, participantId: string) {
    await this._pushToStorage(getWaveformPeaksPrefix(taskName, participantId), WAVEFORM_PEAKS_TYPE, waveformPeaks);
  }

  async getAllParticipantAndTaskTags(authEmail: string, participantId: string) {
    return this.getParticipantAndTaskTags(authEmail, participantId, true);
  }

  async saveAllParticipantAndTaskTags(authEmail: string, participantId: string, participantTags: ParticipantTags) {
    return this._pushToStorage(`audio/transcriptAndTags/${authEmail}/${participantId}`, 'participantTags', participantTags);
  }

  // Gets the participant data for the current participant or a specific participantId.
  async getParticipantData(participantId?: string) {
    await this.verifyStudyDatabase();

    if (this.currentParticipantId === null && !participantId) {
      throw new Error('Participant not initialized');
    }

    const participantData = await this._getFromStorage(
      `participants/${participantId || this.currentParticipantId}`,
      'participantData',
    );

    if (isParticipantData(participantData)) {
      const targetParticipantId = participantId || this.currentParticipantId;
      const cachedParticipantData = targetParticipantId === this.currentParticipantId
        ? await this.getCachedParticipantDataSnapshot(targetParticipantId)
        : null;

      if (
        cachedParticipantData
        && shouldPreferCachedParticipantData(cachedParticipantData, participantData)
      ) {
        return cachedParticipantData;
      }

      if (targetParticipantId === this.currentParticipantId) {
        await this.cacheParticipantDataSnapshot(participantData, targetParticipantId);
      }
      return participantData;
    }

    if (!participantId || participantId === this.currentParticipantId) {
      return await this.getCachedParticipantDataSnapshot(participantId);
    }

    return null;
  }

  getCurrentParticipantDataSnapshot() {
    if (!this.participantData) {
      return null;
    }

    return cloneParticipantDataSnapshot(this.participantData);
  }

  // Gets the participant tags for the current participant.
  async getParticipantTags(): Promise<string[]> {
    await this.verifyStudyDatabase();

    const participantData = await this.getParticipantData();
    if (!participantData) {
      throw new Error('Participant not initialized');
    }

    return participantData.participantTags;
  }

  // Adds a participant tag to the current participant.
  async addParticipantTags(tags: string[]) {
    await this.persistCurrentParticipantData({ immediate: true }, (participant) => {
      participant.participantTags = [...new Set([...participant.participantTags, ...tags])];
    });
  }

  // Removes participant tags from the current participant.
  async removeParticipantTags(tags: string[]): Promise<void> {
    await this.persistCurrentParticipantData({ immediate: true }, (participant) => {
      participant.participantTags = participant.participantTags.filter((tag) => !tags.includes(tag));
    });
  }

  // Updates the participant's stored search params.
  async updateParticipantSearchParams(searchParams: Record<string, string>) {
    await this.persistCurrentParticipantData({ immediate: true }, (participant) => {
      participant.searchParams = searchParams;
    });
  }

  async updateParticipantMetadata(metadata: ParticipantMetadata) {
    const { studyId, currentParticipantId } = this;
    await this.verifyStudyDatabase();
    if (!studyId) {
      throw new Error('Study ID is not set');
    }
    const modes = await this.getModes(studyId);
    return this.updateParticipantDataLocally(studyId, currentParticipantId, async (assertCurrentSession) => {
      if (!this.participantData) throw new Error('Participant data not initialized');
      if (this.participantData.finalized) return;
      this.participantData.metadata = metadata;
      const snapshot = cloneParticipantDataSnapshot(this.participantData);
      await this.cacheParticipantDataSnapshot(snapshot, currentParticipantId);
      assertCurrentSession();
      if (modes.dataCollectionEnabled) this.scheduleParticipantDataWrite(snapshot);
    });
  }

  async updateStudyCondition(condition: string | string[]) {
    await this.verifyStudyDatabase();

    if (this.studyId === undefined) {
      throw new Error('Study ID is not set');
    }

    const modes = await this.getModes(this.studyId);
    if (!modes.developmentModeEnabled) {
      throw new Error('Cannot update study condition when development mode is disabled');
    }

    if (!this.participantData) {
      throw new Error('Participant data not initialized');
    }

    const parsedConditions = parseConditionParam(condition);
    this.participantData.conditions = parsedConditions.length > 0 ? parsedConditions : undefined;

    await this.persistCurrentParticipantData({ immediate: true });

    if (!this.currentParticipantId) {
      throw new Error('Participant not initialized');
    }

    await this.patchSequenceAssignment(
      this.currentParticipantId,
      { conditions: this.participantData.conditions },
    );
  }

  // Rejects a participant with the given participantId and reason.
  async timeoutParticipant(participantId: string): Promise<void> {
    await this._runWithLock(ADMISSION_POLICY_LOCK_KEY, () => this._runWithLock(getParticipantLockKey(participantId), async () => {
      const assignment = await this._getSequenceAssignment(participantId);
      // An auto-timed-out participant has already released their slot and may
      // still finish, so a manual timeout must not turn them into a rejection.
      if (!assignment || assignment.completed !== null || assignment.rejected || assignment.autoTimedOutAt !== undefined) return;
      await this.rejectParticipantUnlocked(participantId, 'Timed out by admin', true);
    }));
  }

  async rejectParticipant(participantId: string, reason: string): Promise<void> {
    const participantRecordMissing = await this._runWithLock(ADMISSION_POLICY_LOCK_KEY, () => this._runWithLock(getParticipantLockKey(participantId), () => (
      this.rejectParticipantUnlocked(participantId, reason)
    )));

    if (!participantRecordMissing) {
      return;
    }

    // Without a participant record, the only thing to reject is an assignment
    // left behind by an initialization whose writes and cleanup both failed.
    // Initialization writes the assignment and the record under the admission
    // lock, so holding it here keeps an initialization still in progress from
    // being mistaken for an abandoned one.
    const participantRecordCreated = await this._runWithLock(ADMISSION_POLICY_LOCK_KEY, async () => {
      const participant = await this._getFromStorage(
        `participants/${participantId}`,
        'participantData',
      );
      if (isParticipantData(participant)) {
        return true;
      }
      await this.releaseOrphanedSequenceAssignment(participantId);
      return false;
    });

    if (participantRecordCreated) {
      // The participant finished initializing while this call waited for the
      // lock, so reject the new record through the normal path.
      await this.rejectParticipant(participantId, reason);
    }
  }

  private async rejectParticipantUnlocked(participantId: string, reason: string, onlyIncomplete = false): Promise<boolean> {
    const participant = participantId === this.currentParticipantId && this.participantData
      ? this.participantData
      : await this._getFromStorage(
        `participants/${participantId}`,
        'participantData',
      );
    let participantRecordUpdated = false;

    try {
      if (!participant || !isParticipantData(participant)) {
        return true;
      }
      // An already rejected participant needs no further changes.
      if (participant.rejected) {
        return false;
      }

      // Create a copy with rejected flag for storage write
      // so that if the write fails, in-memory state is unchanged
      const rejectedParticipant: ParticipantData = {
        ...participant,
        rejected: {
          reason,
          timestamp: new Date().getTime(),
        },
      };
      // Push rejected copy to storage first
      await this._pushToStorage(
        `participants/${participantId}`,
        'participantData',
        rejectedParticipant,
      );
      participantRecordUpdated = true;

      const rejected = await this._rejectParticipantRealtime(participantId, onlyIncomplete);
      if (rejected === false) {
        await this._pushToStorage(`participants/${participantId}`, 'participantData', participant);
        return false;
      }

      // Update in-memory state only after the participant record and
      // sequence-assignment updates have both succeeded.
      if (participantId === this.currentParticipantId && this.participantData) {
        this.participantData = rejectedParticipant;
      }
      return false;
    } catch (error) {
      let realtimeRollbackError: unknown = null;
      try {
        if (participantRecordUpdated) {
          const originalCurrentParticipantId = this.currentParticipantId;
          if (!this.currentParticipantId) {
            this.currentParticipantId = participantId;
          }
          try {
            await this._undoRejectParticipantRealtime(participantId);
          } finally {
            this.currentParticipantId = originalCurrentParticipantId;
          }
        }
      } catch (rollbackError) {
        realtimeRollbackError = rollbackError;
        console.warn('Error rolling back rejected participant realtime state:', rollbackError);
      }

      try {
        if (participantRecordUpdated && participant && isParticipantData(participant)) {
          await this._pushToStorage(
            `participants/${participantId}`,
            'participantData',
            participant,
          );
        }
      } catch (rollbackError) {
        console.warn('Error rolling back rejected participant state:', rollbackError);
      }
      if (realtimeRollbackError) {
        console.warn('Participant rejection rollback completed with realtime inconsistencies.');
      }
      console.warn('Error rejecting participant:', error);
      throw normalizeError(error);
    }
  }

  // Rejects the current participant with the given reason.
  async rejectCurrentParticipant(reason: string) {
    if (!this.currentParticipantId) {
      throw new Error('Participant not initialized');
    }

    return await this.rejectParticipant(this.currentParticipantId, reason);
  }

  // Un-rejects a participant with the given participantId.
  async undoRejectParticipant(participantId: string) {
    // Admin restoration may exceed recruitment limits. Keep the admission lock
    // to coordinate rejected-slot ownership with new admissions.
    return await this._runWithLock(ADMISSION_POLICY_LOCK_KEY, () => this._runWithLock(getParticipantLockKey(participantId), async () => {
      const assignment = await this._getSequenceAssignment(participantId);
      // A timed-out participant holds no slot, so a replacement reusing theirs
      // does not prevent restoring them.
      if (assignment?.claimed && assignment.autoTimedOutAt === undefined) {
        throw new Error('Cannot undo rejection after the participant slot has been reassigned');
      }

      if (assignment?.rejected) {
        assertAutoTimeoutRestoreSupported(assignment, await this.getModes(this.studyId!));
      }

      const participant = participantId === this.currentParticipantId && this.participantData
        ? this.participantData
        : await this._getFromStorage(
          `participants/${participantId}`,
          'participantData',
        );
      let participantRecordUpdated = false;

      // If the user doesn't exist, return
      if (!participant || !isParticipantData(participant)) {
        return;
      }

      try {
        const restoredParticipant: ParticipantData = {
          ...participant,
          rejected: false,
        };
        await this._pushToStorage(
          `participants/${participantId}`,
          'participantData',
          restoredParticipant,
        );
        participantRecordUpdated = true;
        await this._undoRejectParticipantRealtime(participantId);

        if (participantId === this.currentParticipantId && this.participantData) {
          this.participantData = restoredParticipant;
        }
      } catch (error) {
        try {
          if (participantRecordUpdated && participant && isParticipantData(participant)) {
            await this._pushToStorage(
              `participants/${participantId}`,
              'participantData',
              participant,
            );
          }
        } catch (rollbackError) {
          console.warn('Error rolling back participant unrejection state:', rollbackError);
        }
        console.warn('Error undoing participant rejection:', error);
        throw normalizeError(error);
      }
    }));
  }

  // Un-rejects the current participant.
  async undoRejectCurrentParticipant() {
    if (!this.currentParticipantId) {
      throw new Error('Participant not initialized');
    }

    return await this.undoRejectParticipant(this.currentParticipantId);
  }

  // Gets all participant IDs for the current studyId or a provided studyId.
  async getAllParticipantsData(studyId: string): Promise<ParticipantDataWithStatus[]> {
    const sequenceAssignments = await this.getAllSequenceAssignments(studyId);
    const participantPulls = sequenceAssignments.map(async (assignment): Promise<ParticipantDataWithStatus | null> => {
      const { participantId } = assignment;
      const participantData = await this._getFromStorage(
        `participants/${participantId}`,
        'participantData',
        studyId,
      );

      if (isParticipantData(participantData)) {
        return {
          ...participantData,
          completed: assignment.completed !== null,
          timedOut: assignment.autoTimedOutAt !== undefined,
          assignmentCreatedTime: assignment.createdTime,
        } satisfies ParticipantDataWithStatus;
      }
      return null;
    });

    const participantsData = await Promise.all(participantPulls);
    return participantsData.filter((participant): participant is ParticipantDataWithStatus => participant !== null);
  }

  async getParticipantsStatusCounts(studyId: string) {
    const sequenceAssignments = await this.getAllSequenceAssignments(studyId);

    const counts = countParticipantStatuses(sequenceAssignments, getSequenceAssignmentStatus);
    const minTime = sequenceAssignments.length > 0 ? sequenceAssignments[0].timestamp : null;
    const maxTime = sequenceAssignments.length > 0 ? sequenceAssignments.at(-1)!.timestamp : null;

    return {
      ...counts,
      minTime,
      maxTime,
    };
  }

  // Save the answer into the local participant data and queue a debounced write to storage.
  private localProvenanceKey(task: string, participantId: string) {
    return `${this.collectionPrefix}${this.studyId}/participants/${participantId}/localProvenance/${task}`;
  }

  private queueGlobalStoreProvenance(participant: ParticipantData, graph: GlobalStoreGraph, tasks: string[]) {
    const queueKey = `${this.studyId}/${participant.participantId}/${GLOBAL_STORE_TASK}`;
    const pending = this.globalStorePendingTrials.get(queueKey) ?? new Map<string, number>();
    tasks.forEach((task) => pending.set(task, Math.max(pending.get(task) ?? 0, participant.globalStoreRevision!)));
    this.globalStorePendingTrials.set(queueKey, pending);
    this.saveProvenance({ ...createEmptyProvenance(), globalStore: graph }, GLOBAL_STORE_TASK).catch(() => undefined);
  }

  /** Rebuild upload work from accepted local history after a reload loses in-memory retries. */
  private async restoreGlobalStoreUploads(participant: ParticipantData) {
    if (participant.finalized || !participant.globalStoreRevision || !this.studyId) return;
    const { studyId, currentParticipantId } = this;
    const saved = await this.participantStore.getItem<StoredProvenance>(
      this.localProvenanceKey(`${GLOBAL_STORE_TASK}/${participant.globalStoreRevision}`, participant.participantId),
    );
    if (!saved?.globalStore || !(await this.getModes(studyId)).dataCollectionEnabled) return;
    const tasks = new Set(Object.values(getGlobalStoreNodeStates(saved.globalStore))
      .flatMap((state) => (state.submission ? [state.submission.answer.identifier] : [])));
    const retained = await Promise.all([...tasks].map(async (task) => ({
      task, provenance: await this.participantStore.getItem<StoredProvenance>(this.localProvenanceKey(task, participant.participantId)),
    })));
    if (this.studyId !== studyId || this.currentParticipantId !== currentParticipantId) throw new Error('The participant session changed while restoring its interaction history.');
    this.queueGlobalStoreProvenance(participant, saved.globalStore, retained.filter(({ provenance }) => normalizeStoredProvenance(provenance)).map(({ task }) => task));
    this.scheduleParticipantDataWrite(participant);
  }

  /** Accept once locally. Cloud retries upload this snapshot and never rerun store actions. */
  async saveGlobalStoreSubmission(
    answers: ParticipantData['answers'],
    graph: GlobalStoreGraph,
    revision: number,
    task: string,
    provenance: StoredProvenance,
  ) {
    if (!this.participantData || !this.currentParticipantId) throw new Error('Participant not initialized');
    if (this.participantData.rejected || this.participantData.finalized) throw new Error('This participant session is closed.');
    const participantId = this.currentParticipantId;
    const { studyId } = this;
    const modes = await this.getModes(studyId!);
    return this.updateParticipantDataLocally(studyId, participantId, async (assertCurrentSession) => {
      const participantData = this.participantData!;
      if (participantData.rejected || participantData.finalized) throw new Error('This participant session is closed.');
      const snapshot: ParticipantData = {
        ...participantData,
        answers: structuredClone(answers),
        globalVariables: structuredClone(getGlobalStoreNodeState(graph).values),
        globalStoreHead: graph.current,
        globalStoreRevision: revision,
      };
      const previousProvenance = normalizeStoredProvenance(await this.participantStore.getItem(this.localProvenanceKey(task, participantId)));
      assertCurrentSession();
      let retainedProvenance = mergeStoredProvenance(previousProvenance, provenance);
      const sources = Object.values(getGlobalStoreNodeStates(graph)).flatMap(({ submission }) => (
        submission?.answer.identifier === task ? Object.entries(submission.sourceNodes) : []
      ));
      const hasEverySource = () => sources.every(([location, source]) => (
        hasProvenanceSource(retainedProvenance[location as keyof StoredProvenance], source)
      ));
      // Local acceptance stays available offline. Only missing historical assets
      // require a download (for example a direct caller resuming on a new device).
      if (!previousProvenance && !hasEverySource()) {
        retainedProvenance = mergeStoredProvenance(await this.getProvenance(task, participantId, true), provenance);
        assertCurrentSession();
      }
      if (!hasEverySource()) throw new Error('The accepted interaction state is missing.');
      // Assets may be ahead after a failed save. Only the accepted snapshot's head and
      // source-node references decide what is restored, so the previous revision is safe.
      await this.participantStore.setItem(this.localProvenanceKey(task, participantId), structuredClone(retainedProvenance));
      assertCurrentSession();
      await this.participantStore.setItem(this.localProvenanceKey(`${GLOBAL_STORE_TASK}/${revision}`, participantId), { globalStore: structuredClone(graph) });
      assertCurrentSession();
      await this.cacheParticipantDataSnapshot(snapshot, participantId, true);
      assertCurrentSession();
      const previousRevision = participantData.globalStoreRevision;
      this.participantData = snapshot;
      if (previousRevision) {
        this.participantStore.removeItem(this.localProvenanceKey(`${GLOBAL_STORE_TASK}/${previousRevision}`, participantId))
          .catch((error) => console.warn('Could not remove an obsolete local global-store snapshot:', error));
      }
      if (modes.dataCollectionEnabled) {
        // Start tracking assets before the participant write/finalization can flush.
        this.queueGlobalStoreProvenance(snapshot, graph, [task]);
        this.scheduleParticipantDataWrite(snapshot);
      }
    });
  }

  async saveAnswers(answers: ParticipantData['answers']) {
    if (!this.currentParticipantId || this.participantData === undefined) {
      throw new Error('Participant not initialized');
    }

    // Don't save further answers if participant is rejected
    if (this.participantData.rejected) {
      return;
    }

    const { studyId, currentParticipantId } = this;
    const revision = this.participantData.globalStoreRevision;

    const {
      answers: answersWithoutProvenance,
      provenanceByIdentifier,
    } = splitProvenanceFromAnswers(answers);
    const provenanceUploadPromises = Object.entries(provenanceByIdentifier).map(
      ([taskName, provenanceGraph]) => this.saveProvenance(provenanceGraph, taskName),
    );

    await this.updateParticipantDataLocally(studyId, currentParticipantId, async (assertCurrentSession) => {
      // A completed submission supersedes any earlier pending Check Answer draft.
      if (this.participantData!.rejected || this.participantData!.globalStoreRevision !== revision) return;
      const snapshot = { ...this.participantData!, answers: answersWithoutProvenance };
      this.participantData = snapshot;
      await this.cacheParticipantDataSnapshot(snapshot, currentParticipantId);
      assertCurrentSession();
      this.scheduleParticipantDataWrite(snapshot);
    });
    await Promise.all(provenanceUploadPromises);
  }

  // Updates the progress data in the sequence assignment
  async updateProgressData(
    progressData: ProgressData,
    participantId?: string,
  ) {
    if (!this.studyId) {
      throw new Error('Study ID is not set');
    }

    const targetParticipantId = participantId || this.currentParticipantId;
    if (!targetParticipantId) {
      throw new Error('Participant not initialized');
    }

    const progressDataWrite: ProgressDataWrite = {
      participantId: targetParticipantId,
      progressData: structuredClone(progressData),
    };
    this.pendingProgressDataWrite = progressDataWrite;

    try {
      const existingAssignment = await this._getSequenceAssignment(targetParticipantId);
      if (existingAssignment) {
        await this.patchSequenceAssignment(targetParticipantId, {
          total: progressData.total,
          answered: progressData.answered,
          isDynamic: progressData.isDynamic,
        });
      }

      if (this.pendingProgressDataWrite === progressDataWrite) {
        this.pendingProgressDataWrite = undefined;
      }
    } catch (error) {
      this.recordParticipantDataWriteError(error);
      throw error;
    }
  }

  /**
   * Whether the last initializeParticipantSession stored a new record for this
   * participant, rather than resuming one. Labels load timings only.
   */
  isNewlyCreatedParticipant(participantId: string) {
    return this.newlyCreatedParticipant?.studyId === this.studyId && this.newlyCreatedParticipant?.participantId === participantId;
  }

  /**
   * The modes under which the last initializeParticipantSession admitted this
   * participant. Undefined when it resumed an existing session instead, since
   * no admission decision was made.
   */
  getAdmissionModes(participantId: string): StudyModes | undefined {
    return this.admissionModes?.studyId === this.studyId && this.admissionModes?.participantId === participantId
      ? this.admissionModes.modes : undefined;
  }

  async getParticipantCompletionStatus(participantId?: string, studyId?: string): Promise<boolean> {
    const studyIdToUse = this.studyId || studyId;
    const participantIdToUse = participantId || this.currentParticipantId;

    if (!studyIdToUse) {
      throw new Error('Study not initialized');
    }

    if (!participantIdToUse) {
      throw new Error('Participant not initialized');
    }

    if (studyIdToUse !== this.studyId) {
      await this.initializeStudyDb(studyIdToUse);
    }
    if (participantIdToUse === this.currentParticipantId && this.participantData?.finalized) return true;
    const sequenceAssignment = await this._getSequenceAssignment(participantIdToUse);

    return sequenceAssignment ? sequenceAssignment.completed !== null : false;
  }

  private async markParticipantFinalized(assertCurrentSession: () => void) {
    if (!this.participantData) return;
    const snapshot = { ...this.participantData, finalized: true };
    await this.cacheParticipantDataSnapshot(snapshot, this.currentParticipantId, !!snapshot.globalStoreRevision);
    assertCurrentSession();
    this.participantData = snapshot;
  }

  async finalizeParticipant(): Promise<FinalizeParticipantResult> {
    const { studyId, currentParticipantId } = this;
    // Keep finalization in the local update queue through the final flush and
    // completion marker, so accepted background writes cannot arrive afterward.
    const result = await this.updateParticipantDataLocally(studyId, currentParticipantId, (assertCurrentSession) => this.finalizeParticipantSession(assertCurrentSession));
    // The study end page may redirect right away, which would cut off a release
    // still committing and leave the participant's lock held until it expires.
    await this.settleLockReleases();
    return result;
  }

  private async finalizeParticipantSession(assertCurrentSession: () => void): Promise<FinalizeParticipantResult> {
    try {
      await this.flushPendingParticipantData();
    } catch (error) {
      return {
        status: 'error',
        message: normalizeError(error).message,
      };
    }

    const assetUploadError = await this.waitForPendingAssetUploads();

    if (!this.studyId) {
      throw new Error('Study not initialized');
    }

    if (!this.currentParticipantId) {
      throw new Error('Participant not initialized');
    }

    const modes = await this.getModes(this.studyId);
    assertCurrentSession();
    if (!modes.dataCollectionEnabled) {
      await this.markParticipantFinalized(assertCurrentSession);
      return { status: 'complete' };
    }

    const alreadyCompleted = await this.getParticipantCompletionStatus();
    if (alreadyCompleted) {
      await this.markParticipantFinalized(assertCurrentSession);
      return { status: 'complete' };
    }

    if (assetUploadError) {
      return {
        status: 'error',
        message: assetUploadError.message,
        retryable: false,
      };
    }

    try {
      await this._runWithLock(getParticipantLockKey(this.currentParticipantId), async () => {
        assertCurrentSession();
        const assignment = await this._getSequenceAssignment(this.currentParticipantId!);
        if (assignment?.rejected) throw new Error('This participant has been timed out or rejected');
        await this._completeCurrentParticipantRealtime();
      });
      await this.markParticipantFinalized(assertCurrentSession);
    } catch (error) {
      return {
        status: 'error',
        message: normalizeError(error).message,
      };
    }

    return { status: 'complete' };
  }

  async getAsset(url: string | null) {
    if (!url) {
      return null;
    }

    const asset = new Promise<string>((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhr.responseType = 'blob';
      xhr.onload = () => {
        const blob = xhr.response;
        try {
          resolve(URL.createObjectURL(blob));
        } finally {
          if (url.startsWith('blob:')) {
            URL.revokeObjectURL(url);
          }
        }
      };
      xhr.onerror = () => {
        if (url.startsWith('blob:')) {
          URL.revokeObjectURL(url);
        }
        reject(new Error(`Failed to load asset: ${url}`));
      };
      xhr.open('GET', url);
      xhr.send();
    });

    return asset;
  }

  // Gets the audio for a specific task and participantId.
  async getAudio(
    task: string,
    participantId: string,
  ) {
    const url = await this._getAudioUrl(task, participantId);
    return await this.getAsset(url);
  }

  // Gets the audio download URL
  async getAudioUrl(
    task: string,
    participantId: string,
  ) {
    const url = await this._getAudioUrl(task, participantId);
    if (!url) {
      return null;
    }
    return url;
  }

  private async parseProvenanceStorageObject(provenanceObject: unknown): Promise<StoredProvenance | null> {
    if (typeof Blob !== 'undefined' && provenanceObject instanceof Blob) {
      try {
        return normalizeStoredProvenance(JSON.parse(await provenanceObject.text()));
      } catch {
        return null;
      }
    }

    return normalizeStoredProvenance(provenanceObject);
  }

  async getProvenance(
    task: string,
    participantId?: string,
    strict = false,
  ) {
    const targetParticipantId = participantId || this.currentParticipantId;
    if (!targetParticipantId) {
      throw new Error('Participant not initialized');
    }

    const localTask = task === GLOBAL_STORE_TASK && this.participantData?.globalStoreRevision
      ? `${task}/${this.participantData.globalStoreRevision}` : task;
    const local = targetParticipantId === this.currentParticipantId
      ? await this.participantStore.getItem<StoredProvenance>(this.localProvenanceKey(localTask, targetParticipantId)) : null;
    if (local) return normalizeStoredProvenance(local);
    const provenanceObject = await this._getFromStorage(
      `provenance/${targetParticipantId}`,
      task,
      undefined,
      strict,
      true,
    );

    if (strict && provenanceObject != null) {
      const parsed = typeof Blob !== 'undefined' && provenanceObject instanceof Blob
        ? JSON.parse(await provenanceObject.text()) : provenanceObject;
      const normalized = normalizeStoredProvenance(parsed);
      if (!normalized && (!parsed || typeof parsed !== 'object' || Array.isArray(parsed) || Object.values(parsed).some((value) => value != null))) {
        throw new Error('Saved interaction history is invalid.');
      }
      return normalized;
    }
    return this.parseProvenanceStorageObject(provenanceObject);
  }

  async deleteProvenance(taskName: string) {
    if (!this.currentParticipantId || !this.studyId) {
      return;
    }
    try {
      await this._deleteFromStorage(`provenance/${this.currentParticipantId}`, taskName);
    } catch (error) {
      console.warn(`Failed to delete provenance for task ${taskName}:`, error);
    }
  }

  async saveProvenance(
    provenanceGraph: StoredProvenance | null | undefined,
    taskName: string,
  ) {
    const provenanceToSave = normalizeStoredProvenance(provenanceGraph);
    if (!provenanceToSave) {
      await this.deleteProvenance(taskName);
      return undefined;
    }

    const participantId = this.currentParticipantId;
    const { studyId } = this;
    const progress: GlobalStoreProgress | undefined = this.participantData ? {
      globalStoreRevision: this.participantData.globalStoreRevision,
      globalStoreHead: this.participantData.globalStoreHead,
      finalized: this.participantData.finalized,
      rejected: this.participantData.rejected,
    } : undefined;
    const assetKey = `provenance/${taskName}`;
    const queueKey = `${studyId}/${participantId}/${taskName}`;
    const previous = this.provenanceWriteChains.get(queueKey);
    const write = this.trackAssetOperation(assetKey, async () => {
      await previous?.catch(() => undefined);
      this.clearAssetUploadError(assetKey);
      this.failedAssetRetryOperations.delete(assetKey);
      if (this.studyId !== studyId) throw new Error('The study changed before its interaction history was uploaded.');
      if (this.studyId === undefined) {
        throw new Error('Study ID is not set');
      }
      if (!participantId) {
        throw new Error('Participant not initialized');
      }
      const modes = await this.getModes(this.studyId);
      if (!modes.dataCollectionEnabled) {
        throw new Error('Data collection is disabled for this study');
      }

      const upload = async (provenance = provenanceToSave) => {
        await this._pushToStorage(`provenance/${participantId}`, taskName, provenance as unknown as StorageObject<typeof taskName>);
        if (progress?.globalStoreRevision === undefined) {
          try {
            // Supabase refreshes headers by reuploading bytes, so keep this
            // mutation inside the same protection as the original upload.
            await this._cacheStorageObject(`provenance/${participantId}`, taskName);
          } catch (error) {
            console.warn(`Failed to update cache headers for provenance ${taskName}:`, error);
          }
        }
      };
      if (progress) {
        await this._runWithLock(getParticipantLockKey(participantId), async () => {
          let uploadProgress = progress;
          let provenance = provenanceToSave;
          const current = this.participantData;
          if (taskName !== GLOBAL_STORE_TASK && participantId === this.currentParticipantId
            && current && (current.globalStoreRevision ?? 0) > progress.globalStoreRevision!) {
            const accepted = await this.participantStore.getItem<StoredProvenance>(
              this.localProvenanceKey(`${GLOBAL_STORE_TASK}/${current.globalStoreRevision}`, participantId),
            );
            if (progress.globalStoreHead && accepted?.globalStore?.nodes[progress.globalStoreHead]) {
              // A later acceptance in this browser still needs its earlier trial assets.
              uploadProgress = current;
              provenance = normalizeStoredProvenance(await this.participantStore.getItem(this.localProvenanceKey(taskName, participantId))) ?? provenance;
            }
          }
          await this.assertGlobalStoreUploadCurrent(participantId, uploadProgress, undefined, provenance.globalStore);
          const pending = this.globalStorePendingTrials.get(queueKey);
          const states = taskName === GLOBAL_STORE_TASK && provenance.globalStore
            ? Object.values(getGlobalStoreNodeStates(provenance.globalStore)) : [];
          const requiredTasks = new Set(states.flatMap((state) => (state.submission ? [state.submission.answer.identifier] : [])));
          const trials = await Promise.all([...pending ?? []].filter(([task]) => requiredTasks.has(task)).map(async ([task, revision]) => ({
            task,
            revision,
            provenance: normalizeStoredProvenance(await this.participantStore.getItem(this.localProvenanceKey(task, participantId))),
          })));
          // Validate every retained source before publishing any part of the matching boundary.
          trials.forEach((trial) => {
            states.filter((state) => state.submission?.answer.identifier === trial.task).forEach(({ submission }) => {
              Object.entries(submission!.sourceNodes).forEach(([location, source]) => {
                const graph = trial.provenance?.[location as keyof StoredProvenance];
                if (!hasProvenanceSource(graph, source)) throw new Error('The accepted interaction state is missing.');
              });
            });
          });
          // Await all writes before releasing the lock, including when one of them fails.
          const uploads = await Promise.allSettled(trials.map((trial) => (trial.provenance
            ? this._pushToStorage(`provenance/${participantId}`, trial.task, trial.provenance as unknown as StorageObject<typeof trial.task>) : Promise.resolve())));
          const failed = uploads.find((result): result is PromiseRejectedResult => result.status === 'rejected');
          if (failed) throw failed.reason;
          await upload(provenance);
          trials.forEach(({ task, revision }) => {
            if (pending?.get(task) === revision && revision <= progress.globalStoreRevision!) {
              pending.delete(task);
              this.clearAssetUploadError(`provenance/${task}`);
              this.failedAssetRetryOperations.delete(`provenance/${task}`);
            }
          });
          if (pending?.size === 0) this.globalStorePendingTrials.delete(queueKey);
        });
      } else {
        await upload();
      }
    });
    this.provenanceWriteChains.set(queueKey, write);
    return write;
  }

  // Gets the transcript download URL (currently only supported by Firebase)
  async getTranscriptUrl(
    task: string,
    participantId: string,
  ) {
    if (!this._getTranscriptUrl) {
      return null;
    }

    const url = await this._getTranscriptUrl(task, participantId);
    if (!url) {
      return null;
    }
    return url;
  }

  async saveAsset(
    prefix: string,
    blob: Blob,
    taskName: string,
  ) {
    const { studyId } = this;
    const assetKey = `${prefix}/${taskName}`;
    const participantKey = `${prefix}/${this.currentParticipantId}`;
    const uploadPromise = (async () => {
      try {
        await this._pushToStorage(participantKey, taskName, blob, studyId);
        this.clearAssetUploadError(assetKey);

        try {
          if (this.studyId === studyId) await this._cacheStorageObject(participantKey, taskName);
        } catch (error) {
          console.warn(`Failed to update cache headers for asset ${assetKey}:`, error);
        }
      } catch (error) {
        const normalizedError = normalizeError(error);
        this.recordAssetUploadError(assetKey, normalizedError);
        throw normalizedError;
      } finally {
        this.pendingAssetUploads.delete(assetKey);
      }
    })();

    this.pendingAssetUploads.set(assetKey, uploadPromise);

    await uploadPromise;
  }

  // A final recorder event can arrive after navigation or participant teardown.
  createAudioRecordingWriter() {
    const { studyId, currentParticipantId } = this;
    return {
      save: (blob: Blob, taskName: string) => {
        if (!currentParticipantId || this.studyId !== studyId || this.currentParticipantId !== currentParticipantId) {
          return Promise.reject(new Error('The participant session changed before audio could be uploaded.'));
        }
        return this.saveAudioRecording(blob, taskName);
      },
      track: (stop: Promise<unknown>) => {
        const pending = stop.finally(() => {
          this.pendingAssetOperations.delete(pending);
          this.noteAssetUploadActivity();
        });
        this.pendingAssetOperations.add(pending);
        this.noteAssetUploadActivity();
        return pending;
      },
    };
  }

  // Saves the audio stream to the storage engine. This method is used to save the audio recorded data from a MediaRecorder stream.
  async saveAudioRecording(
    blob: Blob,
    taskName: string,
  ) {
    const { studyId, currentParticipantId } = this;
    return this.trackAssetOperation(`audio/${taskName}`, async () => {
      if (studyId === undefined) {
        throw new Error('Study ID is not set');
      }
      const modes = await this.getModes(studyId);
      if (this.studyId !== studyId || this.currentParticipantId !== currentParticipantId) {
        throw new Error('The participant session changed before audio could be uploaded.');
      }
      if (!modes.dataCollectionEnabled) {
        throw new Error('Data collection is disabled for this study');
      }
      await this.saveAsset('audio', blob, taskName);

      // New audio makes any cached waveform peaks for this task stale.
      if (currentParticipantId && this.studyId === studyId) {
        try {
          await this._deleteFromStorage(getWaveformPeaksPrefix(taskName, currentParticipantId), WAVEFORM_PEAKS_TYPE);
        } catch (error) {
          if ((error as { code?: string } | null)?.code !== 'storage/object-not-found') {
            console.warn(`Failed to clear cached waveform peaks for ${taskName}:`, error);
          }
        }
      }
    });
  }

  // Gets the screen recording for a specific task and participantId.
  async getScreenRecording(
    task: string,
    participantId: string,
  ) {
    const url = await this._getScreenRecordingUrl(task, participantId);
    return this.getAsset(url);
  }

  // Gets a URL the browser can stream the screen recording from, without downloading it first.
  getScreenRecordingUrl(
    task: string,
    participantId: string,
  ) {
    return this._getScreenRecordingUrl(task, participantId);
  }

  // Pending means storage confirmed the upload exists but is withholding it during conversion.
  async getScreenRecordingLookup(task: string, participantId: string): Promise<ScreenRecordingLookup> {
    return { url: await this.getScreenRecordingUrl(task, participantId), pending: false };
  }

  // Saves the video stream to the storage engine. This method is used to save the screen recorded video data from a MediaRecorder stream.
  async saveScreenRecording(
    blob: Blob,
    taskName: string,
  ) {
    return this.trackAssetOperation(`screenRecording/${taskName}`, async () => {
      if (this.studyId === undefined) {
        throw new Error('Study ID is not set');
      }
      const modes = await this.getModes(this.studyId);
      if (!modes.dataCollectionEnabled) {
        throw new Error('Data collection is disabled for this study');
      }
      return this.saveAsset('screenRecording', blob, taskName);
    });
  }

  // Gets the webcam recording for a specific task and participantId.
  async getWebcamRecording(
    task: string,
    participantId: string,
  ) {
    const url = await this._getWebcamRecordingUrl(task, participantId);
    return this.getAsset(url);
  }

  // Gets a URL the browser can stream the webcam recording from, without downloading it first.
  getWebcamRecordingUrl(
    task: string,
    participantId: string,
  ) {
    return this._getWebcamRecordingUrl(task, participantId);
  }

  // Saves the webcam video stream as a separate per-task asset.
  async saveWebcamRecording(
    blob: Blob,
    taskName: string,
  ) {
    return this.trackAssetOperation(`webcamRecording/${taskName}`, async () => {
      if (this.studyId === undefined) {
        throw new Error('Study ID is not set');
      }
      const modes = await this.getModes(this.studyId);
      if (!modes.dataCollectionEnabled) {
        throw new Error('Data collection is disabled for this study');
      }
      return this.saveAsset('webcamRecording', blob, taskName);
    });
  }

  // Gets the sequence array from the storage engine, for the current study unless another is given.
  async getSequenceArray(configHash?: string, studyId?: string) {
    await this.verifyStudyDatabase();

    const version = configHash ?? await this._getCurrentConfigHash();
    const sequenceArrayDocData = await this._getFromStorage(
      version ? `configs/${version}` : '',
      'sequenceArray',
      studyId,
    );

    return Array.isArray(sequenceArrayDocData) ? sequenceArrayDocData : null;
  }

  // Only first-time preparation takes a config-specific lock. Every caller gets
  // the published array, including callers that waited for another publisher.
  // Startup does not wait for this, so the engine may switch studies before it
  // finishes: it reads and writes only the study it started for, and stops
  // rather than take a lock in another study.
  async getOrCreateSequenceArray(configHash: string, generate: () => Sequence[]) {
    const { studyId } = this;
    if (!studyId) throw new Error('Study ID is not set');
    const existing = await this.getSequenceArray(configHash, studyId);
    if (existing) return existing;
    if (this.studyId !== studyId) throw new Error('The study changed while its sequences were being prepared');

    return this._runWithLock(`prepare-sequences-${configHash}`, async () => {
      const prepared = await this.getSequenceArray(configHash, studyId);
      if (prepared) return prepared;
      const sequences = generate();
      await this.setSequenceArray(sequences, configHash, studyId);
      return sequences;
    });
  }

  // Sets the sequence array in the storage engine, for the current study unless another is given.
  async setSequenceArray(latinSquare: Sequence[], configHash?: string, studyId?: string) {
    await this.verifyStudyDatabase();

    const version = configHash ?? await this._getCurrentConfigHash();
    await this._pushToStorage(version ? `configs/${version}` : '', 'sequenceArray', latinSquare, studyId);
  }

  protected async __testingReset() {
    await this.configRepair;
    this.clearPendingParticipantDataWriteTimer();
    this.pendingParticipantDataWrite = undefined;
    this.participantDataWriteChain = Promise.resolve();
    this.localParticipantDataUpdateChain = Promise.resolve();
    this.participantDataWriteError = null;
    this.pendingAssetUploads.clear();
    this.pendingAssetOperations.clear();
    this.audioWriteChains.clear();
    this.failedAssetUploads.clear();
    this.failedAssetRetryOperations.clear();
    this.globalStorePendingTrials.clear();
    this.pendingProgressDataWrite = undefined;
    this.assetUploadActivityVersion = 0;
    this.participantData = undefined;
    if (this.studyId) {
      await this.clearCurrentParticipantId();
    } else {
      this.currentParticipantId = undefined;
    }
  }

  /* Snapshots --------------------------------------------------------- */
  // Creates a snapshot of the current study data. This will copy the current study data to a new directory with a timestamp.
  async createSnapshot(
    studyId: string,
    deleteData: boolean,
  ): Promise<ActionResponse> {
    try {
      const backedUpPaths = await this.captureSnapshot(studyId, deleteData);
      if (!backedUpPaths) return { status: 'FAILED', error: EMPTY_SNAPSHOT_ERROR };

      const notifications: RevisitNotification[] = [];
      if (deleteData) {
        const removal = await this.removeSnapshotData(`${this.collectionPrefix}${studyId}`, studyId, backedUpPaths);
        if (removal.status === 'FAILED') {
          if (this.getEngine() === 'supabase') return removal;
          notifications.push({ title: removal.error.title, message: removal.error.message, color: 'red' });
        } else {
          notifications.push({ title: 'Success!', message: 'Successfully deleted live data.', color: 'green' });
        }
      }
      notifications.push({ title: 'Success!', message: 'Successfully created snapshot', color: 'green' });
      return { status: 'SUCCESS', notifications };
    } catch (error) {
      console.error('Error creating snapshot', error);
      return {
        status: 'FAILED',
        error: {
          title: 'Failed to Create Snapshot.',
          message: 'The study data could not be copied to a snapshot.',
        },
      };
    }
  }

  private async captureSnapshot(studyId: string, includeUnassignedFiles: boolean): Promise<string[] | null> {
    const sourceName = `${this.collectionPrefix}${studyId}`;
    const engine = this.getEngine();
    // A failed cloud restore can leave storage objects without sequence assignments.
    const hasLiveData = engine === 'localStorage'
      ? await this._directoryExists(`${sourceName}/participants`)
      : (await this.getAllSequenceAssignments(studyId)).length > 0
        || (includeUnassignedFiles && await this._directoryExists(sourceName));

    if (!hasLiveData) {
      console.warn(`Source directory ${sourceName} does not exist.`);

      return null;
    }

    const snapshotNameAt = (time: number) => `${sourceName}-snapshot-${new Date(time).toISOString().slice(0, 19)}`;
    let snapshotTime = Date.now();
    let targetName = snapshotNameAt(snapshotTime);
    if (engine !== 'localStorage') {
      // Preserve both published snapshots and incomplete copies from an earlier attempt.
      const snapshots = await this.getSnapshots(studyId, true);
      // eslint-disable-next-line no-await-in-loop
      while (Object.hasOwn(snapshots, targetName) || await this._snapshotTargetExists(targetName)) {
        snapshotTime += 1000;
        targetName = snapshotNameAt(snapshotTime);
      }
    }
    const participantCounts = calculateSnapshotParticipantCounts(await this.getAllParticipantsData(studyId));

    let backedUpPaths: string[] = [];
    if (engine === 'localStorage') {
      await this._copyDirectory(`${sourceName}/`, `${targetName}/`);
    } else {
      backedUpPaths = await this.copySnapshotDirectories(sourceName, targetName);
      await this._copyRealtimeData(sourceName, targetName);
    }
    await this._addDirectoryNameToSnapshots(targetName, studyId, participantCounts);
    return backedUpPaths;
  }

  private async copySnapshotDirectories(source: string, target: string) {
    const paths: string[][] = [];
    // Copy root objects, but only traverse the managed subdirectories.
    for (const suffix of SNAPSHOT_DIRECTORY_SUFFIXES) {
      // eslint-disable-next-line no-await-in-loop
      const copied = await this._copyDirectory(`${source}${suffix}`, `${target}${suffix}`, suffix !== '');
      if (copied) paths.push(copied);
    }
    return paths.flat();
  }

  protected async _deleteSnapshotStorage(target: string, _backedUpPaths?: readonly string[]): Promise<boolean> {
    if (this.getEngine() === 'localStorage') {
      await this._deleteDirectory(`${target}/`);
    } else {
      for (const suffix of SNAPSHOT_DIRECTORY_SUFFIXES) {
        // eslint-disable-next-line no-await-in-loop
        await this._deleteDirectory(`${target}${suffix}`, suffix !== '');
      }
    }
    return true;
  }

  // Removes a snapshot or live data from the storage engine. This will delete the directory and all its contents, including the configs and participants directories.
  async removeSnapshotOrLive(
    targetName: string,
    studyId: string,
  ): Promise<ActionResponse> {
    return this.removeSnapshotData(targetName, studyId);
  }

  private async removeSnapshotData(
    targetName: string,
    studyId: string,
    backedUpPaths?: readonly string[],
  ): Promise<ActionResponse> {
    const deletionTarget = targetName.startsWith(this.collectionPrefix) ? targetName : `${this.collectionPrefix}${targetName}`;
    try {
      if (!await this._deleteSnapshotStorage(deletionTarget, backedUpPaths)) {
        return {
          status: 'FAILED',
          error: {
            title: 'Live data cleanup incomplete.',
            message: 'A backup was created. Files outside that backup were left in live storage.',
          },
        };
      }
      if (this.getEngine() !== 'localStorage') await this._deleteRealtimeData(deletionTarget);
      await this._removeDirectoryNameFromSnapshots(deletionTarget, studyId);

      return {
        status: 'SUCCESS',
        notifications: [
          {
            message: 'Successfully deleted snapshot or live data.',
            title: 'Success!',
            color: 'green',
          },
        ],
      };
    } catch (error) {
      console.error('Error deleting live data or snapshot', error);
      return {
        status: 'FAILED',
        error: {
          title: 'Failed to delete live data or snapshot',
          message: backedUpPaths
            ? 'A backup was created, but the existing live data could not be fully cleared.'
            : 'There was an unspecified error when trying to remove a snapshot or live data.',
        },
      };
    }
  }

  // Restores a snapshot to the live data directory.
  async restoreSnapshot(
    studyId: string,
    snapshotName: string,
  ): Promise<ActionResponse> {
    const originalName = `${this.collectionPrefix}${studyId}`;
    const successNotifications: RevisitNotification[] = [];
    try {
      const backedUpPaths = await this.captureSnapshot(studyId, true);
      if (!backedUpPaths) {
        if (this.getEngine() === 'firebase' && !await this._deleteSnapshotStorage(originalName, [])) {
          return {
            status: 'FAILED',
            error: {
              title: 'Failed to restore snapshot.',
              message: 'Files arrived before the restore and were left in live storage. Try restoring again to back them up first.',
            },
          };
        }
        console.warn('No live data to capture.');
        successNotifications.push({ ...EMPTY_SNAPSHOT_ERROR, color: 'yellow' });
      } else {
        const clearResponse = await this.removeSnapshotData(originalName, studyId, backedUpPaths);
        if (clearResponse.status === 'FAILED') {
          return {
            status: 'FAILED',
            error: {
              title: 'Failed to restore snapshot.',
              message: clearResponse.error.message,
            },
          };
        }
        successNotifications.push({
          title: 'Success!',
          message: 'Successfully created snapshot of live data.',
          color: 'green',
        });
      }

      // Storage and assignment cleanup are separate. Check Supabase again before the overlay.
      if (this.getEngine() === 'supabase' && !await this._deleteSnapshotStorage(originalName, [])) {
        return {
          status: 'FAILED',
          error: {
            title: 'Failed to restore snapshot.',
            message: 'Files arrived before the restore and were left in live storage. Try restoring again to back them up first.',
          },
        };
      }
      await this.copySnapshotDirectories(snapshotName, originalName);
      await this._copyRealtimeData(snapshotName, originalName);
      successNotifications.push({
        message: 'Successfully restored snapshot to live data.',
        title: 'Success!',
        color: 'green',
      });
      return {
        status: 'SUCCESS',
        notifications: successNotifications,
      };
    } catch (error) {
      console.error('Error restoring snapshot', error);
      return {
        status: 'FAILED',
        error: {
          title: 'Failed to restore a snapshot fully.',
          message:
            'There was an unspecified error when trying to restore this snapshot.',
        },
      };
    }
  }

  // Renames a snapshot in the metadata
  async renameSnapshot(
    key: string,
    newName: string,
    studyId: string,
  ): Promise<ActionResponse> {
    try {
      await this._changeDirectoryNameInSnapshots(key, newName, studyId);
      return {
        status: 'SUCCESS',
        notifications: [
          {
            message: 'Successfully renamed snapshot.',
            title: 'Success!',
            color: 'green',
          },
        ],
      };
    } catch (error) {
      console.error('Error renaming collection in metadata', error);
      return {
        status: 'FAILED',
        error: {
          title: 'Failed to Rename Snapshot.',
          message: 'There was an error when trying to rename the snapshot.',
        },
      };
    }
  }

  async updateSnapshotParticipantCounts(
    studyId: string,
    snapshotName: string,
    participantCounts: SnapshotParticipantCounts,
  ) {
    await this._updateSnapshotParticipantCounts(snapshotName, studyId, participantCounts);
  }

  protected abstract _allocateSequenceAssignment(
    participantId: string,
    sequenceAssignment: SequenceAssignment,
  ): Promise<SequenceAssignmentAllocation>;

  protected async hasStageAssignments(stage: string): Promise<boolean> { return (await this.getAllSequenceAssignments(this.studyId!)).some((assignment) => assignment.stage === stage); }

  protected async getStageAllocation(stage: string, _conditionKeys: string[] = [], sequenceRows?: SequenceRowContext): Promise<StageAllocation> {
    return getStageAllocationFromAssignments(await this.getAllSequenceAssignments(this.studyId!), stage, sequenceRows);
  }
}

export type UserManagementData = { authentication?: { isEnabled: boolean }; adminUsers?: { adminUsersList: StoredUser[] } };

// A StorageEngine that is specifically designed to work with cloud storage solutions like Firebase, Supabase, etc.
// It extends the StorageEngine class and provides additional methods for cloud storage operations (such as authentication, snapshots, etc.).
export abstract class CloudStorageEngine extends StorageEngine {
  protected cloudEngine = true;

  protected userManagementData: UserManagementData = {};

  abstract getStorageDisconnected(studyId: string): Promise<boolean>;

  protected abstract _setStorageDisconnected(studyId: string, disconnected: boolean): Promise<void>;

  protected abstract getAuthenticatedUser(): Promise<StoredUser | null>;

  async isStorageAdmin() {
    this.userManagementData = {};
    const auth = await this.getUserManagementData('authentication');
    const signedInUser = await this.getAuthenticatedUser();
    if (!auth?.isEnabled || !signedInUser?.email || !signedInUser.uid) return false;
    const adminUsers = await this.getUserManagementData('adminUsers');
    return Boolean(adminUsers?.adminUsersList.some((admin) => admin.email === signedInUser.email
      && (admin.uid === null || admin.uid === signedInUser.uid)));
  }

  async setStorageDisconnected(studyId: string, disconnected: boolean) {
    if (!await this.isStorageAdmin()) {
      throw new Error('A verified administrator must sign in to change storage.');
    }

    await this._setStorageDisconnected(studyId, disconnected);
  }

  /*
  * PRIMITIVE METHODS
  * These methods are provided by the storage engine implementation and are used by the higher-level methods.
  */
  /* User management ----------------------------------------------------- */
  // Gets the user management data for the given key. This is used to get the authentication state or admin users list.
  abstract getUserManagementData<T extends 'authentication' | 'adminUsers'>(key: T): Promise<(T extends 'authentication' ? { isEnabled: boolean } : { adminUsersList: StoredUser[] }) | undefined>;

  // Updates the user management data for the given key. This is used to update the authentication state or admin users list.
  protected abstract _updateAdminUsersList(adminUsers: { adminUsersList: StoredUser[] }): Promise<void>;

  // Changes the authentication state of the storage engine. This will enable or disable authentication for the storage engine.
  abstract changeAuth(bool: boolean): Promise<void>;

  // Adds an admin user to the storage engine. The user is identified by their email and UID.
  abstract addAdminUser(user: StoredUser): Promise<void>;

  // Removes the admin user with the given email from the storage engine.
  abstract removeAdminUser(email: string): Promise<void>;

  abstract login(): Promise<StoredUser | null | void>;

  abstract unsubscribe(callback: (user: StoredUser | null) => Promise<void>): () => void;

  abstract logout(): Promise<void>;

  /*
  * HIGHER-LEVEL METHODS
  * These methods are used by the application to interact with the storage engine and provide consistent behavior across different storage engines.
  * They are built on top of the primitive methods and provide a more user-friendly interface.
  */
  /* User management --------------------------------------------------- */
  // Gets the user management data for the given key. This is used to get the authentication
  async validateUser(user: UserWrapped | null, refresh = false) {
    if (refresh) {
      this.userManagementData = {};
    }

    if (user?.user) {
      // Case 1: Database exists
      const authInfo = await this.getUserManagementData('authentication');
      if (authInfo?.isEnabled) {
        const adminUsers = await this.getUserManagementData('adminUsers');
        if (adminUsers && adminUsers.adminUsersList) {
          const adminUsersObject = Object.fromEntries(
            adminUsers.adminUsersList.map((storedUser: StoredUser) => [
              storedUser.email,
              storedUser.uid,
            ]),
          );
          // Verifies that, if the user has signed in and thus their UID is added to the Firestore, that the current UID matches the Firestore entries UID. Prevents impersonation (otherwise, users would be able to alter email to impersonate).
          const isAdmin = user.user.email
            && (adminUsersObject[user.user.email] === user.user.uid
              || adminUsersObject[user.user.email] === null);
          if (isAdmin) {
            // Add UID to user in collection if not existent.
            if (user.user.email && adminUsersObject[user.user.email] === null) {
              const adminUser: StoredUser | undefined = adminUsers.adminUsersList.find(
                (u: StoredUser) => u.email === user.user!.email,
              );
              if (adminUser) {
                adminUser.uid = user.user.uid;
              }
              await this._updateAdminUsersList(adminUsers);
            }
            return true;
          }
          return false;
        }
      }
      return this.engine !== 'supabase' || authInfo?.isEnabled === false;
    }
    return false;
  }
}

export type SequenceAllocator = {
  nextSequenceIndex: number;
  nextCreationIndex: number;
  availableSequenceIndexes?: number[]; // Unused replacement vacancies returned by undoing rejection.
};

export type SequenceAssignmentAllocation = {
  sequenceIndex: number;
  creationIndex: number;
};
