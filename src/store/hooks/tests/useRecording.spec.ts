import React from 'react';
import {
  renderHook, act, cleanup, waitFor, render, screen, fireEvent,
} from '@testing-library/react';
import {
  afterEach, beforeEach, describe, expect, test, vi,
} from 'vitest';
import { MantineProvider } from '@mantine/core';
import * as recordingHooks from '../useRecording';
import { useRecording, useRecordingContext } from '../useRecording';
import type { StoreState } from '../../types';
import { audioSegmentIndexKey, audioSegmentKey, type AudioSegmentIndex } from '../../audioSegments';
import ScreenRecordingPermission from '../../../public/libraries/screen-recording/assets/ScreenRecording';
import WebcamRecordingPermission from '../../../public/libraries/webcam-recording/assets/WebcamRecording';

const mockAssetOwner = vi.hoisted(() => ({ trialAssetEntry: undefined as { identifier: string; key: string } | undefined }));

// ── mutable state ─────────────────────────────────────────────────────────────

let mockRecordingConfig = {
  studyHasScreenRecording: false,
  hasRecordingPermissionStep: false,
  isAfterRecordingPermission: false,
  studyHasAudioRecording: false,
  studyHasWebcamRecording: false,
  currentComponentHasAudioRecording: false,
  currentComponentHasScreenRecording: false,
  currentComponentHasWebcamRecording: false,
  currentComponentHasClickToRecord: false,
  currentComponentAllowsPauseRecording: false,
};
let mockCurrentComponent = 'intro';
let mockIdentifier = 'intro_0';
let mockGlobalStoreEnabled = false;
let mockRequireEntireScreen = false;
let mockCompleted = false;
let mockGlobalRevision = 0;
let mockGlobalStoreSubmitting = false;
let mockGlobalStorePendingRevision = 0;
let mockStorageEngine: Record<string, ReturnType<typeof vi.fn>> | null = null;
let mockStoredAnswer: { endTime: number } | null = null;
let mockModes = { dataCollectionEnabled: true, developmentModeEnabled: false, dataSharingEnabled: false };
const mockRecorderStartAudioStates: boolean[][] = [];
const mockRecorderInstances: MockMediaRecorder[] = [];

// ── media mocks ────────────────────────────────────────────────────────────────

const mockTrackFactory = () => ({
  stop: vi.fn(),
  enabled: true,
  readyState: 'live',
  addEventListener: vi.fn(),
  removeEventListener: vi.fn(),
  clone: vi.fn(() => mockTrackFactory()),
});

class MockMediaStream {
  _tracks: ReturnType<typeof mockTrackFactory>[];

  constructor(tracks: ReturnType<typeof mockTrackFactory>[] = [mockTrackFactory()]) {
    this._tracks = tracks;
  }

  getTracks = vi.fn(() => this._tracks);

  getVideoTracks = vi.fn(() => this._tracks);

  getAudioTracks = vi.fn(() => this._tracks);

  addTrack = vi.fn();

  removeTrack = vi.fn();
}

class MockMediaRecorder {
  stream: MockMediaStream;

  mimeType = 'video/webm';

  state = 'inactive';

  private _listeners: Record<string, ((event: Partial<{ data: Blob }>) => void)> = {};

  constructor(s: MockMediaStream) {
    this.stream = s;
    mockRecorderInstances.push(this);
  }

  start = vi.fn(() => {
    mockRecorderStartAudioStates.push(this.stream.getAudioTracks().map((track) => track.enabled));
    this.state = 'recording';
    this._listeners.start?.({});
  });

  stop = vi.fn(() => {
    this.state = 'inactive';
    this._listeners.stop?.({});
  });

  addEventListener = vi.fn((event: string, handler: (event: Partial<{ data: Blob }>) => void) => {
    this._listeners[event] = handler;
  });

  triggerEvent(event: string, data?: Blob) {
    this._listeners[event]?.({ data });
  }
}

vi.hoisted(() => {
  Object.defineProperty(window, 'matchMedia', {
    writable: true,
    value: (query: string) => ({
      matches: false,
      media: query,
      onchange: null,
      addListener: () => {},
      removeListener: () => {},
      addEventListener: () => {},
      removeEventListener: () => {},
      dispatchEvent: () => false,
    }),
  });
});

function renderWithMantine(ui: React.ReactElement) {
  return render(React.createElement(MantineProvider, null, ui));
}

// ── module mocks ───────────────────────────────────────────────────────────────

vi.mock('../useStudyConfig', () => ({
  useStudyConfig: () => ({
    globalVariables: mockGlobalStoreEnabled ? { budget: { initialValue: 100 } } : undefined,
    uiConfig: {
      recordScreenFPS: undefined, recordAudio: false, recordWebcam: false, requireEntireScreen: mockRequireEntireScreen,
    },
    sequence: {
      id: 'root', order: 'fixed', components: ['intro', 'end'], skip: [],
    },
  }),
}));

vi.mock('../../../routes/utils', () => ({
  useCurrentComponent: () => mockCurrentComponent,
  useCurrentIdentifier: () => mockIdentifier,
}));

vi.mock('../../../storage/storageEngineHooks', () => ({
  useStorageEngine: () => {
    if (mockStorageEngine) {
      const { saveAudioRecording } = mockStorageEngine;
      mockStorageEngine.createAudioRecordingWriter ??= vi.fn(() => ({
        save: saveAudioRecording,
        track: (pending: Promise<unknown>) => pending,
      }));
    }
    return { storageEngine: mockStorageEngine };
  },
}));

vi.mock('../useRecordingConfig', () => ({
  useRecordingConfig: () => mockRecordingConfig,
}));

vi.mock('../useStoredAnswer', () => ({
  useStoredAnswer: () => mockStoredAnswer,
}));

vi.mock('../useIsAnalysis', () => ({
  useIsAnalysis: () => false,
}));

vi.mock('../../store', async () => ({
  StudyStoreContext: (await vi.importActual<typeof React>('react')).createContext(mockAssetOwner),
  useStoreSelector: (selector: (s: StoreState) => unknown) => selector({
    modes: mockModes,
    completed: mockCompleted,
    globalStoreRevision: mockGlobalRevision,
    globalStoreSubmitting: mockGlobalStoreSubmitting,
    globalStorePendingRevision: mockGlobalStorePendingRevision,
  } as StoreState),
}));

// ── lifecycle ──────────────────────────────────────────────────────────────────

