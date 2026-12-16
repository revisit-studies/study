import { MantineProvider } from '@mantine/core';
import {
  act, cleanup, fireEvent, render, screen, waitFor,
} from '@testing-library/react';
import {
  afterAll, afterEach, beforeAll, beforeEach, describe, expect, test, vi,
} from 'vitest';
import {
  getRecordingLabel, PANEL_WIDTH, PAUSED_REMINDER, PAUSED_REMINDER_DELAY_MS, RecordingControls,
} from '../RecordingControls';
import { getRecordingState, type RecordingState } from '../recordingState';

const webcamStream = { id: 'webcam' };
const screenStream = { id: 'screen' };

let mockedRecordingContext = {
  isScreenRecording: false,
  isWebcamRecording: false,
  isAudioRecording: false,
  isMuted: false,
  clickToRecord: false,
  isRecordingPaused: false,
  setIsRecordingPaused: vi.fn(),
  allowPauseRecording: false,
  webcamMediaStream: { current: webcamStream as unknown as MediaStream | null },
  isWebcamCapturing: false,
  screenMediaStream: { current: screenStream as unknown as MediaStream | null },
  isScreenCapturing: false,
  studyHasScreenRecording: true,
  startScreenCapture: vi.fn(),
  startWebcamCapture: vi.fn(),
  retryAudioRecording: vi.fn(),
  entireScreenConfirmationPending: false,
};

vi.mock('../../../store/hooks/useRecording', () => ({
  useRecordingContext: () => mockedRecordingContext,
}));

vi.mock('../ScreenSharePreview', () => ({
  ScreenSharePreview: () => <div data-testid="screen-share-preview" />,
}));

vi.mock('../RecordingAudioWaveform', () => ({
  RecordingAudioWaveform: () => <div data-testid="audio-waveform" />,
}));

class ResizeObserverMock {
  observe() {}

  unobserve() {}

  disconnect() {}
}

beforeAll(() => {
  vi.stubGlobal('ResizeObserver', ResizeObserverMock);
  vi.stubGlobal('matchMedia', vi.fn().mockImplementation((query: string) => ({
    matches: false,
    media: query,
    onchange: null,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    addListener: vi.fn(),
    removeListener: vi.fn(),
    dispatchEvent: vi.fn(),
  })));
  Object.defineProperty(HTMLMediaElement.prototype, 'play', { configurable: true, value: vi.fn(() => Promise.resolve()) });
});

beforeEach(() => {
  mockedRecordingContext = {
    isScreenRecording: true,
    isWebcamRecording: false,
    isAudioRecording: false,
    isMuted: false,
    clickToRecord: false,
    isRecordingPaused: false,
    setIsRecordingPaused: vi.fn(),
    allowPauseRecording: true,
    webcamMediaStream: { current: webcamStream as unknown as MediaStream },
    isWebcamCapturing: false,
    screenMediaStream: { current: screenStream as unknown as MediaStream },
    isScreenCapturing: true,
    studyHasScreenRecording: true,
    startScreenCapture: vi.fn(),
    startWebcamCapture: vi.fn(),
    retryAudioRecording: vi.fn(),
    entireScreenConfirmationPending: false,
  };
  Object.defineProperty(window, 'innerWidth', { configurable: true, value: 1200 });
  Object.defineProperty(window, 'innerHeight', { configurable: true, value: 800 });
});

afterEach(() => {
  cleanup();
});

afterAll(() => {
  vi.unstubAllGlobals();
});

/** The state of a participant's recordings, from the mocked recording flags. */
function recordingState(): RecordingState {
  const context = mockedRecordingContext;
  const video = (recording: boolean, capturing: boolean) => ({
    expected: recording, recording, capturing, error: null,
  });
  return getRecordingState({
    developmentModeEnabled: false,
    dataCollectionEnabled: true,
    showDevelopmentRecordingError: true,
    isTerminalPage: false,
    isRecordingBlocked: false,
    isRecordingPaused: context.isRecordingPaused,
    isMuted: context.isMuted,
    canRestartCapture: true,
    canRetryMicrophone: false,
    screen: video(context.isScreenRecording, context.isScreenCapturing),
    webcam: video(context.isWebcamRecording, context.isWebcamCapturing),
    microphone: {
      expected: context.isAudioRecording, recording: context.isAudioRecording, available: true, waiting: false, off: false, error: null,
    },
  })!;
}

