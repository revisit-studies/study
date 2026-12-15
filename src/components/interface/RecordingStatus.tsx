import {
  ActionIcon,
  Badge,
  Group,
  ThemeIcon,
  Tooltip,
} from '@mantine/core';
import {
  IconMicrophone,
  IconMicrophoneOff,
  IconScreenShareOff,
  IconVideoOff,
} from '@tabler/icons-react';
import { ReactNode, useEffect } from 'react';
import { useCurrentComponent } from '../../routes/utils';
import { useRecordingContext } from '../../store/hooks/useRecording';
import { hideNotification, showNotification } from '../../utils/notifications';
import { getMutedInstruction } from '../../utils/recordingWarnings';
import { RecordingControls } from './RecordingControls';
import classes from './RecordingStatus.module.css';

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

/**
 * Recording errors, inactive or waiting media, push-to-talk, and the active recording controls.
 * Mounted in the header, or beside the study actions when the title bar is hidden.
 */
export function RecordingStatus({
  developmentModeEnabled,
  dataCollectionEnabled,
}: {
  developmentModeEnabled: boolean;
  dataCollectionEnabled: boolean;
}) {
  const currentComponent = useCurrentComponent();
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
    isRecordingPaused,
  } = useRecordingContext();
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
  // A capture error stays in state for the next task that needs that medium, so only show it where it applies.
  const screenError = captureErrorMedium === 'screen' && (currentComponentHasScreenRecording || isRecordingPermissionPage)
    ? screenRecordingError : null;
  const webcamError = captureErrorMedium === 'webcam' && (currentComponentHasWebcamRecording || isRecordingPermissionPage)
    ? screenRecordingError : null;
  // Click-to-record pages wait visibly; elsewhere only the first prompt is slow enough to show.
  const isWaitingForMicrophone = showAudioStatus && audioStatus === 'pending'
    && (clickToRecord || (isAudioRequestPending && !isMicrophonePermissionGranted));
  const recordingErrors = [screenError, webcamError, microphoneError].filter((error): error is string => !!error);
  const isAudioActivelyRecording = audioStatus === 'recording' && !isMuted;
  const isAnythingRecording = isScreenRecording || isWebcamRecording || isAudioActivelyRecording;
  const screenStatus = getMediaStatus(screenError, isScreenRecording, isScreenCapturing);
  const webcamStatus = getMediaStatus(webcamError, isWebcamRecording, isWebcamCapturing);
  const isTerminalPage = currentComponent === 'end' || currentComponent.startsWith('__');
  // Nothing records without data collection, and the Demo Mode badge already says so.
  const missingDevelopmentRecording = developmentModeEnabled && dataCollectionEnabled && !isTerminalPage && (
    (currentComponentHasScreenRecording && !hasActiveScreenCapture())
    || (currentComponentHasWebcamRecording && !isWebcamCapturing)
    // Do not flash the warning while the browser asks for the microphone.
    || (currentComponentHasAudioRecording && !isMicrophonePermissionGranted && !isAudioRequestPending)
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

  if (!showRecordingStatus) return null;

  return (
    <Group gap="xs" wrap="nowrap">
      {showRecordingError && (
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
      )}
      {/* Active recordings, their previews and the pause control live in the recording controls. */}
      <RecordingControls />
      {screenStatus && screenStatus !== 'recording' && (
      <MediaStatusIcon
        status={screenStatus}
        label={MEDIA_LABELS.screen[screenStatus](screenError)}
        icon={<IconScreenShareOff {...ICON_PROPS} />}
      />
      )}
      {webcamStatus && webcamStatus !== 'recording' && (
      <MediaStatusIcon
        status={webcamStatus}
        label={MEDIA_LABELS.webcam[webcamStatus](webcamError)}
        icon={<IconVideoOff {...ICON_PROPS} />}
      />
      )}
      {microphoneError ? (
        <MediaStatusIcon status="error" label={MEDIA_LABELS.microphone.error(microphoneError)} icon={<IconMicrophoneOff {...ICON_PROPS} />} />
      ) : isWaitingForMicrophone ? (
        <MediaStatusIcon status="off" label={MEDIA_LABELS.microphone.waiting()} icon={<IconMicrophoneOff {...ICON_PROPS} />} />
      ) : clickToRecord && showAudioStatus && isRecordingPaused ? (
        <Tooltip label="Recording is paused">
          <ActionIcon color="gray" variant="light" size="md" aria-label="Microphone pending" data-disabled aria-disabled tabIndex={-1}>
            <IconMicrophoneOff {...ICON_PROPS} />
          </ActionIcon>
        </Tooltip>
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
      {!microphoneError && showAudioNotRecorded && (
      <MediaStatusIcon status="off" label={MEDIA_LABELS.microphone.off()} icon={<IconMicrophoneOff {...ICON_PROPS} />} />
      )}
    </Group>
  );
}