beforeEach(() => {
  mockRecordingConfig = {
    studyHasScreenRecording: false,
    hasRecordingPermissionStep: false,
    isAfterRecordingPermission: false,
    studyHasAudioRecording: false,
    studyHasWebcamRecording: false,
    currentComponentHasAudioRecording: false,
    currentComponentHasScreenRecording: false,
    currentComponentHasWebcamRecording: false,
    currentComponentHasClickToRecord: false,
    currentComponentAllowsPauseRecording: false,
  };
  mockCurrentComponent = 'intro';
  mockIdentifier = 'intro_0';
  mockGlobalStoreEnabled = false;
  mockRequireEntireScreen = false;
  mockAssetOwner.trialAssetEntry = undefined;
  mockCompleted = false;
  mockGlobalRevision = 0;
  mockGlobalStoreSubmitting = false;
  mockGlobalStorePendingRevision = 0;
  mockStorageEngine = null;
  mockStoredAnswer = null;
  mockModes = { dataCollectionEnabled: true, developmentModeEnabled: false, dataSharingEnabled: false };
  mockRecorderStartAudioStates.length = 0;
  mockRecorderInstances.length = 0;

  vi.stubGlobal('MediaStream', MockMediaStream);
  vi.stubGlobal('MediaRecorder', MockMediaRecorder);
  vi.stubGlobal('navigator', {
    mediaDevices: {
      getUserMedia: vi.fn().mockResolvedValue(new MockMediaStream()),
      getDisplayMedia: vi.fn().mockResolvedValue(new MockMediaStream()),
    },
  });
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

// ── basic tests ────────────────────────────────────────────────────────────────

describe('useRecording', () => {
  test('returns expected properties', () => {
    const { result } = renderHook(() => useRecording());
    expect(result.current).toBeDefined();
    expect(typeof result.current.startScreenCapture).toBe('function');
    expect(typeof result.current.stopScreenCapture).toBe('function');
    expect(typeof result.current.startScreenRecording).toBe('function');
    expect(typeof result.current.stopScreenRecording).toBe('function');
  });

  test('initial state has recording flags false', () => {
    const { result } = renderHook(() => useRecording());
    expect(result.current.isScreenRecording).toBe(false);
    expect(result.current.isAudioRecording).toBe(false);
    expect(result.current.isWebcamRecording).toBe(false);
    expect(result.current.isScreenCapturing).toBe(false);
    expect(result.current.isWebcamCapturing).toBe(false);
  });

  test('initial screenRecordingError is null', () => {
    const { result } = renderHook(() => useRecording());
    expect(result.current.screenRecordingError).toBeNull();
  });

  test('isMuted starts as false when clickToRecord is false', () => {
    const { result } = renderHook(() => useRecording());
    expect(result.current.isMuted).toBe(false);
  });

  test('setIsMuted is a function', () => {
    const { result } = renderHook(() => useRecording());
    expect(typeof result.current.setIsMuted).toBe('function');
  });

  test('isRejected starts as false', () => {
    const { result } = renderHook(() => useRecording());
    expect(result.current.isRejected).toBe(false);
  });

  test('studyHasScreenRecording reflects config', () => {
    const { result } = renderHook(() => useRecording());
    expect(result.current.studyHasScreenRecording).toBe(false);
  });

  test('stopScreenCapture can be called with null refs without crashing', () => {
    const { result } = renderHook(() => useRecording());
    act(() => { result.current.stopScreenCapture(); });
    expect(result.current.isScreenCapturing).toBe(false);
    expect(result.current.isScreenRecording).toBe(false);
  });

  test('stopScreenRecording can be called with null recorder without crashing', () => {
    const { result } = renderHook(() => useRecording());
    act(() => { result.current.stopScreenRecording(); });
    expect(result.current.isScreenRecording).toBe(false);
  });

  test('startScreenRecording returns early when no audio/screen recording enabled', () => {
    const { result } = renderHook(() => useRecording());
    act(() => { result.current.startScreenRecording('trial_0'); });
    expect(result.current.isScreenRecording).toBe(false);
  });

  test('setIsMuted changes isMuted state', () => {
    const { result } = renderHook(() => useRecording());
    act(() => { result.current.setIsMuted(true); });
    expect(result.current.isMuted).toBe(true);
  });
});

// ── startScreenCapture tests ───────────────────────────────────────────────────

// startScreenCapture fires an internal async function (captureFn) without returning
// the promise. Use waitFor to poll until the state updates settle.

describe('useRecording startScreenCapture', () => {
  test.each([
    ['tab', 'browser', 'live', /tab or window/],
    ['window', 'window', 'live', /tab or window/],
    ['ended', undefined, 'ended', /sharing has stopped/],
  ])('rejects %s capture for a whole-monitor study', async (_kind, surface, readyState, message) => {
    mockRequireEntireScreen = true;
    mockRecordingConfig.studyHasScreenRecording = true;
    mockRecordingConfig.currentComponentHasScreenRecording = true;
    const track = { ...mockTrackFactory(), readyState, getSettings: () => ({ displaySurface: surface }) };
    vi.mocked(navigator.mediaDevices.getDisplayMedia).mockResolvedValueOnce(new MockMediaStream([track]) as unknown as MediaStream);
    const { result } = renderHook(() => useRecording());

    act(() => { result.current.startScreenCapture(); });

    await waitFor(() => expect(result.current.screenRecordingError).toMatch(message));
    expect(track.stop).toHaveBeenCalledOnce();
    expect(result.current.hasActiveScreenCapture()).toBe(false);
  });

  test('records an unreported surface only after confirmation of each share', async () => {
    mockRequireEntireScreen = true;
    mockRecordingConfig.studyHasScreenRecording = true;
    mockRecordingConfig.currentComponentHasScreenRecording = true;
    mockAssetOwner.trialAssetEntry = { identifier: mockIdentifier, key: 'this-visit' };
    mockStorageEngine = { saveScreenRecording: vi.fn(async () => {}) };
    const screenStream = () => new MockMediaStream([
      { ...mockTrackFactory(), readyState: 'live', getSettings: () => ({}) } as ReturnType<typeof mockTrackFactory>,
    ]) as unknown as MediaStream;
    vi.mocked(navigator.mediaDevices.getDisplayMedia).mockImplementation(async () => screenStream());
    const { result, rerender } = renderHook(() => useRecording());

    expect(result.current.entireScreenCompatibilityMessage).toMatch(/cannot verify .* confirm it in the preview/);
    act(() => { result.current.startScreenCapture(); });
    await waitFor(() => expect(result.current.entireScreenConfirmationPending).toBe(true));
    expect(result.current.hasActiveScreenCapture()).toBe(false);
    expect(result.current.isScreenRecording).toBe(false);
    act(() => { result.current.confirmEntireScreen(); });
    await waitFor(() => expect(result.current.isScreenRecording).toBe(true));
    expect(result.current.getVisitEntireScreenVerification()).toBe('participant-confirmed');

    act(() => { result.current.stopScreenCapture(); });
    mockIdentifier = 'second_0';
    mockAssetOwner.trialAssetEntry = { identifier: mockIdentifier, key: 'next-visit' };
    rerender();
    act(() => { result.current.startScreenCapture(); });
    await waitFor(() => expect(result.current.entireScreenConfirmationPending).toBe(true));
    expect(result.current.hasActiveScreenCapture()).toBe(false);
    expect(result.current.isScreenRecording).toBe(false);
    act(() => { result.current.confirmEntireScreen(); });
    await waitFor(() => expect(result.current.isScreenRecording).toBe(true));
    expect(result.current.getVisitEntireScreenVerification()).toBe('participant-confirmed');
  });

  test('verifies a live monitor and releases the gate in Development Mode', async () => {
    mockRequireEntireScreen = true;
    mockRecordingConfig.studyHasScreenRecording = true;
    mockRecordingConfig.currentComponentHasScreenRecording = true;
    const track = { ...mockTrackFactory(), readyState: 'live', getSettings: () => ({ displaySurface: 'monitor' }) };
    vi.mocked(navigator.mediaDevices.getDisplayMedia).mockResolvedValueOnce(new MockMediaStream([track]) as unknown as MediaStream);
    const { result, rerender } = renderHook(() => useRecording());

    expect(result.current.requiresScreenCapture).toBe(true);
    act(() => { result.current.startScreenCapture(); });
    await waitFor(() => expect(result.current.hasActiveScreenCapture()).toBe(true));
    expect(result.current.entireScreenConfirmationPending).toBe(false);
    expect(navigator.mediaDevices.getDisplayMedia).toHaveBeenCalledWith(expect.objectContaining({
      video: expect.objectContaining({ displaySurface: 'monitor' }),
    }));
    expect(vi.mocked(navigator.mediaDevices.getDisplayMedia).mock.calls[0][0]).not.toHaveProperty('preferCurrentTab');

    track.readyState = 'ended';
    expect(result.current.hasActiveScreenCapture()).toBe(false);
    mockModes.developmentModeEnabled = true;
    rerender();
    expect(result.current.requiresScreenCapture).toBe(false);
  });

  test('waits for a dynamic task to resolve before requiring screen capture', () => {
    mockRecordingConfig.studyHasScreenRecording = true;
    mockRecordingConfig.currentComponentHasScreenRecording = true;
    mockCurrentComponent = '__dynamicLoading';
    const { result, rerender } = renderHook(() => useRecording());

    expect(result.current.requiresScreenCapture).toBe(false);
    expect(result.current.isRecordingBlocked).toBe(false);

    mockCurrentComponent = 'trial';
    rerender();
    expect(result.current.isRecordingBlocked).toBe(true);
  });

  test('success path: sets isScreenCapturing, isAudioCapturing, isMediaCapturing', async () => {
    mockRecordingConfig = {
      ...mockRecordingConfig,
      studyHasScreenRecording: true,
      studyHasAudioRecording: true,
    };
    const { result } = renderHook(() => useRecording());
    act(() => { result.current.startScreenCapture(); });
    await waitFor(() => {
      expect(result.current.isScreenCapturing).toBe(true);
      expect(result.current.isAudioCapturing).toBe(true);
      expect(result.current.isMediaCapturing).toBe(true);
      expect(result.current.isMicrophonePermissionGranted).toBe(true);
    });
  });

  test('does not stop the persistent microphone track when audio is disabled on one screen trial', async () => {
    mockRecordingConfig = {
      ...mockRecordingConfig,
      studyHasScreenRecording: true,
      studyHasAudioRecording: true,
      currentComponentHasScreenRecording: true,
      currentComponentHasAudioRecording: true,
    };
    const micStream = new MockMediaStream();
    mockStorageEngine = { saveScreenRecording: vi.fn(async () => {}), saveAudioRecording: vi.fn(async () => {}) };
    vi.mocked(navigator.mediaDevices.getUserMedia)
      .mockResolvedValueOnce(micStream as unknown as MediaStream);
    const { result, rerender } = renderHook(() => useRecording());

    act(() => { result.current.startScreenCapture(); });
    await waitFor(() => expect(result.current.isMediaCapturing).toBe(true));
    await waitFor(() => expect(result.current.isAudioRecording).toBe(true));

    mockCurrentComponent = 'audio-disabled';
    mockRecordingConfig = {
      ...mockRecordingConfig,
      currentComponentHasAudioRecording: false,
      currentComponentHasScreenRecording: true,
    };
    act(() => { rerender(); });

    expect(micStream.getTracks()[0].stop).not.toHaveBeenCalled();
  });

  test('restores capture after Strict Mode effect replay', async () => {
    mockRecordingConfig = {
      ...mockRecordingConfig,
      studyHasScreenRecording: true,
    };
    const wrapper = ({ children }: { children: React.ReactNode }) => React.createElement(
      React.StrictMode,
      null,
      children,
    );
    const { result } = renderHook(() => useRecording(), { wrapper });

    act(() => { result.current.startScreenCapture(); });

    await waitFor(() => expect(result.current.isScreenCapturing).toBe(true));
  });

  test('audio-only: getUserMedia called, isAudioCapturing true, isScreenCapturing false', async () => {
    mockRecordingConfig = {
      ...mockRecordingConfig,
      studyHasScreenRecording: false,
      isAfterRecordingPermission: false,
      studyHasAudioRecording: true,
    };
    const { result } = renderHook(() => useRecording());
    act(() => { result.current.startScreenCapture(); });
    await waitFor(() => {
      expect(result.current.isAudioCapturing).toBe(true);
    });
    expect(result.current.isScreenCapturing).toBe(false);
  });

  test('error path: sets screenRecordingError on getDisplayMedia rejection (covers catch block)', async () => {
    mockRecordingConfig = { ...mockRecordingConfig, studyHasScreenRecording: true };
    vi.mocked(navigator.mediaDevices.getDisplayMedia).mockRejectedValue(new Error('denied'));
    const { result } = renderHook(() => useRecording());
    act(() => { result.current.startScreenCapture(); });
    await waitFor(() => {
      expect(result.current.screenRecordingError).toBe('Recording permission denied');
    });
  });

  test('webcam-only capture does not request display media', async () => {
    mockRecordingConfig = {
      ...mockRecordingConfig,
      studyHasWebcamRecording: true,
      currentComponentHasWebcamRecording: true,
    };
    mockStorageEngine = { saveWebcamRecording: vi.fn(async () => {}) };
    const { result } = renderHook(() => useRecording());

    act(() => { result.current.startWebcamCapture(); });

    await waitFor(() => expect(result.current.isWebcamCapturing).toBe(true));
    expect(result.current.isScreenCapturing).toBe(false);
    expect(navigator.mediaDevices.getDisplayMedia).not.toHaveBeenCalled();
  });

  test('stops an already-granted screen stream when webcam permission is denied', async () => {
    mockRecordingConfig = {
      ...mockRecordingConfig,
      studyHasScreenRecording: true,
      studyHasWebcamRecording: true,
    };
    const screenStream = new MockMediaStream();
    vi.mocked(navigator.mediaDevices.getDisplayMedia).mockResolvedValue(screenStream as unknown as MediaStream);
    vi.mocked(navigator.mediaDevices.getUserMedia).mockRejectedValue(new Error('denied'));
    const { result } = renderHook(() => useRecording());

    act(() => { result.current.startScreenCapture(); });
    await waitFor(() => expect(result.current.webcamRecordingError).toBe('Recording permission denied'));
    expect(screenStream.getTracks()[0].stop).toHaveBeenCalled();
  });

  test('stops an acquired screen stream when webcam permission is still pending', async () => {
    mockRecordingConfig = {
      ...mockRecordingConfig,
      studyHasScreenRecording: true,
      studyHasWebcamRecording: true,
    };
    const screenStream = new MockMediaStream();
    let resolveWebcam: ((stream: MediaStream) => void) | undefined;
    vi.mocked(navigator.mediaDevices.getDisplayMedia).mockResolvedValue(screenStream as unknown as MediaStream);
    vi.mocked(navigator.mediaDevices.getUserMedia).mockImplementationOnce(() => new Promise<MediaStream>((resolve) => {
      resolveWebcam = resolve;
    }));
    const { result } = renderHook(() => useRecording());

    act(() => { result.current.startScreenCapture(); });
    await waitFor(() => expect(screenStream.getTracks()[0].addEventListener).toHaveBeenCalledWith('ended', expect.any(Function)));

    const endedHandler = screenStream.getTracks()[0].addEventListener.mock.calls[0][1] as () => void;
    act(() => { endedHandler(); });
    resolveWebcam?.(new MockMediaStream() as unknown as MediaStream);

    await waitFor(() => expect(result.current.isScreenCapturing).toBe(false));
    expect(screenStream.getTracks()[0].stop).toHaveBeenCalled();
  });

  test('releases capture when webcam permission arrives after the participant times out', async () => {
    mockRecordingConfig = { ...mockRecordingConfig, studyHasScreenRecording: true, studyHasWebcamRecording: true };
    const screenStream = new MockMediaStream();
    const webcamStream = new MockMediaStream();
    const webcamGrant = Promise.withResolvers<MediaStream>();
    vi.mocked(navigator.mediaDevices.getDisplayMedia).mockResolvedValueOnce(screenStream as unknown as MediaStream);
    vi.mocked(navigator.mediaDevices.getUserMedia).mockReturnValueOnce(webcamGrant.promise);
    const { result, rerender } = renderHook(() => useRecording());

    act(() => { result.current.startScreenCapture(); });
    await waitFor(() => expect(navigator.mediaDevices.getUserMedia).toHaveBeenCalledOnce());

    mockCurrentComponent = '__timedOut';
    mockIdentifier = '__timedOut___timedOut';
    rerender();
    expect(screenStream._tracks[0].stop).toHaveBeenCalledOnce();

    await act(async () => { webcamGrant.resolve(webcamStream as unknown as MediaStream); });
    expect(webcamStream._tracks[0].stop).toHaveBeenCalledOnce();
    expect(result.current.isMediaCapturing).toBe(false);
    expect(result.current.isRejected).toBe(false);
  });

  test.each([
    ['screen', 0, 'screenRecordingError', 'Screen sharing stopped.'],
    ['webcam', 1, 'webcamRecordingError', 'Your webcam stopped.'],
    ['microphone', 2, 'audioRecordingError', 'Your microphone stopped.'],
  ] as const)('reports a %s that stops during the study and preserves the other streams', async (medium, index, errorKey, message) => {
    mockRecordingConfig = {
      ...mockRecordingConfig,
      studyHasScreenRecording: true,
      studyHasWebcamRecording: true,
      studyHasAudioRecording: true,
    };
    const streams = [new MockMediaStream(), new MockMediaStream(), new MockMediaStream()];
    vi.mocked(navigator.mediaDevices.getDisplayMedia).mockResolvedValue(streams[0] as unknown as MediaStream);
    vi.mocked(navigator.mediaDevices.getUserMedia)
      .mockResolvedValueOnce(streams[1] as unknown as MediaStream)
      .mockResolvedValueOnce(streams[2] as unknown as MediaStream);
    const { result } = renderHook(() => useRecording());

    act(() => { result.current.startScreenCapture(); });
    await waitFor(() => expect(result.current.isMediaCapturing).toBe(true));
    const ended = streams[index].getTracks()[0].addEventListener.mock.calls.find(([event]) => event === 'ended')![1] as () => void;
    act(() => { ended(); });

    expect(result.current[errorKey]).toBe(message);
    expect(result.current.isScreenCapturing).toBe(medium !== 'screen');
    expect(result.current.isWebcamCapturing).toBe(medium !== 'webcam');
    expect(result.current.isAudioCapturing).toBe(medium !== 'microphone');
    streams.forEach((stream, streamIndex) => {
      expect(stream.getTracks()[0].stop).toHaveBeenCalledTimes(Number(streamIndex === index));
    });
  });

  test('preserves webcam capture across a dynamic task after optional screen loss', async () => {
    mockRecordingConfig = {
      ...mockRecordingConfig,
      studyHasScreenRecording: true,
      studyHasWebcamRecording: true,
      currentComponentHasWebcamRecording: true,
    };
    mockStorageEngine = { saveWebcamRecording: vi.fn(async () => {}) };
    const firstScreen = new MockMediaStream();
    const secondScreen = new MockMediaStream();
    vi.mocked(navigator.mediaDevices.getDisplayMedia)
      .mockResolvedValueOnce(firstScreen as unknown as MediaStream)
      .mockResolvedValueOnce(secondScreen as unknown as MediaStream);
    const { result, rerender } = renderHook(() => useRecording());

    act(() => { result.current.startScreenCapture(); });
    await waitFor(() => expect(result.current.isWebcamRecording).toBe(true));
    const webcamRecorder = mockRecorderInstances[0];
    const ended = firstScreen.getTracks()[0].addEventListener.mock.calls.find(([event]) => event === 'ended')![1] as () => void;
    act(() => { ended(); });

    expect(result.current.isRejected).toBe(false);
    expect(webcamRecorder.stop).not.toHaveBeenCalled();

    mockIdentifier = 'dynamic_loading';
    mockCurrentComponent = '__dynamicLoading';
    mockRecordingConfig.currentComponentHasScreenRecording = true;
    rerender();
    expect(result.current.isRejected).toBe(false);
    expect(result.current.isWebcamCapturing).toBe(true);

    mockIdentifier = 'dynamic_webcam';
    mockCurrentComponent = 'webcam-only';
    mockRecordingConfig.currentComponentHasScreenRecording = false;
    rerender();
    await waitFor(() => expect(result.current.isWebcamRecording).toBe(true));
    expect(result.current.isRecordingBlocked).toBe(false);
    expect(navigator.mediaDevices.getUserMedia).toHaveBeenCalledOnce();
  });

  test('releases the healthy webcam when losing a required screen ends the participant session', async () => {
    mockRecordingConfig = {
      ...mockRecordingConfig, studyHasScreenRecording: true, studyHasWebcamRecording: true, currentComponentHasScreenRecording: true,
    };
    mockStorageEngine = { saveScreenRecording: vi.fn(async () => {}) };
    const screenStream = new MockMediaStream();
    const webcam = new MockMediaStream();
    vi.mocked(navigator.mediaDevices.getDisplayMedia).mockResolvedValue(screenStream as unknown as MediaStream);
    vi.mocked(navigator.mediaDevices.getUserMedia).mockResolvedValue(webcam as unknown as MediaStream);
    const { result } = renderHook(() => useRecording());

    act(() => { result.current.startScreenCapture(); });
    await waitFor(() => expect(result.current.isWebcamCapturing).toBe(true));
    await waitFor(() => expect(result.current.isScreenRecording).toBe(true));
    const ended = screenStream.getTracks()[0].addEventListener.mock.calls.find(([event]) => event === 'ended')![1] as () => void;
    act(() => { ended(); });

    expect(result.current.isRejected).toBe(true);
    expect(result.current.isMediaCapturing).toBe(false);
    expect(result.current.screenRecordingError).toBe('Screen sharing stopped.');
    expect(webcam.getTracks()[0].stop).toHaveBeenCalledOnce();
  });

  test('preserves the current clip and records a replacement microphone on the next task', async () => {
    mockModes.developmentModeEnabled = true;
    mockRecordingConfig = {
      ...mockRecordingConfig,
      studyHasScreenRecording: true,
      studyHasAudioRecording: true,
      currentComponentHasScreenRecording: true,
      currentComponentHasAudioRecording: true,
    };
    mockStorageEngine = { saveScreenRecording: vi.fn(async () => {}), saveAudioRecording: vi.fn(async () => {}) };
    const firstMic = new MockMediaStream();
    const secondMic = new MockMediaStream();
    vi.mocked(navigator.mediaDevices.getUserMedia)
      .mockResolvedValueOnce(firstMic as unknown as MediaStream)
      .mockResolvedValueOnce(secondMic as unknown as MediaStream);
    const { result, rerender } = renderHook(() => useRecording());

    act(() => { result.current.startScreenCapture(); });
    await waitFor(() => expect(result.current.isAudioRecording).toBe(true));
    const originalScreenRecorder = mockRecorderInstances[0];
    const ended = firstMic.getTracks()[0].addEventListener.mock.calls.find(([event]) => event === 'ended')![1] as () => void;
    act(() => { ended(); });

    expect(result.current.isScreenRecording).toBe(true);
    expect(originalScreenRecorder.stop).not.toHaveBeenCalled();
    act(() => { result.current.startScreenCapture(); });
    await waitFor(() => expect(result.current.isAudioCapturing).toBe(true));
    expect(result.current.resumesNextTask.microphone).toBe(true);
    expect(originalScreenRecorder.stop).not.toHaveBeenCalled();
    expect(mockRecorderInstances).toHaveLength(2);

    mockIdentifier = 'next_0';
    mockCurrentComponent = 'next';
    rerender();
    await waitFor(() => expect(result.current.isAudioRecording).toBe(true));
    expect(navigator.mediaDevices.getDisplayMedia).toHaveBeenCalledOnce();
    expect(originalScreenRecorder.stop).toHaveBeenCalledOnce();
    expect(mockRecorderInstances[2].stream.getTracks()).toContain(secondMic.getTracks()[0]);
  });

  test('does not start overlapping capture requests', async () => {
    mockRecordingConfig = { ...mockRecordingConfig, studyHasScreenRecording: true };
    let resolveCapture: ((stream: MediaStream) => void) | undefined;
    vi.mocked(navigator.mediaDevices.getDisplayMedia).mockImplementation(() => new Promise<MediaStream>((resolve) => {
      resolveCapture = resolve;
    }));
    const { result } = renderHook(() => useRecording());

    act(() => {
      result.current.startScreenCapture();
      result.current.startScreenCapture();
    });
    expect(navigator.mediaDevices.getDisplayMedia).toHaveBeenCalledOnce();
    await act(async () => { resolveCapture?.(new MockMediaStream() as unknown as MediaStream); });
  });

  test('cleans up persistent capture on unmount', async () => {
    mockRecordingConfig = { ...mockRecordingConfig, studyHasScreenRecording: true };
    const screenStream = new MockMediaStream();
    vi.mocked(navigator.mediaDevices.getDisplayMedia).mockResolvedValue(screenStream as unknown as MediaStream);
    const { result, unmount } = renderHook(() => useRecording());
    act(() => { result.current.startScreenCapture(); });
    await waitFor(() => expect(result.current.isMediaCapturing).toBe(true));
    unmount();
    expect(screenStream.getTracks()[0].stop).toHaveBeenCalled();
  });

  test('initializes the persistent microphone track with the current mute state', async () => {
    mockRecordingConfig = {
      ...mockRecordingConfig,
      studyHasScreenRecording: true,
      studyHasAudioRecording: true,
      currentComponentHasClickToRecord: true,
    };
    const micStream = new MockMediaStream();
    vi.mocked(navigator.mediaDevices.getUserMedia).mockResolvedValue(micStream as unknown as MediaStream);
    const { result } = renderHook(() => useRecording());
    act(() => { result.current.startScreenCapture(); });
    await waitFor(() => expect(result.current.isAudioCapturing).toBe(true));
    expect(micStream.getAudioTracks()[0].enabled).toBe(false);
  });

  test('stops screen and webcam streams when required microphone permission is denied', async () => {
    mockRecordingConfig = {
      ...mockRecordingConfig,
      studyHasScreenRecording: true,
      studyHasWebcamRecording: true,
      studyHasAudioRecording: true,
    };
    const screenStream = new MockMediaStream();
    const webcamStream = new MockMediaStream();
    vi.mocked(navigator.mediaDevices.getDisplayMedia).mockResolvedValue(screenStream as unknown as MediaStream);
    vi.mocked(navigator.mediaDevices.getUserMedia)
      .mockResolvedValueOnce(webcamStream as unknown as MediaStream)
      .mockRejectedValueOnce(new Error('denied'));
    const { result } = renderHook(() => useRecording());

    act(() => { result.current.startScreenCapture(); });
    await waitFor(() => expect(result.current.audioRecordingError).toBe('Microphone permission denied'));
    // The microphone message alone explains the failure.
    expect(result.current.screenRecordingError).toBeNull();
    expect(result.current.isMediaCapturing).toBe(false);
    expect(screenStream.getTracks()[0].stop).toHaveBeenCalled();
    expect(webcamStream.getTracks()[0].stop).toHaveBeenCalled();
  });

  test('blames the webcam when only the webcam request fails', async () => {
    mockRecordingConfig = {
      ...mockRecordingConfig,
      studyHasScreenRecording: true,
      studyHasWebcamRecording: true,
    };
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.mocked(navigator.mediaDevices.getDisplayMedia).mockResolvedValue(new MockMediaStream() as unknown as MediaStream);
    vi.mocked(navigator.mediaDevices.getUserMedia).mockRejectedValueOnce(new Error('denied'));
    const { result } = renderHook(() => useRecording());

    act(() => { result.current.startScreenCapture(); });

    await waitFor(() => expect(result.current.webcamRecordingError).toBe('Recording permission denied'));
    expect(result.current.screenRecordingError).toBeNull();
  });

  test('a late microphone denial from a canceled capture leaves the newer capture running', async () => {
    mockRecordingConfig = {
      ...mockRecordingConfig,
      studyHasScreenRecording: true,
      studyHasAudioRecording: true,
    };
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const firstScreen = new MockMediaStream();
    const secondScreen = new MockMediaStream();
    let rejectFirstMicrophone!: (error: Error) => void;
    vi.mocked(navigator.mediaDevices.getDisplayMedia)
      .mockResolvedValueOnce(firstScreen as unknown as MediaStream)
      .mockResolvedValueOnce(secondScreen as unknown as MediaStream);
    vi.mocked(navigator.mediaDevices.getUserMedia)
      .mockReturnValueOnce(new Promise((_, reject) => { rejectFirstMicrophone = reject; }))
      .mockResolvedValueOnce(new MockMediaStream() as unknown as MediaStream);
    const { result } = renderHook(() => useRecording());

    act(() => { result.current.startScreenCapture(); });
    await waitFor(() => expect(navigator.mediaDevices.getUserMedia).toHaveBeenCalledTimes(1));
    // The participant stops the first share while its microphone prompt is still open.
    act(() => { result.current.stopScreenCapture(); });
    await act(async () => { await new Promise((resolve) => { setTimeout(resolve, 0); }); });
    act(() => { result.current.startScreenCapture(); });
    await waitFor(() => expect(result.current.isMediaCapturing).toBe(true));

    await act(async () => { rejectFirstMicrophone(new Error('denied')); });

    expect(result.current.isMediaCapturing).toBe(true);
    expect(result.current.audioRecordingError).toBeNull();
    expect(result.current.screenRecordingError).toBeNull();
    expect(secondScreen.getTracks()[0].stop).not.toHaveBeenCalled();
    expect(firstScreen.getTracks()[0].stop).toHaveBeenCalled();
  });

  test('starts a click-to-record trial muted even if the prior component was not muted', async () => {
    mockRecordingConfig = {
      ...mockRecordingConfig,
      studyHasScreenRecording: true,
      studyHasAudioRecording: true,
      currentComponentHasScreenRecording: true,
      currentComponentHasAudioRecording: true,
    };
    const micStream = new MockMediaStream();
    vi.mocked(navigator.mediaDevices.getUserMedia).mockResolvedValue(micStream as unknown as MediaStream);
    mockStorageEngine = {
      saveScreenRecording: vi.fn(async () => {}),
      saveAudioRecording: vi.fn(async () => {}),
    };
    vi.stubGlobal('AudioContext', class {
      createAnalyser() {
        return {
          fftSize: 0,
          smoothingTimeConstant: 0,
          getFloatTimeDomainData: vi.fn(),
        };
      }

      createMediaStreamSource() {
        return { connect: vi.fn() };
      }

      close = vi.fn(async () => {});
    });
    const { result, rerender } = renderHook(() => useRecording());
    act(() => { result.current.startScreenCapture(); });
    await waitFor(() => expect(result.current.isMediaCapturing).toBe(true));

    mockIdentifier = 'pushToTalk_1';
    mockRecordingConfig = {
      ...mockRecordingConfig,
      currentComponentHasClickToRecord: true,
    };
    act(() => { rerender(); });
    await waitFor(() => expect(result.current.isMuted).toBe(true));
    act(() => { result.current.startScreenRecording('trial_0'); });

    expect(micStream.getAudioTracks()[0].enabled).toBe(false);
    expect(mockRecorderStartAudioStates.some((states) => states.includes(false))).toBe(true);
  });
});

// ── startScreenRecording tests ─────────────────────────────────────────────────

describe('useRecording startScreenRecording after startScreenCapture', () => {
  test('startScreenRecording returns early when screenMediaStream is null', () => {
    // audio recording enabled but no startScreenCapture → screenMediaStream is null
    mockRecordingConfig = {
      ...mockRecordingConfig,
      currentComponentHasScreenRecording: true,
    };
    const { result } = renderHook(() => useRecording());
    act(() => { result.current.startScreenRecording('trial_0'); });
    expect(result.current.isScreenRecording).toBe(false);
  });

  test('startScreenRecording after startScreenCapture starts the recorder', async () => {
    mockRecordingConfig = {
      ...mockRecordingConfig,
      studyHasScreenRecording: true,
      studyHasAudioRecording: true,
      currentComponentHasScreenRecording: true,
      currentComponentHasAudioRecording: true,
    };
    mockStorageEngine = {
      saveScreenRecording: vi.fn(async () => {}),
      saveAudioRecording: vi.fn(async () => {}),
    };
    const { result } = renderHook(() => useRecording());
    // First, start screen capture to set screenMediaStream
    act(() => { result.current.startScreenCapture(); });
    await waitFor(() => { expect(result.current.isMediaCapturing).toBe(true); });
    // Now start screen recording (screenMediaStream is set)
    act(() => { result.current.startScreenRecording('trial_0'); });
    expect(result.current.isScreenRecording).toBe(true);
    expect(result.current.isAudioRecording).toBe(true);
  });

  test('startScreenRecording screen-only (no audio): uses audio stop handler for audio', async () => {
    mockRecordingConfig = {
      ...mockRecordingConfig,
      studyHasScreenRecording: true,
      studyHasAudioRecording: false,
      currentComponentHasScreenRecording: true,
      currentComponentHasAudioRecording: false,
    };
    mockStorageEngine = { saveScreenRecording: vi.fn(async () => {}) };
    const { result } = renderHook(() => useRecording());
    act(() => { result.current.startScreenCapture(); });
    await waitFor(() => { expect(result.current.isMediaCapturing).toBe(true); });
    act(() => { result.current.startScreenRecording('trial_0'); });
    expect(result.current.isScreenRecording).toBe(true);
  });

  test('starts a separate webcam recorder for webcam-only trials', async () => {
    mockRecordingConfig = {
      ...mockRecordingConfig,
      studyHasWebcamRecording: true,
      currentComponentHasWebcamRecording: true,
    };
    mockStorageEngine = { saveWebcamRecording: vi.fn(async () => {}) };
    const { result } = renderHook(() => useRecording());

    act(() => { result.current.startWebcamCapture(); });
    await waitFor(() => expect(result.current.isMediaCapturing).toBe(true));
    await waitFor(() => expect(result.current.isWebcamRecording).toBe(true));

    act(() => { result.current.stopScreenRecording(); });
    expect(result.current.isWebcamRecording).toBe(false);
  });

  test('starts screen, webcam, and audio recording together', async () => {
    mockRecordingConfig = {
      ...mockRecordingConfig,
      studyHasScreenRecording: true,
      studyHasAudioRecording: true,
      studyHasWebcamRecording: true,
      currentComponentHasScreenRecording: true,
      currentComponentHasAudioRecording: true,
      currentComponentHasWebcamRecording: true,
      currentComponentHasClickToRecord: false,
    };
    const micStream = new MockMediaStream();
    mockStorageEngine = {
      saveScreenRecording: vi.fn(async () => {}),
      saveAudioRecording: vi.fn(async () => {}),
      saveWebcamRecording: vi.fn(async () => {}),
    };
    vi.mocked(navigator.mediaDevices.getUserMedia)
      .mockResolvedValueOnce(new MockMediaStream() as unknown as MediaStream)
      .mockResolvedValueOnce(micStream as unknown as MediaStream);
    const { result } = renderHook(() => useRecording());

    act(() => { result.current.startScreenCapture(); });
    await waitFor(() => expect(result.current.isMediaCapturing).toBe(true));
    await waitFor(() => {
      expect(result.current.isScreenRecording).toBe(true);
      expect(result.current.isWebcamRecording).toBe(true);
      expect(result.current.isAudioRecording).toBe(true);
    });
    expect(micStream.getAudioTracks()[0].enabled).toBe(true);
  });
});

// ── stopScreenCapture with populated refs ──────────────────────────────────────

describe('useRecording stopScreenCapture with refs populated', () => {
  test('stopScreenCapture cleans up all refs and resets state', async () => {
    mockRecordingConfig = {
      ...mockRecordingConfig,
      studyHasScreenRecording: true,
      studyHasAudioRecording: true,
      currentComponentHasScreenRecording: true,
      currentComponentHasAudioRecording: true,
    };
    mockStorageEngine = {
      saveScreenRecording: vi.fn(async () => {}),
      saveAudioRecording: vi.fn(async () => {}),
    };
    const { result } = renderHook(() => useRecording());
    act(() => { result.current.startScreenCapture(); });
    await waitFor(() => { expect(result.current.isMediaCapturing).toBe(true); });
    act(() => { result.current.startScreenRecording('trial_0'); });
    // Now call stopScreenCapture — refs have values → covers cleanup branches
    act(() => { result.current.stopScreenCapture(); });
    expect(result.current.isScreenCapturing).toBe(false);
    expect(result.current.isScreenRecording).toBe(false);
    expect(result.current.isAudioRecording).toBe(false);
    expect(result.current.isMediaCapturing).toBe(false);
  });
});

// ── stopAudioRecording tests ───────────────────────────────────────────────────

describe('useRecording audio recording effect', () => {
  test('a completed global-store session cannot restart audio on an earlier answered trial', async () => {
    mockGlobalStoreEnabled = true;
    mockCompleted = true;
    mockStoredAnswer = { endTime: 100 };
    mockRecordingConfig = { ...mockRecordingConfig, studyHasAudioRecording: true, currentComponentHasAudioRecording: true };
    mockStorageEngine = { saveAudioRecording: vi.fn(async () => {}) };
    const { result } = renderHook(() => useRecording());
    await act(async () => {});
    expect(navigator.mediaDevices.getUserMedia).not.toHaveBeenCalled();
    expect(result.current.isAudioRecording).toBe(false);
  });

  test.each([false, true])('completion stops active audio or discards a pending microphone request (pending=%s)', async (pending) => {
    mockGlobalStoreEnabled = true;
    mockRecordingConfig = { ...mockRecordingConfig, studyHasAudioRecording: true, currentComponentHasAudioRecording: true };
    mockStorageEngine = { saveAudioRecording: vi.fn(async () => {}) };
    const stream = new MockMediaStream();
    let resolve!: (value: MediaStream) => void;
    vi.mocked(navigator.mediaDevices.getUserMedia).mockReturnValue(new Promise((done) => { resolve = done; }));
    const { result, rerender } = renderHook(() => useRecording());
    if (!pending) await act(async () => { resolve(stream as unknown as MediaStream); });
    mockCompleted = true;
    rerender();
    if (pending) await act(async () => { resolve(stream as unknown as MediaStream); });
    expect(stream.getTracks()[0].stop).toHaveBeenCalled();
    expect(result.current.isAudioRecording).toBe(false);
    if (pending) expect(mockRecorderStartAudioStates).toHaveLength(0);
  });

  test('audio recording effect triggers startAudioRecording when conditions met', async () => {
    mockRecordingConfig = {
      ...mockRecordingConfig,
      studyHasScreenRecording: false,
      isAfterRecordingPermission: false,
      studyHasAudioRecording: true,
      currentComponentHasAudioRecording: true,
    };
    mockStorageEngine = { saveAudioRecording: vi.fn(async () => {}) };
    const { result } = renderHook(() => useRecording());
    // Effect fires on mount with currentComponentHasAudioRecording=true, storageEngine set
    await act(async () => { /* let effects settle */ });
    // getUserMedia was called for audio recording
    expect(vi.mocked(navigator.mediaDevices.getUserMedia)).toHaveBeenCalled();
    expect(result.current.isAudioRecording).toBe(true);
  });

  test.each([false, true])('completion stops active or pending persistent screen capture (pending=%s)', async (pending) => {
    mockGlobalStoreEnabled = true;
    mockRecordingConfig = { ...mockRecordingConfig, studyHasScreenRecording: true, currentComponentHasScreenRecording: true };
    mockStorageEngine = { saveScreenRecording: vi.fn(async () => {}) };
    const stream = new MockMediaStream();
    let resolve!: (value: MediaStream) => void;
    vi.mocked(navigator.mediaDevices.getDisplayMedia).mockReturnValue(new Promise((done) => { resolve = done; }));
    const { result, rerender } = renderHook(() => useRecording());
    act(() => { result.current.startScreenCapture(); });
    if (!pending) await act(async () => { resolve(stream as unknown as MediaStream); });
    mockCompleted = true;
    rerender();
    if (pending) await act(async () => { resolve(stream as unknown as MediaStream); });
    expect(stream.getTracks()[0].stop).toHaveBeenCalled();
    expect(result.current.isScreenCapturing).toBe(false);
    expect(result.current.isScreenRecording).toBe(false);
    const requests = vi.mocked(navigator.mediaDevices.getDisplayMedia).mock.calls.length;
    act(() => { result.current.startScreenCapture(); });
    expect(navigator.mediaDevices.getDisplayMedia).toHaveBeenCalledTimes(requests);
  });

  test('audio effect stopAudioRecording called when currentComponentHasAudioRecording turns false', async () => {
    mockStorageEngine = { saveAudioRecording: vi.fn(async () => {}) };
    // Start with audio enabled
    mockRecordingConfig = {
      ...mockRecordingConfig,
      studyHasAudioRecording: true,
      currentComponentHasAudioRecording: true,
    };
    const { result, rerender } = renderHook(() => useRecording());
    await act(async () => { /* let effects settle */ });
    // Now disable audio → effect re-fires with currentComponentHasAudioRecording=false
    mockRecordingConfig = { ...mockRecordingConfig, currentComponentHasAudioRecording: false };
    await act(async () => { rerender(); });
    expect(result.current.isAudioRecording).toBe(false);
    // Permission stays known after leaving an audio trial so the header can show audio is off.
    expect(result.current.isMicrophonePermissionGranted).toBe(true);
  });

  test('audio-only microphone permission is cleared when a later request is denied', async () => {
    mockStorageEngine = { saveAudioRecording: vi.fn(async () => {}) };
    mockRecordingConfig = {
      ...mockRecordingConfig,
      studyHasAudioRecording: true,
      currentComponentHasAudioRecording: true,
    };
    const { result, rerender } = renderHook(() => useRecording());
    expect(result.current.isMicrophonePermissionGranted).toBe(false);
    await act(async () => { /* let effects settle */ });
    expect(result.current.isMicrophonePermissionGranted).toBe(true);

    mockRecordingConfig = { ...mockRecordingConfig, currentComponentHasAudioRecording: false };
    await act(async () => { rerender(); });
    expect(result.current.isMicrophonePermissionGranted).toBe(true);

    vi.mocked(navigator.mediaDevices.getUserMedia).mockRejectedValueOnce(new Error('denied'));
    vi.spyOn(console, 'error').mockImplementation(() => {});
    mockRecordingConfig = { ...mockRecordingConfig, currentComponentHasAudioRecording: true };
    await act(async () => { rerender(); });
    expect(result.current.audioStatus).toBe('denied');
    expect(result.current.isMicrophonePermissionGranted).toBe(false);
  });

  describe('blocked microphone in audio-only studies', () => {
    const blockedMessage = 'Your browser blocked the microphone. Click the icon next to the address bar, allow the microphone for this site, then click Try again.';
    const stillBlockedMessage = 'Your microphone is still blocked. Allow it from the icon next to the address bar, then click Try again.';
    const denied = () => new DOMException('Permission denied', 'NotAllowedError');

    beforeEach(() => {
      mockStorageEngine = { saveAudioRecording: vi.fn(async () => {}) };
      mockCurrentComponent = 'trial';
      mockIdentifier = 'trial_1';
      mockRecordingConfig = {
        ...mockRecordingConfig,
        studyHasAudioRecording: true,
        currentComponentHasAudioRecording: true,
      };
      vi.spyOn(console, 'error').mockImplementation(() => {});
    });

    test('holds submission while the first request is pending, then records', async () => {
      let grant!: (stream: MediaStream) => void;
      vi.mocked(navigator.mediaDevices.getUserMedia).mockReturnValueOnce(new Promise((resolve) => { grant = resolve; }));
      const { result } = renderHook(() => useRecording());
      await act(async () => { /* let effects settle */ });
      expect(result.current.isWaitingForAudioRecording).toBe(true);
      expect(result.current.isAudioRequestPending).toBe(true);
      expect(result.current.isMicrophoneBlocked).toBe(false);

      await act(async () => { grant(new MockMediaStream() as unknown as MediaStream); });

      expect(result.current.isWaitingForAudioRecording).toBe(false);
      expect(result.current.isAudioRequestPending).toBe(false);
      expect(result.current.isAudioRecording).toBe(true);
    });

    test('blocks the trial until a retry gets the microphone', async () => {
      vi.mocked(navigator.mediaDevices.getUserMedia).mockRejectedValueOnce(denied());
      const { result } = renderHook(() => useRecording());
      await act(async () => { /* let effects settle */ });
      expect(result.current.isMicrophoneBlocked).toBe(true);
      expect(result.current.isWaitingForAudioRecording).toBe(true);
      expect(result.current.audioRecordingError).toBe(blockedMessage);

      await act(async () => { result.current.retryAudioRecording(); });

      expect(result.current.isMicrophoneBlocked).toBe(false);
      expect(result.current.isWaitingForAudioRecording).toBe(false);
      expect(result.current.isAudioRecording).toBe(true);
      expect(result.current.audioRecordingError).toBeNull();
    });

    test('lets Development Mode retry a failed microphone without blocking the trial', async () => {
      mockModes.developmentModeEnabled = true;
      vi.mocked(navigator.mediaDevices.getUserMedia).mockRejectedValueOnce(denied());
      const { result } = renderHook(() => useRecording());
      await act(async () => { /* let effects settle */ });
      expect(result.current.isMicrophoneBlocked).toBe(false);
      expect(result.current.canRetryAudioRecording).toBe(true);

      await act(async () => { result.current.retryAudioRecording(); });

      expect(result.current.isAudioRecording).toBe(true);
      expect(result.current.canRetryAudioRecording).toBe(false);
    });

    test('says the microphone is still blocked after each failed retry', async () => {
      vi.mocked(navigator.mediaDevices.getUserMedia).mockRejectedValue(denied());
      const { result } = renderHook(() => useRecording());
      await act(async () => { /* let effects settle */ });

      await act(async () => { result.current.retryAudioRecording(); });
      expect(result.current.audioRecordingError).toBe(stillBlockedMessage);
      await act(async () => { result.current.retryAudioRecording(); });
      expect(result.current.isMicrophoneBlocked).toBe(true);
      expect(result.current.audioRecordingError).toBe(stillBlockedMessage);
    });

    test.each([
      ['NotFoundError', 'No microphone was found. Connect a microphone, then click Try again.'],
      ['NotReadableError', 'Your microphone could not be started. Close other apps that might be using it, then click Try again.'],
    ])('explains a %s', async (name, message) => {
      vi.mocked(navigator.mediaDevices.getUserMedia).mockRejectedValueOnce(new DOMException('failed', name));
      const { result } = renderHook(() => useRecording());
      await act(async () => { /* let effects settle */ });
      expect(result.current.audioRecordingError).toBe(message);
    });

    test('releases the microphone when the recorder cannot start', async () => {
      const stream = new MockMediaStream();
      const analysisTrack = stream.getAudioTracks()[0].clone();
      vi.mocked(stream.getAudioTracks()[0].clone).mockReturnValueOnce(analysisTrack);
      vi.mocked(navigator.mediaDevices.getUserMedia).mockResolvedValueOnce(stream as unknown as MediaStream);
      vi.stubGlobal('MediaRecorder', class { constructor() { throw new DOMException('unsupported', 'NotSupportedError'); } });
      const { result } = renderHook(() => useRecording());
      await act(async () => { /* let effects settle */ });

      expect(stream.getTracks()[0].stop).toHaveBeenCalled();
      expect(analysisTrack.stop).toHaveBeenCalled();
      expect(result.current.isMicrophoneBlocked).toBe(true);
      expect(result.current.audioRecordingError).toBe('Your microphone could not be started. Close other apps that might be using it, then click Try again.');
    });

    test('blocks the trial when the microphone disconnects mid-recording and saves what was recorded', async () => {
      const stream = new MockMediaStream();
      vi.mocked(navigator.mediaDevices.getUserMedia).mockResolvedValueOnce(stream as unknown as MediaStream);
      const { result } = renderHook(() => useRecording());
      await act(async () => { /* let effects settle */ });
      expect(result.current.isAudioRecording).toBe(true);
      const ended = vi.mocked(stream.getAudioTracks()[0].addEventListener).mock.calls.find(([event]) => event === 'ended')![1] as () => void;

      mockRecorderInstances[0].triggerEvent('dataavailable', new Blob(['recorded audio']));
      await act(async () => { ended(); });

      expect(result.current.isAudioRecording).toBe(false);
      expect(result.current.isMicrophoneBlocked).toBe(true);
      expect(result.current.audioRecordingError).toBe('Your microphone disconnected. Reconnect it, then click Try again.');
      expect(mockStorageEngine!.saveAudioRecording).toHaveBeenCalledTimes(1);
    });

    test.each([false, true])('preserves nonempty segments across audio retries (empty first take: %s)', async (emptyFirstTake) => {
      const streams = [new MockMediaStream(), new MockMediaStream(), new MockMediaStream()];
      streams.forEach((stream) => {
        vi.mocked(navigator.mediaDevices.getUserMedia).mockResolvedValueOnce(stream as unknown as MediaStream);
      });

      const { result, unmount } = renderHook(() => useRecording());
      const saveAudio = mockStorageEngine!.saveAudioRecording;
      await act(async () => { /* let recording start */ });
      const { assetIdentifier: visitKey } = result.current.getAudioVisit()!;
      expect(visitKey).toMatch(/^trial_1__audio_/);
      const disconnect = (stream: MockMediaStream) => {
        const ended = vi.mocked(stream.getAudioTracks()[0].addEventListener).mock.calls.find(([event]) => event === 'ended')![1] as () => void;
        ended();
      };

      // The browser can queue the first stop until after a retry has already stopped.
      mockRecorderInstances[0].stop.mockImplementationOnce(() => {});
      await act(async () => { disconnect(streams[0]); });

      await act(async () => { result.current.retryAudioRecording(); });
      mockRecorderInstances[1].triggerEvent('dataavailable', new Blob(['first continuation']));
      await act(async () => { disconnect(streams[1]); });
      expect(saveAudio).not.toHaveBeenCalled();
      mockRecorderInstances[0].triggerEvent('dataavailable', new Blob(emptyFirstTake ? [] : ['before disconnect']));
      mockRecorderInstances[0].triggerEvent('stop');

      await act(async () => { result.current.retryAudioRecording(); });
      const finalRecorder = mockRecorderInstances[2];
      finalRecorder.stop.mockImplementationOnce(() => {});
      unmount();
      const sampleSizes = emptyFirstTake ? [18] : [17, 18];
      expect(saveAudio).toHaveBeenCalledTimes(sampleSizes.length);
      finalRecorder.triggerEvent('dataavailable', new Blob(['second continuation']));
      finalRecorder.triggerEvent('stop');
      await waitFor(() => expect(saveAudio).toHaveBeenCalledTimes(sampleSizes.length + 2));
      [...sampleSizes, 19].forEach((size, index) => {
        expect(saveAudio).toHaveBeenNthCalledWith(index + 1, expect.objectContaining({ size }), audioSegmentKey(visitKey, index + 1));
      });
      const [indexBlob, indexKey] = saveAudio.mock.lastCall!;
      expect(indexKey).toBe(audioSegmentIndexKey(visitKey));
      const index = await new Promise<AudioSegmentIndex>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(JSON.parse(String(reader.result)));
        reader.onerror = reject;
        reader.readAsText(indexBlob);
      });
      expect(index.interrupted).toBe(true);
      expect(index.segments.map((segment) => segment.assetIdentifier)).toEqual([...sampleSizes, 19].map((_, i) => audioSegmentKey(visitKey, i + 1)));
      expect(index.segments.every((segment) => segment.startTime <= segment.endTime)).toBe(true);
    });

    test('excludes microphone recovery from the task clock and starts a fresh clock for the next visit', async () => {
      let now = 1000;
      const dateNow = vi.spyOn(Date, 'now').mockImplementation(() => now);
      try {
        const stream = new MockMediaStream();
        vi.mocked(navigator.mediaDevices.getUserMedia).mockResolvedValueOnce(stream as unknown as MediaStream);
        const { result, rerender } = renderHook(() => useRecording());
        await act(async () => { /* let recording start */ });

        now = 1400;
        const ended = vi.mocked(stream.getAudioTracks()[0].addEventListener).mock.calls.find(([event]) => event === 'ended')![1] as () => void;
        await act(async () => { ended(); });
        now = 3400;
        expect(result.current.getTaskTime()).toBe(1400);

        await act(async () => { result.current.retryAudioRecording(); });
        expect(result.current.isWaitingForAudioRecording).toBe(false);
        now = 3500;
        expect(result.current.getTaskTime()).toBe(1500);

        mockIdentifier = 'another_trial_1';
        await act(async () => { rerender(); });
        expect(result.current.getTaskTime()).toBe(3500);
      } finally {
        dateNow.mockRestore();
      }
    });

    test('does not carry an error to another visit or record an answered trial on retry', async () => {
      vi.mocked(navigator.mediaDevices.getUserMedia).mockRejectedValueOnce(denied());
      const { result, rerender } = renderHook(() => useRecording());
      await act(async () => { /* let effects settle */ });
      expect(result.current.isMicrophoneBlocked).toBe(true);

      mockIdentifier = 'answered_0';
      mockStoredAnswer = { endTime: 100 };
      await act(async () => { rerender(); });
      const requests = vi.mocked(navigator.mediaDevices.getUserMedia).mock.calls.length;
      await act(async () => { result.current.retryAudioRecording(); });

      expect(result.current.audioRecordingError).toBeNull();
      expect(result.current.isMicrophoneBlocked).toBe(false);
      expect(result.current.isWaitingForAudioRecording).toBe(false);
      expect(navigator.mediaDevices.getUserMedia).toHaveBeenCalledTimes(requests);
    });

    test.each(['end', '__dynamicLoading', '__timedOut', '__trainingFailed'])('does not request audio or block %s', async (component) => {
      mockCurrentComponent = component;
      const { result } = renderHook(() => useRecording());
      await act(async () => { /* let effects settle */ });
      expect(result.current.currentComponentHasAudioRecording).toBe(false);
      expect(result.current.isWaitingForAudioRecording).toBe(false);
      expect(navigator.mediaDevices.getUserMedia).not.toHaveBeenCalled();
    });

    test('lets study designers continue in development mode', async () => {
      mockModes.developmentModeEnabled = true;
      vi.mocked(navigator.mediaDevices.getUserMedia).mockRejectedValueOnce(denied());
      const { result } = renderHook(() => useRecording());
      await act(async () => { /* let effects settle */ });
      expect(result.current.audioRecordingError).toBe(blockedMessage);
      expect(result.current.isMicrophoneBlocked).toBe(false);
      expect(result.current.isWaitingForAudioRecording).toBe(false);
    });
  });
});

