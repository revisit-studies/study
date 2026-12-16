import {
  createContext, useCallback, useContext, useEffect, useLayoutEffect, useRef, useState,
} from 'react';
import { v4 as uuidv4 } from 'uuid';
import { useTrialAssetIdentifier } from './useTrialAssetIdentifier';
import { useStudyConfig } from './useStudyConfig';
import { useCurrentComponent, useCurrentIdentifier } from '../../routes/utils';
import { useStorageEngine } from '../../storage/storageEngineHooks';
import { useRecordingConfig } from './useRecordingConfig';
import { useStoredAnswer } from './useStoredAnswer';
import { useIsAnalysis } from './useIsAnalysis';
import {
  getRmsLevel,
  isSpeakingAtLevel,
  shouldMonitorMutedAudio,
  SPEECH_DETECTION_HOLD_MS,
} from '../../utils/recordingWarnings';
import { useStartupInteractionBlocked } from '../../components/StartupContext';
import { useStoreSelector } from '../store';
import type { EntireScreenVerification } from '../types';

const SCREEN_PERMISSION_COMPONENT = '$screen-recording.components.screenRecordingPermission';
const WEBCAM_PERMISSION_COMPONENT = '$webcam-recording.components.webcamRecordingPermission';
const MICROPHONE_DENIED = 'Microphone permission denied';
const MICROPHONE_BLOCKED = 'Your browser blocked the microphone. Click the icon next to the address bar, allow the microphone for this site, then click Try again.';
const MICROPHONE_STILL_BLOCKED = 'Your microphone is still blocked. Allow it from the icon next to the address bar, then click Try again.';
const MICROPHONE_NOT_FOUND = 'No microphone was found. Connect a microphone, then click Try again.';
const MICROPHONE_UNAVAILABLE = 'Your microphone could not be started. Close other apps that might be using it, then click Try again.';
const MICROPHONE_DISCONNECTED = 'Your microphone disconnected. Reconnect it, then click Try again.';
const SCREEN_SHARING_STOPPED = 'Screen sharing stopped.';
const WEBCAM_STOPPED = 'Your webcam stopped.';
const MICROPHONE_STOPPED = 'Your microphone stopped.';

type CaptureMedium = 'screen' | 'webcam';

/** Explains a failed audio-only microphone start so the participant knows how to fix it. */
function getMicrophoneErrorMessage(error: unknown, previous: string | null) {
  const name = error instanceof DOMException ? error.name : '';
  if (name === 'NotAllowedError' || name === 'SecurityError') {
    return previous === MICROPHONE_BLOCKED || previous === MICROPHONE_STILL_BLOCKED ? MICROPHONE_STILL_BLOCKED : MICROPHONE_BLOCKED;
  }
  if (name === 'NotFoundError' || name === 'OverconstrainedError') return MICROPHONE_NOT_FOUND;
  return MICROPHONE_UNAVAILABLE;
}

function stopMediaTracks(stream: MediaStream | null) {
  stream?.getTracks().forEach((track) => {
    track.stop();
    stream.removeTrack(track);
  });
}

function setVideoTracksEnabled(stream: MediaStream | null, enabled: boolean) {
  stream?.getVideoTracks().forEach((track) => {
    track.enabled = enabled;
  });
}

function stopRecorder(recorder: MediaRecorder | null) {
  if (recorder && recorder.state !== 'inactive') {
    recorder.stop();
  }
}

/**
 * Captures and records the screen, webcam, and audio.
 * When screen or webcam recording is enabled in a stimulus, capture should be called before recording is initiated.
 * When just audio recording is enabled throughout the study, recording is initiated on each screen separately.
 */
