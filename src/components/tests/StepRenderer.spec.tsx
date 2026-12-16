import { forwardRef, ReactNode } from 'react';
import {
  render, act, cleanup, waitFor, fireEvent,
} from '@testing-library/react';
import {
  describe, expect, test, vi,
  beforeEach, afterEach,
} from 'vitest';
import { StepRenderer } from '../StepRenderer';
import { KeyMapper } from '../response/KeyMapper';
import { shouldConfirmTabClose } from '../../utils/closeTabConfirmation';
import { LocalStorageEngine } from '../../storage/engines/LocalStorageEngine';
import { StorageObject, StorageObjectType } from '../../storage/engines/types';
import { ParticipantData } from '../../storage/types';
import { StoredAnswer } from '../../store/types';
import type { UseGamepadOptions } from '../../store/hooks/useGamepad';
import type { WindowEventsRef } from '../../store/hooks/useWindowEvents';
import { DeferredModuleLoadError } from '../../utils/deferredModules';
import type * as DeferredModules from '../../utils/deferredModules';

vi.mock('../../store/hooks/useTrialProvenance', () => ({ TrialProvenanceBoundary: ({ children }: { children: ReactNode }) => children }));

// ── mocks ─────────────────────────────────────────────────────────────────────

const mockDispatch = vi.fn();
const gamepadMocks = vi.hoisted(() => ({
  options: undefined as UseGamepadOptions | undefined,
  events: undefined as WindowEventsRef | undefined,
  capture: false,
}));
const mockSetAlertModal = vi.fn((payload) => ({ type: 'setAlertModal', payload }));
const mockSubscribeToParticipantDataWriteErrors = vi.fn();
const pdfExportMocks = vi.hoisted(() => ({
  buildFilename: vi.fn((_componentName: string) => 'intro_2026-08-20T14-37-09.pdf'),
  getUnsupportedReason: vi.fn((_element: HTMLElement): string | undefined => undefined),
  hideNotification: vi.fn((_notificationId: string) => {}),
  saveElement: vi.fn((_element: HTMLElement, _filename: string): Promise<void> => Promise.resolve()),
  showNotification: vi.fn((_notification: unknown) => 'notification-id'),
  waitForNextPaint: vi.fn((): Promise<void> => Promise.resolve()),
  loadFailure: null as unknown,
  loadGate: null as Promise<void> | null,
}));
let mockShowTitleBar = true;
let mockShowStudyBrowser = false;
let mockDevelopmentModeEnabled = false;
let mockComponentSidebar = true;
let mockStorageEngine: Pick<LocalStorageEngine, 'subscribeToParticipantDataWriteErrors'> = {
  subscribeToParticipantDataWriteErrors: mockSubscribeToParticipantDataWriteErrors,
};

class FailingQueuedWriteStorageEngine extends LocalStorageEngine {
  private failNextParticipantDataWrite = false;

  constructor() {
    super(true);
    this.participantDataWriteDelayMs = 0;
  }

  initializeParticipantForTest(participantData: ParticipantData) {
    this.currentParticipantId = participantData.participantId;
    this.participantData = participantData;
  }

  failNextWrite() {
    this.failNextParticipantDataWrite = true;
  }

  protected override async _pushToStorage<T extends StorageObjectType>(
    prefix: string,
    type: T,
    objectToUpload: StorageObject<T>,
  ) {
    if (
      type === 'participantData'
      && prefix.startsWith('participants/')
      && this.failNextParticipantDataWrite
    ) {
      this.failNextParticipantDataWrite = false;
      throw new Error('Queued participant upload failed');
    }

    return super._pushToStorage(prefix, type, objectToUpload);
  }
}

vi.mock('../interface/AppAside', () => ({
  AppAside: () => <div data-testid="app-aside" />,
}));

vi.mock('../interface/RecordingStatus', () => ({ RecordingStatus: () => <div data-testid="recording-status" /> }));

vi.mock('../interface/AppHeader', () => ({
  AppHeader: ({
    isExportingPdf,
    onExportPdf,
  }: {
    isExportingPdf?: boolean;
    onExportPdf?: () => Promise<void> | void;
  }) => (
    <button
      type="button"
      data-testid="app-header"
      disabled={isExportingPdf}
      onClick={() => { onExportPdf?.(); }}
    >
      Export PDF
    </button>
  ),
}));

vi.mock('../interface/AppNavBar', () => ({
  AppNavBar: () => <div data-testid="app-navbar" />,
}));

vi.mock('../interface/HelpModal', () => ({
  HelpModal: () => null,
}));

vi.mock('../interface/AlertModal', () => ({
  AlertModal: () => null,
}));