// ── screen recording effect tests ──────────────────────────────────────────────

describe('useRecording screen recording effect', () => {
  test('screen recording effect starts recording when isMediaCapturing and conditions met', async () => {
    mockRecordingConfig = {
      ...mockRecordingConfig,
      studyHasScreenRecording: true,
      studyHasAudioRecording: true,
      currentComponentHasScreenRecording: true,
    };
    mockStorageEngine = {
      saveScreenRecording: vi.fn(async () => {}),
      saveAudioRecording: vi.fn(async () => {}),
    };
    const { result } = renderHook(() => useRecording());
    // Start capture to set isMediaCapturing
    act(() => { result.current.startScreenCapture(); });
    await waitFor(() => { expect(result.current.isMediaCapturing).toBe(true); });
    // Screen recording effect: isMediaCapturing=true, currentComponent=intro → startScreenRecording
    await act(async () => { /* let effects settle */ });
    expect(result.current.isScreenRecording).toBe(true);
  });
});

// ── isMuted effect test ────────────────────────────────────────────────────────

describe('useRecording isMuted effect', () => {
  test('changing isMuted updates audio track enabled state', async () => {
    mockRecordingConfig = {
      ...mockRecordingConfig,
      studyHasAudioRecording: true,
    };
    const { result } = renderHook(() => useRecording());
    act(() => { result.current.startScreenCapture(); });
    await waitFor(() => { expect(result.current.isMediaCapturing).toBe(true); });
    act(() => { result.current.setIsMuted(true); });
    // The effect fires and calls getAudioTracks().forEach(track => track.enabled = !isMuted)
    expect(result.current.isMuted).toBe(true);
  });
});

