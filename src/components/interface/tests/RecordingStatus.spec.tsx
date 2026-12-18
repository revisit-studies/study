import { ComponentProps, ReactNode } from 'react';
import {
  render, cleanup, fireEvent, screen,
} from '@testing-library/react';
import {
  afterEach, beforeEach, describe, expect, test, vi,
} from 'vitest';
import { RecordingStatus } from '../RecordingStatus';
import type { RecordingState } from '../recordingState';
import { hideNotification, showNotification } from '../../../utils/notifications';

let mockedCurrentComponent = 'componentA';
let mockedIsAnalysis = false;

const defaultRecordingContext = {
  isScreenRecording: false,
  isWebcamRecording: false,
  isAudioRecording: false,
  setIsMuted: vi.fn(),
  isMuted: false,
  clickToRecord: false,
  isSpeakingWhileMuted: false,
  showMutedWarning: false,
  screenRecordingError: null as string | null,
  webcamRecordingError: null as string | null,
  entireScreenConfirmationPending: false,
  screenCaptureStopped: false,
  audioRecordingError: null as string | null,
  isAudioRequestPending: false,
  isRecordingBlocked: false,
  canRetryAudioRecording: false,
  isRecordingPermissionPage: false,
  currentComponentHasAudioRecording: false,
  currentComponentHasScreenRecording: false,
  currentComponentHasWebcamRecording: false,
  showDevelopmentRecordingError: true,
  audioStatus: 'idle' as 'idle' | 'pending' | 'recording' | 'denied',
  isRecordingPaused: false,
  isRejected: false,
  studyHasAudioRecording: false,
  studyHasScreenRecording: false,
  studyHasWebcamRecording: false,
  hasActiveScreenCapture: () => false,
  isWebcamCapturing: false,
  isAudioCapturing: false,
  isMicrophonePermissionGranted: false,
};

let mockedRecordingContext = { ...defaultRecordingContext };

vi.mock('@mantine/core', () => ({
  Button: ({ children, 'aria-disabled': ariaDisabled, onPointerDown }: ComponentProps<'button'>) => (
    <button type="button" aria-disabled={ariaDisabled} onPointerDown={onPointerDown}>{children}</button>
  ),
  Group: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  Tooltip: ({ children, label }: { children: ReactNode; label?: ReactNode }) => <div data-tooltip={typeof label === 'string' ? label : undefined}>{children}</div>,
  VisuallyHidden: ({ children, role }: { children: ReactNode; role?: string }) => <span role={role}>{children}</span>,
}));

vi.mock('../../../routes/utils', () => ({
  useCurrentComponent: () => mockedCurrentComponent,
}));

vi.mock('../../../store/hooks/useIsAnalysis', () => ({
  useIsAnalysis: () => mockedIsAnalysis,
}));

vi.mock('../../../store/hooks/useRecording', () => ({
  useRecordingContext: () => mockedRecordingContext,
}));

vi.mock('../../../utils/notifications', () => ({
  hideNotification: vi.fn(),
  showNotification: vi.fn(() => 'notification-id'),
}));

// Shows the state given to the recording controls as text, such as "webcam:missing[restart]".
vi.mock('../RecordingControls', () => ({
  RecordingControls: ({ state }: { state: RecordingState }) => (
    <div data-testid="recording-controls" data-tone={state.tone} data-title={state.title}>
      {state.media.map(({
        medium, status, error, action,
      }) => `${medium}:${status}${error ? `(${error})` : ''}${action ? `[${action}]` : ''}`).join(' ')}
    </div>
  ),
}));

vi.mock('../../../utils/recordingWarnings', () => ({
  getMutedInstruction: () => 'Muted warning',
}));

function renderStatus({ developmentModeEnabled = false, dataCollectionEnabled = true } = {}) {
  return render(<RecordingStatus developmentModeEnabled={developmentModeEnabled} dataCollectionEnabled={dataCollectionEnabled} />);
}