vi.mock('../interface/ConfigVersionWarningModal', () => ({
  ConfigVersionWarningModal: () => null,
}));

vi.mock('../interface/AnalysisFooter', () => ({
  AnalysisFooter: () => null,
}));

vi.mock('../interface/ScreenRecordingRejection', () => ({
  ScreenRecordingRejection: () => <h3>Recording Stopped</h3>,
}));

vi.mock('../interface/DeviceWarning', () => ({
  DeviceWarning: () => null,
}));

vi.mock('../../store/hooks/useStudyConfig', () => ({
  useStudyConfig: () => ({
    studyMetadata: { title: 'Test Study' },
    studyRules: undefined,
    uiConfig: {
      logoPath: 'logo.svg',
      withSidebar: true,
      sidebarWidth: 300,
      showTitleBar: true,
      windowEventDebounceTime: 100,
    },
    components: {},
    sequences: {},
  }),
}));

vi.mock('../../store/hooks/useIsAnalysis', () => ({
  useIsAnalysis: () => false,
}));

vi.mock('../../store/hooks/useWindowEvents', () => ({
  WindowEventsContext: {
    Provider: ({ children, value }: { children: ReactNode; value: WindowEventsRef }) => {
      gamepadMocks.events = value;
      return <span>{children}</span>;
    },
  },
}));

vi.mock('../../store/hooks/useGamepad', () => ({
  useGamepad: (options: UseGamepadOptions) => { gamepadMocks.options = options; return { device: null, connected: false }; },
}));

const recordingMocks = vi.hoisted(() => ({
  value: { isRejected: false } as Record<string, unknown>,
}));

vi.mock('../../store/hooks/useRecording', () => ({
  useRecording: () => recordingMocks.value,
  RecordingContext: { Provider: ({ children }: { children: ReactNode }) => <span>{children}</span> },
}));

vi.mock('../../store/hooks/useReplay', () => ({
  useReplay: () => ({
    seekTime: 0,
    setSeekTime: vi.fn(),
    duration: 0,
    speed: 1,
    isPlaying: false,
    setIsPlaying: vi.fn(),
    updateReplayRef: vi.fn(),
    setSpeed: vi.fn(),
    forceEmitTimeUpdate: vi.fn(),
    setDuration: vi.fn(),
    hasEnded: false,
    replayEvent: { on: vi.fn(), off: vi.fn(), emit: vi.fn() },
  }),
  ReplayContext: { Provider: ({ children }: { children: ReactNode }) => <span>{children}</span> },
}));

vi.mock('../../store/store', () => ({
  useStoreSelector: (selector: (s: Record<string, unknown>) => unknown) => selector({
    showStudyBrowser: mockShowStudyBrowser,
    modes: { developmentModeEnabled: mockDevelopmentModeEnabled, dataCollectionEnabled: true },
    completed: false,
    analysisHasScreenRecording: false,
    analysisCanPlayScreenRecording: false,
  }),
  useStoreDispatch: () => mockDispatch,
  useStoreActions: () => ({
    toggleStudyBrowser: vi.fn(),
    setAlertModal: mockSetAlertModal,
  }),
}));

vi.mock('../../storage/storageEngineHooks', () => ({
  useStorageEngine: () => ({
    storageEngine: mockStorageEngine,
  }),
}));

const mockUseParticipantSessionGuards = vi.hoisted(() => vi.fn());
vi.mock('../../utils/useParticipantSessionGuards', () => ({
  useParticipantSessionGuards: mockUseParticipantSessionGuards,
}));

vi.mock('../../routes/utils', () => ({
  useCurrentComponent: () => 'intro',
  useCurrentIdentifier: () => 'intro_0',
  useCurrentStep: () => 0,
}));

vi.mock('../../utils/handleComponentInheritance', () => ({
  studyComponentToIndividualComponent: vi.fn(() => ({
    captureGamepad: gamepadMocks.capture,
    withSidebar: mockComponentSidebar,
    sidebarWidth: 300,
    showTitleBar: mockShowTitleBar,
    windowEventDebounceTime: 100,
  })),
}));

vi.mock('../../utils/fetchStylesheet', () => ({
  useFetchStylesheet: vi.fn(),
}));

vi.mock('../../utils/closeTabConfirmation', () => ({
  handleBeforeUnload: vi.fn(),
  shouldConfirmTabClose: vi.fn(() => false),
}));