describe('useRecording pause and terminal routes', () => {
  beforeEach(() => {
    // Muting starts speech detection, which needs a Web Audio analyser.
    vi.stubGlobal('AudioContext', class {
      createAnalyser = () => ({ fftSize: 0, smoothingTimeConstant: 0, getFloatTimeDomainData: vi.fn() });

      createMediaStreamSource = () => ({ connect: vi.fn() });

      close = vi.fn();
    });
  });

  async function startPausableCapture(clickToRecord = false) {
    mockRecordingConfig = {
      ...mockRecordingConfig,
      studyHasScreenRecording: true,
      studyHasAudioRecording: true,
      studyHasWebcamRecording: true,
      currentComponentHasScreenRecording: true,
      currentComponentHasAudioRecording: true,
      currentComponentHasWebcamRecording: true,
      currentComponentAllowsPauseRecording: true,
      currentComponentHasClickToRecord: clickToRecord,
    };
    const screenStream = new MockMediaStream();
    const webcamStream = new MockMediaStream();
    const micStream = new MockMediaStream();
    vi.mocked(navigator.mediaDevices.getDisplayMedia).mockResolvedValueOnce(screenStream as unknown as MediaStream);
    vi.mocked(navigator.mediaDevices.getUserMedia)
      .mockResolvedValueOnce(webcamStream as unknown as MediaStream)
      .mockResolvedValueOnce(micStream as unknown as MediaStream);
    const hook = renderHook(() => useRecording());
    act(() => { hook.result.current.startScreenCapture(); });
    await waitFor(() => expect(hook.result.current.isMediaCapturing).toBe(true));
    const tracks = [screenStream, webcamStream, micStream].map((stream) => stream._tracks[0]);
    const trackStates = () => tracks.map((track) => track.enabled);
    return { ...hook, tracks, trackStates };
  }

  test('starts unpaused and exposes the pause setting', async () => {
    const { result, trackStates } = await startPausableCapture();
    expect(result.current.isRecordingPaused).toBe(false);
    expect(result.current.allowPauseRecording).toBe(true);
    expect(trackStates()).toEqual([true, true, true]);
  });

  test('disables screen, webcam, and microphone tracks while paused and restores them on resume', async () => {
    const { result, trackStates } = await startPausableCapture();

    act(() => { result.current.setIsRecordingPaused(true); });
    expect(trackStates()).toEqual([false, false, false]);

    act(() => { result.current.setIsRecordingPaused(false); });
    expect(trackStates()).toEqual([true, true, true]);
  });

  test('keeps the microphone silent while paused even if the participant unmutes', async () => {
    const { result, trackStates } = await startPausableCapture();
    act(() => { result.current.setIsMuted(true); });
    act(() => { result.current.setIsRecordingPaused(true); });
    act(() => { result.current.setIsMuted(false); });
    expect(trackStates()[2]).toBe(false);

    act(() => { result.current.setIsRecordingPaused(false); });
    expect(trackStates()[2]).toBe(true);
  });

  test('requires a fresh press after pausing during push-to-talk', async () => {
    const { result, trackStates } = await startPausableCapture(true);
    act(() => { result.current.setIsMuted(false); });
    expect(trackStates()[2]).toBe(true);

    act(() => { result.current.setIsRecordingPaused(true); });
    act(() => { result.current.setIsRecordingPaused(false); });
    expect(trackStates()[2]).toBe(false);

    act(() => { result.current.setIsMuted(false); });
    expect(trackStates()[2]).toBe(true);
  });

  test('keeps the microphone muted after resuming when it was muted before pausing', async () => {
    const { result, trackStates } = await startPausableCapture();
    act(() => { result.current.setIsMuted(true); });
    act(() => { result.current.setIsRecordingPaused(true); });
    act(() => { result.current.setIsRecordingPaused(false); });
    expect(trackStates()).toEqual([true, true, false]);
  });

  test('starts new trial recorders with the microphone silent while paused', async () => {
    const { result } = await startPausableCapture();
    act(() => { result.current.setIsRecordingPaused(true); });
    mockRecorderStartAudioStates.length = 0;

    act(() => { result.current.startScreenRecording('trial_1'); });

    expect(mockRecorderStartAudioStates.length).toBeGreaterThan(0);
    expect(mockRecorderStartAudioStates.flat().every((enabled) => !enabled)).toBe(true);
  });

  test('resumes automatically on a component that does not allow pausing', async () => {
    const { result, rerender, trackStates } = await startPausableCapture();
    act(() => { result.current.setIsRecordingPaused(true); });

    mockRecordingConfig = { ...mockRecordingConfig, currentComponentAllowsPauseRecording: false };
    rerender();

    await waitFor(() => expect(result.current.isRecordingPaused).toBe(false));
    expect(trackStates()).toEqual([true, true, true]);
  });

  test.each([true, false])('keeps tracks disabled while entering a dynamic block and advancing to an iteration with allowPauseRecording=%s', async (allowsPause) => {
    const { result, rerender, trackStates } = await startPausableCapture();
    act(() => { result.current.setIsRecordingPaused(true); });
    const navigate = (component: string, identifier: string, allowPause: boolean) => {
      mockCurrentComponent = component;
      mockIdentifier = identifier;
      mockRecordingConfig.currentComponentAllowsPauseRecording = allowPause;
      rerender();
    };

    // During loading, the unresolved component inherits the study setting (false).
    navigate('__dynamicLoading', '__dynamicLoading_1', false);
    expect(trackStates()).toEqual([false, false, false]);
    navigate('dynamicTrial', 'block_1_dynamicTrial_0', true);
    expect(result.current.isRecordingPaused).toBe(true);
    expect(trackStates()).toEqual([false, false, false]);

    navigate('__dynamicLoading', 'block_1___dynamicLoading_1', false);
    expect(trackStates()).toEqual([false, false, false]);
    const nextTrial = allowsPause ? 'dynamicTrial' : 'nextTrial';
    navigate(nextTrial, `block_1_${nextTrial}_1`, allowsPause);
    expect(result.current.isRecordingPaused).toBe(allowsPause);
    expect(trackStates()).toEqual([!allowsPause, !allowsPause, !allowsPause]);
  });

  test.each(['end', '__timedOut', '__trainingFailed'])('saves the last visit and releases all persistent capture on %s', async (terminalComponent) => {
    const saves = {
      saveScreenRecording: vi.fn(async () => {}),
      saveWebcamRecording: vi.fn(async () => {}),
      saveAudioRecording: vi.fn(async () => {}),
    };
    mockStorageEngine = { ...saves };
    const { result, rerender, tracks } = await startPausableCapture();
    const { key } = mockAssetOwner.trialAssetEntry!;
    expect(mockRecorderInstances).toHaveLength(3);
    const chunk = new Blob(['last recording chunk']);
    mockRecorderInstances.forEach((recorder) => {
      recorder.stop.mockImplementation(() => {
        recorder.state = 'inactive';
        queueMicrotask(() => {
          recorder.triggerEvent('dataavailable', chunk);
          recorder.triggerEvent('stop');
        });
      });
    });
    const { startScreenCapture } = result.current;

    mockCurrentComponent = terminalComponent;
    mockIdentifier = terminalComponent === 'end' ? 'end_1' : `${terminalComponent}_${terminalComponent}`;
    rerender();

    expect(result.current.isMediaCapturing).toBe(false);
    expect(result.current.isRejected).toBe(false);
    expect(result.current.isRecordingBlocked).toBe(false);
    tracks.forEach((track) => expect(track.stop).toHaveBeenCalledOnce());
    mockRecorderInstances.forEach((recorder) => expect(recorder.stop).toHaveBeenCalledOnce());
    await waitFor(() => Object.values(saves).forEach((save) => {
      expect(save).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ size: chunk.size }), key);
    }));

    await act(async () => {
      startScreenCapture();
      result.current.requestRecordingCapture();
    });
    expect(result.current.isMediaCapturing).toBe(false);
    expect(navigator.mediaDevices.getDisplayMedia).toHaveBeenCalledOnce();
    expect(navigator.mediaDevices.getUserMedia).toHaveBeenCalledTimes(2);
  });

  test('clears the paused state when capture stops', async () => {
    const { result } = await startPausableCapture();
    act(() => { result.current.setIsRecordingPaused(true); });

    act(() => { result.current.stopScreenCapture(); });

    expect(result.current.isRecordingPaused).toBe(false);
  });
});

