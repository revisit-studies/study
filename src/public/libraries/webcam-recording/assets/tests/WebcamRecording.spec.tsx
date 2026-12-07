import { cleanup, render, screen } from '@testing-library/react';
import {
  afterEach, beforeEach, describe, expect, test, vi,
} from 'vitest';
import { MantineProvider } from '@mantine/core';
import WebcamRecordingPermission from '../WebcamRecording';
import type { StimulusParams } from '../../../../../store/types';

const stimulusProps = { setAnswer: vi.fn() } as unknown as StimulusParams<undefined>;

const recordingErrors = vi.hoisted(() => ({
  screenRecordingError: null as string | null,
  audioRecordingError: null as string | null,
}));

vi.mock('../../../../../store/hooks/useRecording', () => ({
  useRecordingContext: () => ({
    studyHasAudioRecording: true,
    webcamVideoRef: { current: null },
    startWebcamCapture: vi.fn(),
    stopScreenCapture: vi.fn(),
    isWebcamCapturing: false,
    isAudioCapturing: false,
    screenRecordingError: recordingErrors.screenRecordingError,
    audioRecordingError: recordingErrors.audioRecordingError,
    audioMediaStream: { current: null },
  }),
}));

vi.mock('../../../../../store/store', () => ({
  useStoreSelector: (selector: (state: { modes: { dataCollectionEnabled: boolean } }) => unknown) => selector({ modes: { dataCollectionEnabled: true } }),
}));

vi.mock('../../../../../components/interface/RecordingAudioWaveform', () => ({
  RecordingAudioWaveform: () => null,
}));

function renderPermission() {
  return (
    <MantineProvider>
      <WebcamRecordingPermission {...stimulusProps} />
    </MantineProvider>
  );
}

describe('WebcamRecordingPermission', () => {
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

  test('announces permission errors in one alert region using the header error color', () => {
    const { rerender } = render(renderPermission());

    expect(screen.getByRole('alert').textContent).toBe('');

    recordingErrors.screenRecordingError = 'Recording permission denied';
    recordingErrors.audioRecordingError = 'Microphone permission denied';
    rerender(renderPermission());

    const alert = screen.getByRole('alert');
    const lines = Array.from(alert.children) as HTMLElement[];
    expect(lines.map((line) => line.textContent)).toEqual(['Recording permission denied', 'Microphone permission denied']);
    lines.forEach((line) => expect(line.style.color).toBe('var(--mantine-color-red-text)'));
  });
});