/** The tone, title, and media given to the recording controls, or null when they are not shown. */
function controls() {
  const element = screen.queryByTestId('recording-controls');
  return element ? { tone: element.dataset.tone, title: element.dataset.title, media: element.textContent } : null;
}

const development = { developmentModeEnabled: true };
const demo = { dataCollectionEnabled: false };

describe('RecordingStatus', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockedCurrentComponent = 'componentA';
    mockedIsAnalysis = false;
    mockedRecordingContext = { ...defaultRecordingContext, setIsMuted: vi.fn() };
  });

  afterEach(() => {
    cleanup();
  });

  test('renders nothing when no recording status applies', () => {
    const { container } = renderStatus();
    expect(container.innerHTML).toBe('');
  });

  test('shows nothing in an analysis replay, which never records', () => {
    mockedIsAnalysis = true;
    mockedRecordingContext = { ...mockedRecordingContext, currentComponentHasScreenRecording: true };
    const { container } = renderStatus(demo);
    expect(container.innerHTML).toBe('');
  });

  test('notifies a participant who speaks while muted, and clears it when they stop', () => {
    mockedRecordingContext = {
      ...mockedRecordingContext,
      currentComponentHasAudioRecording: true,
      isMuted: true,
      isSpeakingWhileMuted: true,
    };
    const { rerender } = renderStatus();
    expect(showNotification).toHaveBeenCalledWith({ title: 'You are muted', message: 'Muted warning', color: 'red' });

    mockedRecordingContext = { ...mockedRecordingContext, isSpeakingWhileMuted: false };
    rerender(<RecordingStatus developmentModeEnabled={false} dataCollectionEnabled />);
    expect(hideNotification).toHaveBeenCalledWith('notification-id');
  });

  describe('Development Mode', () => {
    test.each([
      ['screen', 'currentComponentHasScreenRecording', 'Screen not recording'],
      ['webcam', 'currentComponentHasWebcamRecording', 'Webcam not recording'],
      ['microphone', 'currentComponentHasAudioRecording', 'Microphone not recording'],
    ] as const)('warns about missing %s recording, with a way to turn it on', (medium, flag, title) => {
      mockedRecordingContext = { ...mockedRecordingContext, studyHasScreenRecording: true, [flag]: true };
      renderStatus(development);
      expect(controls()).toEqual({ tone: 'warning', title, media: `${medium}:missing[restart]` });
      expect(screen.getByRole('status').textContent).toBe(title);
    });

    test('keeps recording media red beside the missing one', () => {
      mockedRecordingContext = {
        ...mockedRecordingContext,
        currentComponentHasScreenRecording: true,
        currentComponentHasWebcamRecording: true,
        hasActiveScreenCapture: () => true,
        isScreenRecording: true,
      };
      renderStatus(development);
      expect(controls()).toEqual({ tone: 'warning', title: 'Webcam not recording', media: 'screen:recording webcam:missing' });
    });

    test('waits until the permission step before warning', () => {
      mockedRecordingContext = {
        ...mockedRecordingContext,
        currentComponentHasScreenRecording: true,
        showDevelopmentRecordingError: false,
        screenRecordingError: 'Recording permission denied',
      };
      renderStatus(development);
      expect(controls()).toBeNull();
    });

    test.each(['end', '__dynamicLoading'])('does not warn on %s', (component) => {
      mockedCurrentComponent = component;
      mockedRecordingContext = {
        ...mockedRecordingContext,
        currentComponentHasScreenRecording: true,
        screenRecordingError: 'Recording permission denied',
      };
      renderStatus(development);
      expect(controls()).toBeNull();
    });

    test('keeps warning until whole-monitor sharing is confirmed', () => {
      mockedRecordingContext = { ...mockedRecordingContext, currentComponentHasScreenRecording: true, hasActiveScreenCapture: () => false };
      renderStatus(development);
      expect(controls()?.media).toBe('screen:missing');
    });

    test('waits for an in-flight microphone request before warning', () => {
      mockedRecordingContext = {
        ...mockedRecordingContext,
        currentComponentHasAudioRecording: true,
        audioStatus: 'pending',
        isAudioRequestPending: true,
      };
      const { rerender } = renderStatus(development);
      expect(controls()).toEqual({ tone: 'waiting', title: 'Waiting for microphone', media: 'microphone:waiting' });

      mockedRecordingContext = { ...mockedRecordingContext, isAudioRequestPending: false };
      rerender(<RecordingStatus developmentModeEnabled dataCollectionEnabled />);
      expect(controls()?.tone).toBe('warning');
    });

    test('shows a capture error as a warning, not a participant error', () => {
      mockedRecordingContext = {
        ...mockedRecordingContext,
        currentComponentHasScreenRecording: true,
        screenRecordingError: 'Recording permission denied',
      };
      renderStatus(development);
      expect(controls()).toEqual({ tone: 'warning', title: 'Screen not recording', media: 'screen:error(Recording permission denied)' });
      expect(screen.queryByRole('alert')).toBeNull();
    });
  });

  test('tells the designer in Demo Mode that this task would record', () => {
    mockedRecordingContext = { ...mockedRecordingContext, currentComponentHasScreenRecording: true, currentComponentHasAudioRecording: true };
    renderStatus(demo);
    // Nothing can be turned on without data collection.
    expect(controls()).toEqual({ tone: 'warning', title: 'Not recording in Demo Mode', media: 'screen:missing microphone:missing' });
  });

  describe('participants', () => {
    test('waits, rather than erroring, while the recording blocker asks for the webcam', () => {
      mockedRecordingContext = {
        ...mockedRecordingContext,
        studyHasWebcamRecording: true,
        currentComponentHasWebcamRecording: true,
        isRecordingBlocked: true,
      };
      renderStatus();
      expect(controls()).toEqual({ tone: 'waiting', title: 'Waiting for webcam', media: 'webcam:waiting' });
    });

    test.each([
      [true, 'screen'],
      [true, 'webcam'],
      [false, 'screen'],
      [false, 'webcam'],
    ] as const)('with Development Mode %s, hides an earlier %s error on a task that does not record it', (developmentModeEnabled, medium) => {
      mockedRecordingContext = { ...mockedRecordingContext, [medium === 'screen' ? 'screenRecordingError' : 'webcamRecordingError']: 'Recording permission denied' };
      const { container } = renderStatus({ developmentModeEnabled });
      expect(container.innerHTML).toBe('');
    });

    test('reports a lost screen share beside an uninterrupted webcam recording', () => {
      mockedRecordingContext = {
        ...mockedRecordingContext,
        studyHasScreenRecording: true,
        currentComponentHasWebcamRecording: true,
        isWebcamRecording: true,
        screenCaptureStopped: true,
        screenRecordingError: 'Screen sharing stopped.',
      };
      renderStatus();
      expect(controls()).toEqual({
        tone: 'error', title: 'Recording error', media: 'screen:error(Screen sharing stopped.)[restart] webcam:recording',
      });
    });

    test('offers no fix once the Recording Stopped screen has ended the study', () => {
      mockedRecordingContext = {
        ...mockedRecordingContext,
        studyHasScreenRecording: true,
        currentComponentHasScreenRecording: true,
        isRejected: true,
        screenRecordingError: 'Screen sharing stopped.',
      };
      renderStatus();
      expect(controls()?.media).toBe('screen:error(Screen sharing stopped.)');
    });

    test.each(['screen', 'webcam'] as const)('keeps an earlier %s error for the next task that records it', (medium) => {
      mockedRecordingContext = {
        ...mockedRecordingContext,
        studyHasScreenRecording: true,
        [medium === 'screen' ? 'screenRecordingError' : 'webcamRecordingError']: 'Recording permission denied',
        currentComponentHasScreenRecording: medium === 'screen',
        currentComponentHasWebcamRecording: medium === 'webcam',
      };
      renderStatus();
      expect(controls()).toEqual({ tone: 'error', title: 'Recording error', media: `${medium}:error(Recording permission denied)[restart]` });
      expect(screen.getByRole('alert').textContent).toBe('Recording error');
    });

    test.each(['screen', 'webcam'] as const)('shows a %s permission failure on a permission page, including one under another name', (medium) => {
      mockedCurrentComponent = 'setupRecording';
      mockedRecordingContext = {
        ...mockedRecordingContext, isRecordingPermissionPage: true, [medium === 'screen' ? 'screenRecordingError' : 'webcamRecordingError']: 'Recording permission denied',
      };
      renderStatus();
      expect(controls()?.media).toBe(`${medium}:error(Recording permission denied)`);
    });

    test('shows a failed webcam beside a screen that this page does not record', () => {
      mockedRecordingContext = {
        ...mockedRecordingContext,
        currentComponentHasWebcamRecording: true,
        hasActiveScreenCapture: () => true,
        webcamRecordingError: 'Recording permission denied',
      };
      renderStatus();
      expect(controls()?.media).toBe('screen:off webcam:error(Recording permission denied)');
    });

    test('shows a denied microphone while the recording blocker waits, even on a page without audio', () => {
      mockedRecordingContext = {
        ...mockedRecordingContext,
        studyHasAudioRecording: true,
        isRecordingBlocked: true,
        audioRecordingError: 'Microphone permission denied',
        audioStatus: 'denied',
      };
      renderStatus();
      expect(controls()).toEqual({ tone: 'error', title: 'Recording error', media: 'microphone:error(Microphone permission denied)' });
    });

    test('retries an audio-only microphone that failed', () => {
      mockedRecordingContext = {
        ...mockedRecordingContext,
        studyHasAudioRecording: true,
        currentComponentHasAudioRecording: true,
        canRetryAudioRecording: true,
        audioRecordingError: 'Microphone permission denied',
        audioStatus: 'denied',
      };
      renderStatus();
      expect(controls()?.media).toBe('microphone:error(Microphone permission denied)[retry]');
    });

    test('hides a stale microphone error outside audio and permission pages', () => {
      mockedRecordingContext = { ...mockedRecordingContext, audioRecordingError: 'Microphone permission denied', audioStatus: 'denied' };
      const { container } = renderStatus();
      expect(container.innerHTML).toBe('');
    });

    test('shows a microphone error on a recording permission page', () => {
      mockedRecordingContext = {
        ...mockedRecordingContext, isRecordingPermissionPage: true, audioRecordingError: 'Microphone permission denied', audioStatus: 'denied',
      };
      renderStatus();
      expect(controls()?.media).toBe('microphone:error(Microphone permission denied)');
    });

    test('shows that the first audio task is waiting for microphone permission', () => {
      mockedRecordingContext = {
        ...mockedRecordingContext,
        studyHasAudioRecording: true,
        currentComponentHasAudioRecording: true,
        audioStatus: 'pending',
        isAudioRequestPending: true,
      };
      const { container, rerender } = renderStatus();
      expect(controls()?.tone).toBe('waiting');

      // Later tasks start almost instantly once permission is granted, so they do not flash the waiting state.
      mockedRecordingContext = { ...mockedRecordingContext, isMicrophonePermissionGranted: true };
      rerender(<RecordingStatus developmentModeEnabled={false} dataCollectionEnabled />);
      expect(container.innerHTML).toBe('');
    });

    test('waits visibly on a push-to-talk page with an acquired microphone before audio starts', () => {
      mockedRecordingContext = {
        ...mockedRecordingContext,
        clickToRecord: true,
        currentComponentHasAudioRecording: true,
        audioStatus: 'pending',
        isAudioCapturing: true,
        isMicrophonePermissionGranted: true,
      };
      renderStatus();
      expect(controls()?.media).toBe('microphone:waiting');
      expect(screen.queryByRole('button')).toBeNull();
    });
  });

  describe('media this page does not record', () => {
    test('shows screen, webcam, and microphone as off', () => {
      mockedRecordingContext = {
        ...mockedRecordingContext,
        studyHasAudioRecording: true,
        hasActiveScreenCapture: () => true,
        isWebcamCapturing: true,
        isMicrophonePermissionGranted: true,
      };
      renderStatus();
      expect(controls()).toEqual({ tone: 'idle', title: 'Not recording on this page', media: 'screen:off webcam:off microphone:off' });
    });

    test('shows an unrecorded microphone beside the active recordings', () => {
      mockedRecordingContext = {
        ...mockedRecordingContext,
        studyHasAudioRecording: true,
        currentComponentHasScreenRecording: true,
        hasActiveScreenCapture: () => true,
        isScreenRecording: true,
        isMicrophonePermissionGranted: true,
      };
      renderStatus();
      expect(controls()).toEqual({ tone: 'recording', title: 'Recording', media: 'screen:recording microphone:off' });
    });

    test('says nothing about audio for studies that never record audio', () => {
      mockedRecordingContext = { ...mockedRecordingContext, isMicrophonePermissionGranted: true };
      const { container } = renderStatus();
      expect(container.innerHTML).toBe('');
    });

    test('says nothing about the microphone while a dynamic block loads its next trial', () => {
      mockedCurrentComponent = '__dynamicLoading';
      mockedRecordingContext = { ...mockedRecordingContext, studyHasAudioRecording: true, isMicrophonePermissionGranted: true };
      const { container } = renderStatus();
      expect(container.innerHTML).toBe('');
    });

    test('says nothing about the microphone until permission is granted', () => {
      mockedRecordingContext = { ...mockedRecordingContext, studyHasAudioRecording: true };
      const { container } = renderStatus();
      expect(container.innerHTML).toBe('');
    });
  });

  describe('push-to-talk', () => {
    test.each([development, demo])('warns when a push-to-talk task has no microphone in %j', (mode) => {
      mockedRecordingContext = {
        ...mockedRecordingContext, clickToRecord: true, currentComponentHasAudioRecording: true, audioStatus: 'pending',
      };
      renderStatus(mode);
      expect(controls()?.tone).toBe('warning');
      expect(controls()?.media).toContain('microphone:missing');
    });

    const pushToTalk = {
      isAudioRecording: true,
      clickToRecord: true,
      currentComponentHasAudioRecording: true,
      audioStatus: 'recording' as const,
      isMicrophonePermissionGranted: true,
    };

    test('shows the muted microphone in the controls and a Hold to talk button that unmutes', () => {
      mockedRecordingContext = { ...mockedRecordingContext, ...pushToTalk, isMuted: true };
      renderStatus();
      expect(controls()?.media).toBe('microphone:muted');
      const hold = screen.getByRole('button', { name: 'Hold to talk' });
      hold.setPointerCapture = vi.fn();
      fireEvent.pointerDown(hold, { pointerId: 1 });
      expect(mockedRecordingContext.setIsMuted).toHaveBeenCalledWith(false);
    });

    test('shows Talking while held', () => {
      mockedRecordingContext = { ...mockedRecordingContext, ...pushToTalk, isMuted: false };
      renderStatus();
      expect(controls()?.media).toBe('microphone:recording');
      expect(screen.getByRole('button', { name: 'Talking' })).toBeTruthy();
    });

    test('disables Hold to talk while recording is paused', () => {
      mockedRecordingContext = {
        ...mockedRecordingContext, ...pushToTalk, isMuted: true, isRecordingPaused: true,
      };
      renderStatus();
      expect(controls()?.tone).toBe('paused');
      expect(screen.getByRole('button', { name: 'Hold to talk' }).getAttribute('aria-disabled')).toBe('true');
    });
  });
});