// ── required capture after setup ──────────────────────────────────────────────

describe('useRecording required capture after setup', () => {
  beforeEach(() => {
    mockCurrentComponent = 'trial';
    mockRecordingConfig.isAfterRecordingPermission = true;
  });

  test('blocks a webcam task until the webcam is on again, for example after a reload', async () => {
    mockRecordingConfig.studyHasWebcamRecording = true;
    mockRecordingConfig.currentComponentHasWebcamRecording = true;
    const { result } = renderHook(() => useRecording());
    expect(result.current.isRequiredCaptureMissing()).toBe(true);
    expect(result.current.isRecordingBlocked).toBe(true);

    act(() => { result.current.startWebcamCapture(); });
    await waitFor(() => expect(result.current.isWebcamCapturing).toBe(true));
    expect(result.current.isRequiredCaptureMissing()).toBe(false);
    expect(result.current.isRecordingBlocked).toBe(false);
  });

  test('blocks an audio task in a screen study until capture restarts with the microphone', async () => {
    mockRecordingConfig.studyHasScreenRecording = true;
    mockRecordingConfig.studyHasAudioRecording = true;
    mockRecordingConfig.currentComponentHasAudioRecording = true;
    const { result } = renderHook(() => useRecording());
    expect(result.current.isRecordingBlocked).toBe(true);

    act(() => { result.current.startScreenCapture(); });
    await waitFor(() => expect(result.current.isRecordingBlocked).toBe(false));
  });

  test('allows webcam permission setup before requesting an inherited screen recording on the next task', async () => {
    mockRecordingConfig.studyHasScreenRecording = true;
    mockRecordingConfig.studyHasWebcamRecording = true;
    mockRecordingConfig.currentComponentHasScreenRecording = true;
    mockRecordingConfig.hasRecordingPermissionStep = true;
    mockRecordingConfig.isAfterRecordingPermission = false;
    mockCurrentComponent = '$webcam-recording.components.webcamRecordingPermission';
    const { result, rerender } = renderHook(() => useRecording());

    act(() => { result.current.startWebcamCapture(); });
    await waitFor(() => expect(result.current.isWebcamCapturing).toBe(true));
    expect(result.current.isRequiredCaptureMissing()).toBe(false);
    expect(navigator.mediaDevices.getDisplayMedia).not.toHaveBeenCalled();

    mockCurrentComponent = 'screen-task';
    mockIdentifier = 'screen-task_1';
    mockRecordingConfig.isAfterRecordingPermission = true;
    rerender();
    expect(result.current.isRecordingBlocked).toBe(true);
    expect(result.current.isRejected).toBe(false);
  });

  test('requests only the webcam on the first recorded task of a mixed study without a permission step', async () => {
    mockRecordingConfig.studyHasScreenRecording = true;
    mockRecordingConfig.studyHasWebcamRecording = true;
    mockRecordingConfig.currentComponentHasWebcamRecording = true;
    mockRecordingConfig.isAfterRecordingPermission = false;
    const { result } = renderHook(() => useRecording());

    expect(result.current.isRecordingBlocked).toBe(true);
    act(() => { result.current.requestRecordingCapture(); });
    await waitFor(() => expect(result.current.isRecordingBlocked).toBe(false));
    expect(navigator.mediaDevices.getUserMedia).toHaveBeenCalledOnce();
    expect(navigator.mediaDevices.getDisplayMedia).not.toHaveBeenCalled();
  });

  test.each([
    ['before the permission step', () => {
      mockRecordingConfig.hasRecordingPermissionStep = true;
      mockRecordingConfig.isAfterRecordingPermission = false;
    }],
    ['on the webcam permission step', () => { mockCurrentComponent = '$webcam-recording.components.webcamRecordingPermission'; }],
    ['in Development Mode', () => { mockModes.developmentModeEnabled = true; }],
    ['without data collection', () => { mockModes.dataCollectionEnabled = false; }],
    ['on a task that does not record the webcam', () => { mockRecordingConfig.currentComponentHasWebcamRecording = false; }],
  ])('does not require the webcam %s', (_, arrange) => {
    mockRecordingConfig.studyHasWebcamRecording = true;
    mockRecordingConfig.currentComponentHasWebcamRecording = true;
    arrange();
    const { result } = renderHook(() => useRecording());
    expect(result.current.isRequiredCaptureMissing()).toBe(false);
    expect(result.current.isRecordingBlocked).toBe(false);
  });
});

