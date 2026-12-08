import {
  ActionIcon,
  AppShell,
  Badge,
  Button,
  Flex,
  Grid,
  Group,
  Image,
  Menu,
  Progress,
  Space,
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
  IconPlayerPauseFilled,
  IconPlayerRecordFilled,
  IconSchema,
  IconUserPlus,
} from '@tabler/icons-react';
import {
  useEffect, useMemo, useRef, useState,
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
    audioRecordingError,
    currentComponentHasAudioRecording,
    audioStatus,
    isRecordingPaused,
    setIsRecordingPaused,
    allowPauseRecording,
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
  const isScreenRecordingPermission = currentComponent === '$screen-recording.components.screenRecordingPermission';
  const showAudioStatus = currentComponentHasAudioRecording
    || isAudioRecording
    || (isScreenRecordingPermission && audioStatus !== 'idle');
  const showRecordingStatus = showAudioStatus || isScreenRecording || isWebcamRecording || !!screenRecordingError;
  const isAudioActivelyRecording = audioStatus === 'recording' && !isMuted;
  const hasActiveRecording = isScreenRecording || isWebcamRecording || isAudioRecording;
  const showPauseRecordingButton = allowPauseRecording && hasActiveRecording;
  let recordingLabel = '';
  if (isRecordingPaused && hasActiveRecording) {
    recordingLabel = 'Recording paused';
  } else if (isScreenRecording && isWebcamRecording && isAudioActivelyRecording) {
    recordingLabel = 'Recording screen, webcam, and audio';
  } else if (isScreenRecording && isWebcamRecording) {
    recordingLabel = 'Recording screen and webcam';
  } else if (isScreenRecording && isAudioActivelyRecording) {
    recordingLabel = 'Recording screen and audio';
  } else if (isScreenRecording) {
    recordingLabel = 'Recording screen';
  } else if (isWebcamRecording && isAudioActivelyRecording) {
    recordingLabel = 'Recording webcam and audio';
  } else if (isWebcamRecording) {
    recordingLabel = 'Recording webcam';
  } else if (isAudioActivelyRecording) {
    recordingLabel = 'Recording audio';
  }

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
    <AppShell.Header className="header" p="md">
      <Grid align="center">
        <Grid.Col span={4}>
          <Flex align="center">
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
        </Grid.Col>

        <Grid.Col span={4}>
          {withProgressBar && (
            <Progress radius="md" size="lg" value={progressPercent} className="progressBar" />
          )}
        </Grid.Col>

        <Grid.Col span={4}>
          <Group wrap="nowrap" justify="right">
            {showRecordingStatus && (

              <Group ml="xl" gap={20} wrap="nowrap">
                {recordingLabel && <Text c={isRecordingPaused ? 'dimmed' : 'red'} size="sm">{recordingLabel}</Text>}
                {screenRecordingError && <Text c="red" size="sm" style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{screenRecordingError}</Text>}
                {audioStatus === 'denied' && audioRecordingError && <Text c="red" size="sm" style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{audioRecordingError}</Text>}
                {audioStatus === 'recording' && !isMuted && !isRecordingPaused && <RecordingAudioWaveform />}
                {showPauseRecordingButton && (
                  <Tooltip label={isRecordingPaused ? 'Resume recording' : 'Pause recording'}>
                    <ActionIcon
                      color={isRecordingPaused ? 'gray' : 'red'}
                      variant="light"
                      size="md"
                      aria-label={isRecordingPaused ? 'Resume recording' : 'Pause recording'}
                      aria-pressed={isRecordingPaused}
                      onClick={() => setIsRecordingPaused(!isRecordingPaused)}
                    >
                      {isRecordingPaused
                        ? <IconPlayerRecordFilled style={{ width: '70%', height: '70%' }} />
                        : <IconPlayerPauseFilled style={{ width: '70%', height: '70%' }} />}
                    </ActionIcon>
                  </Tooltip>
                )}
                {clickToRecord && showAudioStatus && (audioStatus === 'denied' ? (
                  <ActionIcon color="red" variant="light" size="md" aria-label="Microphone error" data-disabled aria-disabled tabIndex={-1}>
                    <IconMicrophoneOff style={{ width: '70%', height: '70%' }} stroke={1.5} />
                  </ActionIcon>
                ) : audioStatus === 'pending' || isRecordingPaused ? (
                  <Tooltip label={isRecordingPaused ? 'Recording is paused' : 'Microphone not enabled yet'}>
                    <ActionIcon color="gray" variant="light" size="md" aria-label="Microphone pending" data-disabled aria-disabled tabIndex={-1}>
                      <IconMicrophoneOff style={{ width: '70%', height: '70%' }} stroke={1.5} />
                    </ActionIcon>
                  </Tooltip>
                ) : (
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
                      {isMuted ? <IconMicrophoneOff style={{ width: '70%', height: '70%' }} stroke={1.5} /> : <IconMicrophone style={{ width: '70%', height: '70%' }} stroke={1.5} />}
                    </ActionIcon>
                  </Tooltip>
                ))}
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
        </Grid.Col>
      </Grid>
    </AppShell.Header>
  );
}
