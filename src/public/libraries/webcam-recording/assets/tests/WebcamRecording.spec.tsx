import { act, cleanup, render, screen } from '@testing-library/react';
import {
  afterEach, beforeEach, describe, expect, test, vi,
} from 'vitest';
import { MantineProvider } from '@mantine/core';
import WebcamRecordingPermission from '../WebcamRecording';
import type { StimulusParams } from '../../../../../store/types';

const stimulusProps = { setAnswer: vi.fn() } as unknown as StimulusParams<undefined>;

const recording = vi.hoisted(() => ({
  isWebcamCapturing: false,
  isAudioCapturing: false,
  audioMediaStream: { current: null as MediaStream | null },
  webcamRecordingError: null as string | null,
  audioRecordingError: null as string | null,
}));

vi.mock('../../../../../store/hooks/useRecording', () => ({
  useRecordingContext: () => ({
    studyHasAudioRecording: true,
    webcamVideoRef: { current: null },
    startWebcamCapture: vi.fn(),
    stopScreenCapture: vi.fn(),
    ...recording,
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
    vi.clearAllMocks();
    recording.isWebcamCapturing = false;
    recording.isAudioCapturing = false;
    recording.audioMediaStream.current = null;
    recording.webcamRecordingError = null;
    recording.audioRecordingError = null;
    vi.stubGlobal('matchMedia', vi.fn(() => ({
      matches: false,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    })));
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  test('keeps one persistent alert region whose lines use the header error color', () => {
    const { rerender } = render(renderPermission());
    const alert = screen.getByRole('alert');
    const lines = () => Array.from(alert.children) as HTMLElement[];
    const update = (webcamRecordingError: string | null, audioRecordingError: string | null) => {
      recording.webcamRecordingError = webcamRecordingError;
      recording.audioRecordingError = audioRecordingError;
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

  test('checks sound from the replacement microphone while webcam capture stays on', () => {
    const connect = vi.fn();
    const createMediaStreamSource = vi.fn(() => ({ connect, disconnect: vi.fn() }));
    const close = vi.fn(async () => {});
    vi.stubGlobal('AudioContext', class {
      createMediaStreamSource = createMediaStreamSource;

      close = close;

      createAnalyser() {
        return {
          frequencyBinCount: 1,
          disconnect: vi.fn(),
          getByteFrequencyData: (data: Uint8Array) => { data[0] = 1; },
        };
      }
    });
    let checkSound: FrameRequestCallback | undefined;
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation((callback) => {
      checkSound = callback;
      return 1;
    });

    recording.isWebcamCapturing = true;
    recording.isAudioCapturing = true;
    recording.audioMediaStream.current = {} as MediaStream;
    const { rerender } = render(renderPermission());
    act(() => { checkSound!(0); });
    expect(stimulusProps.setAnswer).toHaveBeenLastCalledWith(expect.objectContaining({ status: true }));

    recording.isAudioCapturing = false;
    recording.audioMediaStream.current = null;
    rerender(renderPermission());
    expect(close).toHaveBeenCalledOnce();
    expect(stimulusProps.setAnswer).toHaveBeenLastCalledWith(expect.objectContaining({ status: false }));

    recording.isAudioCapturing = true;
    const replacement = {} as MediaStream;
    recording.audioMediaStream.current = replacement;
    rerender(renderPermission());
    expect(createMediaStreamSource).toHaveBeenLastCalledWith(replacement);
    act(() => { checkSound!(0); });
    expect(stimulusProps.setAnswer).toHaveBeenLastCalledWith(expect.objectContaining({ status: true }));
  });
});