// ── isRejected effect test ─────────────────────────────────────────────────────

describe('useRecording isRejected effect', () => {
  test('allows Development Mode browsing without screen or microphone capture', () => {
    mockModes.developmentModeEnabled = true;
    mockRecordingConfig = {
      ...mockRecordingConfig,
      studyHasScreenRecording: true,
      studyHasAudioRecording: true,
      currentComponentHasScreenRecording: true,
      currentComponentHasAudioRecording: true,
    };
    const { result } = renderHook(() => useRecording());
    expect(result.current.isRecordingBlocked).toBe(false);
    expect(result.current.isMicrophoneBlocked).toBe(false);
    expect(result.current.isWaitingForAudioRecording).toBe(false);
  });

  test('does not reject a task that does not require the lost capture', async () => {
    mockRecordingConfig.studyHasScreenRecording = true;
    const { result, rerender } = renderHook(() => useRecording());
    act(() => { result.current.startScreenCapture(); });
    await waitFor(() => expect(result.current.isMediaCapturing).toBe(true));
    act(() => { result.current.stopScreenCapture(); });
    expect(result.current.isRejected).toBe(false);
    mockRecordingConfig.currentComponentHasScreenRecording = true;
    rerender();
    expect(result.current.isRejected).toBe(false);
    expect(result.current.isRecordingBlocked).toBe(true);
  });

  test('shows Development Mode recording errors after permission or after capture has started', async () => {
    mockRecordingConfig.studyHasScreenRecording = true;
    mockRecordingConfig.hasRecordingPermissionStep = true;
    const { result, rerender } = renderHook(() => useRecording());
    expect(result.current.showDevelopmentRecordingError).toBe(false);
    mockRecordingConfig.isAfterRecordingPermission = true;
    rerender();
    expect(result.current.showDevelopmentRecordingError).toBe(true);
    mockRecordingConfig.isAfterRecordingPermission = false;
    rerender();
    act(() => { result.current.startScreenCapture(); });
    await waitFor(() => expect(result.current.isMediaCapturing).toBe(true));
    act(() => { result.current.stopScreenCapture(); });
    expect(result.current.showDevelopmentRecordingError).toBe(true);
  });

  test('shows Development Mode recording errors from the start when the sequence has no permission step', () => {
    mockRecordingConfig.studyHasScreenRecording = true;
    mockRecordingConfig.hasRecordingPermissionStep = false;
    const { result } = renderHook(() => useRecording());
    expect(result.current.showDevelopmentRecordingError).toBe(true);
  });

  test('shows a webcam permission failure after browsing past webcam setup in Development Mode', async () => {
    mockModes.developmentModeEnabled = true;
    mockRecordingConfig.studyHasWebcamRecording = true;
    mockRecordingConfig.currentComponentHasWebcamRecording = true;
    mockRecordingConfig.hasRecordingPermissionStep = true;
    vi.mocked(navigator.mediaDevices.getUserMedia).mockRejectedValueOnce(new DOMException('Denied', 'NotAllowedError'));
    const { result, rerender } = renderHook(() => useRecording());
    act(() => { result.current.startWebcamCapture(); });
    await waitFor(() => expect(result.current.webcamRecordingError).not.toBeNull());
    expect(result.current.isMediaCapturing).toBe(false);
    expect(result.current.showDevelopmentRecordingError).toBe(false);
    mockRecordingConfig.isAfterRecordingPermission = true;
    rerender();
    expect(result.current.showDevelopmentRecordingError).toBe(true);
    expect(result.current.isRecordingBlocked).toBe(false);
  });

  test('keeps explicit microphone failures visible in Development Mode without a screen permission step', async () => {
    mockStorageEngine = { saveAudioRecording: vi.fn(async () => {}) };
    mockModes.developmentModeEnabled = true;
    mockRecordingConfig.studyHasAudioRecording = true;
    mockRecordingConfig.currentComponentHasAudioRecording = true;
    vi.mocked(navigator.mediaDevices.getUserMedia).mockRejectedValueOnce(new DOMException('Denied', 'NotAllowedError'));
    const { result } = renderHook(() => useRecording());
    await waitFor(() => expect(result.current.audioRecordingError).not.toBeNull());
    expect(result.current.showDevelopmentRecordingError).toBe(true);
    expect(result.current.isMicrophoneBlocked).toBe(false);
  });

  test('rejects the current task when its active screen recording is stopped', async () => {
    mockStorageEngine = { saveScreenRecording: vi.fn(async () => {}) };
    mockRecordingConfig = {
      ...mockRecordingConfig,
      studyHasScreenRecording: true,
      currentComponentHasScreenRecording: true,
      studyHasAudioRecording: false,
    };
    const { result } = renderHook(() => useRecording());
    act(() => { result.current.startScreenCapture(); });
    await waitFor(() => { expect(result.current.isMediaCapturing).toBe(true); });
    await waitFor(() => expect(result.current.isScreenRecording).toBe(true));
    act(() => { result.current.stopScreenCapture(); });
    expect(result.current.isRejected).toBe(true);
  });
});

