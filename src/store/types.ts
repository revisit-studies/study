/* eslint-disable @typescript-eslint/no-explicit-any */
import type { ProvenanceGraph } from '@trrack/core/graph/graph-slice';
import type { ConfigureTrrackOptions, Trrack } from '@trrack/core';
import type { GetInputPropsReturnType } from '@mantine/form/lib/types';
import type { GlobalStoreGraph, GlobalStoreProvenanceState } from './globalStoreProvenance';
import type {
  GlobalStoreValues, Answer, ComponentBlock, ConfigResponseBlockLocation, CustomResponse, Factor, InterruptionBlock, JsonValue, ParsedStringOption, ParticipantData, ResponseBlockLocation, SkipConditions, StudyConfig, ValueOf,
} from '../parser/types';
import { type REVISIT_MODE } from '../storage/engines/types';
import type { StimulusIssueReason } from '../components/response/stimulusErrors';

/**
 * The ParticipantMetadata object contains metadata about the participant. This includes the user agent, resolution, language, and IP address. This object is used to store information about the participant that is not directly related to the study itself.
 */
export interface ParticipantMetadata {
  /** The user agent of the participant. This is a string that contains information about the participant's browser and operating system. */
  userAgent: string;
  /** The resolution of the participant's screen. This is an object with two keys, "width" and "height". The values are the width and height of the participant's screen in pixels. */
  resolution: Record<string, string | number>;
  /** The language of the participant's browser. */
  language: string;
  /** The IP address of the participant. */
  ip: string | null;
  /** The effective color mode chosen when participation starts, retained for resume and replay. Absent in older data. */
  colorMode?: 'light' | 'dark';
  /** How long the load that created the participant took. Later loads are not recorded. Absent in older data. */
  loadTiming?: ParticipantLoadTiming;
}

/**
 * The phases of one study load. Each `...Ms` value is milliseconds since the
 * page began loading (performance.now()), so the gaps between them are the
 * time each phase took.
 */
export interface ParticipantLoadTiming {
  /** When the load finished, as epoch milliseconds. */
  recordedAt: number;
  /** Retries after a failed startup; 0 for the first attempt. */
  attempt: number;
  /** The HTML was parsed and the app's scripts had run. */
  documentLoadedMs?: number;
  /** The study config was fetched and parsed. */
  configLoadedMs?: number;
  /** The storage engine was connected and signed in. */
  storageReadyMs: number;
  /** The study's database was initialized. */
  studyDatabaseReadyMs: number;
  /** The config was saved, or found already saved. */
  configSavedMs: number;
  /** The sequence array was loaded or created. Absent when the load finished first: a returning participant does not wait for it. */
  sequenceArrayLoadedMs?: number;
  /** The participant was created or resumed. */
  participantJoinedMs: number;
  /** The first trial could be shown. */
  readyMs: number;
  /** The browser's estimate of the connection (navigator.connection.effectiveType), when it reports one. */
  connection?: string;
}

export type ProvenanceTraversalEvent = {
  nodeId: string;
  createdOn: number;
};

export type TrrackedProvenance = ProvenanceGraph<any, any> & {
  traversalEvents?: ProvenanceTraversalEvent[];
  /** Transient restoration instruction; consumed before publishing a fresh execution. */
  resetToInitialState?: boolean;
};
export type StoredProvenance = Record<ResponseBlockLocation, TrrackedProvenance | undefined> & { globalStore?: GlobalStoreGraph };
export type ProvenanceLocation = ResponseBlockLocation | 'globalStore';

