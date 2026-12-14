import {
  render, act, cleanup, waitFor,
} from '@testing-library/react';
import {
  afterEach, beforeEach, describe, expect, test, vi,
} from 'vitest';
import { RecordingAudioWaveform } from '../RecordingAudioWaveform';
import type { StoreState } from '../../../store/types';

// ── stubs for canvas / Web Audio API (not available in jsdom) ─────────────────

const mockCtx = {
  getImageData: vi.fn(() => ({ data: new Uint8ClampedArray(4) })),
  putImageData: vi.fn(),
  clearRect: vi.fn(),
  beginPath: vi.fn(),
  moveTo: vi.fn(),
  lineTo: vi.fn(),
  stroke: vi.fn(),
};

const mockAnalyser = {
  fftSize: 256,
  connect: vi.fn(),
  disconnect: vi.fn(),
  getByteTimeDomainData: vi.fn((arr: Uint8Array) => arr.fill(128)),
};

const mockSource = { connect: vi.fn(), disconnect: vi.fn() };

const mockClose = vi.fn().mockResolvedValue(undefined);
const mockGetUserMedia = vi.fn();
let mockModes = { dataCollectionEnabled: true, developmentModeEnabled: false, dataSharingEnabled: false };

class MockAudioContext {
  state: AudioContextState = 'running';

  createMediaStreamSource = vi.fn(() => mockSource);

  createAnalyser = vi.fn(() => mockAnalyser);

  close = mockClose;
}

vi.mock('@mantine/core', () => ({
  Flex: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));

vi.mock('../../../store/store', () => ({
  useStoreSelector: (selector: (s: StoreState) => unknown) => selector({
    modes: mockModes,
  } as StoreState),
}));

describe('RecordingAudioWaveform', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGetUserMedia.mockResolvedValue({ getTracks: () => [{ stop: vi.fn() }] });
    mockModes = { dataCollectionEnabled: true, developmentModeEnabled: false, dataSharingEnabled: false };
    vi.stubGlobal('AudioContext', vi.fn(MockAudioContext));
    vi.stubGlobal('requestAnimationFrame', vi.fn(() => 1));
    vi.stubGlobal('cancelAnimationFrame', vi.fn());

    // Make canvas.getContext return a workable mock in jsdom
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(mockCtx as unknown as CanvasRenderingContext2D);

    Object.defineProperty(navigator, 'mediaDevices', {
      value: { getUserMedia: mockGetUserMedia },
      configurable: true,
    });
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  test('renders a canvas element', async () => {
    const { container } = await act(async () => render(<RecordingAudioWaveform />));
    expect(container.querySelector('canvas')).not.toBeNull();
  });

  test('calls getUserMedia with audio:true on mount', async () => {
    await act(async () => {
      render(<RecordingAudioWaveform width={60} height={36} fps={30} />);
    });
    expect(mockGetUserMedia).toHaveBeenCalledWith({ audio: true });
  });

  test('shows error message when getUserMedia throws an Error', async () => {
    const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    mockGetUserMedia.mockRejectedValue(new Error('Permission denied'));
    const { container } = await act(async () => render(<RecordingAudioWaveform />));
    // Component logs error to console; canvas still renders
    expect(container.querySelector('canvas')).not.toBeNull();
    expect(consoleSpy).toHaveBeenCalledWith('Error accessing microphone:', expect.any(Error));
    consoleSpy.mockRestore();
  });

  test('shows generic error when a non-Error is thrown', async () => {
    const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    mockGetUserMedia.mockRejectedValue('unexpected string error');
    const { container } = await act(async () => render(<RecordingAudioWaveform />));
    // Component logs error to console; canvas still renders
    expect(container.querySelector('canvas')).not.toBeNull();
    expect(consoleSpy).toHaveBeenCalledWith('Error accessing microphone:', 'unexpected string error');
    consoleSpy.mockRestore();
  });

  test('closes AudioContext on unmount', async () => {
    const { unmount } = await act(async () => render(<RecordingAudioWaveform />));
    await waitFor(() => expect(mockGetUserMedia).toHaveBeenCalled());
    await act(async () => { unmount(); });
    await waitFor(() => expect(mockClose).toHaveBeenCalled());
  });

  test('draw callback executes waveform rendering when RAF fires', async () => {
    // Make RAF invoke the draw callback once with a timestamp > frameInterval
    let rafFired = false;
    vi.stubGlobal('requestAnimationFrame', vi.fn((cb: FrameRequestCallback) => {
      if (!rafFired) {
        rafFired = true;
        cb(100);
      }
      return 1;
    }));

    await act(async () => render(<RecordingAudioWaveform width={60} height={36} fps={30} />));
    await waitFor(() => expect(mockCtx.stroke).toHaveBeenCalled());
  });

  test('setupAudio returns early when canvas context is null', async () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
    // Should render without crashing even when context is unavailable
    const { container } = await act(async () => render(<RecordingAudioWaveform />));
    expect(container.querySelector('canvas')).not.toBeNull();
  });

  test('stops a microphone stream that arrives after unmount', async () => {
    const stop = vi.fn();
    let grant!: (stream: unknown) => void;
    mockGetUserMedia.mockReturnValueOnce(new Promise((resolve) => { grant = resolve; }));
    const { unmount } = render(<RecordingAudioWaveform />);
    unmount();

    await act(async () => { grant({ getTracks: () => [{ stop }] }); });

    expect(stop).toHaveBeenCalledTimes(1);
    expect(AudioContext).not.toHaveBeenCalled();
  });

  test('does not call getUserMedia when data collection is disabled', async () => {
    mockModes = { ...mockModes, dataCollectionEnabled: false };
    await act(async () => {
      render(<RecordingAudioWaveform width={60} height={36} fps={30} />);
    });
    expect(mockGetUserMedia).not.toHaveBeenCalled();
  });
});