// ── useRecordingContext ────────────────────────────────────────────────────────

describe('useRecordingContext', () => {
  test('throws when used outside RecordingProvider', () => {
    expect(() => { renderHook(() => useRecordingContext()); }).toThrow('useRecordingContext must be used within a RecordingProvider');
  });
});

// ── DataCollection disabled tests ────────────────────────────────────────────────────────

describe('useRecording with data collection disabled', () => {
  test('does not call getUserMedia/recorder/storage via audio recording', async () => {
    mockModes = { ...mockModes, dataCollectionEnabled: false };
    mockRecordingConfig = {
      ...mockRecordingConfig,
      studyHasAudioRecording: true,
      currentComponentHasAudioRecording: true,
    };
    mockStorageEngine = {
      saveAudioRecording: vi.fn(async () => {}),
      saveScreenRecording: vi.fn(async () => {}),
    };

    const { result } = renderHook(() => useRecording());
    await act(async () => { /* let effects settle */ });

    expect(navigator.mediaDevices.getUserMedia).not.toHaveBeenCalled();
    expect(mockStorageEngine.saveAudioRecording).not.toHaveBeenCalled();
    expect(result.current.isAudioRecording).toBe(false);
  });

  test('does not call getUserMedia/getDisplayMedia/recorder/storage via startScreenCapture', async () => {
    mockModes = { ...mockModes, dataCollectionEnabled: false };
    mockRecordingConfig = {
      ...mockRecordingConfig,
      studyHasScreenRecording: true,
      studyHasAudioRecording: true,
      currentComponentHasScreenRecording: true,
      currentComponentHasAudioRecording: true,
    };
    mockStorageEngine = {
      saveAudioRecording: vi.fn(async () => {}),
      saveScreenRecording: vi.fn(async () => {}),
    };

    const MediaRecorderSpy = vi.spyOn(globalThis as never, 'MediaRecorder');
    const originalTitle = document.title;
    const { result, rerender } = renderHook(() => useRecording());

    act(() => { result.current.startScreenCapture(); });
    await act(async () => { /* noop */ });

    expect(navigator.mediaDevices.getDisplayMedia).not.toHaveBeenCalled();
    expect(navigator.mediaDevices.getUserMedia).not.toHaveBeenCalled();

    expect(MediaRecorderSpy).not.toHaveBeenCalled();

    expect(mockStorageEngine.saveAudioRecording).not.toHaveBeenCalled();
    expect(mockStorageEngine.saveScreenRecording).not.toHaveBeenCalled();

    expect(result.current.isScreenCapturing).toBe(false);
    expect(result.current.isAudioCapturing).toBe(false);
    expect(result.current.isMediaCapturing).toBe(false);

    expect(document.title).toBe(originalTitle);

    mockCurrentComponent = 'end';
    rerender();
    expect(result.current.isRejected).toBe(false);
  });

  test('startScreenCapture is a no-op when dataCollectionEnabled is false (does not change title, capturing flags, or set isRejected)', async () => {
    mockModes = { ...mockModes, dataCollectionEnabled: false };
    mockRecordingConfig = {
      ...mockRecordingConfig,
      studyHasScreenRecording: true,
      studyHasAudioRecording: true,
      currentComponentHasScreenRecording: true,
      currentComponentHasAudioRecording: true,
    };
    mockStorageEngine = {
      saveAudioRecording: vi.fn(async () => {}),
      saveScreenRecording: vi.fn(async () => {}),
    };

    const originalTitle = document.title;
    const { result, rerender } = renderHook(() => useRecording());

    act(() => { result.current.startScreenCapture(); });
    await act(async () => { /* noop */ });

    expect(navigator.mediaDevices.getDisplayMedia).not.toHaveBeenCalled();
    expect(navigator.mediaDevices.getUserMedia).not.toHaveBeenCalled();

    expect(result.current.isScreenCapturing).toBe(false);
    expect(result.current.isAudioCapturing).toBe(false);
    expect(result.current.isMediaCapturing).toBe(false);

    expect(document.title).toBe(originalTitle);

    mockCurrentComponent = 'end';
    rerender();
    expect(result.current.isRejected).toBe(false);
  });
});

