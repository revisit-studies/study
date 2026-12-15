import { ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  render, cleanup, screen,
} from '@testing-library/react';
import {
  afterEach, beforeEach, describe, expect, test, vi,
} from 'vitest';
import { RecordingStatus } from '../RecordingStatus';
import { hideNotification, showNotification } from '../../../utils/notifications';

let mockedCurrentComponent = 'componentA';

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
  captureErrorMedium: null as 'screen' | 'webcam' | null,
  audioRecordingError: null as string | null,
  isAudioRequestPending: false,
  isScreenShareBlocked: false,
  currentComponentHasAudioRecording: false,
  currentComponentHasScreenRecording: false,
  currentComponentHasWebcamRecording: false,
  showDevelopmentRecordingError: true,
  audioStatus: 'idle' as 'idle' | 'pending' | 'recording' | 'denied',
  isRecordingPaused: false,
  studyHasAudioRecording: false,
  studyHasScreenRecording: false,
  studyHasWebcamRecording: false,
  isScreenCapturing: false,
  hasActiveScreenCapture: () => false,
  isWebcamCapturing: false,
  isMicrophonePermissionGranted: false,
};

let mockedRecordingContext = { ...defaultRecordingContext };

vi.mock('@mantine/core', () => ({
  ActionIcon: ({
    'aria-label': ariaLabel, children, onClick,
  }: { 'aria-label'?: string; children: ReactNode; onClick?: () => void }) => (
    <button type="button" aria-label={ariaLabel} onClick={onClick}>{children}</button>
  ),
  Badge: ({ children, role }: { children: ReactNode; role?: string }) => <span role={role}>{children}</span>,
  Group: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  ThemeIcon: ({
    'aria-label': ariaLabel, children, role, tabIndex,
  }: { 'aria-label'?: string; children: ReactNode; role?: string; tabIndex?: number }) => (
    <div role={role} aria-label={ariaLabel} tabIndex={tabIndex}>{children}</div>
  ),
  Tooltip: ({ children, label }: { children: ReactNode; label?: ReactNode }) => <div data-tooltip={typeof label === 'string' ? label : undefined}>{children}</div>,
}));

vi.mock('@tabler/icons-react', () => ({
  IconMicrophone: () => null,
  IconMicrophoneOff: () => null,
  IconScreenShareOff: () => null,
  IconVideoOff: () => null,
}));

vi.mock('../../../routes/utils', () => ({
  useCurrentComponent: () => mockedCurrentComponent,
}));

vi.mock('../../../store/hooks/useRecording', () => ({
  useRecordingContext: () => mockedRecordingContext,
}));

vi.mock('../../../utils/notifications', () => ({
  hideNotification: vi.fn(),
  showNotification: vi.fn(() => 'notification-id'),
}));

vi.mock('../RecordingControls', () => ({
  RecordingControls: () => <div data-testid="recording-controls" />,
}));

vi.mock('../../../utils/recordingWarnings', () => ({
  getMutedInstruction: () => 'Muted warning',
}));

/** Reads the recording status icons in display order. */
function recordingStatuses(container: HTMLElement) {
  return [...container.querySelectorAll('[role="img"][aria-label]')]
    .map((element) => element.getAttribute('aria-label'));
}

