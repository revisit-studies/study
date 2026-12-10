import {
  ActionIcon,
  AppShell,
  Badge,
  Button,
  Flex,
  Box,
  Group,
  Image,
  Menu,
  Progress,
  Space,
  ThemeIcon,
  Title,
  Tooltip,
  Text,
  useComputedColorScheme,
} from '@mantine/core';
import {
  IconChartHistogram,
  IconDotsVertical,
  IconMail,
  IconMicrophone,
  IconMicrophoneOff,
  IconSchema,
  IconScreenShare,
  IconScreenShareOff,
  IconUserPlus,
  IconVideo,
  IconVideoOff,
} from '@tabler/icons-react';
import {
  ReactNode, useEffect, useMemo, useRef, useState,
} from 'react';
import { useHref, useParams } from 'react-router';
import { useCurrentComponent, useCurrentStep, useStudyId } from '../../routes/utils';
import {
  useStoreDispatch, useStoreSelector, useStoreActions, useFlatSequence,
} from '../../store/store';
import { useStorageEngine } from '../../storage/storageEngineHooks';
import { calculateProgressData } from '../../storage/engines/utils/storageEngineHelpers';
import { PREFIX } from '../../utils/Prefix';
import { getNewParticipant } from '../../utils/nextParticipant';
import { RecordingAudioWaveform } from './RecordingAudioWaveform';
import { getHelpTextPath, studyComponentToIndividualComponent } from '../../utils/handleComponentInheritance';
import { useRecordingContext } from '../../store/hooks/useRecording';
import { hideNotification, showNotification } from '../../utils/notifications';
import { getMutedInstruction } from '../../utils/recordingWarnings';
import classes from './AppHeader.module.css';
import { useDeviceRules } from '../../utils/useDeviceRules';
import {
  DEFAULT_FIREBASE_WARNING_MESSAGE,
  DEFAULT_SUPABASE_WARNING_MESSAGE,
  LOCAL_STORAGE_WARNING_MESSAGE,
  shouldWarnForDefaultFirebaseConfig,
  shouldWarnForDefaultSupabaseConfig,
  shouldWarnForLocalStorage,
} from '../../utils/defaultStorageConfig';
import { useIsAnalysis } from '../../store/hooks/useIsAnalysis';
import { PdfExportMenuItem } from './PdfExportMenuItem';
import { getStudyLogoUrl } from '../../utils/studyLogo';

type MediaStatus = 'recording' | 'off' | 'error';

const ICON_PROPS = { style: { width: '70%', height: '70%' }, stroke: 1.5 };
const TOOLTIP_EVENTS = { hover: true, focus: true, touch: true };

const MEDIA_LABELS = {
  screen: {
    recording: () => 'Your screen is being recorded',
    off: () => 'Your screen is not being recorded on this page',
    error: (message: string | null) => `Screen recording error: ${message}`,
  },
  webcam: {
    recording: () => 'Your webcam is being recorded',
    off: () => 'Your webcam is not being recorded on this page',
    error: (message: string | null) => `Webcam recording error: ${message}`,
  },
  microphone: {
    recording: () => 'Your audio is being recorded',
    off: () => 'Audio is not being recorded on this page',
    waiting: () => 'Waiting for microphone permission',
    error: (message: string | null) => `Microphone error: ${message}`,
  },
};

function getMediaStatus(error: string | null, isRecording: boolean, isCapturing: boolean): MediaStatus | null {
  if (error) return 'error';
  if (isRecording) return 'recording';
  return isCapturing ? 'off' : null;
}

function MediaStatusIcon({ status, label, icon }: { status: MediaStatus; label: string; icon: ReactNode }) {
  return (
    <Tooltip label={label} multiline maw={320} events={TOOLTIP_EVENTS}>
      <ThemeIcon
        key={status === 'error' ? label : status}
        color={status === 'off' ? 'gray' : status === 'error' ? 'red.9' : 'red'}
        variant={status === 'error' ? 'filled' : 'light'}
        size="md"
        role="img"
        aria-label={label}
        tabIndex={0}
        className={status === 'error' ? classes.errorPulse : undefined}
      >
        {icon}
      </ThemeIcon>
    </Tooltip>
  );
}

