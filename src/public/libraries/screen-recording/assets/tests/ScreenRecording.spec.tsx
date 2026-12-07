import { cleanup, render, screen } from '@testing-library/react';
import {
  afterEach, beforeEach, describe, expect, test, vi,
} from 'vitest';
import { MantineProvider } from '@mantine/core';
import ScreenRecordingPermission from '../ScreenRecording';
import type { StimulusParams } from '../../../../../store/types';

const stimulusProps = { setAnswer: vi.fn() } as unknown as StimulusParams<undefined>;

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
    screenRecordingError: 'Recording permission denied',
    audioRecordingError: 'Microphone permission denied',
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

describe('ScreenRecordingPermission', () => {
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
        <ScreenRecordingPermission {...stimulusProps} />
      </MantineProvider>,
    );

    const alerts = screen.getAllByRole('alert');
    expect(alerts.map((alert) => alert.textContent)).toEqual(['Recording permission denied', 'Microphone permission denied']);
    alerts.forEach((alert) => expect(alert.style.color).toBe('var(--mantine-color-red-text)'));
  });
});