function controls(state = recordingState()) {
  return <MantineProvider><RecordingControls state={state} /></MantineProvider>;
}

function renderControls(state?: RecordingState) {
  return render(controls(state));
}

const headerButton = () => screen.getByRole('button', { name: /\. (Show|Hide) recording controls$/ });

async function openPanel() {
  const button = headerButton();
  button.getBoundingClientRect = () => ({
    x: 900, y: 10, left: 900, top: 10, right: 1000, bottom: 40, width: 100, height: 30, toJSON: () => ({}),
  });
  fireEvent.click(button);
  return screen.findByRole('dialog', { name: 'Recording controls' });
}

describe('getRecordingLabel', () => {
  test.each([
    [true, false, false, 'Recording screen'],
    [true, true, false, 'Recording screen and webcam'],
    [false, true, true, 'Recording webcam and audio'],
    [true, true, true, 'Recording screen, webcam, and audio'],
    [false, false, false, ''],
  ])('screen=%s webcam=%s audio=%s → %s', (isScreenRecording, isWebcamRecording, isAudioActivelyRecording, label) => {
    expect(getRecordingLabel({
      isScreenRecording, isWebcamRecording, isAudioActivelyRecording, isRecordingPaused: false,
    })).toBe(label);
  });

  test('reports a paused recording', () => {
    expect(getRecordingLabel({
      isScreenRecording: true, isWebcamRecording: true, isAudioActivelyRecording: false, isRecordingPaused: true,
    })).toBe('Recording paused');
  });
});