// timestamp, event type, event data
type FocusEvent = [number, 'focus', string];
export type WindowFocusState = 'focused' | 'blurred';
type WindowFocusEvent = [number, 'windowfocus', WindowFocusState | 'visit-end' | 'sampling', 'estimated'?];
type TabCaptureEvent = [number, 'tabcapture', 'browser'];
type InputEvent = [number, 'input', string];
type KeydownEvent = [number, 'keydown', string];
type KeyupEvent = [number, 'keyup', string];
type MouseDownEvent = [number, 'mousedown', number[]];
type MouseUpEvent = [number, 'mouseup', number[]];
type MouseMoveEvent = [number, 'mousemove', number[]];
type ResizeEvent = [number, 'resize', number[]];
type ScrollEvent = [number, 'scroll', number[]];
type VisibilityEvent = [number, 'visibility', string];
type VisibilityBoundaryEvent = [number, 'visibilityboundary', DocumentVisibilityState | 'visit-end'];
// Gamepad input is polled rather than delivered as DOM events, so these timestamps
// mark when the poll observed the change, within one animation frame of the press.
type GamepadConnectionEvent = [number, 'gamepadconnection', string];
type GamepadButtonDownEvent = [number, 'gamepadbuttondown', string];
type GamepadButtonUpEvent = [number, 'gamepadbuttonup', string];
type GamepadAxisEvent = [number, 'gamepadaxis', number[]];
/** A change to the participant's recording state. `paused` and `resumed` apply to all recordings, `muted` and `unmuted` to the microphone. Each trial also starts with an event for any state that is already paused or muted. */
export type RecordingState = 'paused' | 'resumed' | 'muted' | 'unmuted';
export type RecordingStateEvent = [number, 'recording', RecordingState];
export type EventType = MouseMoveEvent | MouseDownEvent | MouseUpEvent | KeydownEvent | KeyupEvent | ScrollEvent | FocusEvent | WindowFocusEvent | TabCaptureEvent | InputEvent | ResizeEvent | VisibilityEvent | VisibilityBoundaryEvent | GamepadConnectionEvent | GamepadButtonDownEvent | GamepadButtonUpEvent | GamepadAxisEvent | RecordingStateEvent;

export type ValidationStatus = {
  valid: boolean;
  values: object;
  reason?: StimulusIssueReason;
  message?: string;
  /** Whether this location has initialized its form values, so answers cleared by visibleIf are not restored from saved answers or defaults. */
  initialized?: boolean;
}
export type AssetStatus = 'loading' | 'ready' | 'missing' | 'error';

export type TrialValidation = Record<
  string,
  {
    aboveStimulus: ValidationStatus;
    belowStimulus: ValidationStatus;
    sidebar: ValidationStatus;
    stimulus: ValidationStatus;
    assetStatus?: AssetStatus;
    provenanceGraph: StoredProvenance;
  }
>;

export type EntireScreenVerification = 'browser-verified' | 'participant-confirmed';

/**
 * The StoredAnswer object is a data structure describing the participant's interaction with an individual component. It is the data structure used as values of the `answers` object of {@link ParticipantData}. The general structure for this is below:
 *
 * ```json
 * {
 *   "answer": {
 *     "barChart": [
 *       1.3
 *     ]
 *   },
 *   "startTime": 1711641174858,
 *   "endTime": 1711641178836,
 *   "windowEvents": [
 *     ...
 *   ]
 * }
 * ```
 * The `answer` object here uses the "id" in the {@link BaseResponse} list of the component in your {@link StudyConfig} as its keys. It then contains a list of the answers given. You are also given a start and end time for the participant's interaction with the component. Lastly, a set of windowEvents is given. Below is an example of the windowEvents list.
 *
 * Each item in the window event is given a time, a position an event name, and some extra information for the event (for mouse events, this is the location).
 */
