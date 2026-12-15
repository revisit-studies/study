import { forwardRef, ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  render, act, cleanup, screen,
} from '@testing-library/react';
import {
  afterEach, beforeEach, describe, expect, test, vi,
} from 'vitest';
import { AppHeader } from '../AppHeader';
import { getNewParticipant } from '../../../utils/nextParticipant';
import type * as HandleComponentInheritanceModule from '../../../utils/handleComponentInheritance';

// ── mutable state ─────────────────────────────────────────────────────────────

let mockStorageEngineFailedToConnect = false;
let mockedCurrentComponent = 'componentA';
let mockIsAnalysis = false;
let mockComponentHelpTextPath: string | undefined;

let mockedRecordingContext = {
  isScreenRecording: false,
  isWebcamRecording: false,
  isAudioRecording: false,
  setIsMuted: vi.fn(),
  isMuted: false,
  clickToRecord: false,
  isSpeakingWhileMuted: false,
  showMutedWarning: false,
  screenRecordingError: null as string | null,
  captureErrorMedium: null as 'screen' | 'webcam' | null,
  audioRecordingError: null as string | null,
  isAudioRequestPending: false,
  isScreenShareBlocked: false,
  currentComponentHasAudioRecording: false,
  currentComponentHasScreenRecording: false,
  currentComponentHasWebcamRecording: false,
  showDevelopmentRecordingError: true,
  audioStatus: 'idle' as 'idle' | 'pending' | 'recording' | 'denied',
  isRecordingPaused: false,
  studyHasAudioRecording: false,
  studyHasScreenRecording: false,
  studyHasWebcamRecording: false,
  isScreenCapturing: false,
  hasActiveScreenCapture: () => false,
  isWebcamCapturing: false,
  isMicrophonePermissionGranted: false,
};

// ── mocks ─────────────────────────────────────────────────────────────────────

const mockStudyConfig = {
  studyRules: undefined,
  studyMetadata: { title: 'Test Study' },
  uiConfig: {
    logoPath: 'logo.png',
    withProgressBar: false,
    showTitle: true,
    contactEmail: 'test@test.com',
    helpTextPath: undefined as string | undefined,
  },
  components: {},
  sequences: {},
};

vi.mock('@mantine/core', () => ({
  useComputedColorScheme: () => 'light',
  ActionIcon: ({
    'aria-label': ariaLabel, children, onClick,
  }: { 'aria-label'?: string; children: ReactNode; onClick?: () => void }) => (
    <button type="button" aria-label={ariaLabel} onClick={onClick}>{children}</button>
  ),
  AppShell: Object.assign(
    ({ children }: { children: ReactNode }) => <div>{children}</div>,
    { Header: ({ children }: { children: ReactNode }) => <header>{children}</header> },
  ),
  Box: ({
    children, role, 'aria-label': ariaLabel, tabIndex,
  }: { children: ReactNode; role?: string; 'aria-label'?: string; tabIndex?: number }) => <div role={role} aria-label={ariaLabel} tabIndex={tabIndex}>{children}</div>,
  Badge: ({ children, role }: { children: ReactNode; role?: string }) => <span role={role}>{children}</span>,
  Button: ({ children, onClick }: { children: ReactNode; onClick?: () => void }) => (
    <button type="button" onClick={onClick}>{children}</button>
  ),
  Flex: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  Group: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  Image: ({ src, alt }: { src?: string; alt?: string }) => <img src={src} alt={alt} />,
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
      Divider: () => <hr />,
    },
  ),
  Progress: ({ value }: { value: number }) => <div data-testid="progress" data-value={value} />,
  Space: () => <span />,
  ThemeIcon: ({
    'aria-label': ariaLabel, children, role, tabIndex,
  }: { 'aria-label'?: string; children: ReactNode; role?: string; tabIndex?: number }) => (
    <div role={role} aria-label={ariaLabel} tabIndex={tabIndex}>{children}</div>
  ),
  Title: forwardRef<HTMLHeadingElement, { children: ReactNode }>(function Title({ children }, ref) { // eslint-disable-line prefer-arrow-callback
    return <h1 ref={ref}>{children}</h1>;
  }),
  Tooltip: ({ children, label }: { children: ReactNode; label?: ReactNode }) => <div data-tooltip={typeof label === 'string' ? label : undefined}>{children}</div>,
  Text: ({ children }: { children: ReactNode }) => <p>{children}</p>,
}));

