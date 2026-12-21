import {
  render, act, cleanup, fireEvent, waitFor,
} from '@testing-library/react';
import {
  afterEach, beforeEach, describe, expect, test, vi,
} from 'vitest';
import { ScreenRecordingReplay } from '../ScreenRecordingReplay';

// ── mutable state ─────────────────────────────────────────────────────────────

let mockIsAnalysis = false;
let mockAssetIdentifier: string | undefined;
let mockStorageEngine: Record<string, ReturnType<typeof vi.fn>> | null = null;
let mockSearchParams = new URLSearchParams();
let mockUpdateReplayRef = vi.fn();
let mockIsPlaying = false;
let mockReplayLayout = 'side-by-side';
const mockSetReplayLayout = vi.fn();
let mockVideoRef: { current: HTMLVideoElement | null } = { current: null };
let mockWebcamVideoRef: { current: HTMLVideoElement | null } = { current: null };

type MockBoxProps = {
  children?: React.ReactNode;
  style?: React.CSSProperties;
  role?: string;
  'aria-label'?: string;
  'data-replay-layout'?: string;
  'data-webcam-size'?: string;
};

function MockBox({
  children, style, role, 'aria-label': ariaLabel, 'data-replay-layout': layout, 'data-webcam-size': webcamSize,
}: MockBoxProps) {
  return <div style={style} role={role} aria-label={ariaLabel} data-replay-layout={layout} data-webcam-size={webcamSize}>{children}</div>;
}

// ── mocks ─────────────────────────────────────────────────────────────────────

vi.mock('react-router', () => ({
  useSearchParams: () => [mockSearchParams, vi.fn()],
}));

vi.mock('@mantine/core', () => ({
  Box: MockBox,
  Flex: ({ children, 'data-replay-layout': layout }: { children?: React.ReactNode; 'data-replay-layout'?: string }) => <div data-replay-layout={layout}>{children}</div>,
  Group: ({ children }: { children?: React.ReactNode }) => <div>{children}</div>,
  SegmentedControl: ({
    data, value, onChange, 'aria-label': ariaLabel,
  }: {
    data: { label: string; value: string }[];
    value: string;
    onChange: (value: string) => void;
    'aria-label'?: string;
  }) => (
    <div role="radiogroup" aria-label={ariaLabel}>
      {data.map((item) => <button type="button" key={item.value} aria-pressed={item.value === value} onClick={() => onChange(item.value)}>{item.label}</button>)}
    </div>
  ),
  Text: ({ children }: { children?: React.ReactNode }) => <span>{children}</span>,
}));

vi.mock('../../../storage/storageEngineHooks', () => ({
  useStorageEngine: () => ({ storageEngine: mockStorageEngine }),
}));

const mockDispatch = vi.fn();
const mockSetAnalysisHasScreenRecording = vi.fn();
const mockSetAnalysisHasWebcamRecording = vi.fn();
const mockSetAnalysisCanPlayScreenRecording = vi.fn();

vi.mock('../../../store/store', () => ({
  useStoreActions: () => ({
    setAnalysisHasScreenRecording: mockSetAnalysisHasScreenRecording,
    setAnalysisHasWebcamRecording: mockSetAnalysisHasWebcamRecording,
    setAnalysisCanPlayScreenRecording: mockSetAnalysisCanPlayScreenRecording,
  }),
  useStoreDispatch: () => mockDispatch,
}));

vi.mock('../../../routes/utils', () => ({
  useCurrentIdentifier: () => 'component1',
}));

vi.mock('../../../store/hooks/useStoredAnswer', () => ({ useStoredAnswer: () => ({ assetIdentifier: mockAssetIdentifier }) }));

vi.mock('../../../store/hooks/useIsAnalysis', () => ({
  useIsAnalysis: () => mockIsAnalysis,
}));