export function AppHeader({
  developmentModeEnabled,
  dataCollectionEnabled,
  isExportingPdf = false,
  onExportPdf,
}: {
  developmentModeEnabled: boolean;
  dataCollectionEnabled: boolean;
  isExportingPdf?: boolean;
  onExportPdf?: () => Promise<void> | void;
}) {
  const studyConfig = useStoreSelector((state) => state.config);
  const studyColorMode = useComputedColorScheme('light');
  const isAnalysis = useIsAnalysis();

  const answers = useStoreSelector((state) => state.answers);
  const storageEngineFailedToConnect = useStoreSelector((state) => state.storageEngineFailedToConnect);
  const flatSequence = useFlatSequence();
  const storeDispatch = useStoreDispatch();
  const { toggleShowHelpText, toggleStudyBrowser, incrementHelpCounter } = useStoreActions();
  const { storageEngine } = useStorageEngine();

  const currentComponent = useCurrentComponent();
  const componentConfig = useMemo(() => studyComponentToIndividualComponent(studyConfig.components[currentComponent] || {}, studyConfig), [currentComponent, studyConfig]);

  const currentStep = useCurrentStep();

  const progressPercent = useMemo(() => {
    const answered = Object.values(answers).filter((answer) => answer.endTime > -1).length;
    const total = flatSequence.map((step, idx) => {
      // If the step is a component, it adds 1 to the total
      if (studyConfig.components[step]) {
        return 1;
      }
      // If we're in a dynamic block, guess a maximum of 30 steps
      if (typeof currentStep === 'number' && currentStep <= idx && step !== 'end') {
        return 55;
      }
      // Otherwise, count the number of answers for this dynamic block
      return Object.entries(answers).filter(([key, _]) => key.includes(`${step}_`)).length;
    }).reduce((a, b) => a + b, 0);

    return (answered / total) * 100;
  }, [answers, currentStep, flatSequence, studyConfig.components]);

  const [menuOpened, setMenuOpened] = useState(false);

  const logoPath = studyConfig?.uiConfig.logoPath;
  const withProgressBar = useMemo(() => componentConfig.withProgressBar ?? studyConfig.uiConfig.withProgressBar, [componentConfig, studyConfig]);
  const showTitle = useMemo(() => componentConfig.showTitle ?? studyConfig.uiConfig.showTitle ?? true, [componentConfig, studyConfig]);

  const studyId = useStudyId();
  const studyHref = useHref(`/${studyId}`);

  const titleRef = useRef<HTMLHeadingElement | null>(null);
  const [isTruncated, setIsTruncated] = useState(false);
  const lastProgressRef = useRef<number>(0);

  const {
    isScreenRecording,
    isAudioRecording,
    isWebcamRecording,
    setIsMuted,
    isMuted,
    clickToRecord,
    isSpeakingWhileMuted,
    showMutedWarning,
    screenRecordingError,
    captureErrorMedium,
    audioRecordingError,
    currentComponentHasAudioRecording,
    currentComponentHasScreenRecording,
    currentComponentHasWebcamRecording,
    showDevelopmentRecordingError,
    audioStatus,
    isAudioRequestPending,
    isScreenShareBlocked,
    studyHasAudioRecording,
    isScreenCapturing,
    hasActiveScreenCapture,
    isWebcamCapturing,
    isMicrophonePermissionGranted,
  } = useRecordingContext();
  const {
    isBrowserAllowed,
    isDeviceAllowed,
    isInputAllowed,
    isDisplayAllowed,
  } = useDeviceRules(studyConfig.studyRules);
  const hasUnmetDeviceRequirement = developmentModeEnabled
    && (!isBrowserAllowed || !isDeviceAllowed || !isInputAllowed || !isDisplayAllowed);
  const showDefaultFirebaseWarning = shouldWarnForDefaultFirebaseConfig();
  const showDefaultSupabaseWarning = shouldWarnForDefaultSupabaseConfig();
  // Use the engine actually in use, since a study can switch to local storage at runtime.
  const showLocalStorageWarning = shouldWarnForLocalStorage({ storageEngine: storageEngine?.getEngine() });
  const isRecordingPermissionPage = currentComponent === '$screen-recording.components.screenRecordingPermission'
    || currentComponent === '$webcam-recording.components.webcamRecordingPermission';
  // Permission pages and the screen-share blocker request the microphone for later pages, so show its result there too.
  const showAudioStatus = currentComponentHasAudioRecording
    || isAudioRecording
    || ((isRecordingPermissionPage || isScreenShareBlocked) && audioStatus !== 'idle');
  // Microphone access is granted up front, so make it explicit when this page is not recording audio.
  // A dynamic block reports idle audio while its next trial loads, so wait for the trial.
  const showAudioNotRecorded = studyHasAudioRecording
    && isMicrophonePermissionGranted
    && audioStatus === 'idle'
    && currentComponent !== '__dynamicLoading';
  const microphoneError = showAudioStatus && audioStatus === 'denied' ? audioRecordingError : null;
  const screenError = captureErrorMedium === 'screen' ? screenRecordingError : null;
  const webcamError = captureErrorMedium === 'webcam' ? screenRecordingError : null;
  // Click-to-record pages wait visibly; elsewhere only the first prompt is slow enough to show.
  const isWaitingForMicrophone = showAudioStatus && audioStatus === 'pending'
    && (clickToRecord || (isAudioRequestPending && !isMicrophonePermissionGranted));
  const recordingErrors = [screenError, webcamError, microphoneError].filter((error): error is string => !!error);
  const isAudioActivelyRecording = audioStatus === 'recording' && !isMuted;
  const isAnythingRecording = isScreenRecording || isWebcamRecording || isAudioActivelyRecording;
  const screenStatus = getMediaStatus(screenError, isScreenRecording, isScreenCapturing);
  const webcamStatus = getMediaStatus(webcamError, isWebcamRecording, isWebcamCapturing);
  const isTerminalPage = currentComponent === 'end' || currentComponent.startsWith('__');
  const missingDevelopmentRecording = developmentModeEnabled && !isTerminalPage && (
    (currentComponentHasScreenRecording && !hasActiveScreenCapture())
    || (currentComponentHasWebcamRecording && !isWebcamCapturing)
    || (currentComponentHasAudioRecording && !isMicrophonePermissionGranted)
  );
  const showRecordingError = (recordingErrors.length > 0 || missingDevelopmentRecording)
    && (!developmentModeEnabled || (!isTerminalPage && showDevelopmentRecordingError));
  const developmentRecordingHelp = 'You can browse tasks without recording in Development Mode. During data collection outside Development Mode, participants cannot continue a task if its required screen, webcam, or microphone recording is unavailable.';
  const showRecordingStatus = showRecordingError || isAnythingRecording || !!screenStatus || !!webcamStatus
    || showAudioStatus || showAudioNotRecorded;

  useEffect(() => {
    if (!(isMuted && isSpeakingWhileMuted)) return undefined;

    const notificationId = showNotification({ title: 'You are muted', message: getMutedInstruction(clickToRecord), color: 'red' });

    return () => {
      hideNotification(notificationId);
    };
  }, [clickToRecord, isMuted, isSpeakingWhileMuted]);

  const { funcIndex } = useParams();

  useEffect(() => {
    const element = titleRef.current;
    if (element) {
      setIsTruncated(element.scrollWidth > element.offsetWidth);
    }
  }, [studyConfig]);

  // Update progress data in Firebase when progress changes
  useEffect(() => {
    if (studyConfig && storageEngine && dataCollectionEnabled) {
      const progressData = calculateProgressData(
        answers,
        flatSequence,
        studyConfig,
        currentStep,
        funcIndex,
      );

      // Calculate progress percentage for comparison
      const currentProgressPercent = progressData.total > 0 ? (progressData.answered.length / progressData.total) * 100 : 0;

      // Only update if progress has changed, is greater than 0, and we have a valid progress value
      if (currentProgressPercent !== lastProgressRef.current && currentProgressPercent > 0 && !Number.isNaN(currentProgressPercent)) {
        lastProgressRef.current = currentProgressPercent;
        storageEngine.updateProgressData(progressData).catch((error: unknown) => {
          console.warn('Failed to update progress data:', error);
        });
      }
    }
  }, [answers, flatSequence, studyConfig, currentStep, storageEngine, dataCollectionEnabled, funcIndex]);

  // Check if we have issues connecting to the database, if so show alert modal
  const { setAlertModal } = useStoreActions();
  const [firstMount, setFirstMount] = useState(true);

  useEffect(() => {
    if (!storageEngineFailedToConnect || !firstMount) {
      return undefined;
    }

    // Wait for 5 seconds before showing the storage connection error
    const timeoutId = window.setTimeout(() => {
      storeDispatch(setAlertModal({
        show: true,
        message: 'You may be behind a firewall blocking access, or the server collecting data may be down. Study data will not be saved. If you\'re taking the study you will not be compensated for your efforts.',
        title: 'Failed to connect to the storage engine',
      }));
      setFirstMount(false);
    }, 5000);

    return () => window.clearTimeout(timeoutId);
  }, [firstMount, setAlertModal, storageEngineFailedToConnect, storeDispatch]);

  return (
    <AppShell.Header className="header" p={{ base: 'xs', sm: 'md' }}>
      {/* Equal-width sides center progress; status badges scroll within the right side. */}
      <Flex align="center" gap={{ base: 'xs', sm: 'md' }} wrap="nowrap">
        <Flex align="center" miw={0} style={{ flex: '1 1 0' }}>
          <Image w={40} src={getStudyLogoUrl(logoPath, studyColorMode)} alt="Study Logo" className="logoImage" />
          <Space w="md" />
          {showTitle ? (
            <Title
              ref={titleRef}
              order={4}
              style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}
              title={isTruncated ? studyConfig?.studyMetadata.title : undefined}
              className="studyTitle"
            >
              {studyConfig?.studyMetadata.title}
            </Title>
          ) : null}
        </Flex>

        {withProgressBar && (
          <Box visibleFrom="sm" miw={0} style={{ flex: '1 1 0' }}>
            <Progress radius="md" size="lg" value={progressPercent} className="progressBar" />
          </Box>
        )}

        <Flex align="center" justify="flex-end" gap="xs" miw={0} style={{ flex: '1 1 0' }}>
          <Group className={classes.recordingStatuses} wrap="nowrap" gap="xs">
            {showRecordingStatus && (

            <Group gap="xs" wrap="nowrap">
              {showRecordingError ? (
                <Tooltip label={developmentModeEnabled ? `${recordingErrors.join(' ') || 'Recording required for this task is not enabled.'} ${developmentRecordingHelp}` : recordingErrors.join(' ')} multiline maw={320} events={TOOLTIP_EVENTS}>
                  <Badge
                    key={recordingErrors.join()}
                    color={developmentModeEnabled ? 'orange.6' : 'red.9'}
                    autoContrast
                    variant="filled"
                    size="lg"
                    className={developmentModeEnabled ? undefined : classes.errorPulse}
                    tabIndex={0}
                    role={developmentModeEnabled ? 'status' : 'alert'}
                  >
                    {developmentModeEnabled ? 'Warning: Not Recording' : 'Recording error'}
                  </Badge>
                </Tooltip>
              ) : isAnythingRecording && <Text c="red" size="sm" fw={500}>Recording</Text>}
              {screenStatus && (
              <MediaStatusIcon
                status={screenStatus}
                label={MEDIA_LABELS.screen[screenStatus](screenError)}
                icon={screenStatus === 'recording' ? <IconScreenShare {...ICON_PROPS} /> : <IconScreenShareOff {...ICON_PROPS} />}
              />
              )}
              {webcamStatus && (
              <MediaStatusIcon
                status={webcamStatus}
                label={MEDIA_LABELS.webcam[webcamStatus](webcamError)}
                icon={webcamStatus === 'recording' ? <IconVideo {...ICON_PROPS} /> : <IconVideoOff {...ICON_PROPS} />}
              />
              )}
              {/* The microphone stays last so its waveform sits at the end of the row. */}
              {microphoneError ? (
                <MediaStatusIcon status="error" label={MEDIA_LABELS.microphone.error(microphoneError)} icon={<IconMicrophoneOff {...ICON_PROPS} />} />
              ) : isWaitingForMicrophone ? (
                <MediaStatusIcon status="off" label={MEDIA_LABELS.microphone.waiting()} icon={<IconMicrophoneOff {...ICON_PROPS} />} />
              ) : clickToRecord && showAudioStatus && (
              <Tooltip label={showMutedWarning ? 'You are still muted. Press and hold to unmute.' : 'Press and hold to unmute.'} opened={showMutedWarning || undefined}>
                <ActionIcon
                  className={showMutedWarning ? classes.micBlink : undefined}
                  color="blue"
                  variant="light"
                  size="md"
                  aria-label="Click and hold to unmute microphone"
                  onPointerDown={(event) => {
                    event.currentTarget.setPointerCapture(event.pointerId);
                    setIsMuted(false);
                  }}
                  onPointerUp={() => setIsMuted(true)}
                  onPointerCancel={() => setIsMuted(true)}
                  onLostPointerCapture={() => setIsMuted(true)}
                >
                  {isMuted ? <IconMicrophoneOff {...ICON_PROPS} /> : <IconMicrophone {...ICON_PROPS} />}
                </ActionIcon>
              </Tooltip>
              )}
              {!microphoneError && isAudioActivelyRecording && (
              <Tooltip label={MEDIA_LABELS.microphone.recording()} events={TOOLTIP_EVENTS}>
                <Box role="img" aria-label={MEDIA_LABELS.microphone.recording()} tabIndex={0}>
                  <RecordingAudioWaveform />
                </Box>
              </Tooltip>
              )}
              {!microphoneError && showAudioNotRecorded && (
              <MediaStatusIcon status="off" label={MEDIA_LABELS.microphone.off()} icon={<IconMicrophoneOff {...ICON_PROPS} />} />
              )}
            </Group>
            )}
            {storageEngineFailedToConnect && <Tooltip multiline withArrow arrowSize={6} w={300} label="Failed to connect to the storage engine. Study data will not be saved. Check your connection or restart the app."><Badge size="lg" color="red.9" autoContrast>Storage Disconnected</Badge></Tooltip>}
            {showDefaultFirebaseWarning && (
            <Tooltip multiline withArrow arrowSize={6} w={360} label={DEFAULT_FIREBASE_WARNING_MESSAGE}>
              <Badge size="lg" color="orange.6" autoContrast>Default Firebase</Badge>
            </Tooltip>
            )}
            {showLocalStorageWarning && (
            <Tooltip multiline withArrow arrowSize={6} w={360} label={LOCAL_STORAGE_WARNING_MESSAGE}>
              <Badge size="lg" color="orange.6" autoContrast>Local Storage</Badge>
            </Tooltip>
            )}
            {showDefaultSupabaseWarning && (
            <Tooltip multiline withArrow arrowSize={6} w={360} label={DEFAULT_SUPABASE_WARNING_MESSAGE}>
              <Badge size="lg" color="orange.6" autoContrast>Default Supabase</Badge>
            </Tooltip>
            )}
            {!storageEngineFailedToConnect && !dataCollectionEnabled && <Tooltip multiline withArrow arrowSize={6} w={300} label="This is a demo version of the study, we’re not collecting any data."><Badge size="lg" color="orange.6" autoContrast>Demo Mode</Badge></Tooltip>}
            {hasUnmetDeviceRequirement && developmentModeEnabled && <Tooltip multiline withArrow arrowSize={6} w={420} label="Your device does not meet this study's requirements. You are still able to explore this study while in debug mode."><Badge size="lg" color="red.9" autoContrast>Device Requirement Not Met</Badge></Tooltip>}
          </Group>

          <Group wrap="nowrap" gap="xs" style={{ flexShrink: 0 }}>
            {getHelpTextPath(componentConfig, studyConfig) !== undefined && (
            <Button
              variant="outline"
              onClick={() => { storeDispatch(toggleShowHelpText()); storeDispatch(incrementHelpCounter({ identifier: `${currentComponent}_${currentStep}` })); }}
            >
              Help
            </Button>
            )}

            <Menu
              shadow="md"
              width={200}
              withinPortal
              opened={menuOpened}
              onChange={setMenuOpened}
            >
              <Menu.Target>
                <ActionIcon aria-label="Study actions" size="lg" className="studyBrowserMenuDropdown" variant="subtle" color="gray">
                  <IconDotsVertical />
                </ActionIcon>
              </Menu.Target>
              <Menu.Dropdown>
                {onExportPdf && (
                <PdfExportMenuItem
                  isExportingPdf={isExportingPdf}
                  onExportPdf={() => {
                    setMenuOpened(false);
                    onExportPdf();
                  }}
                />
                )}
                {developmentModeEnabled && (
                <Menu.Item
                  leftSection={<IconSchema size={14} />}
                  onClick={() => storeDispatch(toggleStudyBrowser())}
                >
                  Study Browser
                </Menu.Item>
                )}
                <Menu.Item
                  component="a"
                  href={
                    studyConfig !== null
                      ? `mailto:${studyConfig.uiConfig.contactEmail}`
                      : undefined
                  }
                  leftSection={<IconMail size={14} />}
                >
                  Contact
                </Menu.Item>
                {developmentModeEnabled && (
                <Menu.Item
                  leftSection={<IconUserPlus size={14} />}
                  disabled={isAnalysis}
                  onClick={() => getNewParticipant(storageEngine, studyHref)}
                >
                  Next Participant
                </Menu.Item>
                )}
                {developmentModeEnabled && (
                <Menu.Item
                  leftSection={<IconChartHistogram size={14} />}
                  component="a"
                  href={`${PREFIX}analysis/stats/${studyId}`}
                >
                  Analyze & Manage
                </Menu.Item>
                )}
              </Menu.Dropdown>
            </Menu>
          </Group>
        </Flex>
      </Flex>
    </AppShell.Header>
  );
}