vi.mock('@tabler/icons-react', () => ({
  IconChartHistogram: () => null,
  IconDotsVertical: () => null,
  IconFileTypePdf: () => null,
  IconMail: () => null,
  IconMicrophone: () => null,
  IconMicrophoneOff: () => null,
  IconSchema: () => null,
  IconScreenShare: () => null,
  IconScreenShareOff: () => null,
  IconUserPlus: () => null,
  IconVideo: () => null,
  IconVideoOff: () => null,
}));

vi.mock('react-router', () => ({
  useHref: () => '/test-study',
  useParams: () => ({ funcIndex: undefined }),
}));

vi.mock('../../../routes/utils', () => ({
  useCurrentComponent: () => mockedCurrentComponent,
  useCurrentStep: () => 0,
  useStudyId: () => 'test-study',
}));

vi.mock('../../../store/store', () => ({
  useStoreSelector: (selector: (s: Record<string, unknown>) => unknown) => selector({
    config: mockStudyConfig,
    answers: {},
    storageEngineFailedToConnect: mockStorageEngineFailedToConnect,
    modes: { developmentModeEnabled: false },
    showStudyBrowser: false,
  }),
  useStoreDispatch: () => vi.fn(),
  useStoreActions: () => ({
    toggleShowHelpText: vi.fn(),
    toggleStudyBrowser: vi.fn(),
    incrementHelpCounter: vi.fn(),
    setAlertModal: vi.fn(),
  }),
  useFlatSequence: () => [],
}));

vi.mock('../../../storage/storageEngineHooks', () => ({
  useStorageEngine: () => ({ storageEngine: { getEngine: () => 'localStorage', updateProgressData: vi.fn() } }),
}));

vi.mock('../../../storage/engines/utils', () => ({
  calculateProgressData: vi.fn(() => ({ completedSteps: 0, totalSteps: 1 })),
}));

vi.mock('../../../utils/Prefix', () => ({ PREFIX: '/' }));
vi.mock('../../../utils/nextParticipant', () => ({ getNewParticipant: vi.fn() }));

vi.mock('../../../utils/handleComponentInheritance', async (importOriginal) => ({
  ...await importOriginal<typeof HandleComponentInheritanceModule>(),
  studyComponentToIndividualComponent: vi.fn(() => ({
    withProgressBar: false,
    showTitle: true,
    helpTextPath: mockComponentHelpTextPath,
  })),
}));

vi.mock('../../../store/hooks/useRecording', () => ({
  useRecordingContext: () => mockedRecordingContext,
}));

vi.mock('../../../store/hooks/useIsAnalysis', () => ({
  useIsAnalysis: () => mockIsAnalysis,
}));

vi.mock('../../../utils/useDeviceRules', () => ({
  useDeviceRules: () => ({
    isBrowserAllowed: true,
    isDeviceAllowed: true,
    isInputAllowed: true,
    isDisplayAllowed: true,
  }),
}));

vi.mock('../../../utils/notifications', () => ({
  hideNotification: vi.fn(),
  showNotification: vi.fn(() => 'notification-id'),
}));

vi.mock('../RecordingControls', () => ({
  RecordingControls: () => <div data-testid="recording-controls" />,
}));

vi.mock('../../../utils/recordingWarnings', () => ({
  getMutedInstruction: () => 'Muted warning',
}));

/** Reads the recording status icons in header order. */
function recordingStatuses(container: HTMLElement) {
  return [...container.querySelectorAll('[role="img"][aria-label]')]
    .filter((element) => element.tagName !== 'IMG')
    .map((element) => element.getAttribute('aria-label'));
}

// ── tests ─────────────────────────────────────────────────────────────────────

describe('AppHeader interactive', () => {
  beforeEach(() => { mockStorageEngineFailedToConnect = false; });
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  test('covers storageEngineFailedToConnect effect: setTimeout setup and callback', async () => {
    mockStorageEngineFailedToConnect = true;
    vi.useFakeTimers();
    await act(async () => { render(<AppHeader developmentModeEnabled={false} dataCollectionEnabled />); });
    await act(async () => { vi.advanceTimersByTime(5000); });
  });

  test('covers cleanup of storageEngineFailedToConnect effect on unmount', async () => {
    mockStorageEngineFailedToConnect = true;
    vi.useFakeTimers();
    const { unmount } = await act(async () => render(
      <AppHeader developmentModeEnabled={false} dataCollectionEnabled />,
    ));
    unmount();
  });
});

