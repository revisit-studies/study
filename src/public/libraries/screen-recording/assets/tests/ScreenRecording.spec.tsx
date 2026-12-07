import { cleanup, render, screen } from '@testing-library/react';
import {
  afterEach, beforeEach, describe, expect, test, vi,
} from 'vitest';
import { MantineProvider } from '@mantine/core';
import ScreenRecordingPermission from '../ScreenRecording';
import type { StimulusParams } from '../../../../../store/types';

const stimulusProps = { setAnswer: vi.fn() } as unknown as StimulusParams<undefined>;

const recordingErrors = vi.hoisted(() => ({
  screenRecordingError: null as string | null,
  audioRecordingError: null as string | null,
}));

vi.mock('../../../../../store/hooks/useRecording', () => ({
  useRecordingContext: () => ({
    studyHasAudioRecording: true,
    studyHasWebcamRecording: false,
    webcamVideoRef: { current: null },
    startScreenCapture: vi.fn(),
    stopScreenCapture: vi.fn(),
    isScreenCapturing: false,
    isAudioCapturing: false,
    isWebcamCapturing: false,
    isMediaCapturing: false,
    screenRecordingError: recordingErrors.screenRecordingError,
    audioRecordingError: recordingErrors.audioRecordingError,
    audioMediaStream: { current: null },
    entireScreenConfirmationPending: false,
    entireScreenCompatibilityMessage: null,
  }),
}));

vi.mock('../../../../../store/hooks/useStudyConfig', () => ({
  useStudyConfig: () => ({ uiConfig: { requireEntireScreen: true } }),
}));

vi.mock('../../../../../store/store', () => ({
  useStoreSelector: (selector: (state: { modes: { dataCollectionEnabled: boolean } }) => unknown) => selector({ modes: { dataCollectionEnabled: true } }),
}));

vi.mock('../../../../../components/interface/RecordingAudioWaveform', () => ({
  RecordingAudioWaveform: () => null,
}));

vi.mock('../../../../../components/interface/ScreenSharePreview', () => ({
  ScreenSharePreview: () => null,
}));

function renderPermission() {
  return (
    <MantineProvider>
      <ScreenRecordingPermission {...stimulusProps} />
    </MantineProvider>
  );
}

describe('ScreenRecordingPermission', () => {
  beforeEach(() => {
    recordingErrors.screenRecordingError = null;
    recordingErrors.audioRecordingError = null;
    vi.stubGlobal('matchMedia', vi.fn(() => ({
      matches: false,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    })));
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  test('keeps one persistent alert region whose lines use the header error color', () => {
    const { rerender } = render(renderPermission());
    const alert = screen.getByRole('alert');
    const lines = () => Array.from(alert.children) as HTMLElement[];
    const update = (screenRecordingError: string | null, audioRecordingError: string | null) => {
      recordingErrors.screenRecordingError = screenRecordingError;
      recordingErrors.audioRecordingError = audioRecordingError;
      rerender(renderPermission());
      expect(screen.getByRole('alert')).toBe(alert);
    };

    expect(alert.textContent).toBe('');

    update('Recording permission denied', null);
    expect(lines().map((line) => line.textContent)).toEqual(['Recording permission denied']);

    update('Recording permission denied', 'Microphone permission denied');
    expect(lines().map((line) => line.textContent)).toEqual(['Recording permission denied', 'Microphone permission denied']);
    lines().forEach((line) => expect(line.style.color).toBe('var(--mantine-color-red-text)'));

    update(null, null);
    expect(alert.textContent).toBe('');
  });
});