vi.mock('../../../store/hooks/useReplay', () => ({
  useReplayContext: () => ({
    screenVideoRef: mockVideoRef,
    webcamVideoRef: mockWebcamVideoRef,
    updateReplayRef: mockUpdateReplayRef,
    isPlaying: mockIsPlaying,
    replayLayout: mockReplayLayout,
    setReplayLayout: mockSetReplayLayout,
  }),
}));

// ── tests ─────────────────────────────────────────────────────────────────────

describe('ScreenRecordingReplay', () => {
  beforeEach(() => {
    mockIsAnalysis = false;
    mockAssetIdentifier = undefined;
    mockStorageEngine = null;
    mockSearchParams = new URLSearchParams();
    mockUpdateReplayRef = vi.fn();
    mockIsPlaying = false;
    mockReplayLayout = 'side-by-side';
    mockSetReplayLayout.mockClear();
    mockVideoRef = { current: null };
    mockWebcamVideoRef = { current: null };
    mockDispatch.mockClear();
    mockSetAnalysisHasScreenRecording.mockClear();
    mockSetAnalysisHasWebcamRecording.mockClear();
    mockSetAnalysisCanPlayScreenRecording.mockClear();
  });

  afterEach(() => { cleanup(); });

  test('renders without crashing', async () => {
    const { container } = await act(async () => render(<ScreenRecordingReplay />));
    expect(container).toBeDefined();
  });

  test('keeps both video elements mounted for asynchronous URL loading', async () => {
    const { container } = await act(async () => render(<ScreenRecordingReplay />));
    expect(container.querySelectorAll('video')).toHaveLength(2);
  });

  test('dispatches store actions on mount when not in analysis mode', async () => {
    await act(async () => render(<ScreenRecordingReplay />));
    expect(mockDispatch).toHaveBeenCalled();
  });

  test('covers url=null path when participantId is provided', async () => {
    // isAnalysis=true, storageEngine returns null URL → dispatches setAnalysisHasScreenRecording(false)
    mockIsAnalysis = true;
    mockStorageEngine = { getScreenRecordingLookup: vi.fn().mockResolvedValue({ url: null, pending: false }) };
    mockSearchParams = new URLSearchParams({ participantId: 'p1' });
    await act(async () => { render(<ScreenRecordingReplay />); });
    expect(mockDispatch).toHaveBeenCalled();
  });

  test('sets hasScreenRecording true when URL is returned', async () => {
    mockIsAnalysis = true;
    mockStorageEngine = {
      getScreenRecordingLookup: vi.fn().mockResolvedValue({ url: 'http://example.com/video.mp4', pending: false }),
      getWebcamRecordingUrl: vi.fn().mockResolvedValue(null),
    };
    mockSearchParams = new URLSearchParams({ participantId: 'p1' });
    await act(async () => { render(<ScreenRecordingReplay />); });
    expect(mockDispatch).toHaveBeenCalledWith(mockSetAnalysisHasScreenRecording(true));
  });

  test('reports a known pending screen recording without enabling playback', async () => {
    mockIsAnalysis = true;
    mockSearchParams = new URLSearchParams({ participantId: 'p1' });
    mockStorageEngine = {
      getScreenRecordingLookup: vi.fn().mockResolvedValue({ url: null, pending: true }),
      getWebcamRecordingUrl: vi.fn().mockResolvedValue(null),
    };
    const reportPending = vi.fn();

    await act(async () => render(<ScreenRecordingReplay onScreenRecordingPending={reportPending} />));

    expect(reportPending).toHaveBeenCalledWith(true);
    expect(mockSetAnalysisCanPlayScreenRecording).toHaveBeenLastCalledWith(false);
  });

  test('ignores a pending lookup that finishes after switching participants', async () => {
    mockIsAnalysis = true;
    mockSearchParams = new URLSearchParams({ participantId: 'p1' });
    let resolvePrevious!: (recording: { url: null; pending: boolean }) => void;
    mockStorageEngine = {
      getScreenRecordingLookup: vi.fn()
        .mockImplementationOnce(() => new Promise((resolve) => { resolvePrevious = resolve; }))
        .mockResolvedValue({ url: 'http://example.com/current.mp4', pending: false }),
      getWebcamRecordingUrl: vi.fn().mockResolvedValue(null),
    };
    const reportPending = vi.fn();
    const view = render(<ScreenRecordingReplay onScreenRecordingPending={reportPending} />);

    mockSearchParams = new URLSearchParams({ participantId: 'p2' });
    view.rerender(<ScreenRecordingReplay onScreenRecordingPending={reportPending} />);
    await waitFor(() => expect(view.container.querySelector('video')?.src).toBe('http://example.com/current.mp4'));

    await act(async () => { resolvePrevious({ url: null, pending: true }); });
    expect(reportPending).not.toHaveBeenCalledWith(true);
    expect(view.container.querySelector('video')?.src).toBe('http://example.com/current.mp4');
  });

  test('does not clear the replay mount gate while recordings are loading', async () => {
    mockIsAnalysis = true;
    let resolveScreen!: (recording: { url: null; pending: boolean }) => void;
    mockStorageEngine = {
      getScreenRecordingLookup: vi.fn(() => new Promise<{ url: null; pending: boolean }>((resolve) => { resolveScreen = resolve; })),
      getWebcamRecordingUrl: vi.fn().mockResolvedValue(null),
    };
    mockSearchParams = new URLSearchParams({ participantId: 'p1' });

    await act(async () => { render(<ScreenRecordingReplay />); });
    expect(mockSetAnalysisCanPlayScreenRecording).not.toHaveBeenCalled();

    await act(async () => { resolveScreen({ url: null, pending: false }); });
  });

  test('does not load recordings without a participant ID', async () => {
    mockIsAnalysis = true;
    mockStorageEngine = {
      getScreenRecordingLookup: vi.fn().mockResolvedValue({ url: 'http://example.com/video.mp4', pending: false }),
      getWebcamRecordingUrl: vi.fn().mockResolvedValue(null),
    };
    await act(async () => { render(<ScreenRecordingReplay />); });
    expect(mockStorageEngine.getScreenRecordingLookup).not.toHaveBeenCalled();
    expect(mockSetAnalysisCanPlayScreenRecording).toHaveBeenCalledWith(false);
  });

  test('treats a failed screen recording URL lookup as no recording', async () => {
    mockIsAnalysis = true;
    mockStorageEngine = {
      getScreenRecordingLookup: vi.fn().mockRejectedValue(new Error('network error')),
      getWebcamRecordingUrl: vi.fn().mockResolvedValue(null),
    };
    mockSearchParams = new URLSearchParams({ participantId: 'p1' });
    const reportPending = vi.fn();
    await act(async () => { render(<ScreenRecordingReplay onScreenRecordingPending={reportPending} />); });
    expect(reportPending).toHaveBeenLastCalledWith(false);
    expect(mockSetAnalysisHasScreenRecording).toHaveBeenLastCalledWith(false);
    expect(mockSetAnalysisCanPlayScreenRecording).toHaveBeenCalledWith(false);
  });

  test('sets video src and calls updateReplayRef when videoRef.current exists', async () => {
    mockIsAnalysis = true;
    mockStorageEngine = {
      getScreenRecordingLookup: vi.fn().mockResolvedValue({ url: 'http://example.com/video.mp4', pending: false }),
      getWebcamRecordingUrl: vi.fn().mockResolvedValue(null),
    };
    mockSearchParams = new URLSearchParams({ participantId: 'p1' });
    const { container } = await act(async () => render(<ScreenRecordingReplay />));
    const screenVideo = container.querySelectorAll('video')[0];
    await waitFor(() => expect(screenVideo.src).toBe('http://example.com/video.mp4'));
    expect(mockUpdateReplayRef).toHaveBeenCalled();
  });

  test('loads a webcam recording when no screen recording exists', async () => {
    mockIsAnalysis = true;
    mockStorageEngine = {
      getScreenRecordingLookup: vi.fn().mockResolvedValue({ url: null, pending: false }),
      getWebcamRecordingUrl: vi.fn().mockResolvedValue('http://example.com/webcam.webm'),
    };
    mockSearchParams = new URLSearchParams({ participantId: 'p1' });
    const { container } = await act(async () => render(<ScreenRecordingReplay />));
    const webcamVideo = container.querySelectorAll('video')[1];
    await waitFor(() => expect(webcamVideo.src).toBe('http://example.com/webcam.webm'));
    expect(mockDispatch).toHaveBeenCalledWith(mockSetAnalysisHasWebcamRecording(true));
  });

  test('renders a movable webcam-only overlay', async () => {
    mockIsAnalysis = true;
    mockStorageEngine = {
      getScreenRecordingLookup: vi.fn().mockResolvedValue({ url: null, pending: false }),
      getWebcamRecordingUrl: vi.fn().mockResolvedValue('http://example.com/webcam.webm'),
    };
    mockSearchParams = new URLSearchParams({ participantId: 'p1' });
    const view = await act(async () => render(<ScreenRecordingReplay webcamOnly />));

    await waitFor(() => expect(view.container.querySelector('video')?.src).toBe('http://example.com/webcam.webm'));
    const moveHandle = view.getByRole('button', { name: 'Move webcam replay' });
    expect(view.container.querySelector('[data-replay-layout="webcam-only-overlay"]')).not.toBeNull();
    expect(moveHandle.style.cursor).toBe('move');
  });

  test('renders the picture-in-picture webcam as a movable overlay', async () => {
    mockIsAnalysis = true;
    mockReplayLayout = 'picture-in-picture';
    mockStorageEngine = {
      getScreenRecordingLookup: vi.fn().mockResolvedValue({ url: 'http://example.com/video.mp4', pending: false }),
      getWebcamRecordingUrl: vi.fn().mockResolvedValue('http://example.com/webcam.webm'),
    };
    mockSearchParams = new URLSearchParams({ participantId: 'p1' });
    const view = await act(async () => render(<ScreenRecordingReplay />));

    await waitFor(() => expect(view.container.querySelectorAll('video')[1]?.src).toBe('http://example.com/webcam.webm'));
    expect(view.container.querySelector('[data-replay-layout="picture-in-picture-overlay"]')).not.toBeNull();
    expect(view.getByRole('button', { name: 'Move webcam replay' })).toBeDefined();
  });

  test('keeps the webcam source when switching replay layouts', async () => {
    mockIsAnalysis = true;
    mockStorageEngine = {
      getScreenRecordingLookup: vi.fn().mockResolvedValue({ url: 'http://example.com/video.mp4', pending: false }),
      getWebcamRecordingUrl: vi.fn().mockResolvedValue('http://example.com/webcam.webm'),
    };
    mockSearchParams = new URLSearchParams({ participantId: 'p1' });
    const view = await act(async () => render(<ScreenRecordingReplay />));
    const firstWebcam = view.container.querySelectorAll('video')[1];
    await waitFor(() => expect(firstWebcam.src).toBe('http://example.com/webcam.webm'));
    const replayUpdatesBeforeSwitch = mockUpdateReplayRef.mock.calls.length;

    mockReplayLayout = 'picture-in-picture';
    view.rerender(<ScreenRecordingReplay />);
    const pictureInPictureWebcam = view.container.querySelectorAll('video')[1];
    expect(pictureInPictureWebcam.src).toBe('http://example.com/webcam.webm');
    expect(mockUpdateReplayRef).toHaveBeenCalledTimes(replayUpdatesBeforeSwitch + 1);

    mockReplayLayout = 'side-by-side';
    view.rerender(<ScreenRecordingReplay />);
    expect(view.container.querySelectorAll('video')[1].src).toBe('http://example.com/webcam.webm');
  });

  test('allows webcam-top replay to use a smaller size', async () => {
    mockIsAnalysis = true;
    mockReplayLayout = 'webcam-top';
    mockStorageEngine = {
      getScreenRecordingLookup: vi.fn().mockResolvedValue({ url: 'http://example.com/video.mp4', pending: false }),
      getWebcamRecordingUrl: vi.fn().mockResolvedValue('http://example.com/webcam.webm'),
    };
    mockSearchParams = new URLSearchParams({ participantId: 'p1' });
    const view = await act(async () => render(<ScreenRecordingReplay />));

    await waitFor(() => expect(view.container.querySelector('[data-webcam-size="small"]')).not.toBeNull());
    const sizeControl = view.getByRole('radiogroup', { name: 'Webcam size' });
    expect(sizeControl).toBeDefined();
    fireEvent.click(view.getByRole('button', { name: 'Medium' }));
    expect(view.container.querySelector('[data-webcam-size="medium"]')).not.toBeNull();
  });

  test('offers replay layout controls when both recordings exist', async () => {
    mockIsAnalysis = true;
    mockStorageEngine = {
      getScreenRecordingLookup: vi.fn().mockResolvedValue({ url: 'http://example.com/video.mp4', pending: false }),
      getWebcamRecordingUrl: vi.fn().mockResolvedValue('http://example.com/webcam.webm'),
    };
    mockSearchParams = new URLSearchParams({ participantId: 'p1' });
    const view = await act(async () => render(<ScreenRecordingReplay />));

    await waitFor(() => expect(view.container.querySelectorAll('video')[0].src).toBe('http://example.com/video.mp4'));
    expect(view.getByRole('radiogroup', { name: 'Replay layout' })).toBeDefined();
    expect(view.getByRole('button', { name: 'Side by side' })).toBeDefined();
    expect(view.getByRole('button', { name: 'Picture in picture' })).toBeDefined();
    expect(view.getByRole('button', { name: 'Webcam on top' })).toBeDefined();

    fireEvent.click(view.getByRole('button', { name: 'Picture in picture' }));
    expect(mockSetReplayLayout).toHaveBeenCalledWith('picture-in-picture');

    fireEvent.click(view.getByRole('button', { name: 'Webcam on top' }));
    expect(mockSetReplayLayout).toHaveBeenCalledWith('webcam-top');

    fireEvent.click(view.getByRole('button', { name: 'Side by side' }));
    expect(mockSetReplayLayout).toHaveBeenCalledWith('side-by-side');

    mockReplayLayout = 'picture-in-picture';
    view.rerender(<ScreenRecordingReplay />);
    expect(view.container.querySelector('[data-replay-layout]')?.getAttribute('data-replay-layout')).toBe('picture-in-picture');
  });

  test('video border is grey when isPlaying is true', async () => {
    mockIsPlaying = true;
    const { container } = await act(async () => render(<ScreenRecordingReplay />));
    const video = container.querySelector('video');
    expect(video).not.toBeNull();
    expect(video?.style.border).toContain('rgb(204, 204, 204)');
  });
});

test('historical replay loads the recordings referenced by that accepted submission', async () => {
  mockIsAnalysis = true;
  mockAssetIdentifier = 'component1__global_7';
  mockSearchParams = new URLSearchParams('participantId=p1');
  mockStorageEngine = { getScreenRecordingLookup: vi.fn(async () => ({ url: null, pending: false })), getWebcamRecordingUrl: vi.fn(async () => null) };
  render(<ScreenRecordingReplay />);
  await waitFor(() => expect(mockStorageEngine!.getScreenRecordingLookup).toHaveBeenCalledWith('component1__global_7', 'p1'));
  expect(mockStorageEngine.getWebcamRecordingUrl).toHaveBeenCalledWith('component1__global_7', 'p1');
});