describe('AppHeader', () => {
  beforeEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    mockStorageEngineFailedToConnect = false;
    mockIsAnalysis = false;
    mockedCurrentComponent = 'componentA';
    mockComponentHelpTextPath = undefined;
    mockStudyConfig.uiConfig.helpTextPath = undefined;
    mockedRecordingContext = {
      isScreenRecording: false,
      isWebcamRecording: false,
      isAudioRecording: false,
      setIsMuted: vi.fn(),
      isMuted: false,
      clickToRecord: false,
      isSpeakingWhileMuted: false,
      showMutedWarning: false,
      screenRecordingError: null,
      captureErrorMedium: null,
      audioRecordingError: null,
      isAudioRequestPending: false,
      isScreenShareBlocked: false,
      currentComponentHasAudioRecording: false,
      currentComponentHasScreenRecording: false,
      currentComponentHasWebcamRecording: false,
      showDevelopmentRecordingError: true,
      audioStatus: 'idle',
      isRecordingPaused: false,
      studyHasAudioRecording: false,
      studyHasScreenRecording: false,
      studyHasWebcamRecording: false,
      isScreenCapturing: false,
      hasActiveScreenCapture: () => false,
      isWebcamCapturing: false,
      isMicrophonePermissionGranted: false,
    };
  });

  afterEach(() => {
    cleanup();
  });

  test.each(['screen', 'webcam', 'audio'])('shows missing %s recording in Development Mode', (medium) => {
    mockedRecordingContext = {
      ...mockedRecordingContext,
      currentComponentHasScreenRecording: medium === 'screen',
      currentComponentHasWebcamRecording: medium === 'webcam',
      currentComponentHasAudioRecording: medium === 'audio',
    };
    const html = renderToStaticMarkup(<AppHeader developmentModeEnabled dataCollectionEnabled />);
    expect(html).toContain('Warning: Not Recording');
  });

  test('hides the Development Mode warning pill before recording permission has been reached', () => {
    mockedRecordingContext.currentComponentHasScreenRecording = true;
    mockedRecordingContext.showDevelopmentRecordingError = false;
    mockedRecordingContext.screenRecordingError = 'Recording permission denied';
    mockedRecordingContext.captureErrorMedium = 'screen';
    const html = renderToStaticMarkup(<AppHeader developmentModeEnabled dataCollectionEnabled />);
    expect(html).not.toContain('Warning: Not Recording');
  });

  test.each(['end', '__dynamicLoading'])('does not show a recording warning on %s', (component) => {
    mockedCurrentComponent = component;
    mockedRecordingContext.currentComponentHasScreenRecording = true;
    mockedRecordingContext.screenRecordingError = 'Recording permission denied';
    mockedRecordingContext.captureErrorMedium = 'screen';
    const html = renderToStaticMarkup(<AppHeader developmentModeEnabled dataCollectionEnabled />);
    expect(html).not.toContain('Warning: Not Recording');
  });

  test('keeps the Development Mode warning until whole-monitor sharing is confirmed', () => {
    mockedRecordingContext = {
      ...mockedRecordingContext,
      currentComponentHasScreenRecording: true,
      isScreenCapturing: true,
      hasActiveScreenCapture: () => false,
    };
    const html = renderToStaticMarkup(<AppHeader developmentModeEnabled dataCollectionEnabled />);
    expect(html).toContain('Warning: Not Recording');
  });

  test('clears the Development Mode warning pill when required capture is enabled', () => {
    mockedRecordingContext = {
      ...mockedRecordingContext,
      currentComponentHasScreenRecording: true,
      currentComponentHasAudioRecording: true,
      isScreenCapturing: true,
      hasActiveScreenCapture: () => true,
      isMicrophonePermissionGranted: true,
    };
    const html = renderToStaticMarkup(<AppHeader developmentModeEnabled dataCollectionEnabled />);
    expect(html).not.toContain('Warning: Not Recording');
  });

  test('does not show a recording warning on a task that does not request it', () => {
    const html = renderToStaticMarkup(<AppHeader developmentModeEnabled dataCollectionEnabled />);
    expect(html).not.toContain('Warning: Not Recording');
  });

  test('renders progress bar in normal mode', () => {
    const html = renderToStaticMarkup(
      <AppHeader developmentModeEnabled={false} dataCollectionEnabled />,
    );
    expect(html.length).toBeGreaterThan(0);
    // No "Demo Mode" badge when data collection is enabled
    expect(html).not.toContain('Demo Mode');
  });

  test.each([
    ['component only', 'component-help.md', undefined, true],
    ['global only', undefined, 'global-help.md', true],
    ['both', 'component-help.md', 'global-help.md', true],
    ['neither', undefined, undefined, false],
  ])('shows Help when configured for %s', (_case, componentPath, globalPath, visible) => {
    mockComponentHelpTextPath = componentPath;
    mockStudyConfig.uiConfig.helpTextPath = globalPath;

    const html = renderToStaticMarkup(<AppHeader developmentModeEnabled={false} dataCollectionEnabled />);

    expect(html.includes('>Help</button>')).toBe(visible);
  });

  test('shows study browser and analyze links in development mode', () => {
    const html = renderToStaticMarkup(
      <AppHeader developmentModeEnabled dataCollectionEnabled />,
    );
    expect(html).toContain('Study Browser');
    expect(html).toContain('Analyze');
    expect(html).toContain('Next Participant');
  });

  test('exports the current page from the study menu', () => {
    const onExportPdf = vi.fn();
    const { getByRole } = render(
      <AppHeader
        developmentModeEnabled={false}
        dataCollectionEnabled
        onExportPdf={onExportPdf}
      />,
    );

    getByRole('button', { name: 'Export page as PDF' }).click();

    expect(onExportPdf).toHaveBeenCalledTimes(1);
  });

  test('labels the study actions menu for assistive technology', () => {
    const { getByRole } = render(
      <AppHeader developmentModeEnabled={false} dataCollectionEnabled />,
    );

    expect(getByRole('button', { name: 'Study actions' })).toBeDefined();
  });

  test('disables PDF export while a download is being prepared', () => {
    const { getByRole } = render(
      <AppHeader
        developmentModeEnabled={false}
        dataCollectionEnabled
        isExportingPdf
        onExportPdf={vi.fn()}
      />,
    );

    expect((getByRole('button', { name: 'Exporting PDF…' }) as HTMLButtonElement).disabled).toBe(true);
  });

  test('keeps PDF export available and disables Next Participant in analysis replay mode', () => {
    mockIsAnalysis = true;
    const onExportPdf = vi.fn();
    const { getByRole } = render(
      <AppHeader developmentModeEnabled dataCollectionEnabled onExportPdf={onExportPdf} />,
    );

    getByRole('button', { name: 'Export page as PDF' }).click();
    expect(onExportPdf).toHaveBeenCalledTimes(1);
    const nextParticipant = getByRole('button', { name: 'Next Participant' });
    expect((nextParticipant as HTMLButtonElement).disabled).toBe(true);
    nextParticipant.click();
    expect(vi.mocked(getNewParticipant)).not.toHaveBeenCalled();
  });

  test('renders header content when data collection is disabled', () => {
    const html = renderToStaticMarkup(
      <AppHeader developmentModeEnabled={false} dataCollectionEnabled={false} />,
    );
    expect(html).toContain('Demo Mode');
    // Dev mode controls should not appear
    expect(html).not.toContain('Study Browser');
  });

  // --- Audio/recording state tests from original file ---

  test('shows disabled mic state when audio permission is denied before recording starts', () => {
    mockedRecordingContext = {
      ...mockedRecordingContext,
      clickToRecord: true,
      currentComponentHasAudioRecording: true,
      audioRecordingError: 'Microphone permission denied',
      audioStatus: 'denied',
    };

    const html = renderToStaticMarkup(<AppHeader developmentModeEnabled={false} dataCollectionEnabled />);

    // The error text is rendered directly in a <p> element
    expect(html).toContain('Microphone permission denied');
  });

  test('shows pending mic state before audio permission is granted', () => {
    mockedRecordingContext = {
      ...mockedRecordingContext,
      clickToRecord: true,
      currentComponentHasAudioRecording: true,
      audioStatus: 'pending',
    };

    const html = renderToStaticMarkup(<AppHeader developmentModeEnabled={false} dataCollectionEnabled />);

    // Pending state renders an ActionIcon (button) with aria-label; tooltip labels don't render in static markup
    expect(html).toContain('<button');
  });

  test('hides stale mic error outside audio and permission pages', () => {
    mockedRecordingContext = {
      ...mockedRecordingContext,
      audioRecordingError: 'Microphone permission denied',
      audioStatus: 'denied',
    };

    const html = renderToStaticMarkup(<AppHeader developmentModeEnabled={false} dataCollectionEnabled />);

    expect(html).not.toContain('Microphone error');
    expect(html).not.toContain('Microphone permission denied');
  });

  test('shows mic error on the screen recording permission page', () => {
    mockedCurrentComponent = '$screen-recording.components.screenRecordingPermission';
    mockedRecordingContext = {
      ...mockedRecordingContext,
      audioRecordingError: 'Microphone permission denied',
      audioStatus: 'denied',
    };

    const html = renderToStaticMarkup(<AppHeader developmentModeEnabled={false} dataCollectionEnabled />);

    expect(html).toContain('Microphone permission denied');
  });

  describe('audio not recorded indicator', () => {
    const audioOffLabel = 'Audio is not being recorded on this page';

    test('shows the recording controls and no muted indicator while audio is recording', () => {
      mockedRecordingContext = {
        ...mockedRecordingContext,
        studyHasAudioRecording: true,
        isMicrophonePermissionGranted: true,
        currentComponentHasAudioRecording: true,
        isAudioRecording: true,
        audioStatus: 'recording',
      };

      const html = renderToStaticMarkup(<AppHeader developmentModeEnabled={false} dataCollectionEnabled />);

      expect(html).toContain('data-testid="recording-controls"');
      expect(html).not.toContain(audioOffLabel);
    });

    test('shows the muted indicator after the recording controls when permission is granted but this page does not record audio', () => {
      mockedRecordingContext = {
        ...mockedRecordingContext,
        studyHasAudioRecording: true,
        studyHasScreenRecording: true,
        isMicrophonePermissionGranted: true,
        isScreenCapturing: true,
        isScreenRecording: true,
      };

      const { container, getByRole, getByTestId } = render(<AppHeader developmentModeEnabled={false} dataCollectionEnabled />);

      expect(recordingStatuses(container)).toEqual([audioOffLabel]);
      expect(getByTestId('recording-controls').compareDocumentPosition(getByRole('img', { name: audioOffLabel })))
        .toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    });

    test('shows the muted indicator on a page without any recording', () => {
      mockedRecordingContext = {
        ...mockedRecordingContext,
        studyHasAudioRecording: true,
        isMicrophonePermissionGranted: true,
      };

      const { getByRole } = render(<AppHeader developmentModeEnabled={false} dataCollectionEnabled />);

      expect(getByRole('img', { name: audioOffLabel })).toBeDefined();
    });

    test('shows nothing about audio for studies that never record audio', () => {
      mockedRecordingContext = {
        ...mockedRecordingContext,
        studyHasAudioRecording: false,
        studyHasScreenRecording: true,
        isMicrophonePermissionGranted: true,
        isScreenCapturing: true,
        isScreenRecording: true,
      };

      const html = renderToStaticMarkup(<AppHeader developmentModeEnabled={false} dataCollectionEnabled />);

      expect(html).toContain('data-testid="recording-controls"');
      expect(html).not.toContain(audioOffLabel);
    });

    test('hides the muted indicator while a dynamic block loads its next trial', () => {
      mockedCurrentComponent = '__dynamicLoading';
      mockedRecordingContext = {
        ...mockedRecordingContext,
        studyHasAudioRecording: true,
        isMicrophonePermissionGranted: true,
      };

      const html = renderToStaticMarkup(<AppHeader developmentModeEnabled={false} dataCollectionEnabled />);

      expect(html).not.toContain(audioOffLabel);
    });

    test('hides the muted indicator until microphone permission is granted', () => {
      mockedRecordingContext = {
        ...mockedRecordingContext,
        studyHasAudioRecording: true,
        isMicrophonePermissionGranted: false,
      };

      const html = renderToStaticMarkup(<AppHeader developmentModeEnabled={false} dataCollectionEnabled />);

      expect(html).not.toContain(audioOffLabel);
    });
  });

  describe('recording status icons', () => {
    test('shows a warning when required recording was skipped without raising an error', () => {
      mockedRecordingContext.currentComponentHasScreenRecording = true;
      const { getByRole } = render(<AppHeader developmentModeEnabled dataCollectionEnabled />);
      const warning = getByRole('status');
      expect(warning.textContent).toBe('Warning: Not Recording');
      expect(warning.parentElement?.getAttribute('data-tooltip')).toContain('participants cannot continue a task');
    });

    test('uses a warning pill for recording failures in Development Mode', () => {
      mockedRecordingContext = {
        ...mockedRecordingContext,
        screenRecordingError: 'Recording permission denied',
        captureErrorMedium: 'screen',
      };
      const { getByRole, queryByRole } = render(<AppHeader developmentModeEnabled dataCollectionEnabled />);
      const warning = getByRole('status');
      expect(warning.textContent).toBe('Warning: Not Recording');
      expect(warning.parentElement?.getAttribute('data-tooltip')).toContain('Recording permission denied');
      expect(queryByRole('alert')).toBeNull();
    });

    test('shows a recording error badge and a red screen icon with the full message in screen studies', () => {
      mockedRecordingContext = {
        ...mockedRecordingContext,
        studyHasScreenRecording: true,
        studyHasWebcamRecording: true,
        screenRecordingError: 'Recording permission denied',
        captureErrorMedium: 'screen',
      };

      const { container, getByRole } = render(<AppHeader developmentModeEnabled={false} dataCollectionEnabled />);

      const badge = getByRole('alert');
      expect(badge.textContent).toBe('Recording error');
      expect(badge.parentElement?.getAttribute('data-tooltip')).toBe('Recording permission denied');
      // A shared capture error is shown once, on the screen.
      expect(recordingStatuses(container)).toEqual(['Screen recording error: Recording permission denied']);
    });

    test('shows a failed webcam on the webcam even when the screen is shared', () => {
      mockedRecordingContext = {
        ...mockedRecordingContext,
        studyHasScreenRecording: true,
        studyHasWebcamRecording: true,
        isScreenCapturing: true,
        screenRecordingError: 'Recording permission denied',
        captureErrorMedium: 'webcam',
      };

      const { container } = render(<AppHeader developmentModeEnabled={false} dataCollectionEnabled />);

      expect(recordingStatuses(container)).toEqual([
        'Your screen is not being recorded on this page',
        'Webcam recording error: Recording permission denied',
      ]);
    });

    test('shows a denied microphone while the screen-share blocker waits, even on a page without audio', () => {
      mockedRecordingContext = {
        ...mockedRecordingContext,
        studyHasScreenRecording: true,
        studyHasAudioRecording: true,
        isScreenShareBlocked: true,
        audioRecordingError: 'Microphone permission denied',
        audioStatus: 'denied',
      };

      const { container, getByRole } = render(<AppHeader developmentModeEnabled={false} dataCollectionEnabled />);

      expect(getByRole('alert').textContent).toBe('Recording error');
      expect(recordingStatuses(container)).toEqual(['Microphone error: Microphone permission denied']);
    });

    test('shows that the first audio task is waiting for microphone permission', () => {
      mockedRecordingContext = {
        ...mockedRecordingContext,
        studyHasAudioRecording: true,
        currentComponentHasAudioRecording: true,
        audioStatus: 'pending',
        isAudioRequestPending: true,
      };

      const { container, rerender } = render(<AppHeader developmentModeEnabled={false} dataCollectionEnabled />);
      expect(recordingStatuses(container)).toEqual(['Waiting for microphone permission']);

      // Later tasks start almost instantly once permission is granted, so they do not flash the waiting icon.
      mockedRecordingContext = { ...mockedRecordingContext, isMicrophonePermissionGranted: true };
      rerender(<AppHeader developmentModeEnabled={false} dataCollectionEnabled />);
      expect(recordingStatuses(container)).toEqual([]);
    });

    test('lets keyboard users reach every status icon', () => {
      mockedRecordingContext = {
        ...mockedRecordingContext,
        studyHasScreenRecording: true,
        studyHasAudioRecording: true,
        isScreenCapturing: true,
        isMicrophonePermissionGranted: true,
      };

      const { container } = render(<AppHeader developmentModeEnabled={false} dataCollectionEnabled />);

      const icons = [...container.querySelectorAll('[role="img"][aria-label]')].filter((element) => element.tagName !== 'IMG');
      expect(icons.map((icon) => icon.getAttribute('tabindex'))).toEqual(['0', '0']);
    });

    test('shows only the microphone error when the microphone is denied on an audio page', () => {
      mockedRecordingContext = {
        ...mockedRecordingContext,
        studyHasAudioRecording: true,
        currentComponentHasAudioRecording: true,
        audioRecordingError: 'Microphone permission denied',
        audioStatus: 'denied',
      };

      const { container, getByRole } = render(<AppHeader developmentModeEnabled={false} dataCollectionEnabled />);

      expect(getByRole('alert').parentElement?.getAttribute('data-tooltip')).toBe('Microphone permission denied');
      expect(recordingStatuses(container)).toEqual(['Microphone error: Microphone permission denied']);
    });

    test('shows screen and webcam as off when captured but not recorded on this page', () => {
      mockedRecordingContext = {
        ...mockedRecordingContext,
        studyHasScreenRecording: true,
        studyHasWebcamRecording: true,
        isScreenCapturing: true,
        isWebcamCapturing: true,
      };

      const { container, queryByText } = render(<AppHeader developmentModeEnabled={false} dataCollectionEnabled />);

      expect(recordingStatuses(container)).toEqual([
        'Your screen is not being recorded on this page',
        'Your webcam is not being recorded on this page',
      ]);
      expect(queryByText('Recording')).toBeNull();
    });

    test('leaves active recordings to the recording controls', () => {
      mockedRecordingContext = {
        ...mockedRecordingContext,
        studyHasScreenRecording: true,
        studyHasWebcamRecording: true,
        studyHasAudioRecording: true,
        isScreenCapturing: true,
        isWebcamCapturing: true,
        isScreenRecording: true,
        isWebcamRecording: true,
        isAudioRecording: true,
        currentComponentHasAudioRecording: true,
        audioStatus: 'recording',
      };

      const { container, getByTestId } = render(<AppHeader developmentModeEnabled={false} dataCollectionEnabled />);

      expect(getByTestId('recording-controls')).toBeDefined();
      expect(recordingStatuses(container)).toEqual([]);
    });
  });

  test('renders the recording controls in the header', () => {
    mockedRecordingContext = { ...mockedRecordingContext, isScreenRecording: true };

    const html = renderToStaticMarkup(<AppHeader developmentModeEnabled={false} dataCollectionEnabled />);

    expect(html).toContain('data-testid="recording-controls"');
  });

  test('disables the press-and-hold mic button while recording is paused', () => {
    mockedRecordingContext = {
      ...mockedRecordingContext,
      isAudioRecording: true,
      clickToRecord: true,
      currentComponentHasAudioRecording: true,
      audioStatus: 'recording',
      isRecordingPaused: true,
    };

    render(<AppHeader developmentModeEnabled={false} dataCollectionEnabled />);

    expect(screen.queryByRole('button', { name: 'Click and hold to unmute microphone' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Microphone pending' })).toBeTruthy();
  });

  test('shows default Firebase warning badge on direct study pages', () => {
    vi.stubEnv('VITE_STORAGE_ENGINE', 'firebase');
    vi.stubEnv('VITE_FIREBASE_CONFIG', JSON.stringify({ projectId: 'revisit-utah' }));
    vi.stubGlobal('window', { location: { hostname: 'study.example.com' } });

    const html = renderToStaticMarkup(<AppHeader developmentModeEnabled={false} dataCollectionEnabled />);

    expect(html).toContain('Default Firebase');
  });

  test('shows a local storage warning badge outside local development', () => {
    vi.stubGlobal('window', { location: { hostname: 'study.example.com' } });

    const html = renderToStaticMarkup(<AppHeader developmentModeEnabled={false} dataCollectionEnabled />);

    expect(html).toContain('Local Storage');
  });

  test('does not show the local storage warning badge on localhost', () => {
    vi.stubGlobal('window', { location: { hostname: 'localhost' } });

    const html = renderToStaticMarkup(<AppHeader developmentModeEnabled={false} dataCollectionEnabled />);

    expect(html).not.toContain('Local Storage');
  });

  test('shows default Supabase warning badge on direct study pages', () => {
    vi.stubEnv('VITE_STORAGE_ENGINE', 'supabase');
    vi.stubEnv('VITE_SUPABASE_URL', 'https://supabase.revisit.dev');
    vi.stubGlobal('window', { location: { hostname: 'study.example.com' } });

    const html = renderToStaticMarkup(<AppHeader developmentModeEnabled={false} dataCollectionEnabled />);

    expect(html).toContain('Default Supabase');
  });
});
