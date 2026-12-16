export type RecordingMedium = 'screen' | 'webcam' | 'microphone';

/**
 * - `recording`, `paused`, `muted`: recording on this page.
 * - `missing`: this page should record it, but it is not on (Development and Demo Mode).
 * - `waiting`: a participant must allow or turn it on before this page records.
 * - `error`: capture failed.
 * - `off`: capture is on, but this page does not record it.
 */
export type MediumStatus = 'recording' | 'paused' | 'muted' | 'missing' | 'waiting' | 'error' | 'off';

export type RecordingTone = 'recording' | 'paused' | 'warning' | 'error' | 'waiting' | 'idle';

export interface MediumState {
  medium: RecordingMedium;
  status: MediumStatus;
  error?: string;
  /** Restore missing capture or retry an audio-only microphone. */
  action?: 'restart' | 'retry';
}

export interface RecordingState {
  tone: RecordingTone;
  media: MediumState[];
  /** Short text in the header button, if any. */
  pillText: string | null;
  /** Describes the state for the panel title, the tooltip, and screen readers. */
  title: string;
  help: string | null;
}

export interface RecordingStateInput {
  developmentModeEnabled: boolean;
  dataCollectionEnabled: boolean;
  /** Development and Demo Mode warn only after the permission step, or from the start without one. */
  showDevelopmentRecordingError: boolean;
  isTerminalPage: boolean;
  /** The "Recording required" dialog is waiting for the participant. */
  isRecordingBlocked: boolean;
  isRecordingPaused: boolean;
  isMuted: boolean;
  /** Capture can be restarted from the controls, which needs data collection and a screen or webcam study. */
  canRestartCapture: boolean;
  canRetryMicrophone: boolean;
  resumesNextTask?: Record<RecordingMedium, boolean>;
  screen: { expected: boolean; recording: boolean; capturing: boolean; error: string | null; confirmationPending?: boolean };
  webcam: { expected: boolean; recording: boolean; capturing: boolean; error: string | null };
  microphone: {
    expected: boolean;
    recording: boolean;
    /** Granted, or being requested, so the page will record without the participant doing more. */
    available: boolean;
    /** The browser prompt is open, or push-to-talk has not started yet. */
    waiting: boolean;
    /** Permission is granted, but this page does not record audio. */
    off: boolean;
    error: string | null;
  };
}

function listMedia(media: RecordingMedium[]) {
  if (media.length < 3) return media.join(' and ');
  return `${media.slice(0, -1).join(', ')}, and ${media[media.length - 1]}`;
}

function capitalize(text: string) {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** Decides what the recording controls show for each medium and for the recording as a whole. */
export function getRecordingState(input: RecordingStateInput): RecordingState | null {
  const {
    developmentModeEnabled, dataCollectionEnabled, isTerminalPage, isRecordingBlocked, isRecordingPaused, isMuted,
  } = input;
  // Nothing records in Demo Mode, and Development Mode lets the designer skip recording, so warn the designer instead of blocking.
  const warnsDesigner = (developmentModeEnabled || !dataCollectionEnabled) && !isTerminalPage && input.showDevelopmentRecordingError;
  const showsErrors = !developmentModeEnabled || (!isTerminalPage && input.showDevelopmentRecordingError);
  const recordingStatus = (muted = false): MediumStatus => {
    if (isRecordingPaused) return 'paused';
    return muted ? 'muted' : 'recording';
  };

  const videoStatus = ({
    expected, recording, capturing, error,
  }: RecordingStateInput['screen']): MediumStatus | null => {
    if (error && showsErrors) return 'error';
    if (recording) return recordingStatus();
    if (expected && !capturing && warnsDesigner) return 'missing';
    if (expected && !capturing && isRecordingBlocked) return 'waiting';
    if (!expected && capturing) return 'off';
    return null;
  };

  const { microphone } = input;
  let microphoneStatus: MediumStatus | null = null;
  if (microphone.error && showsErrors) microphoneStatus = 'error';
  else if (microphone.recording) microphoneStatus = recordingStatus(isMuted);
  else if (microphone.waiting) microphoneStatus = 'waiting';
  else if (microphone.expected && !microphone.available && warnsDesigner) microphoneStatus = 'missing';
  else if (microphone.expected && !microphone.available && isRecordingBlocked) microphoneStatus = 'waiting';
  else if (microphone.off) microphoneStatus = 'off';

  const media = ([
    ['screen', input.screen.confirmationPending ? 'waiting' : videoStatus(input.screen), input.screen.error],
    ['webcam', videoStatus(input.webcam), input.webcam.error],
    ['microphone', microphoneStatus, microphone.error],
  ] as const)
    .map(([medium, status, error]) => (
      input.resumesNextTask?.[medium] && status !== 'waiting'
        ? [medium, 'error', 'Recording resumes on the next task.'] as const
        : [medium, status, error] as const
    ))
    .filter((entry): entry is readonly [RecordingMedium, MediumStatus, string | null] => entry[1] !== null)
    .map(([medium, status, error]): MediumState => {
      const state: MediumState = { medium, status };
      if (status === 'error' && error) state.error = error;
      if ((status === 'missing' || status === 'error') && !input.resumesNextTask?.[medium]) {
        if (medium === 'microphone' && input.canRetryMicrophone) state.action = 'retry';
        else if (input.canRestartCapture) state.action = 'restart';
      }
      return state;
    });
  if (media.length === 0) return null;

  const withStatus = (...statuses: MediumStatus[]) => media.filter((state) => statuses.includes(state.status)).map((state) => state.medium);
  const problems = withStatus('missing', 'error');

  if (problems.length > 0 && !developmentModeEnabled && dataCollectionEnabled) {
    return {
      tone: 'error', media, pillText: 'Recording error', title: 'Recording error', help: null,
    };
  }
  if (problems.length > 0) {
    if (!dataCollectionEnabled) {
      const expected = (['screen', 'webcam', 'microphone'] as const).filter((medium) => input[medium].expected);
      return {
        tone: 'warning',
        media,
        pillText: 'Not recording',
        title: 'Not recording in Demo Mode',
        help: `This task records the ${listMedia(expected)} while collecting data. Demo Mode doesn’t record.`,
      };
    }
    return {
      tone: 'warning',
      media,
      pillText: 'Not recording',
      title: `${capitalize(listMedia(problems))} not recording`,
      help: 'Development Mode lets you browse without recording. Participants can’t continue this task until it records.',
    };
  }
  const waiting = withStatus('waiting');
  if (waiting.length > 0) {
    return {
      tone: 'waiting', media, pillText: 'Waiting', title: `Waiting for ${listMedia(waiting)}`, help: input.screen.confirmationPending ? null : 'Recording starts once you allow access.',
    };
  }
  if (withStatus('paused').length > 0) {
    return {
      tone: 'paused', media, pillText: null, title: 'Recording paused', help: null,
    };
  }
  if (withStatus('recording', 'muted').length > 0) {
    return {
      tone: 'recording', media, pillText: null, title: 'Recording', help: null,
    };
  }
  return {
    tone: 'idle', media, pillText: null, title: 'Not recording on this page', help: 'Recording resumes on the next task that records.',
  };
}
