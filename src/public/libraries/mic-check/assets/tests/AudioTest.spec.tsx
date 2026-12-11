import { ReactNode } from 'react';
import { act, cleanup, render } from '@testing-library/react';
import {
  afterEach, beforeEach, describe, expect, test, vi,
} from 'vitest';
import { AudioTest } from '../AudioTest';
import type { StimulusParams } from '../../../../../store/types';

const mockClose = vi.fn();
const mockGetUserMedia = vi.fn();
const MockMediaRecorder = vi.fn();

class MockAudioContext {
  state = 'running';

  close = mockClose;

  createMediaStreamSource = vi.fn(() => ({ connect: vi.fn() }));

  createAnalyser = vi.fn(() => ({ frequencyBinCount: 4, getByteFrequencyData: vi.fn() }));
}

vi.mock('@mantine/core', () => ({
  Box: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  Title: ({ children }: { children: ReactNode }) => <h1>{children}</h1>,
}));
vi.mock('../../../../../store/store', () => ({
  useStoreSelector: (selector: (state: { modes: { dataCollectionEnabled: boolean } }) => unknown) => selector({ modes: { dataCollectionEnabled: true } }),
}));
vi.mock('../../../../../store/hooks/useRecording', () => ({
  useRecordingContext: () => ({ isWaitingForAudioRecording: false }),
}));
vi.mock('../../../../../components/interface/RecordingAudioWaveform', () => ({ RecordingAudioWaveform: () => null }));

const props = { setAnswer: vi.fn(), parameters: undefined } as unknown as StimulusParams<undefined>;

function microphoneStream() {
  const track = { stop: vi.fn() };
  return { track, stream: { getTracks: () => [track] } };
}

describe('AudioTest', () => {
  beforeEach(() => {
    vi.stubGlobal('AudioContext', MockAudioContext);
    vi.stubGlobal('MediaRecorder', MockMediaRecorder);
    vi.stubGlobal('requestAnimationFrame', vi.fn(() => 1));
    vi.stubGlobal('cancelAnimationFrame', vi.fn());
    Object.defineProperty(navigator, 'mediaDevices', { value: { getUserMedia: mockGetUserMedia }, configurable: true });
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    vi.clearAllMocks();
  });

  test('releases the microphone when the participant leaves the page', async () => {
    const { track, stream } = microphoneStream();
    mockGetUserMedia.mockResolvedValueOnce(stream);
    const { unmount } = render(<AudioTest {...props} />);
    await act(async () => { /* let the microphone request resolve */ });

    unmount();

    expect(track.stop).toHaveBeenCalledTimes(1);
    expect(mockClose).toHaveBeenCalledTimes(1);
    expect(MockMediaRecorder).not.toHaveBeenCalled();
  });

  test('stops a microphone stream that arrives after the participant left', async () => {
    const { track, stream } = microphoneStream();
    let grant!: (value: unknown) => void;
    mockGetUserMedia.mockReturnValueOnce(new Promise((resolve) => { grant = resolve; }));
    const { unmount } = render(<AudioTest {...props} />);
    unmount();

    await act(async () => { grant(stream); });

    expect(track.stop).toHaveBeenCalledTimes(1);
  });
});