export interface StoredAnswer {
  /** Active projection of the entry state for validation/analysis. Provenance remains canonical. */
  globalStoreEntry?: GlobalStoreValues;
  /** Recording/transcription key for this accepted entry. Legacy records use identifier. */
  assetIdentifier?: string;
  /** This audio-only visit has an ordered clip index under its recording key. */
  hasAudioSegmentIndex?: true;
  /** How the entire-monitor share for this trial's recording was verified. */
  entireScreenVerification?: EntireScreenVerification;
  /** Object whose keys are the "id"s in the Response list of the component in the StudyConfig and whose value is the inputted value from the participant. */
  answer: Record<string, JsonValue>;
  identifier: string;
  componentName: string;
  /** The order of the trial in the sequence. */
  trialOrder: string;
  /** Object whose keys are the "id"s in the Response list of the component in the StudyConfig and whose value is a list of incorrect inputted values from the participant. Only relevant for trials with `provideFeedback` enabled or custom answer-level feedback. */
  incorrectAnswers: Record<string, { id: string, value: unknown[] }>;
  /** Time that the user began interacting with the component in epoch milliseconds. */
  startTime: number;
  /** Time that the user ended interaction with the component in epoch milliseconds. */
  endTime: number;
  /**
   * A list containing the time (in epoch milliseconds), the event type, and its data. The `windowfocus` events describe document focus during tab capture, with a `visit-end` marker closing each tracked visit. A `sampling` marker and optional `estimated` value identify focus measurements taken by polling. A `tabcapture` event marks potential gaps in visibility tracking.
   *
   * ```json
   * "windowEvents": [
   *   [
   *     1711641174878,
   *     "mousedown",
   *     [ 1843, 286 ]
   *   ],
   *   [
   *     1711641174878,
   *     "focus",
   *     "BUTTON"
   *   ],
   *   [
   *     1711641174935,
   *     "mouseup",
   *     [ 1843, 286 ]
   *   ],
   *   .
   *   .
   *   .
   *   [
   *     1711641178706,
   *     "mousemove",
   *     [ 1868, 728 ]
   *   ]
   * ]
   * ```
   */
  windowEvents: EventType[];
  /** A boolean value that indicates whether the participant timed out on this question. */
  timedOut: boolean;
  /** A counter indicating how many times participants opened the help tab during a task. Clicking help, or accessing the tab via answer feedback on an incorrect answer both are included in the counter. */
  helpButtonClickedCount: number;
  /** The parameters that were passed to the component. */
  parameters: Record<string, any>;
  /** The correct answer for the component. */
  correctAnswer: Answer[];
  /** The order of question options in the component. */
  optionOrders: Record<string, ParsedStringOption[]>;
  /** The order of the questions in a matrix component. */
  questionOrders: Record<string, string[]>;
  /** The order of the form elements in a base response. */
  formOrder?: Record<string, string[]>;
  /** Whether required-response errors were revealed for this trial after a Next attempt. */
  responseSubmitAttempted?: boolean;
  /** Per-response grading state and Check Answer attempts for this trial. */
  checkAnswer?: CheckAnswerState;
}

/**
 * The CheckAnswerState object stores per-response grading and Check Answer attempt state for a component. It is used in [StoreState](../StoreState) and persisted with participant answers. Scores are calculated on submission even when Check Answer feedback is disabled.
 *
 * ```json
 * {
 *   "attemptsUsed": 2,
 *   "correct": false,
 *   "responses": {
 *     "barChart": true,
 *     "lineChart": false
 *   }
 * }
 * ```
 * In the example above the participant answered `barChart` correctly but `lineChart` incorrectly, so the trial is not yet correct.
 */
export interface CheckAnswerState {
  /** How many times the participant has clicked "Check Answer" for this trial. */
  attemptsUsed: number;
  /** Whether every response was correct at the last check. */
  correct: boolean;
  /** The correctness of each response at the last check. Keys are the "id"s in the {@link BaseResponse} list of the component in your {@link StudyConfig}; values indicate whether that response was correct. */
  responses: Record<string, boolean>;
  /** Fractional score for each checked response, when custom scoring is configured. */
  scores?: Record<string, number>;
  /** Whether cached scores were calculated with unresolved numerical fallback validation. */
  numericalFallbackChecked?: true;
  /** Answers used to calculate responses and scores, so later edits cannot reuse stale results. */
  answerSnapshot?: StoredAnswer['answer'];
  /** Answer values captured at the last check, used to keep displayed feedback stable while responses are edited. */
  checkedAnswers?: StoredAnswer['answer'];
}

export interface JumpFunctionParameters<T> {
  store: Readonly<GlobalStoreValues>;
  answers: ParticipantData['answers'],
  customParameters: T,
  currentStep: number,
  currentBlock: string,
}

export interface JumpFunctionReturnVal {
  component: string | null,
  parameters?: Record<string, any>,
  correctAnswer?: Answer[],
}

export type UseTrrack = <State, Event extends string = string>(
  options: ConfigureTrrackOptions<State, Event>,
) => Trrack<State, Event>;

export type GlobalStoreUpdater = (context: { store: Readonly<GlobalStoreValues>; answers: Readonly<StoredAnswer['answer']> }) => GlobalStoreValues | Promise<GlobalStoreValues>;
export type RegisterGlobalStoreUpdater = (updater: GlobalStoreUpdater) => () => void;

