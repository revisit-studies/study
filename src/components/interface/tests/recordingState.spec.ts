import { describe, expect, test } from 'vitest';
import { getRecordingState, type RecordingStateInput } from '../recordingState';

const off = {
  expected: false, recording: false, capturing: false, error: null,
};

function input(overrides: Partial<RecordingStateInput> = {}): RecordingStateInput {
  return {
    developmentModeEnabled: false,
    dataCollectionEnabled: true,
    showDevelopmentRecordingError: true,
    isTerminalPage: false,
    isRecordingBlocked: false,
    isRecordingPaused: false,
    isMuted: false,
    canRestartCapture: true,
    canRetryMicrophone: false,
    screen: off,
    webcam: off,
    microphone: {
      expected: false, recording: false, available: false, waiting: false, off: false, error: null,
    },
    ...overrides,
  };
}

const missingScreenAndWebcam = {
  screen: { ...off, expected: true },
  webcam: { ...off, expected: true },
};

describe('getRecordingState', () => {
  test('returns nothing when no medium applies to this page', () => {
    expect(getRecordingState(input())).toBeNull();
  });

  test('names every missing medium and explains Development Mode', () => {
    expect(getRecordingState(input({ ...missingScreenAndWebcam, developmentModeEnabled: true }))).toMatchObject({
      tone: 'warning',
      pillText: 'Not recording',
      title: 'Screen and webcam not recording',
      help: 'Development Mode lets you browse without recording. Participants can’t continue this task until it records.',
    });
  });

  test('lists what this task would record in Demo Mode, with nothing to turn on', () => {
    const state = getRecordingState(input({
      ...missingScreenAndWebcam,
      dataCollectionEnabled: false,
      canRestartCapture: false,
      microphone: {
        expected: true, recording: false, available: false, waiting: false, off: false, error: null,
      },
    }));
    expect(state).toMatchObject({
      tone: 'warning',
      title: 'Not recording in Demo Mode',
      help: 'This task records the screen, webcam, and microphone while collecting data. Demo Mode doesn’t record.',
    });
    expect(state?.media.every((medium) => !medium.action)).toBe(true);
  });

  test('shows a participant error over media that still record', () => {
    expect(getRecordingState(input({
      screen: { ...off, expected: true, error: 'Recording permission denied' },
      microphone: {
        expected: true, recording: true, available: true, waiting: false, off: false, error: null,
      },
    }))).toMatchObject({
      tone: 'error',
      pillText: 'Recording error',
      media: [
        {
          medium: 'screen', status: 'error', error: 'Recording permission denied', action: 'restart',
        },
        { medium: 'microphone', status: 'recording' },
      ],
    });
  });

  test('does not warn participants about media they have not been asked for yet', () => {
    expect(getRecordingState(input(missingScreenAndWebcam))).toBeNull();
  });

  test('reports paused and muted recordings', () => {
    const recordingMicrophone = {
      expected: true, recording: true, available: true, waiting: false, off: false, error: null,
    };
    expect(getRecordingState(input({ microphone: recordingMicrophone, isMuted: true }))).toMatchObject({
      tone: 'recording', pillText: null, media: [{ medium: 'microphone', status: 'muted' }],
    });
    expect(getRecordingState(input({ microphone: recordingMicrophone, isRecordingPaused: true }))).toMatchObject({
      tone: 'paused', title: 'Recording paused', media: [{ medium: 'microphone', status: 'paused' }],
    });
  });
});