describe('RecordingStatus', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockedCurrentComponent = 'componentA';
    mockedRecordingContext = { ...defaultRecordingContext, setIsMuted: vi.fn() };
  });

  afterEach(() => {
    cleanup();
  });

  test('renders nothing when no recording status applies', () => {
    const { container } = render(<RecordingStatus developmentModeEnabled={false} dataCollectionEnabled />);
    expect(container.innerHTML).toBe('');
  });

  test('notifies a participant who speaks while muted, and clears it when they stop', () => {
    mockedRecordingContext = {
      ...mockedRecordingContext,
      currentComponentHasAudioRecording: true,
      isMuted: true,
      isSpeakingWhileMuted: true,
    };
    const { rerender } = render(<RecordingStatus developmentModeEnabled={false} dataCollectionEnabled />);
    expect(showNotification).toHaveBeenCalledWith({ title: 'You are muted', message: 'Muted warning', color: 'red' });

    mockedRecordingContext = { ...mockedRecordingContext, isSpeakingWhileMuted: false };
    rerender(<RecordingStatus developmentModeEnabled={false} dataCollectionEnabled />);
    expect(hideNotification).toHaveBeenCalledWith('notification-id');
  });

  test.each(['screen', 'webcam', 'audio'])('shows missing %s recording in Development Mode', (medium) => {
    mockedRecordingContext = {
      ...mockedRecordingContext,
      currentComponentHasScreenRecording: medium === 'screen',
      currentComponentHasWebcamRecording: medium === 'webcam',
      currentComponentHasAudioRecording: medium === 'audio',
    };
    const html = renderToStaticMarkup(<RecordingStatus developmentModeEnabled dataCollectionEnabled />);
    expect(html).toContain('Warning: Not Recording');
  });

  test('hides the Development Mode warning pill before recording permission has been reached', () => {
    mockedRecordingContext.currentComponentHasScreenRecording = true;
    mockedRecordingContext.showDevelopmentRecordingError = false;
    mockedRecordingContext.screenRecordingError = 'Recording permission denied';
    mockedRecordingContext.captureErrorMedium = 'screen';
    const html = renderToStaticMarkup(<RecordingStatus developmentModeEnabled dataCollectionEnabled />);
    expect(html).not.toContain('Warning: Not Recording');
  });

  test.each(['end', '__dynamicLoading'])('does not show a recording warning on %s', (component) => {
    mockedCurrentComponent = component;
    mockedRecordingContext.currentComponentHasScreenRecording = true;
    mockedRecordingContext.screenRecordingError = 'Recording permission denied';
    mockedRecordingContext.captureErrorMedium = 'screen';
    const html = renderToStaticMarkup(<RecordingStatus developmentModeEnabled dataCollectionEnabled />);
    expect(html).not.toContain('Warning: Not Recording');
  });

  test('keeps the Development Mode warning until whole-monitor sharing is confirmed', () => {
    mockedRecordingContext = {
      ...mockedRecordingContext,
      currentComponentHasScreenRecording: true,
      isScreenCapturing: true,
      hasActiveScreenCapture: () => false,
    };
    const html = renderToStaticMarkup(<RecordingStatus developmentModeEnabled dataCollectionEnabled />);
    expect(html).toContain('Warning: Not Recording');
  });

  test('clears the Development Mode warning pill when required capture is enabled', () => {
    mockedRecordingContext = {
      ...mockedRecordingContext,
      currentComponentHasScreenRecording: true,
      currentComponentHasAudioRecording: true,
      isScreenCapturing: true,
      hasActiveScreenCapture: () => true,
      isMicrophonePermissionGranted: true,
    };
    const html = renderToStaticMarkup(<RecordingStatus developmentModeEnabled dataCollectionEnabled />);
    expect(html).not.toContain('Warning: Not Recording');
  });

  test('waits for an in-flight microphone request before warning in Development Mode', () => {
    mockedRecordingContext = {
      ...mockedRecordingContext,
      currentComponentHasAudioRecording: true,
      audioStatus: 'pending',
      isAudioRequestPending: true,
    };
    const { container, rerender } = render(<RecordingStatus developmentModeEnabled dataCollectionEnabled />);
    expect(container.textContent).not.toContain('Warning: Not Recording');
    expect(recordingStatuses(container)).toEqual(['Waiting for microphone permission']);

    mockedRecordingContext = { ...mockedRecordingContext, isAudioRequestPending: false };
    rerender(<RecordingStatus developmentModeEnabled dataCollectionEnabled />);
    expect(container.textContent).toContain('Warning: Not Recording');
  });

  test('does not warn about missing recording in Demo Mode, where nothing records', () => {
    mockedRecordingContext.currentComponentHasScreenRecording = true;
    const html = renderToStaticMarkup(<RecordingStatus developmentModeEnabled dataCollectionEnabled={false} />);
    expect(html).not.toContain('Warning: Not Recording');
  });

  test('still shows recording errors in Demo Mode', () => {
    mockedRecordingContext = {
      ...mockedRecordingContext,
      currentComponentHasScreenRecording: true,
      screenRecordingError: 'Recording permission denied',
      captureErrorMedium: 'screen',
    };
    const { getByRole } = render(<RecordingStatus developmentModeEnabled dataCollectionEnabled={false} />);
    expect(getByRole('status').parentElement?.getAttribute('data-tooltip')).toContain('Recording permission denied');
  });

  test('does not show a recording warning on a task that does not request it', () => {
    const html = renderToStaticMarkup(<RecordingStatus developmentModeEnabled dataCollectionEnabled />);
    expect(html).not.toContain('Warning: Not Recording');
  });

  test.each([
    [true, 'screen'],
    [true, 'webcam'],
    [false, 'screen'],
    [false, 'webcam'],
  ] as const)('with Development Mode %s, hides an earlier %s error on a task that does not record it', (developmentModeEnabled, medium) => {
    mockedRecordingContext = {
      ...mockedRecordingContext,
      screenRecordingError: 'Recording permission denied',
      captureErrorMedium: medium,
    };
    const { container } = render(<RecordingStatus developmentModeEnabled={developmentModeEnabled} dataCollectionEnabled />);
    expect(container.innerHTML).toBe('');
  });

  test.each(['screen', 'webcam'] as const)('keeps an earlier %s error for the next task that records it', (medium) => {
    mockedRecordingContext = {
      ...mockedRecordingContext,
      screenRecordingError: 'Recording permission denied',
      captureErrorMedium: medium,
      currentComponentHasScreenRecording: medium === 'screen',
      currentComponentHasWebcamRecording: medium === 'webcam',
    };
    const { getByRole } = render(<RecordingStatus developmentModeEnabled={false} dataCollectionEnabled />);
    expect(getByRole('alert').parentElement?.getAttribute('data-tooltip')).toBe('Recording permission denied');
  });

  test.each([
    ['$screen-recording.components.screenRecordingPermission', 'screen'],
    ['$webcam-recording.components.webcamRecordingPermission', 'webcam'],
  ] as const)('shows a %s permission failure on its permission page', (component, medium) => {
    mockedCurrentComponent = component;
    mockedRecordingContext = {
      ...mockedRecordingContext,
      screenRecordingError: 'Recording permission denied',
      captureErrorMedium: medium,
    };
    const { getByRole } = render(<RecordingStatus developmentModeEnabled={false} dataCollectionEnabled />);
    expect(getByRole('alert').textContent).toBe('Recording error');
  });

  test('shows disabled mic state when audio permission is denied before recording starts', () => {
    mockedRecordingContext = {
      ...mockedRecordingContext,
      clickToRecord: true,
      currentComponentHasAudioRecording: true,
      audioRecordingError: 'Microphone permission denied',
      audioStatus: 'denied',
    };

    const html = renderToStaticMarkup(<RecordingStatus developmentModeEnabled={false} dataCollectionEnabled />);

    // The error text is rendered directly in a <p> element
    expect(html).toContain('Microphone permission denied');
  });

  test('shows pending mic state before audio permission is granted', () => {
    mockedRecordingContext = {
      ...mockedRecordingContext,
      clickToRecord: true,
      currentComponentHasAudioRecording: true,
      audioStatus: 'pending',
    };

    const { container } = render(<RecordingStatus developmentModeEnabled={false} dataCollectionEnabled />);

    expect(recordingStatuses(container)).toEqual(['Waiting for microphone permission']);
  });

  test('hides stale mic error outside audio and permission pages', () => {
    mockedRecordingContext = {
      ...mockedRecordingContext,
      audioRecordingError: 'Microphone permission denied',
      audioStatus: 'denied',
    };

    const html = renderToStaticMarkup(<RecordingStatus developmentModeEnabled={false} dataCollectionEnabled />);

    expect(html).not.toContain('Microphone error');
    expect(html).not.toContain('Microphone permission denied');
  });

  test('shows mic error on the screen recording permission page', () => {
    mockedCurrentComponent = '$screen-recording.components.screenRecordingPermission';
    mockedRecordingContext = {
      ...mockedRecordingContext,
      audioRecordingError: 'Microphone permission denied',
      audioStatus: 'denied',
    };

    const html = renderToStaticMarkup(<RecordingStatus developmentModeEnabled={false} dataCollectionEnabled />);

    expect(html).toContain('Microphone permission denied');
  });

  describe('audio not recorded indicator', () => {
    const audioOffLabel = 'Audio is not being recorded on this page';

    test('shows the recording controls and no muted indicator while audio is recording', () => {
      mockedRecordingContext = {
        ...mockedRecordingContext,
        studyHasAudioRecording: true,
        isMicrophonePermissionGranted: true,
        currentComponentHasAudioRecording: true,
        isAudioRecording: true,
        audioStatus: 'recording',
      };

      const html = renderToStaticMarkup(<RecordingStatus developmentModeEnabled={false} dataCollectionEnabled />);

      expect(html).toContain('data-testid="recording-controls"');
      expect(html).not.toContain(audioOffLabel);
    });

    test('shows the muted indicator after the recording controls when permission is granted but this page does not record audio', () => {
      mockedRecordingContext = {
        ...mockedRecordingContext,
        studyHasAudioRecording: true,
        studyHasScreenRecording: true,
        isMicrophonePermissionGranted: true,
        isScreenCapturing: true,
        isScreenRecording: true,
      };

      const { container, getByRole, getByTestId } = render(<RecordingStatus developmentModeEnabled={false} dataCollectionEnabled />);

      expect(recordingStatuses(container)).toEqual([audioOffLabel]);
      expect(getByTestId('recording-controls').compareDocumentPosition(getByRole('img', { name: audioOffLabel })))
        .toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    });

    test('shows the muted indicator on a page without any recording', () => {
      mockedRecordingContext = {
        ...mockedRecordingContext,
        studyHasAudioRecording: true,
        isMicrophonePermissionGranted: true,
      };

      const { getByRole } = render(<RecordingStatus developmentModeEnabled={false} dataCollectionEnabled />);

      expect(getByRole('img', { name: audioOffLabel })).toBeDefined();
    });

    test('shows nothing about audio for studies that never record audio', () => {
      mockedRecordingContext = {
        ...mockedRecordingContext,
        studyHasAudioRecording: false,
        studyHasScreenRecording: true,
        isMicrophonePermissionGranted: true,
        isScreenCapturing: true,
        isScreenRecording: true,
      };

      const html = renderToStaticMarkup(<RecordingStatus developmentModeEnabled={false} dataCollectionEnabled />);

      expect(html).toContain('data-testid="recording-controls"');
      expect(html).not.toContain(audioOffLabel);
    });

    test('hides the muted indicator while a dynamic block loads its next trial', () => {
      mockedCurrentComponent = '__dynamicLoading';
      mockedRecordingContext = {
        ...mockedRecordingContext,
        studyHasAudioRecording: true,
        isMicrophonePermissionGranted: true,
      };

      const html = renderToStaticMarkup(<RecordingStatus developmentModeEnabled={false} dataCollectionEnabled />);

      expect(html).not.toContain(audioOffLabel);
    });

    test('hides the muted indicator until microphone permission is granted', () => {
      mockedRecordingContext = {
        ...mockedRecordingContext,
        studyHasAudioRecording: true,
        isMicrophonePermissionGranted: false,
      };

      const html = renderToStaticMarkup(<RecordingStatus developmentModeEnabled={false} dataCollectionEnabled />);

      expect(html).not.toContain(audioOffLabel);
    });
  });

  describe('recording status icons', () => {
    test('shows a warning when required recording was skipped without raising an error', () => {
      mockedRecordingContext.currentComponentHasScreenRecording = true;
      const { getByRole } = render(<RecordingStatus developmentModeEnabled dataCollectionEnabled />);
      const warning = getByRole('status');
      expect(warning.textContent).toBe('Warning: Not Recording');
      expect(warning.parentElement?.getAttribute('data-tooltip')).toContain('participants cannot continue a task');
    });

    test('uses a warning pill for recording failures in Development Mode', () => {
      mockedRecordingContext = {
        ...mockedRecordingContext,
        currentComponentHasScreenRecording: true,
        screenRecordingError: 'Recording permission denied',
        captureErrorMedium: 'screen',
      };
      const { getByRole, queryByRole } = render(<RecordingStatus developmentModeEnabled dataCollectionEnabled />);
      const warning = getByRole('status');
      expect(warning.textContent).toBe('Warning: Not Recording');
      expect(warning.parentElement?.getAttribute('data-tooltip')).toContain('Recording permission denied');
      expect(queryByRole('alert')).toBeNull();
    });

    test('shows a recording error badge and a red screen icon with the full message in screen studies', () => {
      mockedRecordingContext = {
        ...mockedRecordingContext,
        currentComponentHasScreenRecording: true,
        studyHasScreenRecording: true,
        studyHasWebcamRecording: true,
        screenRecordingError: 'Recording permission denied',
        captureErrorMedium: 'screen',
      };

      const { container, getByRole } = render(<RecordingStatus developmentModeEnabled={false} dataCollectionEnabled />);

      const badge = getByRole('alert');
      expect(badge.textContent).toBe('Recording error');
      expect(badge.parentElement?.getAttribute('data-tooltip')).toBe('Recording permission denied');
      // A shared capture error is shown once, on the screen.
      expect(recordingStatuses(container)).toEqual(['Screen recording error: Recording permission denied']);
    });

    test('shows a failed webcam on the webcam even when the screen is shared', () => {
      mockedRecordingContext = {
        ...mockedRecordingContext,
        currentComponentHasWebcamRecording: true,
        studyHasScreenRecording: true,
        studyHasWebcamRecording: true,
        isScreenCapturing: true,
        screenRecordingError: 'Recording permission denied',
        captureErrorMedium: 'webcam',
      };

      const { container } = render(<RecordingStatus developmentModeEnabled={false} dataCollectionEnabled />);

      expect(recordingStatuses(container)).toEqual([
        'Your screen is not being recorded on this page',
        'Webcam recording error: Recording permission denied',
      ]);
    });

    test('shows a denied microphone while the screen-share blocker waits, even on a page without audio', () => {
      mockedRecordingContext = {
        ...mockedRecordingContext,
        studyHasScreenRecording: true,
        studyHasAudioRecording: true,
        isScreenShareBlocked: true,
        audioRecordingError: 'Microphone permission denied',
        audioStatus: 'denied',
      };

      const { container, getByRole } = render(<RecordingStatus developmentModeEnabled={false} dataCollectionEnabled />);

      expect(getByRole('alert').textContent).toBe('Recording error');
      expect(recordingStatuses(container)).toEqual(['Microphone error: Microphone permission denied']);
    });

    test('shows that the first audio task is waiting for microphone permission', () => {
      mockedRecordingContext = {
        ...mockedRecordingContext,
        studyHasAudioRecording: true,
        currentComponentHasAudioRecording: true,
        audioStatus: 'pending',
        isAudioRequestPending: true,
      };

      const { container, rerender } = render(<RecordingStatus developmentModeEnabled={false} dataCollectionEnabled />);
      expect(recordingStatuses(container)).toEqual(['Waiting for microphone permission']);

      // Later tasks start almost instantly once permission is granted, so they do not flash the waiting icon.
      mockedRecordingContext = { ...mockedRecordingContext, isMicrophonePermissionGranted: true };
      rerender(<RecordingStatus developmentModeEnabled={false} dataCollectionEnabled />);
      expect(recordingStatuses(container)).toEqual([]);
    });

    test('lets keyboard users reach every status icon', () => {
      mockedRecordingContext = {
        ...mockedRecordingContext,
        studyHasScreenRecording: true,
        studyHasAudioRecording: true,
        isScreenCapturing: true,
        isMicrophonePermissionGranted: true,
      };

      const { container } = render(<RecordingStatus developmentModeEnabled={false} dataCollectionEnabled />);

      const icons = [...container.querySelectorAll('[role="img"][aria-label]')].filter((element) => element.tagName !== 'IMG');
      expect(icons.map((icon) => icon.getAttribute('tabindex'))).toEqual(['0', '0']);
    });

    test('shows only the microphone error when the microphone is denied on an audio page', () => {
      mockedRecordingContext = {
        ...mockedRecordingContext,
        studyHasAudioRecording: true,
        currentComponentHasAudioRecording: true,
        audioRecordingError: 'Microphone permission denied',
        audioStatus: 'denied',
      };

      const { container, getByRole } = render(<RecordingStatus developmentModeEnabled={false} dataCollectionEnabled />);

      expect(getByRole('alert').parentElement?.getAttribute('data-tooltip')).toBe('Microphone permission denied');
      expect(recordingStatuses(container)).toEqual(['Microphone error: Microphone permission denied']);
    });

    test('shows screen and webcam as off when captured but not recorded on this page', () => {
      mockedRecordingContext = {
        ...mockedRecordingContext,
        studyHasScreenRecording: true,
        studyHasWebcamRecording: true,
        isScreenCapturing: true,
        isWebcamCapturing: true,
      };

      const { container, queryByText } = render(<RecordingStatus developmentModeEnabled={false} dataCollectionEnabled />);

      expect(recordingStatuses(container)).toEqual([
        'Your screen is not being recorded on this page',
        'Your webcam is not being recorded on this page',
      ]);
      expect(queryByText('Recording')).toBeNull();
    });

    test('leaves active recordings to the recording controls', () => {
      mockedRecordingContext = {
        ...mockedRecordingContext,
        studyHasScreenRecording: true,
        studyHasWebcamRecording: true,
        studyHasAudioRecording: true,
        isScreenCapturing: true,
        isWebcamCapturing: true,
        isScreenRecording: true,
        isWebcamRecording: true,
        isAudioRecording: true,
        currentComponentHasAudioRecording: true,
        audioStatus: 'recording',
      };

      const { container, getByTestId } = render(<RecordingStatus developmentModeEnabled={false} dataCollectionEnabled />);

      expect(getByTestId('recording-controls')).toBeDefined();
      expect(recordingStatuses(container)).toEqual([]);
    });
  });

  test('renders the recording controls in the header', () => {
    mockedRecordingContext = { ...mockedRecordingContext, isScreenRecording: true };

    const html = renderToStaticMarkup(<RecordingStatus developmentModeEnabled={false} dataCollectionEnabled />);

    expect(html).toContain('data-testid="recording-controls"');
  });

  test('disables the press-and-hold mic button while recording is paused', () => {
    mockedRecordingContext = {
      ...mockedRecordingContext,
      isAudioRecording: true,
      clickToRecord: true,
      currentComponentHasAudioRecording: true,
      audioStatus: 'recording',
      isRecordingPaused: true,
    };

    render(<RecordingStatus developmentModeEnabled={false} dataCollectionEnabled />);

    expect(screen.queryByRole('button', { name: 'Click and hold to unmute microphone' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Microphone pending' })).toBeTruthy();
  });
});