vi.mock('../../utils/pdfExport', () => ({
  buildPdfFilename: (componentName: string) => pdfExportMocks.buildFilename(componentName),
  getPdfExportUnsupportedReason: (element: HTMLElement) => pdfExportMocks.getUnsupportedReason(element),
  saveElementAsPdf: (element: HTMLElement, filename: string) => pdfExportMocks.saveElement(element, filename),
  waitForNextPaint: () => pdfExportMocks.waitForNextPaint(),
}));

vi.mock('../../utils/deferredModules', async (importOriginal) => {
  const actual = await importOriginal<typeof DeferredModules>();
  return {
    ...actual,
    loadPdfExport: async () => {
      await pdfExportMocks.loadGate;
      if (pdfExportMocks.loadFailure) throw pdfExportMocks.loadFailure;
      return actual.loadPdfExport();
    },
  };
});

vi.mock('../../utils/notifications', () => ({
  hideNotification: (notificationId: string) => pdfExportMocks.hideNotification(notificationId),
  showNotification: (notification: unknown) => pdfExportMocks.showNotification(notification),
}));

vi.mock('react-router', () => ({
  Outlet: () => <div data-testid="outlet" />,
  useSearchParams: () => [new URLSearchParams(), vi.fn()],
}));

vi.mock('@mantine/core', () => ({
  useComputedColorScheme: () => 'light',
  Modal: ({ children, title }: { children: ReactNode; title: string }) => <div role="dialog" aria-label={title}>{children}</div>,
  Group: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  Stack: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  Title: ({ children }: { children: ReactNode }) => <h3>{children}</h3>,
  ActionIcon: ({
    'aria-label': ariaLabel, children,
  }: { 'aria-label'?: string; children: ReactNode }) => (
    <button type="button" aria-label={ariaLabel}>{children}</button>
  ),
  AppShell: Object.assign(
    ({ children }: { children: ReactNode }) => <div data-testid="app-shell">{children}</div>,
    {
      Header: ({ children }: { children: ReactNode }) => <header>{children}</header>,
      Navbar: ({ children }: { children: ReactNode }) => <nav>{children}</nav>,
      Aside: ({ children }: { children: ReactNode }) => <aside>{children}</aside>,
      Main: ({
        children, className, 'data-sidebar-open': sidebarOpen,
      }: { children: ReactNode; className?: string; 'data-sidebar-open'?: boolean }) => (
        <main className={className} data-sidebar-open={sidebarOpen}>{children}</main>
      ),
      Footer: ({ children }: { children: ReactNode }) => <footer>{children}</footer>,
    },
  ),
  Button: ({ children, onClick, loading }: { children: ReactNode; onClick?: () => void; loading?: boolean }) => <button type="button" onClick={onClick} data-loading={loading || undefined}>{children}</button>,
  Flex: forwardRef<HTMLDivElement, { children: ReactNode }>(function Flex({ children }, ref) { // eslint-disable-line prefer-arrow-callback
    return <div ref={ref} data-pdf-export-root>{children}</div>;
  }),
  Text: ({ children, c }: { children: ReactNode; c?: string }) => <p data-color={c}>{children}</p>,
  Menu: Object.assign(
    ({ children }: { children: ReactNode }) => <div>{children}</div>,
    {
      Target: ({ children }: { children: ReactNode }) => <div>{children}</div>,
      Dropdown: ({ children }: { children: ReactNode }) => <div>{children}</div>,
      Item: ({
        children, disabled, onClick,
      }: { children: ReactNode; disabled?: boolean; onClick?: () => void }) => (
        <button type="button" disabled={disabled} onClick={onClick}>{children}</button>
      ),
    },
  ),
}));

vi.mock('@tabler/icons-react', () => ({
  IconArrowLeft: () => null,
  IconDotsVertical: () => null,
  IconFileTypePdf: () => null,
}));

// ── tests ─────────────────────────────────────────────────────────────────────