describe('ScreenRecordingPermission component', () => {
  test('screen-only button is disabled when data collection is off', () => {
    mockModes = { ...mockModes, dataCollectionEnabled: false };
    const startScreenCapture = vi.fn();
    const stopScreenCapture = vi.fn();
    vi.spyOn(recordingHooks, 'useRecordingContext').mockReturnValue({
      studyHasAudioRecording: false,
      screenMediaStream: { current: null },
      startScreenCapture,
      stopScreenCapture,
      isScreenCapturing: false,
      isAudioCapturing: false,
      audioMediaStream: { current: null },
    } as unknown as ReturnType<typeof recordingHooks.useRecordingContext>);

    renderWithMantine(
      React.createElement(ScreenRecordingPermission, {
        setAnswer: vi.fn(),
        parameters: undefined,
        answers: {},
        useTrrack: vi.fn(),
        globalVariables: {},
        registerGlobalStoreUpdater: () => () => undefined,
      } as React.ComponentProps<typeof ScreenRecordingPermission>),
    );

    const button = screen.getByRole('button', { name: 'Start Recording' });
    expect((button as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(button);
    expect(startScreenCapture).not.toHaveBeenCalled();
    expect(stopScreenCapture).not.toHaveBeenCalled();
  });

  test('combined screen-and-audio button is disabled when data collection is off', () => {
    mockModes = { ...mockModes, dataCollectionEnabled: false };
    const startScreenCapture = vi.fn();
    const stopScreenCapture = vi.fn();
    vi.spyOn(recordingHooks, 'useRecordingContext').mockReturnValue({
      studyHasAudioRecording: true,
      screenMediaStream: { current: null },
      startScreenCapture,
      stopScreenCapture,
      isScreenCapturing: false,
      isAudioCapturing: false,
      audioMediaStream: { current: null },
    } as unknown as ReturnType<typeof recordingHooks.useRecordingContext>);

    renderWithMantine(
      React.createElement(ScreenRecordingPermission, {
        setAnswer: vi.fn(),
        parameters: undefined,
        answers: {},
        useTrrack: vi.fn(),
        globalVariables: {},
        registerGlobalStoreUpdater: () => () => undefined,
      } as React.ComponentProps<typeof ScreenRecordingPermission>),
    );

    const button = screen.getByRole('button', { name: 'Start Recording' });
    expect((button as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(button);
    expect(startScreenCapture).not.toHaveBeenCalled();
    expect(stopScreenCapture).not.toHaveBeenCalled();
  });
});

describe('WebcamRecordingPermission component', () => {
  test('auto-completes and disables capture when data collection is off', () => {
    mockModes = { ...mockModes, dataCollectionEnabled: false };
    const startWebcamCapture = vi.fn();
    const stopScreenCapture = vi.fn();
    const setAnswer = vi.fn();
    vi.spyOn(recordingHooks, 'useRecordingContext').mockReturnValue({
      studyHasAudioRecording: false,
      webcamVideoRef: { current: null },
      startWebcamCapture,
      stopScreenCapture,
      isWebcamCapturing: false,
      isAudioCapturing: false,
      audioMediaStream: { current: null },
    } as unknown as ReturnType<typeof recordingHooks.useRecordingContext>);

    renderWithMantine(
      React.createElement(WebcamRecordingPermission, {
        setAnswer,
        parameters: undefined,
        answers: {},
        useTrrack: vi.fn(),
        globalVariables: {},
        registerGlobalStoreUpdater: () => () => undefined,
      } as React.ComponentProps<typeof WebcamRecordingPermission>),
    );

    expect(setAnswer).toHaveBeenCalledWith(expect.objectContaining({
      status: true,
      answers: { webcamRecordingPermission: true },
    }));
    const button = screen.getByRole('button', { name: 'Start Recording' });
    expect((button as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(button);
    expect(startWebcamCapture).not.toHaveBeenCalled();
    expect(stopScreenCapture).not.toHaveBeenCalled();
  });
});

test('a previously accepted global-store trial records its revision under a separate media key', async () => {
  mockGlobalStoreEnabled = true;
  mockGlobalRevision = 7;
  mockStoredAnswer = { endTime: 100 };
  mockRecordingConfig = { ...mockRecordingConfig, studyHasScreenRecording: true, currentComponentHasScreenRecording: true };
  mockStorageEngine = { saveScreenRecording: vi.fn(async () => {}) };
  const { result } = renderHook(() => useRecording());
  act(() => { result.current.startScreenCapture(); });
  await waitFor(() => expect(result.current.isScreenRecording).toBe(true));
  act(() => { result.current.stopScreenRecording(); });
  await waitFor(() => expect(mockStorageEngine!.saveScreenRecording).toHaveBeenCalledWith(expect.any(Blob), mockAssetOwner.trialAssetEntry!.key));
  expect(mockAssetOwner.trialAssetEntry!.key).toMatch(/^intro_0__global_/);
});

test('destination audio waits for acceptance and saves under the shared visit key', async () => {
  mockGlobalStoreEnabled = true;
  mockRecordingConfig = { ...mockRecordingConfig, studyHasAudioRecording: true, currentComponentHasAudioRecording: true };
  mockStorageEngine = { saveAudioRecording: vi.fn(async () => {}) };
  const hook = renderHook(useRecording);
  await waitFor(() => expect(hook.result.current.isAudioRecording).toBe(true));
  act(() => {
    mockGlobalStoreSubmitting = true;
    mockCurrentComponent = 'next';
    mockIdentifier = 'next_1';
    hook.rerender();
  });
  expect(navigator.mediaDevices.getUserMedia).toHaveBeenCalledTimes(1);
  expect(hook.result.current.isAudioRecording).toBe(false);
  await act(async () => { mockGlobalRevision = 1; hook.rerender(); });
  await waitFor(() => expect(hook.result.current.isAudioRecording).toBe(true));
  const { key } = mockAssetOwner.trialAssetEntry!;
  mockRecorderInstances[1].triggerEvent('dataavailable', new Blob(['destination audio']));
  act(() => {
    mockCurrentComponent = 'end';
    mockIdentifier = 'end_2';
    mockRecordingConfig.currentComponentHasAudioRecording = false;
    hook.rerender();
  });
  await waitFor(() => expect(mockStorageEngine!.saveAudioRecording).toHaveBeenCalledWith(expect.any(Blob), key));
});