describe('RecordingControls', () => {
  test('shows an icon in the header for each active recording', () => {
    mockedRecordingContext = { ...mockedRecordingContext, isWebcamRecording: true, isAudioRecording: true };
    renderControls();

    expect(headerButton().getAttribute('aria-label')).toBe('Recording screen, webcam, and audio. Show recording controls');
    expect(screen.getByTestId('recording-icon-screen')).toBeTruthy();
    expect(screen.getByTestId('recording-icon-webcam')).toBeTruthy();
    expect(screen.getByTestId('recording-icon-audio')).toBeTruthy();
  });

  test('shows only the icons for recordings that are running', () => {
    renderControls();
    expect(screen.getByTestId('recording-icon-screen')).toBeTruthy();
    expect(screen.queryByTestId('recording-icon-webcam')).toBeNull();
    expect(screen.queryByTestId('recording-icon-audio')).toBeNull();
  });

  test('opens the panel right under the header button', async () => {
    renderControls();
    const panel = await openPanel();

    expect(headerButton().getAttribute('aria-expanded')).toBe('true');
    expect(panel.style.left).toBe(`${1000 - PANEL_WIDTH}px`);
    expect(panel.style.top).toBe('48px');
  });

  test('keeps the dragged position when the panel is reopened', async () => {
    renderControls();
    const panel = await openPanel();
    panel.getBoundingClientRect = () => ({
      x: 720, y: 48, left: 720, top: 48, right: 1000, bottom: 248, width: PANEL_WIDTH, height: 200, toJSON: () => ({}),
    });
    const handle = screen.getByLabelText('Move recording controls with the arrow keys');

    fireEvent.pointerDown(handle, {
      pointerId: 1, button: 0, clientX: 730, clientY: 55,
    });
    fireEvent.pointerMove(handle, { pointerId: 1, clientX: 110, clientY: 307 });
    fireEvent.pointerUp(handle, { pointerId: 1 });
    expect(panel.style.left).toBe('100px');
    expect(panel.style.top).toBe('300px');

    fireEvent.click(screen.getByRole('button', { name: 'Hide recording controls' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    fireEvent.click(headerButton());

    const reopened = await screen.findByRole('dialog', { name: 'Recording controls' });
    expect(reopened.style.left).toBe('100px');
    expect(reopened.style.top).toBe('300px');
  });

  test('closes from the header button', async () => {
    renderControls();
    await openPanel();
    fireEvent.click(headerButton());
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(headerButton().getAttribute('aria-expanded')).toBe('false');
  });

  test('pauses all recordings from the panel', async () => {
    renderControls();
    await openPanel();

    fireEvent.click(screen.getByRole('button', { name: 'Pause all recordings' }));

    expect(mockedRecordingContext.setIsRecordingPaused).toHaveBeenCalledWith(true);
  });

  test('shows the paused state and resumes from the panel', async () => {
    mockedRecordingContext = {
      ...mockedRecordingContext, isWebcamRecording: true, isAudioRecording: true, isRecordingPaused: true,
    };
    renderControls();
    expect(headerButton().getAttribute('aria-label')).toBe('Recording paused. Show recording controls');
    await openPanel();

    expect(screen.getAllByText('Paused').length).toBeGreaterThanOrEqual(3);
    expect(screen.queryByTestId('audio-waveform')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Resume all recordings' }));
    expect(mockedRecordingContext.setIsRecordingPaused).toHaveBeenCalledWith(false);
  });

  test('swaps both video icons to their slashed variants while paused', async () => {
    mockedRecordingContext = { ...mockedRecordingContext, isWebcamRecording: true };
    const { rerender } = renderControls();
    const panel = await openPanel();

    expect(panel.querySelector('.tabler-icon-screen-share')).toBeTruthy();
    expect(panel.querySelector('.tabler-icon-video')).toBeTruthy();

    mockedRecordingContext = { ...mockedRecordingContext, isRecordingPaused: true };
    rerender(controls());

    expect(screen.getByTestId('recording-icon-screen').classList.contains('tabler-icon-screen-share-off')).toBe(true);
    expect(screen.getByTestId('recording-icon-webcam').classList.contains('tabler-icon-video-off')).toBe(true);
    expect(panel.querySelector('.tabler-icon-screen-share-off')).toBeTruthy();
    expect(panel.querySelector('.tabler-icon-video-off')).toBeTruthy();
  });

  test('pulses the header button border only while paused', () => {
    const { rerender } = renderControls();
    expect(headerButton().className).not.toMatch(/pausedPulse/);

    mockedRecordingContext = { ...mockedRecordingContext, isRecordingPaused: true };
    rerender(controls());
    expect(headerButton().className).toMatch(/pausedPulse/);
  });

  describe('paused reminder', () => {
    beforeEach(() => {
      vi.useFakeTimers();
    });

    afterEach(() => {
      vi.useRealTimers();
    });

    test('opens a reminder tooltip after staying paused, and hides it on resume', () => {
      mockedRecordingContext = { ...mockedRecordingContext, isRecordingPaused: true };
      const { rerender } = renderControls();

      act(() => { vi.advanceTimersByTime(PAUSED_REMINDER_DELAY_MS - 1); });
      expect(screen.queryByText(PAUSED_REMINDER)).toBeNull();
      act(() => { vi.advanceTimersByTime(1); });
      act(() => { vi.runOnlyPendingTimers(); });
      expect(screen.getByText(PAUSED_REMINDER)).toBeTruthy();

      mockedRecordingContext = { ...mockedRecordingContext, isRecordingPaused: false };
      rerender(controls());
      act(() => { vi.runOnlyPendingTimers(); });
      expect(screen.queryByText(PAUSED_REMINDER)).toBeNull();
    });

    test('does not remind while the panel is open', () => {
      mockedRecordingContext = { ...mockedRecordingContext, isRecordingPaused: true };
      renderControls();
      fireEvent.click(headerButton());

      act(() => { vi.advanceTimersByTime(PAUSED_REMINDER_DELAY_MS); });
      act(() => { vi.runOnlyPendingTimers(); });

      expect(screen.queryByText(PAUSED_REMINDER)).toBeNull();
    });
  });

  test('hides the pause button when the study does not allow pausing', async () => {
    mockedRecordingContext = { ...mockedRecordingContext, allowPauseRecording: false };
    renderControls();
    await openPanel();
    expect(screen.queryByRole('button', { name: 'Pause all recordings' })).toBeNull();
  });

  test('shows the microphone level in the header button, next to the mic icon', () => {
    mockedRecordingContext = { ...mockedRecordingContext, isAudioRecording: true };
    renderControls();

    const waveform = screen.getByTestId('audio-waveform');
    expect(headerButton().contains(waveform)).toBe(true);
    expect(screen.getByTestId('recording-icon-audio').nextElementSibling).toBe(waveform);
  });

  test.each([
    ['muted', { isMuted: true }],
    ['paused', { isRecordingPaused: true }],
  ])('hides the microphone level while %s', (_state, overrides) => {
    mockedRecordingContext = { ...mockedRecordingContext, isAudioRecording: true, ...overrides };
    renderControls();
    expect(screen.queryByTestId('audio-waveform')).toBeNull();
  });

  test('reports the microphone status in the panel as text', async () => {
    mockedRecordingContext = { ...mockedRecordingContext, isScreenRecording: false, isAudioRecording: true };
    const { rerender } = renderControls();
    const panel = await openPanel();
    expect(panel.textContent).toContain('MicrophoneRecording');
    expect(panel.querySelector('[data-testid="audio-waveform"]')).toBeNull();

    mockedRecordingContext = { ...mockedRecordingContext, isMuted: true, clickToRecord: true };
    rerender(controls());
    expect(screen.getByText('Hold to talk')).toBeTruthy();
  });

  test('shows the screen preview below the webcam preview', async () => {
    mockedRecordingContext = { ...mockedRecordingContext, isWebcamRecording: true, isWebcamCapturing: true };
    renderControls();
    await openPanel();

    const webcam = screen.getByLabelText('Webcam preview') as HTMLVideoElement;
    const screenPreview = screen.getByLabelText('Screen preview') as HTMLVideoElement;
    expect(screenPreview.srcObject).toBe(screenStream);
    // eslint-disable-next-line no-bitwise
    expect(webcam.compareDocumentPosition(screenPreview) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  test('shows only the previews for recordings that are running', async () => {
    renderControls();
    await openPanel();
    expect(screen.getByLabelText('Screen preview')).toBeTruthy();
    expect(screen.queryByLabelText('Webcam preview')).toBeNull();
  });

  test('covers both previews while paused', async () => {
    mockedRecordingContext = {
      ...mockedRecordingContext, isWebcamRecording: true, isWebcamCapturing: true, isRecordingPaused: true,
    };
    renderControls();
    await openPanel();
    ['Webcam preview', 'Screen preview'].forEach((label) => {
      expect(screen.getByLabelText(label).parentElement?.textContent).toContain('Paused');
    });
  });

  test('leaves a preview empty when its capture is not running', async () => {
    mockedRecordingContext = { ...mockedRecordingContext, isScreenCapturing: false };
    renderControls();
    await openPanel();
    expect((screen.getByLabelText('Screen preview') as HTMLVideoElement).srcObject).toBeNull();
  });

  test('shows the live webcam stream as a preview', async () => {
    mockedRecordingContext = { ...mockedRecordingContext, isWebcamRecording: true, isWebcamCapturing: true };
    renderControls();
    await openPanel();

    const video = screen.getByLabelText('Webcam preview') as HTMLVideoElement;
    expect(video.srcObject).toBe(webcamStream);
  });

  describe('warnings, errors, and waiting', () => {
    const warning: RecordingState = {
      tone: 'warning',
      media: [{ medium: 'screen', status: 'recording' }, { medium: 'webcam', status: 'missing', action: 'restart' }],
      pillText: 'Not recording',
      title: 'Webcam not recording',
      help: 'Development Mode lets you browse without recording.',
    };

    test('shows a missing medium in an orange button and explains it in the panel', async () => {
      renderControls(warning);
      expect(headerButton().getAttribute('aria-label')).toBe('Webcam not recording. Show recording controls');
      expect(headerButton().textContent).toContain('Not recording');
      expect(headerButton().querySelector('.tabler-icon-alert-triangle')).toBeTruthy();
      expect(screen.getByTestId('recording-icon-webcam').classList.contains('tabler-icon-video-off')).toBe(true);

      const panel = await openPanel();
      expect(panel.textContent).toContain('Webcam not recording');
      expect(panel.textContent).toContain('Webcam off');
      expect(panel.textContent).toContain('Development Mode lets you browse without recording.');
      fireEvent.click(screen.getByRole('button', { name: 'Turn on' }));
      expect(mockedRecordingContext.startScreenCapture).toHaveBeenCalled();
    });

    test('asks to confirm a whole-monitor share restarted from the panel', async () => {
      mockedRecordingContext = { ...mockedRecordingContext, entireScreenConfirmationPending: true };
      renderControls({ ...warning, media: [{ medium: 'screen', status: 'missing', action: 'restart' }], title: 'Screen not recording' });
      await openPanel();
      expect(screen.getByTestId('screen-share-preview')).toBeTruthy();
      expect(screen.queryByText('Screen not shared')).toBeNull();
      expect(screen.queryByRole('button', { name: 'Share screen' })).toBeNull();
    });

    test('turns the webcam back on directly in a study without screen recording', async () => {
      mockedRecordingContext = { ...mockedRecordingContext, studyHasScreenRecording: false };
      renderControls({ ...warning, media: [{ medium: 'webcam', status: 'missing', action: 'restart' }] });
      await openPanel();
      fireEvent.click(screen.getByRole('button', { name: 'Turn on' }));
      expect(mockedRecordingContext.startWebcamCapture).toHaveBeenCalled();
      expect(mockedRecordingContext.startScreenCapture).not.toHaveBeenCalled();
    });

    test('shows a participant error in a solid red button without a warning icon, with the error in the panel', async () => {
      renderControls({
        tone: 'error',
        media: [{
          medium: 'screen', status: 'error', error: 'Recording permission denied', action: 'restart',
        }],
        pillText: 'Recording error',
        title: 'Recording error',
        help: null,
      });
      expect(headerButton().textContent).toContain('Recording error');
      expect(headerButton().className).toMatch(/errorPulse/);
      expect(headerButton().querySelector('.tabler-icon-alert-triangle')).toBeNull();

      const panel = await openPanel();
      expect(panel.textContent).toContain('Recording permission denied');
      expect(panel.textContent).toContain('Screen not shared');
      fireEvent.click(screen.getByRole('button', { name: 'Share screen' }));
      expect(mockedRecordingContext.startScreenCapture).toHaveBeenCalled();
    });

    test('retries a blocked audio-only microphone from the panel', async () => {
      renderControls({
        tone: 'error',
        media: [{
          medium: 'microphone', status: 'error', error: 'Your browser blocked the microphone.', action: 'retry',
        }],
        pillText: 'Recording error',
        title: 'Recording error',
        help: null,
      });
      await openPanel();
      fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
      expect(mockedRecordingContext.retryAudioRecording).toHaveBeenCalled();
    });

    test('shows waiting with text only, and no pause button while nothing records', async () => {
      renderControls({
        tone: 'waiting', media: [{ medium: 'microphone', status: 'waiting' }], pillText: 'Waiting', title: 'Waiting for microphone', help: 'Recording starts once you allow access.',
      });
      expect(headerButton().textContent).toContain('Waiting');
      expect(headerButton().querySelector('.tabler-icon-point-filled, .tabler-icon-alert-triangle')).toBeNull();
      await openPanel();
      expect(screen.queryByRole('button', { name: 'Pause all recordings' })).toBeNull();
    });

    test('lists media this page does not record', async () => {
      renderControls({
        tone: 'idle',
        media: [{ medium: 'screen', status: 'off' }, { medium: 'microphone', status: 'off' }],
        pillText: null,
        title: 'Not recording on this page',
        help: 'Recording resumes on the next task that records.',
      });
      expect(headerButton().getAttribute('aria-label')).toBe('Not recording on this page. Show recording controls');
      const panel = await openPanel();
      expect(screen.getAllByText('Not recording')).toHaveLength(2);
      expect(panel.querySelector('video')).toBeNull();
    });
  });
});