describe('StepRenderer', () => {
  beforeEach(() => {
    gamepadMocks.capture = false;
    gamepadMocks.options = undefined;
    gamepadMocks.events = undefined;
    mockDispatch.mockClear();
    mockSetAlertModal.mockClear();
    mockSubscribeToParticipantDataWriteErrors.mockReset();
    pdfExportMocks.buildFilename.mockClear();
    pdfExportMocks.getUnsupportedReason.mockReset().mockReturnValue(undefined);
    pdfExportMocks.hideNotification.mockClear();
    pdfExportMocks.saveElement.mockReset().mockResolvedValue(undefined);
    pdfExportMocks.showNotification.mockClear();
    pdfExportMocks.waitForNextPaint.mockReset().mockResolvedValue(undefined);
    pdfExportMocks.loadFailure = null;
    pdfExportMocks.loadGate = null;
    mockShowTitleBar = true;
    mockShowStudyBrowser = false;
    mockDevelopmentModeEnabled = false;
    recordingMocks.value = { isRejected: false };
    mockUseParticipantSessionGuards.mockClear();
    mockComponentSidebar = true;
    mockStorageEngine = {
      subscribeToParticipantDataWriteErrors: mockSubscribeToParticipantDataWriteErrors,
    };
    vi.mocked(shouldConfirmTabClose).mockReturnValue(false);
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  test('keeps the main content free of form-only gutters', async () => {
    const { container } = await act(async () => render(<StepRenderer />));
    const content = container.querySelector<HTMLElement>('.study-content');

    expect(content?.style.padding).toBe('');
    expect(content?.querySelector('[data-testid="outlet"]')).not.toBeNull();
  });

  test('captures a quick stick flick and flushes its resting position before saving', async () => {
    gamepadMocks.capture = true;
    const { unmount } = await act(async () => render(<StepRenderer />));
    expect(gamepadMocks.options?.enabled).toBe(true);
    vi.useFakeTimers();

    act(() => {
      gamepadMocks.options?.onAxes?.([0], 1000);
      gamepadMocks.options?.onAxes?.([1], 1020);
      gamepadMocks.options?.onAxes?.([0], 1040);
    });
    expect(gamepadMocks.events?.current.filter((event) => event[1] === 'gamepadaxis')).toHaveLength(2);
    act(() => vi.advanceTimersByTime(100));

    act(() => {
      gamepadMocks.options?.onAxes?.([1], 1200);
      gamepadMocks.options?.onAxes?.([0], 1220);
      gamepadMocks.events?.flushPending?.();
    });

    expect(gamepadMocks.events?.current.filter((event) => event[1] === 'gamepadaxis')).toEqual([
      [1000, 'gamepadaxis', [0]],
      [1020, 'gamepadaxis', [1]],
      [1040, 'gamepadaxis', [0]],
      [1200, 'gamepadaxis', [1]],
      [1220, 'gamepadaxis', [0]],
    ]);
    unmount();
  });

  test('shows the blocking storage modal when a queued participant data write fails', async () => {
    let onParticipantDataWriteError: ((error: Error) => void) | undefined;
    const unsubscribe = vi.fn();
    mockSubscribeToParticipantDataWriteErrors.mockImplementation((callback) => {
      onParticipantDataWriteError = callback;
      return unsubscribe;
    });

    const { unmount } = await act(async () => render(<StepRenderer />));
    act(() => {
      onParticipantDataWriteError?.(new Error('write failed'));
    });

    expect(mockSetAlertModal).toHaveBeenCalledWith({
      show: true,
      message: 'Your response could not be saved because the connection to the server was interrupted. Please check your internet connection, then click Retry. You can continue once your response is fully saved.',
      title: 'Failed to Save Response',
    });
    expect(mockDispatch).toHaveBeenCalledWith(expect.objectContaining({ type: 'setAlertModal' }));

    unmount();
    expect(unsubscribe).toHaveBeenCalledTimes(1);
  });

  test('connects a real delayed write failure to the blocking storage modal', async () => {
    const storageEngine = new FailingQueuedWriteStorageEngine();
    await storageEngine.connect();
    await storageEngine.initializeStudyDb('listener-integration-study');
    storageEngine.initializeParticipantForTest({
      participantId: 'participant-1',
      participantConfigHash: 'config-hash',
      sequence: {} as ParticipantData['sequence'],
      participantIndex: 1,
      answers: {},
      searchParams: {},
      metadata: {
        userAgent: 'test-agent',
        resolution: { width: 1920, height: 1080 },
        language: 'en-US',
        ip: '',
      },
      rejected: false,
      participantTags: [],
      stage: 'DEFAULT',
    });
    mockStorageEngine = storageEngine;
    await act(async () => render(<StepRenderer />));
    const answer = {
      identifier: 'intro_0',
      answer: { response: 'saved locally' },
    } as unknown as StoredAnswer;

    storageEngine.failNextWrite();
    await storageEngine.saveAnswers({ intro_0: answer });
    await expect(storageEngine.flushPendingParticipantData()).rejects.toThrow('Queued participant upload failed');

    expect(mockSetAlertModal).toHaveBeenCalledWith(expect.objectContaining({
      show: true,
      title: 'Failed to Save Response',
    }));
    expect(mockDispatch).toHaveBeenCalledWith(expect.objectContaining({ type: 'setAlertModal' }));
  });

  test('renders the app shell', async () => {
    const { getByTestId } = await act(async () => render(<StepRenderer />));
    expect(getByTestId('app-shell')).toBeDefined();
  });

  test.each([true, false])('sets the content layout sidebar state to %s', async (sidebarOpen) => {
    mockComponentSidebar = sidebarOpen;
    const { container } = await act(async () => render(<StepRenderer />));

    expect(container.querySelector('.main')?.getAttribute('data-sidebar-open')).toBe(String(sidebarOpen));
  });

  test('places the header and main content before the study browser in reading order', async () => {
    mockShowStudyBrowser = true;
    mockDevelopmentModeEnabled = true;
    const { container } = await act(async () => render(<StepRenderer />));
    const header = container.querySelector('[data-testid="app-header"]');
    const aside = container.querySelector('[data-testid="app-aside"]');
    const main = container.querySelector('main');
    const orderedElements = Array.from(container.querySelectorAll('*'));

    expect(header).not.toBeNull();
    expect(aside).not.toBeNull();
    expect(main).not.toBeNull();
    expect(orderedElements.indexOf(header!)).toBeLessThan(orderedElements.indexOf(main!));
    expect(orderedElements.indexOf(main!)).toBeLessThan(orderedElements.indexOf(aside!));
  });

  test('renders outlet (study content area)', async () => {
    const { getAllByTestId } = await act(async () => render(<StepRenderer />));
    expect(getAllByTestId('outlet').length).toBeGreaterThan(0);
  });

  test.each([false, true])('shows recording failure only outside Development Mode (dev=%s)', async (developmentMode) => {
    mockDevelopmentModeEnabled = developmentMode;
    recordingMocks.value = { isRejected: true, studyHasScreenRecording: false };
    const { queryByRole, getByRole, getByTestId } = await act(async () => render(<StepRenderer />));
    // It replaces the task in the main area, so the header can still show the recording error.
    const stopped = queryByRole('heading', { name: 'Recording Stopped' });
    expect(stopped ? getByRole('main').contains(stopped) : false).toBe(!developmentMode);
    expect(!!getByTestId('outlet').closest('[hidden]')).toBe(!developmentMode);
  });

  test.each([
    [{ screen: true, webcam: false, microphone: false }, 'Share your screen', 'Share screen'],
    [{ screen: false, webcam: true, microphone: false }, 'Turn on your webcam', 'Turn on webcam'],
    [{ screen: false, webcam: true, microphone: true }, 'Turn on your webcam and microphone', 'Turn on webcam'],
    [{ screen: false, webcam: false, microphone: true }, 'Turn on your microphone', 'Turn on microphone'],
  ] as const)('requests missing capture from the recording blocker (%j)', async (missingCapture, message, button) => {
    const requestRecordingCapture = vi.fn();
    recordingMocks.value = {
      isRejected: false, isRecordingBlocked: true, missingCapture, requestRecordingCapture,
    };
    const { getByRole, getByText } = await act(async () => render(<StepRenderer />));

    const heading = getByRole('heading', { name: 'Recording required' });
    const main = getByRole('main');
    expect(main.contains(heading)).toBe(true);
    expect(main.getAttribute('data-sidebar-open')).toBe('false');
    expect(getByText(`${message} to continue this task.`)).not.toBeNull();
    getByRole('button', { name: button }).click();
    expect(requestRecordingCapture).toHaveBeenCalledOnce();
  });

  test('keeps one persistent alert region in the recording blocker while it is shown', async () => {
    const blocked = (screenRecordingError: string | null, audioRecordingError: string | null) => ({
      isRejected: false,
      isRecordingBlocked: true,
      missingCapture: { screen: true, webcam: false, microphone: false },
      screenRecordingError,
      audioRecordingError,
    });
    recordingMocks.value = blocked(null, null);

    const { getByRole, queryByTestId, rerender } = await act(async () => render(<StepRenderer />));
    expect(getByRole('heading', { name: 'Recording required' })).not.toBeNull();
    const alert = getByRole('alert');
    const lines = () => Array.from(alert.children);
    const update = async (screenRecordingError: string | null, audioRecordingError: string | null) => {
      recordingMocks.value = blocked(screenRecordingError, audioRecordingError);
      await act(async () => rerender(<StepRenderer />));
      expect(getByRole('alert')).toBe(alert);
    };

    expect(queryByTestId('outlet')).toBeNull();
    expect(alert.textContent).toBe('');

    await update('Recording permission denied', null);
    expect(lines().map((line) => line.textContent)).toEqual(['Recording permission denied']);

    await update('Recording permission denied', 'Microphone permission denied');
    expect(lines().map((line) => line.textContent)).toEqual(['Recording permission denied', 'Microphone permission denied']);
    lines().forEach((line) => expect(line.getAttribute('data-color')).toBe('red'));

    await update(null, null);
    expect(alert.textContent).toBe('');
  });

  test('blocks an audio trial until the participant allows the microphone', async () => {
    const retryAudioRecording = vi.fn();
    const blockedMicrophone = (isAudioRequestPending: boolean) => ({
      isRejected: false,
      isRecordingBlocked: false,
      isMicrophoneBlocked: true,
      isAudioRequestPending,
      retryAudioRecording,
      audioRecordingError: 'No microphone was found. Connect a microphone, then click Try again.',
    });
    recordingMocks.value = blockedMicrophone(false);

    const {
      getByRole, getByText, queryByTestId, rerender,
    } = await act(async () => render(<StepRenderer />));

    const outlet = queryByTestId('outlet');
    expect(outlet?.closest('[hidden]')).not.toBeNull();
    expect(getByRole('dialog', { name: 'Microphone required' })).not.toBeNull();
    expect(getByText('Your microphone is needed to continue this task.')).toBeDefined();
    expect(getByRole('alert').textContent).toBe('No microphone was found. Connect a microphone, then click Try again.');
    expect(mockUseParticipantSessionGuards).not.toHaveBeenCalled();
    getByRole('button', { name: 'Try again' }).click();
    expect(retryAudioRecording).toHaveBeenCalledTimes(1);

    // Each retry changes the alert, so every result is announced.
    recordingMocks.value = blockedMicrophone(true);
    await act(async () => rerender(<StepRenderer />));
    expect(getByRole('alert').textContent).toBe('Checking your microphone…');

    recordingMocks.value = { ...blockedMicrophone(false), isMicrophoneBlocked: false };
    await act(async () => rerender(<StepRenderer />));
    expect(queryByTestId('outlet')).toBe(outlet);
    expect(outlet?.closest('[hidden]')).toBeNull();
  });

  test('does not run extra session guards while the trial is shown', async () => {
    await act(async () => render(<StepRenderer />));
    expect(mockUseParticipantSessionGuards).not.toHaveBeenCalled();
  });

  test('exports the current study content', async () => {
    const { getByRole } = await act(async () => render(<StepRenderer />));

    getByRole('button', { name: 'Export PDF' }).click();

    await waitFor(() => expect(pdfExportMocks.saveElement).toHaveBeenCalledTimes(1));
    expect(pdfExportMocks.buildFilename).toHaveBeenCalledWith('intro');
    const [exportRoot, filename] = pdfExportMocks.saveElement.mock.calls[0] as [HTMLElement, string];
    expect(exportRoot.hasAttribute('data-pdf-export-root')).toBe(true);
    expect(exportRoot.querySelector('[data-pdf-export-header]')?.textContent).toContain('Test Study');
    expect(exportRoot.querySelector('[data-pdf-export-header]')?.textContent).toContain('intro');
    expect(filename).toBe('intro_2026-08-20T14-37-09.pdf');
    expect(pdfExportMocks.hideNotification).toHaveBeenCalledWith('notification-id');
    expect(pdfExportMocks.showNotification).toHaveBeenCalledWith(expect.objectContaining({ title: 'PDF exported' }));
  });

  test('waits for the preparing notification to paint before generating the PDF', async () => {
    let finishPaint: (() => void) | undefined;
    pdfExportMocks.waitForNextPaint.mockImplementationOnce(() => new Promise((resolve) => {
      finishPaint = resolve;
    }));
    const { getByRole } = await act(async () => render(<StepRenderer />));

    getByRole('button', { name: 'Export PDF' }).click();

    await waitFor(() => expect(pdfExportMocks.waitForNextPaint).toHaveBeenCalledTimes(1));
    expect(pdfExportMocks.showNotification).toHaveBeenCalledWith(expect.objectContaining({
      title: 'Preparing PDF',
      animated: false,
      autoClose: false,
    }));
    expect(pdfExportMocks.saveElement).not.toHaveBeenCalled();

    await act(async () => finishPaint?.());
    await waitFor(() => expect(pdfExportMocks.saveElement).toHaveBeenCalledTimes(1));
  });

  test('prevents study-page interaction while the PDF snapshot is in progress', async () => {
    let finishExport: (() => void) | undefined;
    pdfExportMocks.saveElement.mockImplementationOnce(() => new Promise((resolve) => {
      finishExport = resolve;
    }));
    const { getByRole, container } = await act(async () => render(<StepRenderer />));
    const exportRoot = container.querySelector<HTMLElement>('[data-pdf-export-root]');

    getByRole('button', { name: 'Export PDF' }).click();

    await waitFor(() => expect(pdfExportMocks.saveElement).toHaveBeenCalledTimes(1));
    expect(exportRoot?.inert).toBe(true);
    expect(exportRoot?.getAttribute('aria-busy')).toBe('true');

    await act(async () => finishExport?.());
    await waitFor(() => expect(exportRoot?.getAttribute('aria-busy')).toBeNull());
    expect(exportRoot?.inert).toBe(false);
  });

  test('locks the study page while the PDF export code downloads', async () => {
    let finishLoading: (() => void) | undefined;
    pdfExportMocks.loadGate = new Promise((resolve) => { finishLoading = resolve; });
    const { getByRole, container } = await act(async () => render(<StepRenderer />));
    const exportRoot = container.querySelector<HTMLElement>('[data-pdf-export-root]');

    getByRole('button', { name: 'Export PDF' }).click();

    await waitFor(() => expect(exportRoot?.inert).toBe(true));
    expect(exportRoot?.getAttribute('aria-busy')).toBe('true');
    expect(pdfExportMocks.saveElement).not.toHaveBeenCalled();

    await act(async () => finishLoading?.());
    await waitFor(() => expect(pdfExportMocks.saveElement).toHaveBeenCalledOnce());
    await waitFor(() => expect(exportRoot?.inert).toBe(false));
  });

  test('offers PDF export when the title bar is hidden', async () => {
    mockShowTitleBar = false;
    const { getByRole, getByTestId, queryByRole } = await act(async () => render(<StepRenderer />));

    expect(getByRole('button', { name: 'Study actions' })).toBeDefined();
    // Recording status and warnings stay visible without the header.
    expect(getByTestId('recording-status')).toBeDefined();
    expect(queryByRole('button', { name: 'Export PDF' })).toBeNull();
    getByRole('button', { name: 'Export page as PDF' }).click();

    await waitFor(() => expect(pdfExportMocks.saveElement).toHaveBeenCalledTimes(1));
  });

  test('reports that pages containing external websites cannot be exported', async () => {
    pdfExportMocks.getUnsupportedReason.mockReturnValue(
      'Pages containing external websites cannot currently be exported to PDF.',
    );
    const { getByRole } = await act(async () => render(<StepRenderer />));

    getByRole('button', { name: 'Export PDF' }).click();

    await waitFor(() => expect(pdfExportMocks.showNotification).toHaveBeenCalledWith({
      title: 'PDF export unavailable',
      message: 'Pages containing external websites cannot currently be exported to PDF.',
      color: 'red',
    }));
    expect(pdfExportMocks.saveElement).not.toHaveBeenCalled();
  });

  test('asks the user to reload when the PDF export code cannot be downloaded, then allows retrying', async () => {
    pdfExportMocks.loadFailure = new DeferredModuleLoadError(new TypeError('Failed to fetch dynamically imported module'));
    const { getByRole } = await act(async () => render(<StepRenderer />));
    const exportButton = getByRole('button', { name: 'Export PDF' });

    exportButton.click();

    await waitFor(() => expect(pdfExportMocks.showNotification).toHaveBeenCalledWith({
      title: 'PDF export failed',
      message: 'PDF export could not be downloaded. Reload the page and try again.',
      color: 'red',
    }));
    expect(pdfExportMocks.saveElement).not.toHaveBeenCalled();

    pdfExportMocks.loadFailure = null;
    exportButton.click();
    await waitFor(() => expect(pdfExportMocks.saveElement).toHaveBeenCalledOnce());
  });

  test('reports a PDF generation failure and allows retrying', async () => {
    pdfExportMocks.saveElement
      .mockRejectedValueOnce(new Error('canvas failed'))
      .mockResolvedValueOnce(undefined);
    const { getByRole } = await act(async () => render(<StepRenderer />));
    const exportButton = getByRole('button', { name: 'Export PDF' });

    exportButton.click();
    await waitFor(() => expect(pdfExportMocks.showNotification).toHaveBeenCalledWith(expect.objectContaining({
      title: 'PDF export failed',
      color: 'red',
    })));
    await waitFor(() => expect((exportButton as HTMLButtonElement).disabled).toBe(false));
    exportButton.click();

    await waitFor(() => expect(pdfExportMocks.saveElement).toHaveBeenCalledTimes(2));
  });

  test('registers window event listeners and records visibility transitions immediately', async () => {
    const addSpy = vi.spyOn(window, 'addEventListener');
    const visibility = vi.spyOn(document, 'visibilityState', 'get');
    vi.useFakeTimers();
    await act(async () => render(<StepRenderer />));

    // Verify that event listeners were registered for tracked events
    const registeredEvents = addSpy.mock.calls.map(([event]) => event);
    expect(registeredEvents).toContain('focus');
    expect(registeredEvents).toContain('mousemove');
    expect(registeredEvents).toContain('scroll');

    window.dispatchEvent(new Event('focus', { bubbles: true }));
    window.dispatchEvent(new InputEvent('input', { data: 'x' }));
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'a' }));
    window.dispatchEvent(new KeyboardEvent('keyup', { key: 'a' }));
    window.dispatchEvent(new MouseEvent('mousedown', { clientX: 1, clientY: 2 }));
    window.dispatchEvent(new MouseEvent('mouseup', { clientX: 1, clientY: 2 }));
    window.dispatchEvent(new Event('resize'));
    window.dispatchEvent(new MouseEvent('mousemove', { clientX: 3, clientY: 4 }));
    window.dispatchEvent(new Event('scroll'));
    visibility.mockReturnValue('hidden');
    vi.setSystemTime(1000);
    document.dispatchEvent(new Event('visibilitychange'));
    visibility.mockReturnValue('visible');
    vi.setSystemTime(1010);
    document.dispatchEvent(new Event('visibilitychange'));

    expect(gamepadMocks.events!.current.filter((event) => event[1] === 'visibility')).toEqual([
      [1000, 'visibility', 'hidden'],
      [1010, 'visibility', 'visible'],
    ]);

    addSpy.mockRestore();
  });

  test('records document focus changes and ignores focus moves within the study', async () => {
    const hasFocus = vi.spyOn(document, 'hasFocus').mockReturnValue(true);
    const { getByRole, unmount } = await act(async () => render(
      <>
        <StepRenderer />
        <input aria-label="Study response" />
      </>,
    ));
    const events = gamepadMocks.events!.current;
    const focusEvents = () => events.filter((event) => event[1] === 'windowfocus');
    fireEvent.blur(getByRole('textbox', { name: 'Study response' }));
    fireEvent.blur(window); // An iframe can trigger window blur while the document still has focus.
    fireEvent.focus(window);
    expect(focusEvents()).toEqual([]);

    hasFocus.mockReturnValue(false);
    fireEvent.blur(window);
    fireEvent.blur(window);
    hasFocus.mockReturnValue(true);
    fireEvent.focus(window);
    expect(focusEvents()).toEqual([
      [expect.any(Number), 'windowfocus', 'blurred'],
      [expect.any(Number), 'windowfocus', 'focused'],
    ]);

    unmount();
    hasFocus.mockReturnValue(false);
    fireEvent.blur(window);
    expect(focusEvents()).toHaveLength(2);
  });

  test('cleanup removes all event listeners on unmount', async () => {
    const { unmount } = await act(async () => render(<StepRenderer />));
    // Unmount triggers the useEffect cleanup which removes all event listeners
    expect(() => act(() => { unmount(); })).not.toThrow();
  });

  test('records mapped arrows from focused response cards and removes the recorder on unmount', async () => {
    const onSelect = vi.fn();
    const { getByRole, unmount } = await act(async () => render(
      <>
        <StepRenderer />
        <KeyMapper options={[{ label: 'Down', value: 'down', key: 'ArrowDown' }]} onSelect={onSelect} />
        <button type="button" role="radio" aria-checked="false">Left</button>
      </>,
    ));
    const card = getByRole('radio', { name: 'Left' });
    card.focus();
    vi.useFakeTimers();
    fireEvent.keyDown(card, { key: 'ArrowDown' });

    expect(onSelect).toHaveBeenCalledExactlyOnceWith('down', 'keyboard');
    const events = gamepadMocks.events!.current;
    act(() => vi.advanceTimersByTime(100));
    expect(events.filter((event) => event[1] === 'keydown')).toEqual([
      [expect.any(Number), 'keydown', 'ArrowDown'],
    ]);

    unmount();
    fireEvent.keyDown(document.body, { key: 'ArrowDown' });
    act(() => vi.advanceTimersByTime(100));
    expect(events.filter((event) => event[1] === 'keydown')).toHaveLength(1);
  });

  test('beforeunload listener added when shouldConfirmClose is true', async () => {
    vi.mocked(shouldConfirmTabClose).mockReturnValue(true);
    const addEventSpy = vi.spyOn(window, 'addEventListener');
    const { unmount } = await act(async () => render(<StepRenderer />));
    expect(addEventSpy).toHaveBeenCalledWith('beforeunload', expect.any(Function));
    // Unmount triggers cleanup: removeEventListener
    act(() => { unmount(); });
    addEventSpy.mockRestore();
    vi.mocked(shouldConfirmTabClose).mockReturnValue(false);
  });
});
