import {
  ActionIcon, AppShell, Button, Center, Flex, Group, Loader, Menu, Modal, Text, useComputedColorScheme,
} from '@mantine/core';
import { Outlet } from 'react-router';
import {
  useCallback, useEffect, useMemo, useRef,
  useState,
} from 'react';
import type { CSSProperties } from 'react';
import debounce from 'lodash.debounce';
import { IconArrowLeft, IconDotsVertical } from '@tabler/icons-react';
import { useStartupInteractionBlocked, useStartupPreview } from './StartupContext';
import { StaticStudyPreview, type StartupPreview } from './StaticStudyPreview';
import { GlobalStoreHistory } from './interface/GlobalStoreHistory';
import { AppAside } from './interface/AppAside';
import { AppHeader } from './interface/AppHeader';
import { AppNavBar, SidebarFrame } from './interface/AppNavBar';
import { TrialProvenanceBoundary } from '../store/hooks/useTrialProvenance';
import { HelpModal } from './interface/HelpModal';
import { AlertModal } from './interface/AlertModal';
import { ConfigVersionWarningModal } from './interface/ConfigVersionWarningModal';
import { EventType } from '../store/types';
import { useStudyConfig } from '../store/hooks/useStudyConfig';
import { WindowEventsContext, type WindowEventsRef } from '../store/hooks/useWindowEvents';
import { useWindowFocusTracking } from '../store/hooks/useWindowFocusTracking';
import { useRecordingStateEvents } from '../store/hooks/useRecordingStateEvents';
import { useStoreSelector, useStoreDispatch, useStoreActions } from '../store/store';
import { useIsAnalysis } from '../store/hooks/useIsAnalysis';
import { studyComponentToIndividualComponent } from '../utils/handleComponentInheritance';
import { useCurrentComponent, useCurrentIdentifier, useCurrentStep } from '../routes/utils';
import { useFetchStylesheet } from '../utils/fetchStylesheet';
import { RecordingContext, useRecording } from '../store/hooks/useRecording';
import { RecordingStatus } from './interface/RecordingStatus';
import { ScreenSharePreview } from './interface/ScreenSharePreview';
import { useGamepad } from '../store/hooks/useGamepad';
import { useParticipantSessionGuards } from '../utils/useParticipantSessionGuards';
import { ScreenRecordingRejection } from './interface/ScreenRecordingRejection';
import { ReplayContext, useReplay } from '../store/hooks/useReplay';
import { DeviceWarning } from './interface/DeviceWarning';
import { handleBeforeUnload, shouldConfirmTabClose } from '../utils/closeTabConfirmation';
import { useStorageEngine } from '../storage/storageEngineHooks';
import { DeferredModuleLoadError, loadPdfExport } from '../utils/deferredModules';
import { DeferredBoundary } from './DeferredBoundary';
import { LazyAnalysisFooter } from './deferredComponents';
import { hideNotification, showNotification } from '../utils/notifications';
import { PdfExportMenuItem } from './interface/PdfExportMenuItem';
import { getStudyLogoUrl } from '../utils/studyLogo';

const STUDY_BROWSER_WIDTH = 360;

/** The trial is unmounted while recording is blocked, so keep its session guards running here. */
function RecordingBlockGuards() {
  useParticipantSessionGuards();
  return null;
}