export interface StimulusParams<T, S = never> {
  globalVariables: Readonly<GlobalStoreValues>;
  registerGlobalStoreUpdater: RegisterGlobalStoreUpdater;
  parameters: T;
  /** Full factor definitions by name. The study runner always supplies this prop. */
  factorDefinitions?: Readonly<Record<string, Factor>>;
  provenanceState?: S;
  answers: ParticipantData['answers'];
  /** Creates a managed Trrack instance whose complete traversal history is automatically captured by reVISit. */
  useTrrack: UseTrrack;
  setAnswer: ({
    status,
    provenanceGraph,
    answers,
    reason,
    message,
  }: {
    status: boolean,
    /** @deprecated Use the useTrrack StimulusParam so provenance is captured automatically. */
    provenanceGraph?: TrrackedProvenance,
    answers: StoredAnswer['answer'],
    reason?: StimulusIssueReason,
    message?: string,
  }) => void
}

export interface CustomResponseField<TValue extends JsonValue = JsonValue> {
  getInputProps: () => GetInputPropsReturnType;
  setValue: (value: TValue) => void;
  onBlur: () => void;
}

export interface CustomResponseParams<TParameters = Record<string, unknown>, TValue extends JsonValue = JsonValue> {
  response: CustomResponse;
  parameters?: TParameters;
  value: TValue | null;
  error?: string;
  disabled: boolean;
  isAnalysis: boolean;
  index: number;
  enumerateQuestions: boolean;
  field: CustomResponseField<TValue>;
}

export type CustomResponseValidate<TValue extends JsonValue = JsonValue> = (
  value: TValue | null,
  values: StoredAnswer['answer'],
  response: CustomResponse,
) => string | boolean | null;

export type CustomResponseScore<TValue extends JsonValue = JsonValue> = (
  value: TValue | null,
  values: StoredAnswer['answer'],
  response: CustomResponse,
  expected?: unknown,
) => number | boolean | null;

export interface Sequence {
  id?: string;
  orderPath: string;
  order: ComponentBlock['order'] | 'dynamic';
  components: (string | Sequence)[];
  parameters?: Record<string, unknown>;
  skip: SkipConditions;
  interruptions?: InterruptionBlock[];
  conditional?: boolean;
}

export type FormElementProvenance = {
  form: StoredAnswer['answer'];
  selectedButtonResponses?: string[];
  showResponseErrors?: boolean;
  interactionSource?: 'keyboard' | 'click';
};
export type AlertModalState = { show: boolean, message: string, title: string };
export interface StoreState {
  globalVariables?: GlobalStoreValues;
  globalStoreGraph?: GlobalStoreGraph;
  globalStoreRevision?: number;
  globalStoreSubmitting?: boolean;
  globalStorePendingIdentifier?: string;
  globalStorePendingRevision?: number;
  globalStoreError?: string;
  studyId: string;
  participantId: string;
  answers: ParticipantData['answers'];
  sequence: Sequence;
  config: StudyConfig;
  showStudyBrowser: boolean;
  showHelpText: boolean;
  alertModal: AlertModalState;
  trialValidation: TrialValidation;
  responseSubmitAttempted: Record<string, boolean>;
  buttonAutoAdvancePending: Record<string, { responseId: string; dueAt: number } | undefined>;
  buttonAutoAdvanceContinuationOwner: Record<string, { responseId: string; location: ResponseBlockLocation; dueAt: number } | undefined>;
  buttonAutoAdvanceGradeError: Record<string, string | undefined>;
  buttonSelectionIds: Record<string, string[] | undefined>;
  stimulusSubmitAttempted: Record<string, boolean>;
  checkAnswer: Record<string, CheckAnswerState>;
  reactiveAnswers: Record<string, ValueOf<StoredAnswer['answer']>>;
  metadata: ParticipantMetadata;
  analysisProvState: Record<ConfigResponseBlockLocation, FormElementProvenance | undefined> & { stimulus: unknown | undefined; globalStore?: GlobalStoreProvenanceState };
  analysisIsPlaying: boolean;
  analysisGlobalStoreIdentifier?: string;
  analysisHasAudio: boolean;
  analysisHasScreenRecording: boolean;
  analysisHasWebcamRecording: boolean;
  analysisCanPlayScreenRecording: boolean;
  provenanceJumpTime: number;
  analysisHasProvenance: boolean;
  modes: Record<REVISIT_MODE, boolean>;
  matrixAnswers: Record<string, Record<string, string>>;
  rankingAnswers: Record<string, Record<string, string>>;
  funcSequence: Record<string, string[]>;
  completed: boolean;
  isSubmittingFinal: boolean;
  clickedPrevious: boolean;
  storageEngineFailedToConnect: boolean;
  isStalledConfig: boolean;
}