export function useRecording(onTabCapture?: () => void) {
  const studyConfig = useStudyConfig();

  const {
    recordScreenFPS, recordAudio, requireEntireScreen,
  } = studyConfig.uiConfig;

  const recordVideoRef = useRef<HTMLVideoElement>(null);
  const webcamVideoRef = useRef<HTMLVideoElement>(null);
  const [screenRecordingError, setScreenRecordingError] = useState<string | null>(null);
  const [captureErrorMedium, setCaptureErrorMedium] = useState<CaptureMedium | null>(null);
  const setRecordingError = useCallback((error: string | null, medium: CaptureMedium = 'screen') => {
    setScreenRecordingError(error);
    setCaptureErrorMedium(error ? medium : null);
  }, []);
  const [isAudioRequestPending, setIsAudioRequestPending] = useState(false);
  const [audioRecordingError, setAudioRecordingError] = useState<string | null>(null);
  const [isScreenRecording, setIsScreenRecording] = useState(false);
  const [isAudioRecording, setIsAudioRecording] = useState(false);
  const [isWebcamRecording, setIsWebcamRecording] = useState(false);
  const [screenWithAudioRecording, setScreenWithAudioRecording] = useState(false);
  const [mediaCaptureStarted, setMediaCaptureStarted] = useState(false);
  const [isScreenCapturing, setIsScreenCapturing] = useState(false);
  const [entireScreenConfirmation, setEntireScreenConfirmation] = useState<'pending' | 'participant-confirmed' | null>(null);
  const [isAudioCapturing, setIsAudioCapturing] = useState(false);
  // Audio-only studies request the microphone per trial, so remember a successful grant between trials.
  const [audioOnlyMicrophoneGranted, setAudioOnlyMicrophoneGranted] = useState(false);
  const [isWebcamCapturing, setIsWebcamCapturing] = useState(false);
  const [isMediaCapturing, setIsMediaCapturing] = useState(false);
  const [isRejected, setIsRejected] = useState(false);
  const [isMuted, setIsMuted] = useState(false);
  // Pausing keeps every recorder running but disables the capture tracks,
  // so video records black frames and audio records silence without breaking the timeline.
  const [isRecordingPaused, setRecordingPaused] = useState(false);
  const isRecordingPausedRef = useRef(isRecordingPaused);
  isRecordingPausedRef.current = isRecordingPaused;
  const analysisAudioStream = useRef<MediaStream | null>(null);
  const [isSpeakingWhileMuted, setIsSpeakingWhileMuted] = useState(false);
  const [analysisStreamReady, setAnalysisStreamReady] = useState(false);
  const [showMutedWarning, setShowMutedWarning] = useState(false);

  const currentMediaRecorder = useRef<MediaRecorder | null>(null);
  const audioMediaStream = useRef<MediaStream | null>(null);
  const audioMediaRecorder = useRef<MediaRecorder | null>(null); // recorder for audio. Necessary to save audio file to get transcription.
  const screenMediaStream = useRef<MediaStream>(null);
  const webcamMediaStream = useRef<MediaStream | null>(null);
  const webcamMediaRecorder = useRef<MediaRecorder | null>(null);
  const isStoppingCapture = useRef(false);
  const captureAttempt = useRef(0);
  const audioCaptureAttempt = useRef(0);
  const audioRecordingVisit = useRef<{ trialName: string; savedSegments: number } | null>(null);
  const isStartingCapture = useRef(false);
  const isMounted = useRef(true);

  const currentTrialName = useRef<string | null>(null);
  const visitEntireScreenVerification = useRef<EntireScreenVerification | undefined>(undefined);
  const identifier = useCurrentIdentifier();
  const status = useStoredAnswer();
  const isAnalysis = useIsAnalysis();
  const startupInteractionBlocked = useStartupInteractionBlocked();

  const { storageEngine } = useStorageEngine();
  const { dataCollectionEnabled, developmentModeEnabled } = useStoreSelector((state) => state.modes);
  const completed = useStoreSelector((state) => state.completed);
  const clickedPrevious = useStoreSelector((state) => state.clickedPrevious);
  const completedRef = useRef(completed);
  completedRef.current = completed;

  const currentComponent = useCurrentComponent();

  const [pageTitle] = useState(document.title);

  const {
    isScreenRecordingPermission,
    isWebcamRecordingPermission,
    isBeforeScreenRecordingPermission,
    hasRecordingPermissionStep,
    isAfterRecordingPermission,
    studyHasScreenRecording,
    studyHasAudioRecording,
    studyHasWebcamRecording,
    currentComponentHasAudioRecording,
    currentComponentHasScreenRecording,
    currentComponentHasWebcamRecording,
    currentComponentHasClickToRecord,
    currentComponentAllowsPauseRecording,
  } = useRecordingConfig();

  const assetIdentifier = useTrialAssetIdentifier(studyHasScreenRecording);
  const isScreenPermission = isScreenRecordingPermission || currentComponent === SCREEN_PERMISSION_COMPONENT;
  const isPermissionComponent = isScreenPermission || isWebcamRecordingPermission || currentComponent === WEBCAM_PERMISSION_COMPONENT;
  const canRecordScreenVisit = !status || status.endTime <= 0 || studyConfig.globalVariables !== undefined
    || (studyHasScreenRecording && clickedPrevious);
  // A dynamic block may still move on to an unrecorded task or the end, so wait until it resolves.
  const requiresVisitCapture = canRecordScreenVisit && !isAnalysis && !completed && currentComponent !== 'end'
    && currentComponent !== '__dynamicLoading'
    && dataCollectionEnabled && !developmentModeEnabled;
  const requiresScreenCapture = requiresVisitCapture && currentComponentHasScreenRecording && !isBeforeScreenRecordingPermission;
  // Webcam and microphone capture start on the permission step, so tasks after it need them, for example after a reload.
  // A screen study without a permission step starts them with the screen share; any other study starts them at the recording blocker.
  const isAfterCaptureSetup = isAfterRecordingPermission || (!hasRecordingPermissionStep && !studyHasScreenRecording);
  const requiresWebcamCapture = requiresVisitCapture && currentComponentHasWebcamRecording
    && isAfterCaptureSetup && !isPermissionComponent;
  const requiresMicrophoneCapture = requiresVisitCapture && (studyHasScreenRecording || studyHasWebcamRecording)
    && currentComponentHasAudioRecording && isAfterCaptureSetup && !isPermissionComponent;
  const getEntireScreenVerification = useCallback((): EntireScreenVerification | undefined => {
    const videoTrack = screenMediaStream.current?.getVideoTracks()[0];
    if (!requireEntireScreen || videoTrack?.readyState !== 'live') return undefined;
    const { displaySurface } = videoTrack.getSettings();
    if (displaySurface === 'monitor') return 'browser-verified';
    if (displaySurface === undefined && entireScreenConfirmation === 'participant-confirmed') {
      return 'participant-confirmed';
    }
    return undefined;
  }, [entireScreenConfirmation, requireEntireScreen]);
  const hasActiveScreenCapture = useCallback(() => (
    isScreenCapturing && !isStartingCapture.current && screenMediaStream.current?.getVideoTracks()[0]?.readyState === 'live'
    && (!requireEntireScreen || !!getEntireScreenVerification())
  ), [getEntireScreenVerification, isScreenCapturing, requireEntireScreen]);
  const isCapturingTab = useCallback(() => (
    screenMediaStream.current?.getVideoTracks()[0]?.getSettings().displaySurface === 'browser'
  ), []);
  const getVisitEntireScreenVerification = useCallback(
    () => (currentTrialName.current === identifier ? visitEntireScreenVerification.current : undefined),
    [identifier],
  );
  const confirmEntireScreen = useCallback(() => {
    const track = screenMediaStream.current?.getVideoTracks()[0];
    if (entireScreenConfirmation === 'pending' && track?.readyState === 'live' && track.getSettings().displaySurface === undefined) {
      setEntireScreenConfirmation('participant-confirmed');
      setMediaCaptureStarted(true);
    }
  }, [entireScreenConfirmation]);
  const entireScreenConfirmationPending = entireScreenConfirmation === 'pending';
  const entireScreenCompatibilityMessage = requireEntireScreen && !navigator.mediaDevices?.getSupportedConstraints?.().displaySurface
    ? 'This browser cannot verify that you are sharing an entire monitor. Make sure you choose an entire monitor, not a window or tab, then confirm it in the preview.'
    : null;
  const isRequiredCaptureMissing = useCallback(() => (requiresScreenCapture && !hasActiveScreenCapture())
    || (requiresWebcamCapture && !isWebcamCapturing)
    || (requiresMicrophoneCapture && !isAudioCapturing), [
    hasActiveScreenCapture,
    isAudioCapturing,
    isWebcamCapturing,
    requiresMicrophoneCapture,
    requiresScreenCapture,
    requiresWebcamCapture,
  ]);
  const hasVisitRecording = useCallback(
    () => currentTrialName.current === identifier && !!currentMediaRecorder.current,
    [identifier],
  );

  const setIsRecordingPaused = useCallback((paused: boolean) => {
    if (paused && currentComponentHasClickToRecord) {
      // Pausing removes the push-to-talk button, which can still own pointer capture.
      setIsMuted(true);
    }
    setRecordingPaused(paused);
  }, [currentComponentHasClickToRecord]);

  useLayoutEffect(() => {
    setIsMuted(currentComponentHasClickToRecord);
  }, [currentComponentHasClickToRecord, identifier]);

  // Screen capture starts once and stops at the end of the study.
  // At the beginning of each stimulus, recording starts by calling `startScreenRecording`.
  // At the end of each stimulus, recording stops by calling `stopScreenRecording`.

  // Stop all persistent media capture streams.
  const stopScreenCapture = useCallback(() => {
    captureAttempt.current += 1;
    audioCaptureAttempt.current += 1;
    isStartingCapture.current = false;
    if (isStoppingCapture.current) {
      return;
    }
    isStoppingCapture.current = true;

    if (recordVideoRef.current) {
      recordVideoRef.current.srcObject = null;
    }
    if (webcamVideoRef.current) {
      webcamVideoRef.current.srcObject = null;
    }
    setRecordingPaused(false);
    setIsScreenCapturing(false);
    setEntireScreenConfirmation(null);
    setIsAudioCapturing(false);
    setIsWebcamCapturing(false);
    setIsMediaCapturing(false);
    setIsScreenRecording(false);
    setIsAudioRecording(false);
    setIsWebcamRecording(false);
    setScreenWithAudioRecording(false);

    stopRecorder(currentMediaRecorder.current);
    stopRecorder(webcamMediaRecorder.current);
    stopRecorder(audioMediaRecorder.current);

    stopMediaTracks(audioMediaStream.current);
    if (onTabCapture && isCapturingTab()) onTabCapture();
    stopMediaTracks(screenMediaStream.current);
    stopMediaTracks(webcamMediaStream.current);
    stopMediaTracks(analysisAudioStream.current);

    audioMediaStream.current = null;
    screenMediaStream.current = null;
    webcamMediaStream.current = null;
    analysisAudioStream.current = null;
    setAnalysisStreamReady(false);
    currentMediaRecorder.current = null;
    currentTrialName.current = null;
    visitEntireScreenVerification.current = undefined;
    webcamMediaRecorder.current = null;
    audioMediaRecorder.current = null;

    window.setTimeout(() => {
      isStoppingCapture.current = false;
    }, 0);
  }, [isCapturingTab, onTabCapture]);

  useEffect(() => {
    if (completed) {
      stopScreenCapture();
      currentTrialName.current = null;
    }
  }, [completed, stopScreenCapture]);

  const attachSaveHandler = useCallback((
    recorder: MediaRecorder,
    saveBlob: ((blob: Blob, trialName: string) => Promise<void>) | undefined,
    trialName: string,
    errorLabel: string,
  ) => {
    let chunks: Blob[] = [];

    recorder.addEventListener('start', () => {
      chunks = [];
    });
    recorder.addEventListener('dataavailable', (event: BlobEvent) => {
      if (event.data && event.data.size > 0) {
        chunks.push(event.data);
      }
    });
    recorder.addEventListener('stop', () => {
      if (!saveBlob) {
        return;
      }
      saveBlob(new Blob(chunks, { type: recorder.mimeType }), trialName).catch((error) => {
        console.error(`Error saving ${errorLabel}:`, error);
      });
    });
  }, []);

  // Start separate per-trial screen, webcam, and audio recordings from persistent capture streams.
  const startScreenRecording = useCallback((trialName: string) => {
    const wantsScreen = currentComponentHasScreenRecording;
    const wantsAudio = currentComponentHasAudioRecording;
    const wantsWebcam = currentComponentHasWebcamRecording;

    if (completedRef.current || !dataCollectionEnabled || !(wantsScreen || wantsAudio || wantsWebcam)) {
      return;
    }
    if ((wantsScreen && (!screenMediaStream.current || (requireEntireScreen && !getEntireScreenVerification())))
      || (wantsWebcam && !webcamMediaStream.current)
      || (wantsAudio && !audioMediaStream.current)) {
      return;
    }

    if (wantsAudio && audioMediaStream.current) {
      audioMediaStream.current.getAudioTracks().forEach((track) => {
        track.enabled = !currentComponentHasClickToRecord && !isRecordingPausedRef.current;
      });
    }

    visitEntireScreenVerification.current = undefined;
    if (wantsScreen && screenMediaStream.current) {
      visitEntireScreenVerification.current = getEntireScreenVerification();
      const screenStream = new MediaStream([
        ...screenMediaStream.current.getVideoTracks(),
        ...(wantsAudio ? audioMediaStream.current?.getAudioTracks() ?? [] : []),
      ]);
      const recorder = new MediaRecorder(screenStream);
      currentMediaRecorder.current = recorder;
      attachSaveHandler(
        recorder,
        storageEngine ? storageEngine.saveScreenRecording.bind(storageEngine) : undefined,
        trialName,
        'screen recording',
      );
      recorder.start(1000);
    }

    if (wantsWebcam && webcamMediaStream.current) {
      const webcamStream = new MediaStream(webcamMediaStream.current.getVideoTracks());
      const recorder = new MediaRecorder(webcamStream);
      webcamMediaRecorder.current = recorder;
      currentMediaRecorder.current ??= recorder;
      attachSaveHandler(
        recorder,
        storageEngine ? storageEngine.saveWebcamRecording.bind(storageEngine) : undefined,
        trialName,
        'webcam recording',
      );
      recorder.start(1000);
    }

    if (wantsAudio && audioMediaStream.current) {
      const audioStream = new MediaStream(audioMediaStream.current.getAudioTracks());
      const recorder = new MediaRecorder(audioStream);
      audioMediaRecorder.current = recorder;
      currentMediaRecorder.current ??= recorder;
      attachSaveHandler(
        recorder,
        storageEngine ? storageEngine.saveAudioRecording.bind(storageEngine) : undefined,
        trialName,
        'audio recording',
      );
      recorder.start(1000);
    }

    setScreenWithAudioRecording(wantsScreen && wantsAudio);
    setRecordingError(null);
    setIsAudioRecording(wantsAudio);
    setIsScreenRecording(wantsScreen);
    setIsWebcamRecording(wantsWebcam);
  }, [
    attachSaveHandler,
    getEntireScreenVerification,
    requireEntireScreen,
    setRecordingError,
    currentComponentHasAudioRecording,
    currentComponentHasClickToRecord,
    currentComponentHasScreenRecording,
    currentComponentHasWebcamRecording,
    dataCollectionEnabled,
    storageEngine,
  ]);

  // Stop screen recording. This does not stop screen capture.
  const stopScreenRecording = useCallback(() => {
    setIsScreenRecording(false);
    setIsAudioRecording(false);
    setIsWebcamRecording(false);
    setScreenWithAudioRecording(false);
    stopRecorder(currentMediaRecorder.current);
    stopRecorder(webcamMediaRecorder.current);
    stopRecorder(audioMediaRecorder.current);
    currentMediaRecorder.current = null;
    webcamMediaRecorder.current = null;
    audioMediaRecorder.current = null;
  }, []);

  const stopAudioRecording = useCallback(() => {
    audioCaptureAttempt.current += 1;
    setIsAudioRequestPending(false);
    setIsScreenRecording(false);
    setScreenWithAudioRecording(false);
    setIsAudioRecording(false);

    stopRecorder(currentMediaRecorder.current);
    if (audioMediaRecorder.current) {
      audioMediaRecorder.current.stream.getTracks().forEach((track) => { track.stop(); audioMediaRecorder.current?.stream.removeTrack(track); });
      audioMediaRecorder.current.stream.getAudioTracks().forEach((track) => { track.stop(); audioMediaRecorder.current?.stream.removeTrack(track); });
      stopRecorder(audioMediaRecorder.current);
      audioMediaRecorder.current = null;
    }
    stopMediaTracks(analysisAudioStream.current);
    analysisAudioStream.current = null;
    setAnalysisStreamReady(false);
  }, []);

  useEffect(() => {
    const missingRequiredCapture = (currentComponentHasScreenRecording && !isScreenCapturing)
      || (currentComponentHasWebcamRecording && !isWebcamCapturing)
      || ((studyHasScreenRecording || studyHasWebcamRecording) && currentComponentHasAudioRecording && !isAudioCapturing);

    setIsRejected(!isPermissionComponent && currentComponent !== 'end' && mediaCaptureStarted && missingRequiredCapture);
  }, [
    currentComponent,
    isAudioCapturing,
    isScreenCapturing,
    isPermissionComponent,
    isWebcamCapturing,
    mediaCaptureStarted,
    currentComponentHasScreenRecording,
    currentComponentHasWebcamRecording,
    currentComponentHasAudioRecording,
    studyHasScreenRecording,
    studyHasWebcamRecording,
  ]);

  const startAudioRecording = useCallback((trialName: string) => {
    if (completedRef.current || !dataCollectionEnabled) {
      return;
    }
    audioCaptureAttempt.current += 1;
    const attempt = audioCaptureAttempt.current;
    const isCurrentAttempt = () => !completedRef.current && isMounted.current && attempt === audioCaptureAttempt.current;
    // Keep acquired streams local until recording starts, so any failure can release them.
    let stream: MediaStream | null = null;
    let analysisStream: MediaStream | null = null;
    setIsAudioRequestPending(true);

    navigator.mediaDevices.getUserMedia({
      audio: true,
    }).then((s) => {
      stream = s;
      if (!isCurrentAttempt()) {
        stopMediaTracks(s);
        return;
      }
      const analysisTrack = s.getAudioTracks()[0]?.clone();
      analysisStream = analysisTrack ? new MediaStream([analysisTrack]) : null;

      s.getAudioTracks().forEach((track) => {
        track.enabled = !currentComponentHasClickToRecord && !isRecordingPausedRef.current;
      });

      const recorder = new MediaRecorder(s);
      const activeVisit = audioRecordingVisit.current;
      const visit = activeVisit?.trialName === trialName ? activeVisit : { trialName, savedSegments: 0 };

      let chunks: Blob[] = [];

      recorder.addEventListener('start', () => {
        chunks = [];
      });

      recorder.addEventListener('dataavailable', (event: BlobEvent) => {
        if (event.data && event.data.size > 0) {
          chunks.push(event.data);
        }
      });

      recorder.addEventListener('stop', () => {
        if (chunks.length === 0) return;
        const { mimeType } = recorder;
        const blob = new Blob(chunks, { type: mimeType });
        visit.savedSegments += 1;
        // Give the first nonempty segment the existing playback key.
        const recordingKey = visit.savedSegments === 1 ? trialName : `${trialName}__audio_segment_${visit.savedSegments}_${uuidv4()}`;
        storageEngine?.saveAudioRecording(blob, recordingKey).catch((error) => {
          console.error('Error saving audio recording:', error);
        });
      });

      // Unplugging or revoking the microphone ends its track. Stopping a visit does not, because track.stop() fires no event.
      const handleLostMicrophone = () => {
        if (attempt !== audioCaptureAttempt.current) return;
        stopAudioRecording();
        setAudioRecordingError(MICROPHONE_DISCONNECTED);
      };
      s.getAudioTracks().forEach((track) => track.addEventListener('ended', handleLostMicrophone));
      recorder.addEventListener('error', handleLostMicrophone);

      recorder.start();
      audioRecordingVisit.current = visit;
      audioMediaStream.current = s;
      analysisAudioStream.current = analysisStream;
      setAnalysisStreamReady(!!analysisStream);
      audioMediaRecorder.current = recorder;
      setAudioRecordingError(null);
      setAudioOnlyMicrophoneGranted(true);
      setIsAudioRecording(true);
    }).catch((err) => {
      stopMediaTracks(stream);
      stopMediaTracks(analysisStream);
      if (!isCurrentAttempt()) return;
      console.error('Error accessing microphone:', err);
      setAudioRecordingError((previous) => getMicrophoneErrorMessage(err, previous));
      setAudioOnlyMicrophoneGranted(false);
      setIsAudioRecording(false);
    }).finally(() => {
      if (attempt === audioCaptureAttempt.current) setIsAudioRequestPending(false);
    });
  }, [currentComponentHasClickToRecord, dataCollectionEnabled, stopAudioRecording, storageEngine]);

  const isAudioOnlyStudy = studyHasAudioRecording && !studyHasScreenRecording && !studyHasWebcamRecording;
  // Terminal routes and unresolved dynamic blocks can inherit recordAudio without being trials.
  const pageRecordsAudio = currentComponentHasAudioRecording && currentComponent !== 'end' && !currentComponent.startsWith('__');
  const canRecordAudioVisit = isAudioOnlyStudy && pageRecordsAudio && !!assetIdentifier && !!storageEngine
    && (!status || status.endTime <= 0 || studyConfig.globalVariables !== undefined)
    && !startupInteractionBlocked && !isAnalysis && !completed && dataCollectionEnabled;
  const requiresAudioRecording = canRecordAudioVisit && !developmentModeEnabled;
  const isMicrophoneBlocked = requiresAudioRecording && !!audioRecordingError;
  // Development Mode does not block on the microphone, but can still retry it while collecting data.
  const canRetryAudioRecording = canRecordAudioVisit && !!audioRecordingError;
  const isWaitingForAudioRecording = requiresAudioRecording && !isAudioRecording;

  // Task deadlines use an active clock. Persisted timestamps still use wall time.
  const taskClock = useRef<{ identifier: string; pausedAt?: number; pausedMs: number }>({ identifier, pausedMs: 0 });
  useLayoutEffect(() => {
    if (taskClock.current.identifier !== identifier) {
      taskClock.current = { identifier, pausedMs: 0 };
    }
    const clock = taskClock.current;
    if (isWaitingForAudioRecording) {
      clock.pausedAt ??= Date.now();
    } else if (clock.pausedAt !== undefined) {
      clock.pausedMs += Date.now() - clock.pausedAt;
      clock.pausedAt = undefined;
    }
  }, [identifier, isWaitingForAudioRecording]);

  const getTaskTime = useCallback(() => {
    const clock = taskClock.current;
    return clock.identifier === identifier ? (clock.pausedAt ?? Date.now()) - clock.pausedMs : Date.now();
  }, [identifier]);

  const retryAudioRecording = useCallback(() => {
    if (canRetryAudioRecording && !isAudioRequestPending && assetIdentifier) {
      startAudioRecording(assetIdentifier);
    }
  }, [assetIdentifier, canRetryAudioRecording, isAudioRequestPending, startAudioRecording]);

  // A microphone error belongs to the visit that hit it.
  useEffect(() => {
    if (isAudioOnlyStudy) setAudioRecordingError(null);
  }, [identifier, isAudioOnlyStudy]);

  useEffect(() => {
    if (!canRecordAudioVisit || !assetIdentifier) return undefined;

    startAudioRecording(assetIdentifier);
    return stopAudioRecording;
  }, [assetIdentifier, canRecordAudioVisit, startAudioRecording, stopAudioRecording]);

  // For studies with screen or webcam recording.
  useEffect(() => {
    if (startupInteractionBlocked || completed || !studyConfig || !(studyHasScreenRecording || studyHasWebcamRecording) || !storageEngine || isAnalysis) {
      return;
    }

    if (currentMediaRecorder.current || webcamMediaRecorder.current || audioMediaRecorder.current) {
      stopScreenRecording();
      currentTrialName.current = null;
    }

    if (canRecordScreenVisit && assetIdentifier && currentComponent !== 'end' && isMediaCapturing && !entireScreenConfirmationPending && currentTrialName.current !== identifier && (currentComponentHasAudioRecording || currentComponentHasScreenRecording || currentComponentHasWebcamRecording)) {
      currentTrialName.current = identifier;
      startScreenRecording(assetIdentifier);
    }

    if (currentComponent === 'end') {
      stopScreenCapture();
    }

    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [startupInteractionBlocked, assetIdentifier, currentComponent, identifier, currentComponentHasAudioRecording, currentComponentHasScreenRecording, currentComponentHasWebcamRecording, isMediaCapturing, entireScreenConfirmationPending, completed, canRecordScreenVisit]);

  // Start persistent capture. Per-trial recording begins in the navigation effect above.
  const startMediaCapture = useCallback(async ({
    includeScreen,
    includeAudio,
    includeWebcam,
  }: {
    includeScreen: boolean;
    includeAudio: boolean;
    includeWebcam: boolean;
  }) => {
    if (completedRef.current || !dataCollectionEnabled) {
      return;
    }

    if (isStartingCapture.current) {
      return;
    }

    isStartingCapture.current = true;
    const attempt = captureAttempt.current + 1;
    captureAttempt.current = attempt;
    let screenStream: MediaStream | null = null;
    let webcamStream: MediaStream | null = null;
    let micStream: MediaStream | null = null;
    let needsEntireScreenConfirmation = false;
    let microphoneDenied = false;
    let requestedMedium: CaptureMedium = 'screen';

    const isCurrentAttempt = () => !completedRef.current && isMounted.current && captureAttempt.current === attempt;
    const hasLiveTracks = (stream: MediaStream | null) => !!stream
      && stream.getTracks().length > 0
      && stream.getTracks().every((track) => track.readyState !== 'ended');
    // Stopping capture does not fire 'ended', so this only runs when the participant or the device stops a stream.
    const stopOnEnded = (medium: CaptureMedium | 'microphone') => () => {
      if (isStoppingCapture.current) return;
      if (medium === 'microphone') setAudioRecordingError(MICROPHONE_STOPPED);
      else setRecordingError(medium === 'screen' ? SCREEN_SHARING_STOPPED : WEBCAM_STOPPED, medium);
      stopScreenCapture();
    };
    const attachEndedHandler = (stream: MediaStream | null, medium: CaptureMedium | 'microphone') => {
      stream?.getTracks().forEach((track) => track.addEventListener('ended', stopOnEnded(medium)));
    };
    const stopAcquiredStreams = () => {
      [micStream, webcamStream, screenStream].forEach(stopMediaTracks);
      if (screenMediaStream.current === screenStream) screenMediaStream.current = null;
      if (webcamMediaStream.current === webcamStream) webcamMediaStream.current = null;
      if (audioMediaStream.current === micStream) audioMediaStream.current = null;
    };

    document.title = includeScreen ? `RECORD THIS TAB: ${pageTitle}` : pageTitle;

    try {
      setRecordingError(null);
      setAudioRecordingError(null);
      if (includeScreen && requireEntireScreen && !navigator.mediaDevices?.getDisplayMedia) {
        setRecordingError('This browser does not support whole-monitor sharing.');
        return;
      }

      screenStream = includeScreen ? await navigator.mediaDevices.getDisplayMedia({
        video: {
          displaySurface: requireEntireScreen ? 'monitor' : 'browser',
          ...(recordScreenFPS ? { frameRate: { ideal: recordScreenFPS } } : {}),
        },
        audio: false,
        // @ts-expect-error: experimental (selfBrowserSurface and preferCurrentTab are not yet standardized)
        // https://developer.mozilla.org/en-US/docs/Web/API/MediaDevices/getDisplayMedia#selfbrowsersurface
        selfBrowserSurface: requireEntireScreen ? 'exclude' : 'include',
        ...(!requireEntireScreen && { preferCurrentTab: true }),
      }) : null;
      if (includeScreen && requireEntireScreen && isCurrentAttempt()) {
        const track = screenStream?.getVideoTracks()[0];
        const surface = track?.getSettings().displaySurface;
        const live = track?.readyState === 'live';
        needsEntireScreenConfirmation = surface === undefined;
        if (!live || (surface !== 'monitor' && !needsEntireScreenConfirmation)) {
          stopAcquiredStreams();
          if (!live) {
            setRecordingError('Screen sharing has stopped. Please share an entire monitor again.');
          } else {
            setRecordingError('Please share an entire monitor. A tab or window cannot be used for this study.');
          }
          return;
        }
      }
      attachEndedHandler(screenStream, 'screen');
      if (!isCurrentAttempt() || (includeScreen && !hasLiveTracks(screenStream))) {
        stopAcquiredStreams();
        return;
      }
      screenMediaStream.current = screenStream;
      if (onTabCapture && isCapturingTab()) onTabCapture();

      requestedMedium = 'webcam';
      webcamStream = includeWebcam ? await navigator.mediaDevices.getUserMedia({
        video: true,
        audio: false,
      }) : null;
      attachEndedHandler(webcamStream, 'webcam');
      if (!isCurrentAttempt() || (includeWebcam && !hasLiveTracks(webcamStream))) {
        stopAcquiredStreams();
        return;
      }
      webcamMediaStream.current = webcamStream;

      if (includeAudio) {
        try {
          micStream = await navigator.mediaDevices.getUserMedia({
            audio: true,
            video: false,
          });
        } catch (err) {
          console.error('Error accessing microphone:', err);
          microphoneDenied = true;
          if (isCurrentAttempt()) setAudioRecordingError(MICROPHONE_DENIED);
          throw err;
        }
      }
      attachEndedHandler(micStream, 'microphone');
      if (!isCurrentAttempt() || (includeAudio && !hasLiveTracks(micStream))) {
        stopAcquiredStreams();
        return;
      }
      audioMediaStream.current = micStream;
      micStream?.getAudioTracks().forEach((track) => {
        track.enabled = !currentComponentHasClickToRecord && !isRecordingPausedRef.current;
      });

      const analysisTrack = micStream?.getAudioTracks()[0]?.clone();
      if (analysisTrack) {
        analysisAudioStream.current = new MediaStream([analysisTrack]);
        setAnalysisStreamReady(true);
      }

      if (webcamVideoRef.current) {
        webcamVideoRef.current.srcObject = webcamStream;
        if (webcamStream) {
          webcamVideoRef.current.play().catch(() => undefined);
        }
      }

      setIsScreenCapturing(!!screenStream);
      setEntireScreenConfirmation(needsEntireScreenConfirmation ? 'pending' : null);
      setIsWebcamCapturing(!!webcamStream);
      setIsAudioCapturing(!!micStream);
      setIsMediaCapturing(!!(screenStream || webcamStream || micStream));
      if (!needsEntireScreenConfirmation) {
        setMediaCaptureStarted(true);
      }
      setScreenWithAudioRecording(!!(screenStream && micStream && recordAudio));
      setIsRejected(false);
    } catch (err) {
      console.error('Error accessing recording media:', err);
      // A canceled attempt only releases its own streams; it must not stop or blame a newer capture.
      const isCurrent = isCurrentAttempt();
      stopAcquiredStreams();
      if (!isCurrent) return;
      // The microphone error already explains a microphone failure.
      if (!microphoneDenied) {
        setRecordingError('Recording permission denied', requestedMedium);
      }
      stopScreenCapture();
    } finally {
      if (captureAttempt.current === attempt) {
        isStartingCapture.current = false;
      }
      document.title = pageTitle;
    }
  }, [currentComponentHasClickToRecord, dataCollectionEnabled, isCapturingTab, onTabCapture, pageTitle, recordAudio, recordScreenFPS, requireEntireScreen, setRecordingError, stopScreenCapture]);

  useEffect(() => {
    const video = recordVideoRef.current;
    if (video && video.srcObject !== screenMediaStream.current) {
      video.srcObject = screenMediaStream.current;
      if (video.srcObject) video.play().catch(() => undefined);
    }
  }, [entireScreenConfirmationPending, isScreenCapturing, identifier]);

  const startScreenCapture = useCallback(() => {
    startMediaCapture({
      includeScreen: studyHasScreenRecording,
      includeAudio: studyHasAudioRecording,
      includeWebcam: studyHasWebcamRecording,
    });
  }, [startMediaCapture, studyHasAudioRecording, studyHasScreenRecording, studyHasWebcamRecording]);

  const startWebcamCapture = useCallback(() => {
    startMediaCapture({
      includeScreen: false,
      includeAudio: studyHasAudioRecording,
      includeWebcam: true,
    });
  }, [startMediaCapture, studyHasAudioRecording]);

  useEffect(() => {
    audioMediaStream.current?.getAudioTracks().forEach((track) => {
      track.enabled = !isMuted && !isRecordingPaused;
    });
    let t = <NodeJS.Timeout | null>null;
    if (!isRecordingPaused && shouldMonitorMutedAudio(isMuted, currentComponentHasAudioRecording)) {
      t = setTimeout(() => {
        setShowMutedWarning(true);
      }, 5000);
    } else {
      setShowMutedWarning(false);
    }
    return () => {
      t && clearTimeout(t);
    };
  }, [currentComponentHasAudioRecording, isMuted, isRecordingPaused]);

  // Resume automatically when the participant reaches a component that does not allow pausing.
  useEffect(() => {
    if (!currentComponentAllowsPauseRecording) {
      setRecordingPaused(false);
    }
  }, [currentComponentAllowsPauseRecording]);

  // Re-apply after capture starts so a fresh capture matches the current pause state.
  useEffect(() => {
    setVideoTracksEnabled(screenMediaStream.current, !isRecordingPaused);
    setVideoTracksEnabled(webcamMediaStream.current, !isRecordingPaused);
  }, [isRecordingPaused, isScreenCapturing, isWebcamCapturing]);

  useEffect(() => {
    isMounted.current = true;

    return () => {
      isMounted.current = false;
      stopScreenCapture();
    };
  }, [stopScreenCapture]);

  useEffect(() => {
    if (isRecordingPaused || !shouldMonitorMutedAudio(isMuted, currentComponentHasAudioRecording) || !analysisStreamReady || !analysisAudioStream.current) return undefined;

    const stream = analysisAudioStream.current;
    const audioContext = new AudioContext();
    const analyser = audioContext.createAnalyser();
    analyser.fftSize = 2048;
    analyser.smoothingTimeConstant = 0.2;
    const source = audioContext.createMediaStreamSource(stream);
    source.connect(analyser);
    const domainData = new Float32Array(analyser.fftSize);
    const speechReleaseDelayMs = 3000;

    let animFrameId = 0;
    let wasSpeaking = false;
    let speechCandidateStart: number | null = null;
    let lastDetectedSpeechAt: number | null = null;

    const clearSpeaking = () => {
      wasSpeaking = false;
      speechCandidateStart = null;
      lastDetectedSpeechAt = null;
      setIsSpeakingWhileMuted(false);
    };

    const checkAudio = (timestamp: number) => {
      analyser.getFloatTimeDomainData(domainData);
      const rmsLevel = getRmsLevel(domainData);
      const speaking = isSpeakingAtLevel(rmsLevel, wasSpeaking);

      if (speaking) {
        speechCandidateStart ??= timestamp;
        lastDetectedSpeechAt = timestamp;

        if (!wasSpeaking && timestamp - speechCandidateStart >= SPEECH_DETECTION_HOLD_MS) {
          wasSpeaking = true;
        }
      } else {
        speechCandidateStart = null;
      }

      if (wasSpeaking && lastDetectedSpeechAt !== null && timestamp - lastDetectedSpeechAt >= speechReleaseDelayMs) {
        clearSpeaking();
      } else if (wasSpeaking) {
        setIsSpeakingWhileMuted(true);
      }

      animFrameId = requestAnimationFrame(checkAudio);
    };
    animFrameId = requestAnimationFrame(checkAudio);

    return () => {
      cancelAnimationFrame(animFrameId);
      audioContext.close();
      clearSpeaking();
    };
  }, [currentComponentHasAudioRecording, isMuted, isRecordingPaused, analysisStreamReady]);

  return {
    recordVideoRef,
    webcamVideoRef,
    studyHasScreenRecording,
    studyHasAudioRecording,
    studyHasWebcamRecording,
    currentComponentHasAudioRecording: pageRecordsAudio,
    currentComponentHasScreenRecording,
    currentComponentHasWebcamRecording,
    // Without a permission step, no task waits for recording setup.
    showDevelopmentRecordingError: mediaCaptureStarted || isAfterRecordingPermission || !hasRecordingPermissionStep
      || (isAudioOnlyStudy && !!audioRecordingError),
    isMuted,
    setIsMuted,
    isRecordingPaused,
    setIsRecordingPaused,
    allowPauseRecording: currentComponentAllowsPauseRecording,
    recordAudio,
    startScreenCapture,
    requiresScreenCapture,
    isReadOnlyScreenVisit: currentComponentHasScreenRecording && !canRecordScreenVisit,
    isScreenPermission,
    isRecordingPermissionPage: isPermissionComponent,
    hasActiveScreenCapture,
    isCapturingTab,
    isRequiredCaptureMissing,
    isRecordingBlocked: !isScreenPermission && isRequiredCaptureMissing(),
    hasVisitRecording,
    getVisitEntireScreenVerification,
    entireScreenConfirmationPending,
    entireScreenCompatibilityMessage,
    confirmEntireScreen,
    startWebcamCapture,
    stopScreenCapture,
    startScreenRecording,
    stopScreenRecording,
    screenRecordingError,
    captureErrorMedium,
    audioRecordingError,
    isScreenRecording,
    isAudioRecording,
    isWebcamRecording,
    isScreenCapturing,
    isAudioCapturing,
    isWebcamCapturing,
    isMediaCapturing,
    isMicrophonePermissionGranted: isAudioCapturing || audioOnlyMicrophoneGranted,
    isMicrophoneBlocked,
    canRetryAudioRecording,
    // Submission waits until a required audio-only recording has started.
    isWaitingForAudioRecording,
    getTaskTime,
    isAudioRequestPending,
    retryAudioRecording,
    combinedMediaRecorder: currentMediaRecorder,
    audioMediaStream,
    screenMediaStream,
    webcamMediaStream,
    screenWithAudioRecording,
    clickToRecord: currentComponentHasClickToRecord,
    isRejected,
    isSpeakingWhileMuted,
    showMutedWarning,
    audioStatus: audioRecordingError
      ? 'denied'
      : isAudioRecording
        ? 'recording'
        : pageRecordsAudio
          ? 'pending'
          : 'idle',
  };
}

type RecordingContextType = ReturnType<typeof useRecording>;

export const RecordingContext = createContext<RecordingContextType | undefined>(undefined);

export function useRecordingContext() {
  const context = useContext(RecordingContext);
  if (!context) {
    throw new Error('useRecordingContext must be used within a RecordingProvider');
  }
  return context;
}