export function StepRenderer({
  startupPreview,
}: {
  /** The static first step to show while startup finishes, and where to report that it is on screen. */
  startupPreview?: { preview: StartupPreview; onReady: (ready: boolean) => void };
} = {}) {
  const windowEvents = useRef<EventType[]>([]) as WindowEventsRef;
  const dispatch = useStoreDispatch();
  const { toggleStudyBrowser, setAlertModal } = useStoreActions();
  const { storageEngine } = useStorageEngine();

  const isAnalysis = useIsAnalysis();
  const startupInteractionBlocked = useStartupInteractionBlocked();
  const studyConfig = useStudyConfig();
  const studyColorMode = useComputedColorScheme('light');
  const currentComponent = useCurrentComponent();
  const { allowed: startupPreviewAllowed } = useStartupPreview();
  const currentStep = useCurrentStep();
  // The preview stands in for the first step only, and only once it is known to be this participant's.
  const startupPreviewStep = startupInteractionBlocked && currentStep === 0 ? startupPreview : undefined;
  const shownStartupPreview = startupPreviewAllowed ? startupPreviewStep?.preview : undefined;

  const componentConfig = useMemo(
    () => studyComponentToIndividualComponent(studyConfig.components[currentComponent] || shownStartupPreview?.component || {}, studyConfig),
    [currentComponent, shownStartupPreview, studyConfig],
  );

  const windowEventDebounceTime = useMemo(() => componentConfig.windowEventDebounceTime ?? studyConfig.uiConfig.windowEventDebounceTime ?? 100, [componentConfig, studyConfig]);

  const captureGamepad = useMemo(() => componentConfig.captureGamepad ?? studyConfig.uiConfig.captureGamepad ?? false, [componentConfig, studyConfig]);

  useFetchStylesheet(studyConfig?.uiConfig.stylesheetPath);

  const showStudyBrowser = useStoreSelector((state) => state.showStudyBrowser);
  const modes = useStoreSelector((state) => state.modes);
  const isCompleted = useStoreSelector((state) => state.completed);
  const isSubmittingFinal = useStoreSelector((state) => state.isSubmittingFinal);

  const recordTabCapture = useCallback(() => {
    windowEvents.current.push([Date.now(), 'tabcapture', 'browser']);
  }, [windowEvents]);
  const screenRecording = useRecording(recordTabCapture);
  const replay = useReplay();
  const identifier = useCurrentIdentifier();
  useWindowFocusTracking(windowEvents, identifier, !isAnalysis, !!screenRecording.isScreenCapturing && screenRecording.isCapturingTab());

  useRecordingStateEvents(windowEvents, identifier, {
    hasRecording: screenRecording.currentComponentHasScreenRecording
      || screenRecording.currentComponentHasWebcamRecording
      || screenRecording.currentComponentHasAudioRecording,
    hasAudioRecording: screenRecording.currentComponentHasAudioRecording,
    isRecordingPaused: screenRecording.isRecordingPaused,
    allowPauseRecording: screenRecording.allowPauseRecording,
    isMuted: screenRecording.isMuted,
    clickToRecord: screenRecording.clickToRecord,
  }, !isAnalysis && !startupInteractionBlocked);

  const {
    isRejected: isScreenRecordingUserRejected, isRecordingBlocked, isMicrophoneBlocked, missingCapture, requestRecordingCapture,
  } = screenRecording;
  const shareLabel = studyConfig.uiConfig.requireEntireScreen ? 'Share entire monitor' : 'Share screen';
  const captureLabel = missingCapture?.screen ? shareLabel : missingCapture?.webcam ? 'Turn on webcam' : 'Turn on microphone';

  const analysisHasScreenRecording = useStoreSelector((state) => state.analysisHasScreenRecording);
  const analysisHasWebcamRecording = useStoreSelector((state) => state.analysisHasWebcamRecording);
  const analysisCanPlayScreenRecording = useStoreSelector((state) => state.analysisCanPlayScreenRecording);

  useEffect(() => {
    if (!storageEngine) {
      return undefined;
    }

    return storageEngine.subscribeToParticipantDataWriteErrors((error) => {
      console.error('Failed to save participant response data', error);
      dispatch(setAlertModal({
        show: true,
        message: 'Your response could not be saved because the connection to the server was interrupted. Please check your internet connection, then click Retry. You can continue once your response is fully saved.',
        title: 'Failed to Save Response',
      }));
    });
  }, [dispatch, setAlertModal, storageEngine]);

  // Attach event listeners
  useEffect(() => {
    // Focus
    const focusListener = debounce((e: FocusEvent) => {
      windowEvents.current.push([Date.now(), 'focus', e.target instanceof HTMLElement ? e.target.tagName : '']);
    }, windowEventDebounceTime, { maxWait: windowEventDebounceTime });

    // Inputs
    const inputListener = debounce((e: InputEvent) => {
      windowEvents.current.push([Date.now(), 'input', e.data ?? '']);
    }, windowEventDebounceTime, { maxWait: windowEventDebounceTime });

    // Keyboard
    const keydownListener = debounce((e: KeyboardEvent) => {
      windowEvents.current.push([Date.now(), 'keydown', e.key]);
    }, windowEventDebounceTime, { maxWait: windowEventDebounceTime });
    const keyupListener = debounce((e: KeyboardEvent) => {
      windowEvents.current.push([Date.now(), 'keyup', e.key]);
    }, windowEventDebounceTime, { maxWait: windowEventDebounceTime });

    // Mouse/Pointer/Touch
    const mouseDownListener = debounce((e: MouseEvent) => {
      windowEvents.current.push([Date.now(), 'mousedown', [e.clientX, e.clientY]]);
    }, windowEventDebounceTime, { maxWait: windowEventDebounceTime });

    const mouseUpListener = debounce((e: MouseEvent) => {
      windowEvents.current.push([Date.now(), 'mouseup', [e.clientX, e.clientY]]);
    }, windowEventDebounceTime, { maxWait: windowEventDebounceTime });

    // Window resizing
    const resizeListener = debounce(() => {
      windowEvents.current.push([Date.now(), 'resize', [window.innerWidth, window.innerHeight]]);
    }, windowEventDebounceTime, { maxWait: windowEventDebounceTime });

    // Mouse movement
    const mouseMoveListener = debounce((e: MouseEvent) => {
      windowEvents.current.push([Date.now(), 'mousemove', [e.clientX, e.clientY]]);
    }, windowEventDebounceTime, { maxWait: windowEventDebounceTime });

    // Scroll
    const scrollListener = debounce(() => {
      windowEvents.current.push([Date.now(), 'scroll', [window.scrollX, window.scrollY]]);
    }, windowEventDebounceTime, { maxWait: windowEventDebounceTime });

    // Visibility change
    const visibilityListener = () => {
      windowEvents.current.push([Date.now(), 'visibility', document.visibilityState]);
    };

    window.addEventListener('focus', focusListener, true);
    window.addEventListener('input', inputListener as () => void);
    // Record shortcuts even when response controls stop propagation.
    window.addEventListener('keydown', keydownListener, true);
    window.addEventListener('keyup', keyupListener);
    window.addEventListener('mousedown', mouseDownListener);
    window.addEventListener('mouseup', mouseUpListener);
    window.addEventListener('resize', resizeListener);
    window.addEventListener('mousemove', mouseMoveListener);
    window.addEventListener('scroll', scrollListener);
    document.addEventListener('visibilitychange', visibilityListener);

    return () => {
      window.removeEventListener('focus', focusListener, true);
      window.removeEventListener('input', inputListener as () => void);
      window.removeEventListener('keydown', keydownListener, true);
      window.removeEventListener('keyup', keyupListener);
      window.removeEventListener('mousedown', mouseDownListener);
      window.removeEventListener('mouseup', mouseUpListener);
      window.removeEventListener('resize', resizeListener);
      window.removeEventListener('mousemove', mouseMoveListener);
      window.removeEventListener('scroll', scrollListener);
      document.removeEventListener('visibilitychange', visibilityListener);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Keep the last axis sample in each interval, including when the stick returns
  // to rest. Flush it before saving the step so it belongs to the right trial.
  const pendingAxis = useRef<Extract<EventType, [number, 'gamepadaxis', number[]]> | null>(null);
  const lastRecordedAxes = useRef<number[]>([]);
  const axisTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const recordAxis = useCallback((event: Extract<EventType, [number, 'gamepadaxis', number[]]>) => {
    windowEvents.current.push(event);
    lastRecordedAxes.current = event[2];
  }, [windowEvents]);
  const flushPendingAxis = useCallback(() => {
    if (axisTimer.current !== null) {
      clearTimeout(axisTimer.current);
      axisTimer.current = null;
    }
    if (pendingAxis.current) {
      recordAxis(pendingAxis.current);
      pendingAxis.current = null;
    }
  }, [recordAxis]);
  useEffect(() => {
    windowEvents.flushPending = flushPendingAxis;
    return () => {
      windowEvents.flushPending = undefined;
      if (axisTimer.current !== null) clearTimeout(axisTimer.current);
    };
  }, [flushPendingAxis, windowEvents]);
  useGamepad({
    onConnectionChange: (device, timestamp) => {
      windowEvents.current.push([timestamp, 'gamepadconnection', device ? `connected:${device.id}:${device.mapping || 'nonstandard'}` : 'disconnected']);
    },
    onButtonDown: (button, index, timestamp) => {
      windowEvents.current.push([timestamp, 'gamepadbuttondown', button]);
    },
    onButtonUp: (button, index, timestamp) => {
      windowEvents.current.push([timestamp, 'gamepadbuttonup', button]);
    },
    onAxes: (axes, timestamp) => {
      const event: Extract<EventType, [number, 'gamepadaxis', number[]]> = [timestamp, 'gamepadaxis', axes.map((value) => Math.round(value * 1000) / 1000)];
      if (axisTimer.current === null) {
        recordAxis(event);
        axisTimer.current = setTimeout(flushPendingAxis, windowEventDebounceTime);
      } else {
        const pending = pendingAxis.current;
        if (pending) {
          const distance = (values: number[]) => Math.hypot(...values.map((value, index) => value - (lastRecordedAxes.current[index] ?? 0)));
          if (distance(event[2]) < distance(pending[2])) recordAxis(pending);
        }
        pendingAxis.current = event;
      }
    },
    enabled: captureGamepad,
  });

  const { developmentModeEnabled, dataCollectionEnabled } = useMemo(() => modes, [modes]);
  const showRecordingRejection = isScreenRecordingUserRejected && !developmentModeEnabled;
  // Keep the live trial mounted, but out of view, while recording blocks it.
  const hidesTrial = isMicrophoneBlocked || showRecordingRejection;

  // No default value for withSidebar since it's a required field in uiConfig
  const sidebarOpen = useMemo(() => ((((analysisHasScreenRecording || analysisHasWebcamRecording) && analysisCanPlayScreenRecording) || currentComponent === 'end' || (isCompleted && !isAnalysis)) ? false : (componentConfig.withSidebar ?? studyConfig.uiConfig.withSidebar)), [analysisHasScreenRecording, analysisHasWebcamRecording, analysisCanPlayScreenRecording, currentComponent, componentConfig.withSidebar, studyConfig.uiConfig.withSidebar, isCompleted, isAnalysis]);
  const sidebarWidth = useMemo(() => componentConfig?.sidebarWidth ?? studyConfig.uiConfig.sidebarWidth ?? 300, [componentConfig, studyConfig]);
  const showTitleBar = useMemo(() => componentConfig.showTitleBar ?? studyConfig.uiConfig.showTitleBar ?? true, [componentConfig, studyConfig]);

  const asideOpen = useMemo(() => developmentModeEnabled && showStudyBrowser, [developmentModeEnabled, showStudyBrowser]);
  const rowMaxWidth = useMemo(() => (asideOpen ? `max(0px, calc(100% - ${STUDY_BROWSER_WIDTH}px))` : '100%'), [asideOpen]);
  const shouldConfirmClose = useMemo(
    () => shouldConfirmTabClose(
      isAnalysis,
      currentComponent,
      developmentModeEnabled,
      isCompleted,
      dataCollectionEnabled,
      isSubmittingFinal,
    ),
    [isAnalysis, currentComponent, developmentModeEnabled, isCompleted, dataCollectionEnabled, isSubmittingFinal],
  );

  const [hasAudio, setHasAudio] = useState<boolean>();
  const [isExportingPdf, setIsExportingPdf] = useState(false);
  const exportInProgressRef = useRef(false);
  const pdfExportRootRef = useRef<HTMLDivElement>(null);

  const exportCurrentComponent = useCallback(async () => {
    if (exportInProgressRef.current) {
      return;
    }

    const exportRoot = pdfExportRootRef.current;
    if (!exportRoot) {
      showNotification({
        title: 'PDF export failed',
        message: 'The current study page is not available to export.',
        color: 'red',
      });
      return;
    }

    // Lock the page before loading the export code, so the participant cannot change pages
    // (or start a second export) while it downloads.
    exportInProgressRef.current = true;
    setIsExportingPdf(true);
    const wasInert = exportRoot.inert === true;
    const previousAriaBusy = exportRoot.getAttribute('aria-busy');
    exportRoot.inert = true;
    exportRoot.setAttribute('aria-busy', 'true');
    let notificationId: string | undefined;

    try {
      const {
        buildPdfFilename, getPdfExportUnsupportedReason, saveElementAsPdf, waitForNextPaint,
      } = await loadPdfExport();
      const unsupportedReason = getPdfExportUnsupportedReason(exportRoot);
      if (unsupportedReason) {
        showNotification({
          title: 'PDF export unavailable',
          message: unsupportedReason,
          color: 'red',
        });
        return;
      }

      notificationId = showNotification({
        title: 'Preparing PDF',
        message: 'Your download will begin when the PDF is ready.',
        animated: false,
        autoClose: false,
      });
      await waitForNextPaint();
      await saveElementAsPdf(exportRoot, buildPdfFilename(currentComponent));
      hideNotification(notificationId);
      showNotification({
        title: 'PDF exported',
        message: 'The current study page was downloaded.',
        color: 'green',
      });
    } catch (error) {
      console.error('Failed to export study page as PDF', error);
      if (notificationId) hideNotification(notificationId);
      showNotification({
        title: 'PDF export failed',
        message: error instanceof DeferredModuleLoadError
          ? 'PDF export could not be downloaded. Reload the page and try again.'
          : 'The current study page could not be exported. Please try again.',
        color: 'red',
      });
    } finally {
      exportRoot.inert = wasInert;
      if (previousAriaBusy === null) {
        exportRoot.removeAttribute('aria-busy');
      } else {
        exportRoot.setAttribute('aria-busy', previousAriaBusy);
      }
      exportInProgressRef.current = false;
      setIsExportingPdf(false);
    }
  }, [currentComponent]);

  useEffect(() => {
    if (!shouldConfirmClose) {
      return undefined;
    }

    const beforeUnloadListener = (event: BeforeUnloadEvent) => {
      handleBeforeUnload(event);
    };

    window.addEventListener('beforeunload', beforeUnloadListener);
    return () => {
      window.removeEventListener('beforeunload', beforeUnloadListener);
    };
  }, [shouldConfirmClose]);

  const sidebarLayout = {
    width: sidebarWidth,
    top: showTitleBar ? 70 : 0,
    bottom: isAnalysis ? 125 + (hasAudio ? 55 : 0) : 0,
    sidebarOpen: sidebarOpen && !hidesTrial,
  };

  return (
    <WindowEventsContext.Provider value={windowEvents}>
      <RecordingContext.Provider value={screenRecording}>
        <ReplayContext.Provider value={replay}>
          <AppShell
            padding="md"
            header={{ height: showTitleBar ? 70 : 0 }}
            aside={{ width: STUDY_BROWSER_WIDTH, breakpoint: 'xs', collapsed: { desktop: !asideOpen, mobile: !asideOpen } }}
            footer={{ height: isAnalysis ? 125 + (hasAudio ? 55 : 0) : 0 }}
            style={{ '--app-shell-aside-offset': '0rem' } as CSSProperties}
          >
            {showTitleBar && (
            <AppHeader
              developmentModeEnabled={developmentModeEnabled}
              dataCollectionEnabled={dataCollectionEnabled}
              isExportingPdf={isExportingPdf}
              onExportPdf={exportCurrentComponent}
            />
            )}
            {!showTitleBar && (
              <Group
                gap="xs"
                wrap="nowrap"
                style={{
                  position: 'fixed', right: 10, top: 10, zIndex: 100,
                }}
              >
                <RecordingStatus developmentModeEnabled={developmentModeEnabled} dataCollectionEnabled={dataCollectionEnabled} />
                <Menu position="bottom-end" withinPortal>
                  <Menu.Target>
                    <ActionIcon
                      data-html2canvas-ignore
                      aria-label="Study actions"
                      size="lg"
                      variant="subtle"
                      color="gray"
                    >
                      <IconDotsVertical />
                    </ActionIcon>
                  </Menu.Target>
                  <Menu.Dropdown>
                    <PdfExportMenuItem
                      isExportingPdf={isExportingPdf}
                      onExportPdf={exportCurrentComponent}
                    />
                  </Menu.Dropdown>
                </Menu>
              </Group>
            )}
            <DeviceWarning developmentModeEnabled={developmentModeEnabled} />
            <HelpModal />
            <AlertModal />
            <ConfigVersionWarningModal />
            <Flex
              ref={pdfExportRootRef}
              data-pdf-export-root
              direction="row"
              gap="xs"
              style={{
                alignItems: 'stretch', width: '100%', maxWidth: rowMaxWidth,
              }}
            >
              <header
                data-pdf-export-header
                style={{
                  alignItems: 'center',
                  borderBottom: '1px solid var(--mantine-color-default-border)',
                  display: 'none',
                  gap: 12,
                  marginBottom: 20,
                  paddingBottom: 16,
                  width: '100%',
                }}
              >
                {studyConfig.uiConfig.logoPath && (
                  <img
                    alt="Study logo"
                    src={getStudyLogoUrl(studyConfig.uiConfig.logoPath, studyColorMode)}
                    style={{ height: 40, maxWidth: 120, objectFit: 'contain' }}
                  />
                )}
                <div>
                  <div style={{ fontSize: 20, fontWeight: 700 }}>
                    {studyConfig.studyMetadata.title}
                  </div>
                  <div style={{ color: 'var(--mantine-color-dimmed)', fontSize: 12 }}>
                    {currentComponent}
                  </div>
                </div>
              </header>
              <TrialProvenanceBoundary>
                {/* Hold the sidebar's place during startup, until the live sidebar renders. */}
                {startupInteractionBlocked && <SidebarFrame {...sidebarLayout} />}
                {!startupInteractionBlocked && !isRecordingBlocked && <AppNavBar {...sidebarLayout} />}
                {/* 10px is the gap between the sidebar and the main content */}
                <AppShell.Main
                  className="main"
                  data-sidebar-open={sidebarLayout.sidebarOpen}
                  style={{
                    display: 'flex',
                    flexDirection: 'column',
                  }}
                  w={sidebarOpen && !hidesTrial ? `calc(100% - ${sidebarWidth}px - 10px)` : '100%'}
                >
                  {!showTitleBar && !showStudyBrowser && developmentModeEnabled && (
                  <Button
                    data-html2canvas-ignore
                    variant="subtle"
                    leftSection={<IconArrowLeft size={14} />}
                    onClick={() => dispatch(toggleStudyBrowser())}
                    size="xs"
                    style={{ position: 'fixed', top: '10px', right: '50px' }}
                  >
                    Study Browser
                  </Button>
                  )}
                  <div
                    className="study-content"
                    style={{
                      display: 'flex',
                      flexDirection: 'column',
                      flexGrow: 1,
                      minWidth: 0,
                    }}
                  >
                    {startupPreviewStep && (
                      <StaticStudyPreview
                        preview={startupPreviewStep.preview}
                        uiConfig={studyConfig.uiConfig}
                        visible={!!shownStartupPreview}
                        onReady={startupPreviewStep.onReady}
                      />
                    )}
                    {!startupInteractionBlocked && isAnalysis && <GlobalStoreHistory />}
                    {!startupInteractionBlocked && showRecordingRejection && <ScreenRecordingRejection />}
                    {!startupInteractionBlocked && !isRecordingBlocked && (
                      // Keep the live trial and its response history mounted during microphone recovery.
                      <div hidden={hidesTrial} style={{ display: hidesTrial ? 'none' : 'contents' }}>
                        <Outlet />
                      </div>
                    )}
                    {!startupInteractionBlocked && isRecordingBlocked && !isScreenRecordingUserRejected && (
                      <Modal opened onClose={() => {}} withCloseButton={false} closeOnClickOutside={false} closeOnEscape={false} title="Recording required">
                        {/* The capture action restores any missing sources. */}
                        {missingCapture?.screen ? (
                          <>
                            <p>{studyConfig.uiConfig.requireEntireScreen ? 'Share an entire monitor to continue this task.' : 'Share your screen to continue this task.'}</p>
                            {screenRecording.entireScreenCompatibilityMessage && <p>{screenRecording.entireScreenCompatibilityMessage}</p>}
                            {screenRecording.entireScreenConfirmationPending ? (
                              <>
                                <ScreenSharePreview />
                                <Button onClick={screenRecording.stopScreenCapture} variant="subtle">Stop sharing</Button>
                              </>
                            ) : <Button onClick={() => requestRecordingCapture()}>{captureLabel}</Button>}
                          </>
                        ) : (
                          <>
                            <p>{missingCapture?.webcam && missingCapture.microphone ? 'Turn on your webcam and microphone to continue this task.' : missingCapture?.webcam ? 'Turn on your webcam to continue this task.' : 'Turn on your microphone to continue this task.'}</p>
                            <Button onClick={() => requestRecordingCapture()}>{captureLabel}</Button>
                          </>
                        )}
                        <div role="alert">
                          {screenRecording.screenRecordingError && <Text c="red" my="md">{screenRecording.screenRecordingError}</Text>}
                          {screenRecording.webcamRecordingError && <Text c="red" my="md">{screenRecording.webcamRecordingError}</Text>}
                          {screenRecording.audioRecordingError && <Text c="red" my="md">{screenRecording.audioRecordingError}</Text>}
                        </div>
                      </Modal>
                    )}
                    {!startupInteractionBlocked && isMicrophoneBlocked && (
                      <Modal opened onClose={() => {}} withCloseButton={false} closeOnClickOutside={false} closeOnEscape={false} title="Microphone required">
                        <p>Your microphone is needed to continue this task.</p>
                        <Button onClick={screenRecording.retryAudioRecording} loading={screenRecording.isAudioRequestPending}>Try again</Button>
                        <div role="alert">
                          <Text c={screenRecording.isAudioRequestPending ? undefined : 'red'} my="md">
                            {screenRecording.isAudioRequestPending ? 'Checking your microphone…' : screenRecording.audioRecordingError}
                          </Text>
                        </div>
                      </Modal>
                    )}
                    {!startupInteractionBlocked && isRecordingBlocked && <RecordingBlockGuards />}
                  </div>
                </AppShell.Main>
              </TrialProvenanceBoundary>
            </Flex>
            {asideOpen && <AppAside />}
            {!startupInteractionBlocked && isAnalysis && (
            <DeferredBoundary
              key={currentComponent}
              fallback={<AppShell.Footer zIndex={101}><Center p="md"><Loader aria-label="Loading" /></Center></AppShell.Footer>}
            >
              <LazyAnalysisFooter setHasAudio={setHasAudio} />
            </DeferredBoundary>
            )}
          </AppShell>
        </ReplayContext.Provider>
      </RecordingContext.Provider>
    </WindowEventsContext.Provider>
  );
}
