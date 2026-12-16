import {
  Button,
  Group,
  Tooltip,
  VisuallyHidden,
} from '@mantine/core';
import { useEffect } from 'react';
import { useCurrentComponent } from '../../routes/utils';
import { useIsAnalysis } from '../../store/hooks/useIsAnalysis';
import { useRecordingContext } from '../../store/hooks/useRecording';
import { hideNotification, showNotification } from '../../utils/notifications';
import { getMutedInstruction } from '../../utils/recordingWarnings';
import { RecordingControls } from './RecordingControls';
import { getRecordingState } from './recordingState';
import classes from './RecordingStatus.module.css';

/**
 * The recording controls, which show every recording, warning, and error, plus the push-to-talk button.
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
  const isAnalysis = useIsAnalysis();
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
    isRecordingBlocked,
    canRetryAudioRecording,
    isRecordingPermissionPage,
    studyHasAudioRecording,
    studyHasScreenRecording,
    studyHasWebcamRecording,
    hasActiveScreenCapture,
    isWebcamCapturing,
    isMicrophonePermissionGranted,
    isRecordingPaused,
    isRejected,
  } = useRecordingContext();
  // Permission pages and the recording blocker request the microphone for later pages, so show its result there too.
  const showAudioStatus = currentComponentHasAudioRecording
    || isAudioRecording
    || ((isRecordingPermissionPage || isRecordingBlocked) && audioStatus !== 'idle');
  const microphoneError = showAudioStatus && audioStatus === 'denied' ? audioRecordingError : null;
  // A capture error stays in state for the next task that needs that medium, so only show it where it applies.
  const screenError = captureErrorMedium === 'screen' && (currentComponentHasScreenRecording || isRecordingPermissionPage)
    ? screenRecordingError : null;
  const webcamError = captureErrorMedium === 'webcam' && (currentComponentHasWebcamRecording || isRecordingPermissionPage)
    ? screenRecordingError : null;

  const state = getRecordingState({
    developmentModeEnabled,
    dataCollectionEnabled,
    showDevelopmentRecordingError,
    isTerminalPage: currentComponent === 'end' || currentComponent.startsWith('__'),
    isRecordingBlocked,
    isRecordingPaused,
    isMuted,
    // The Recording Stopped screen ends the participant's study, so it offers no way back.
    canRestartCapture: dataCollectionEnabled && (studyHasScreenRecording || studyHasWebcamRecording) && !(isRejected && !developmentModeEnabled),
    canRetryMicrophone: canRetryAudioRecording,
    screen: {
      expected: currentComponentHasScreenRecording, recording: isScreenRecording, capturing: hasActiveScreenCapture(), error: screenError,
    },
    webcam: {
      expected: currentComponentHasWebcamRecording, recording: isWebcamRecording, capturing: isWebcamCapturing, error: webcamError,
    },
    microphone: {
      expected: currentComponentHasAudioRecording,
      recording: isAudioRecording,
      available: isMicrophonePermissionGranted || isAudioRequestPending,
      // Click-to-record pages wait visibly; elsewhere only the first prompt is slow enough to show.
      waiting: showAudioStatus && audioStatus === 'pending'
        && (clickToRecord || (isAudioRequestPending && !isMicrophonePermissionGranted)),
      // Microphone access is granted up front, so make it explicit when this page is not recording audio.
      // A dynamic block reports idle audio while its next trial loads, so wait for the trial.
      off: studyHasAudioRecording && isMicrophonePermissionGranted && audioStatus === 'idle' && currentComponent !== '__dynamicLoading',
      error: microphoneError,
    },
  });
  const showHoldToTalk = clickToRecord && isAudioRecording && !microphoneError;

  useEffect(() => {
    if (!(isMuted && isSpeakingWhileMuted)) return undefined;

    const notificationId = showNotification({ title: 'You are muted', message: getMutedInstruction(clickToRecord), color: 'red' });

    return () => {
      hideNotification(notificationId);
    };
  }, [clickToRecord, isMuted, isSpeakingWhileMuted]);

  // Replays never capture, so recording state would only describe the analyst's browser.
  if (isAnalysis || (!state && !showHoldToTalk)) return null;

  return (
    <Group gap="xs" wrap="nowrap">
      {(state?.tone === 'error' || state?.tone === 'warning') && (
        <VisuallyHidden role={state.tone === 'error' ? 'alert' : 'status'}>{state.title}</VisuallyHidden>
      )}
      {state && <RecordingControls state={state} />}
      {showHoldToTalk && (isRecordingPaused ? (
        <Tooltip label="Recording is paused">
          <Button color="gray" variant="light" size="compact-sm" data-disabled aria-disabled tabIndex={-1}>Hold to talk</Button>
        </Tooltip>
      ) : (
        <Tooltip label={showMutedWarning ? 'You are still muted. Press and hold to talk.' : 'Press and hold to talk.'} opened={showMutedWarning || undefined}>
          <Button
            className={showMutedWarning ? classes.micBlink : undefined}
            color={isMuted ? 'blue' : 'red'}
            variant={isMuted ? 'light' : 'filled'}
            size="compact-sm"
            onPointerDown={(event) => {
              event.currentTarget.setPointerCapture(event.pointerId);
              setIsMuted(false);
            }}
            onPointerUp={() => setIsMuted(true)}
            onPointerCancel={() => setIsMuted(true)}
            onLostPointerCapture={() => setIsMuted(true)}
            // Keyboard users hold Space or Enter to talk.
            onKeyDown={(event) => {
              if ((event.key === ' ' || event.key === 'Enter') && !event.repeat) setIsMuted(false);
            }}
            onKeyUp={(event) => {
              if (event.key === ' ' || event.key === 'Enter') setIsMuted(true);
            }}
            onBlur={() => setIsMuted(true)}
          >
            {isMuted ? 'Hold to talk' : 'Talking'}
          </Button>
        </Tooltip>
      ))}
    </Group>
  );
}
