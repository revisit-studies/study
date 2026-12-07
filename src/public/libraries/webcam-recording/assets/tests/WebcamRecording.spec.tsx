import { cleanup, render, screen } from '@testing-library/react';
import {
  afterEach, beforeEach, describe, expect, test, vi,
} from 'vitest';
import { MantineProvider } from '@mantine/core';
import WebcamRecordingPermission from '../WebcamRecording';
import type { StimulusParams } from '../../../../../store/types';

const stimulusProps = { setAnswer: vi.fn() } as unknown as StimulusParams<undefined>;

vi.mock('../../../../../store/hooks/useRecording', () => ({
  useRecordingContext: () => ({
    studyHasAudioRecording: true,
    webcamVideoRef: { current: null },
    startWebcamCapture: vi.fn(),
    stopScreenCapture: vi.fn(),
    isWebcamCapturing: false,
    isAudioCapturing: false,
    screenRecordingError: 'Webcam permission denied',
    audioRecordingError: 'Microphone permission denied',
    audioMediaStream: { current: null },
  }),
}));

vi.mock('../../../../../store/store', () => ({
  useStoreSelector: (selector: (state: { modes: { dataCollectionEnabled: boolean } }) => unknown) => selector({ modes: { dataCollectionEnabled: true } }),
}));

vi.mock('../../../../../components/interface/RecordingAudioWaveform', () => ({
  RecordingAudioWaveform: () => null,
}));

describe('WebcamRecordingPermission', () => {
  beforeEach(() => {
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

  test('shows permission errors in the same theme red as the study header', () => {
    render(
      <MantineProvider>
        <WebcamRecordingPermission {...stimulusProps} />
      </MantineProvider>,
    );

    const alerts = screen.getAllByRole('alert');
    expect(alerts.map((alert) => alert.textContent)).toEqual(['Webcam permission denied', 'Microphone permission denied']);
    alerts.forEach((alert) => expect(alert.style.color).toBe('var(--mantine-color-red-text)'));
  });
});
