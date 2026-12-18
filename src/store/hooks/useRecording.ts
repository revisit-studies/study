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
import {
  audioSegmentIndexKey, audioSegmentKey, type AudioSegment, type AudioSegmentIndex,
} from '../audioSegments';
import type { StorageEngine } from '../../storage/engines/types';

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

type CaptureMedium = 'screen' | 'webcam' | 'microphone';

type AudioVisit = {
  key: string;
  trialName: string;
  writer: ReturnType<StorageEngine['createAudioRecordingWriter']>;
  interrupted: boolean;
  savedSegments: number;
  segments: Promise<AudioSegment | null>[];
};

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

function hasLiveTracks(stream: MediaStream | null) {
  const tracks = stream?.getTracks() ?? [];
  return tracks.length > 0 && tracks.every((track) => track.readyState !== 'ended');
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
  const usesGlobalStore = studyConfig.globalVariables !== undefined;

  const {
    recordScreenFPS, requireEntireScreen,
  } = studyConfig.uiConfig;

  const webcamVideoRef = useRef<HTMLVideoElement>(null);
  const [screenRecordingError, setScreenRecordingError] = useState<string | null>(null);
  const [webcamRecordingError, setWebcamRecordingError] = useState<string | null>(null);
  const [isAudioRequestPending, setIsAudioRequestPending] = useState(false);
  const [audioRecordingError, setAudioRecordingError] = useState<string | null>(null);
  const [isScreenRecording, setIsScreenRecording] = useState(false);
  const [isAudioRecording, setIsAudioRecording] = useState(false);
  const [isWebcamRecording, setIsWebcamRecording] = useState(false);
  const [mediaCaptureStarted, setMediaCaptureStarted] = useState(false);
  const [isScreenCapturing, setIsScreenCapturing] = useState(false);
  const [entireScreenConfirmation, setEntireScreenConfirmation] = useState<'pending' | 'participant-confirmed' | null>(null);
  const [isAudioCapturing, setIsAudioCapturing] = useState(false);
  // Audio-only studies request the microphone per trial, so remember a successful grant between trials.
  const [audioOnlyMicrophoneGranted, setAudioOnlyMicrophoneGranted] = useState(false);
  const [isWebcamCapturing, setIsWebcamCapturing] = useState(false);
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

  const screenMediaRecorder = useRef<MediaRecorder | null>(null);
  const audioMediaStream = useRef<MediaStream | null>(null);
  const audioMediaRecorder = useRef<MediaRecorder | null>(null); // recorder for audio. Necessary to save audio file to get transcription.
  const screenMediaStream = useRef<MediaStream>(null);
  const webcamMediaStream = useRef<MediaStream | null>(null);
  const webcamMediaRecorder = useRef<MediaRecorder | null>(null);
  const captureAttempt = useRef(0);
  const audioCaptureAttempt = useRef(0);
  const audioRecordingVisit = useRef<AudioVisit | null>(null);
  const markAudioTakeEnding = useRef<(() => void) | null>(null);
  const isStartingCapture = useRef(false);
  const isMounted = useRef(true);

  const currentTrialName = useRef<string | null>(null);
  const recordedVisit = useRef<{ key: string; sources: Set<CaptureMedium> }>(null);
  const visitEntireScreenVerification = useRef<EntireScreenVerification | undefined>(undefined);
  const identifier = useCurrentIdentifier();
  const status = useStoredAnswer();
  const isAnalysis = useIsAnalysis();
  const startupInteractionBlocked = useStartupInteractionBlocked();

  const { storageEngine } = useStorageEngine();
  const { dataCollectionEnabled, developmentModeEnabled } = useStoreSelector((state) => state.modes);
  const completed = useStoreSelector((state) => state.completed);
  const clickedPrevious = useStoreSelector((state) => state.clickedPrevious);

  const currentComponent = useCurrentComponent();
  const isTerminalComponent = currentComponent === 'end' || currentComponent === '__timedOut' || currentComponent === '__trainingFailed';
  const captureEnded = completed || (!isAnalysis && isTerminalComponent);
  const captureEndedRef = useRef(captureEnded);
  captureEndedRef.current = captureEnded;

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
    explicitlyRecordsAudio,
    explicitlyRecordsWebcam,
    currentComponentHasClickToRecord,
    currentComponentAllowsPauseRecording,
  } = useRecordingConfig();

  const assetIdentifier = useTrialAssetIdentifier(studyHasScreenRecording);
  const isScreenPermission = isScreenRecordingPermission || currentComponent === SCREEN_PERMISSION_COMPONENT;
  const isPermissionComponent = isScreenPermission || isWebcamRecordingPermission || currentComponent === WEBCAM_PERMISSION_COMPONENT;
  const canRecordScreenVisit = !status || status.endTime <= 0 || usesGlobalStore
    || (studyHasScreenRecording && clickedPrevious);
  const isPersistentCaptureStudy = studyHasScreenRecording || studyHasWebcamRecording;
  // Wait for the actual task before evaluating inherited recording options.
  const isRecordingVisit = canRecordScreenVisit && !isAnalysis && !captureEnded
    && !currentComponent.startsWith('__') && !startupInteractionBlocked;
  const participantCaptureRequired = isRecordingVisit && dataCollectionEnabled && !developmentModeEnabled;
  const captureSetupApplies = isAfterRecordingPermission || !hasRecordingPermissionStep;
  const recordsScreen = currentComponentHasScreenRecording && !isBeforeScreenRecordingPermission
    && (!isPermissionComponent || isScreenPermission);
  // Before setup, an explicit task setting still applies. Inherited settings can wait for permission.
  const recordsWebcam = currentComponentHasWebcamRecording && !isPermissionComponent
    && (captureSetupApplies || explicitlyRecordsWebcam);
  const recordsMicrophone = currentComponentHasAudioRecording && !isPermissionComponent
    && (captureSetupApplies || explicitlyRecordsAudio || !isPersistentCaptureStudy);
  const requiresScreenCapture = participantCaptureRequired && recordsScreen;
  const pageRecordsAudio = recordsMicrophone && currentComponent !== 'end' && !currentComponent.startsWith('__');
  const canRecordAudioVisit = studyHasAudioRecording && !isPersistentCaptureStudy && isRecordingVisit && pageRecordsAudio
    && !!assetIdentifier && !!storageEngine && dataCollectionEnabled;
  const requiresAudioRecording = canRecordAudioVisit && participantCaptureRequired;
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
    isScreenCapturing && screenMediaStream.current?.getVideoTracks()[0]?.readyState === 'live'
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
  const getMissingCapture = useCallback(() => ({
    screen: recordsScreen && !hasActiveScreenCapture(),
    webcam: recordsWebcam && (!isWebcamCapturing || !hasLiveTracks(webcamMediaStream.current)),
    microphone: isPersistentCaptureStudy && recordsMicrophone && (!isAudioCapturing || !hasLiveTracks(audioMediaStream.current)),
  }), [hasActiveScreenCapture, isAudioCapturing, isPersistentCaptureStudy, isWebcamCapturing, recordsMicrophone, recordsScreen, recordsWebcam]);
  const missingCapture = getMissingCapture();
  const isRequiredCaptureMissing = useCallback(() => {
    if (!participantCaptureRequired) return false;
    const missing = getMissingCapture();
    return missing.screen || missing.webcam || missing.microphone
      || (requiresAudioRecording && (audioMediaRecorder.current?.state !== 'recording' || !hasLiveTracks(audioMediaStream.current)));
  }, [getMissingCapture, participantCaptureRequired, requiresAudioRecording]);
  const recordedSources = recordedVisit.current?.key === assetIdentifier ? recordedVisit.current?.sources : undefined;
  const isRejected = participantCaptureRequired && !isPermissionComponent && !!recordedSources && (
    (missingCapture.screen && recordedSources.has('screen'))
    || (missingCapture.webcam && recordedSources.has('webcam'))
    || (missingCapture.microphone && recordedSources.has('microphone'))
  );
  const hasVisitRecording = useCallback(
    () => currentTrialName.current === identifier && !!(screenMediaRecorder.current || webcamMediaRecorder.current || audioMediaRecorder.current),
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
  }, [currentComponentHasClickToRecord, identifier, isAudioRecording]);

  // Screen capture starts once and stops at the end of the study.
  // At the beginning of each stimulus, recording starts by calling `startScreenRecording`.
  // At the end of each stimulus, recording stops by calling `stopScreenRecording`.

  // Stop all persistent media capture streams.
  const stopScreenCapture = useCallback(() => {
    captureAttempt.current += 1;
    audioCaptureAttempt.current += 1;
    if (isStartingCapture.current) document.title = pageTitle;
    isStartingCapture.current = false;

    if (webcamVideoRef.current) {
      webcamVideoRef.current.srcObject = null;
    }
    setRecordingPaused(false);
    setIsScreenCapturing(false);
    setEntireScreenConfirmation(null);
    setIsAudioCapturing(false);
    setIsWebcamCapturing(false);
    setIsScreenRecording(false);
    setIsAudioRecording(false);
    setIsWebcamRecording(false);

    stopRecorder(screenMediaRecorder.current);
    stopRecorder(webcamMediaRecorder.current);
    markAudioTakeEnding.current?.();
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
    screenMediaRecorder.current = null;
    currentTrialName.current = null;
    visitEntireScreenVerification.current = undefined;
    webcamMediaRecorder.current = null;
    audioMediaRecorder.current = null;
  }, [isCapturingTab, onTabCapture, pageTitle]);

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
    const wantsScreen = recordsScreen;
    const wantsAudio = recordsMicrophone;
    const wantsWebcam = recordsWebcam;

    if (captureEndedRef.current || !dataCollectionEnabled || !(wantsScreen || wantsAudio || wantsWebcam)) {
      return;
    }
    if ((wantsScreen && (!isScreenCapturing || !hasLiveTracks(screenMediaStream.current) || (requireEntireScreen && !getEntireScreenVerification())))
      || (wantsWebcam && (!isWebcamCapturing || !hasLiveTracks(webcamMediaStream.current)))
      || (wantsAudio && (!isAudioCapturing || !hasLiveTracks(audioMediaStream.current)))) {
      return;
    }

    if (wantsAudio && audioMediaStream.current && !audioMediaRecorder.current) {
      audioMediaStream.current.getAudioTracks().forEach((track) => {
        track.enabled = !currentComponentHasClickToRecord && !isRecordingPausedRef.current;
      });
    }

    if (recordedVisit.current?.key !== trialName) recordedVisit.current = { key: trialName, sources: new Set() };
    const { sources } = recordedVisit.current;
    if (wantsScreen && screenMediaStream.current && !sources.has('screen')) {
      visitEntireScreenVerification.current = getEntireScreenVerification();
      const screenStream = new MediaStream([
        ...screenMediaStream.current.getVideoTracks(),
        ...(wantsAudio ? audioMediaStream.current?.getAudioTracks() ?? [] : []),
      ]);
      const recorder = new MediaRecorder(screenStream);
      screenMediaRecorder.current = recorder;
      attachSaveHandler(
        recorder,
        storageEngine ? storageEngine.saveScreenRecording.bind(storageEngine) : undefined,
        trialName,
        'screen recording',
      );
      recorder.start(1000);
      sources.add('screen');
    }

    if (wantsWebcam && webcamMediaStream.current && !sources.has('webcam')) {
      const webcamStream = new MediaStream(webcamMediaStream.current.getVideoTracks());
      const recorder = new MediaRecorder(webcamStream);
      webcamMediaRecorder.current = recorder;
      attachSaveHandler(
        recorder,
        storageEngine ? storageEngine.saveWebcamRecording.bind(storageEngine) : undefined,
        trialName,
        'webcam recording',
      );
      recorder.start(1000);
      sources.add('webcam');
    }

    if (wantsAudio && audioMediaStream.current && !sources.has('microphone')) {
      const audioStream = new MediaStream(audioMediaStream.current.getAudioTracks());
      const recorder = new MediaRecorder(audioStream);
      audioMediaRecorder.current = recorder;
      attachSaveHandler(
        recorder,
        storageEngine ? storageEngine.saveAudioRecording.bind(storageEngine) : undefined,
        trialName,
        'audio recording',
      );
      recorder.start(1000);
      sources.add('microphone');
    }

    setIsAudioRecording(!!audioMediaRecorder.current);
    setIsScreenRecording(!!screenMediaRecorder.current);
    setIsWebcamRecording(!!webcamMediaRecorder.current);
  }, [
    attachSaveHandler,
    getEntireScreenVerification,
    isAudioCapturing,
    isScreenCapturing,
    isWebcamCapturing,
    requireEntireScreen,
    currentComponentHasClickToRecord,
    recordsMicrophone,
    recordsScreen,
    recordsWebcam,
    dataCollectionEnabled,
    storageEngine,
  ]);

  // Stop screen recording. This does not stop screen capture.
  const stopScreenRecording = useCallback(() => {
    setIsScreenRecording(false);
    setIsAudioRecording(false);
    setIsWebcamRecording(false);
    visitEntireScreenVerification.current = undefined;
    stopRecorder(screenMediaRecorder.current);
    stopRecorder(webcamMediaRecorder.current);
    stopRecorder(audioMediaRecorder.current);
    screenMediaRecorder.current = null;
    webcamMediaRecorder.current = null;
    audioMediaRecorder.current = null;
  }, []);

  const stopAudioRecording = useCallback(() => {
    audioCaptureAttempt.current += 1;
    setIsAudioRequestPending(false);
    setIsAudioRecording(false);
    markAudioTakeEnding.current?.();
    markAudioTakeEnding.current = null;
    stopRecorder(audioMediaRecorder.current);
    audioMediaRecorder.current = null;
    stopMediaTracks(audioMediaStream.current);
    audioMediaStream.current = null;
    stopMediaTracks(analysisAudioStream.current);
    analysisAudioStream.current = null;
    setAnalysisStreamReady(false);
  }, []);

  const startAudioRecording = useCallback((visit: AudioVisit) => {
    if (captureEndedRef.current || !dataCollectionEnabled) {
      return;
    }
    audioCaptureAttempt.current += 1;
    const attempt = audioCaptureAttempt.current;
    const isCurrentAttempt = () => !captureEndedRef.current && isMounted.current && attempt === audioCaptureAttempt.current;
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
      const chunks: Blob[] = [];
      const startTime = Date.now();
      let endTime: number | undefined;
      let finishTake!: (blob: Blob) => void;
      const finalBlob = new Promise<Blob>((resolve) => { finishTake = resolve; });
      const previousTake = visit.segments.at(-1);
      // Serialize final events by recorder start order. A retry can stop before
      // the previous recorder has delivered its last dataavailable event.
      const segment = Promise.all([previousTake, finalBlob]).then(([, blob]) => {
        if (blob.size === 0) return null;
        visit.savedSegments += 1;
        const recordingKey = audioSegmentKey(visit.key, visit.savedSegments);
        visit.writer.save(blob, recordingKey).catch((error) => {
          console.error('Error saving audio recording:', error);
        });
        return {
          assetIdentifier: recordingKey, startTime, endTime: endTime!, mimeType: recorder.mimeType,
        };
      });
      const markEnding = () => {
        if (endTime !== undefined) return;
        endTime = Date.now();
        // Register pending work before MediaRecorder queues its final events.
        visit.writer.track(segment).catch((error) => {
          console.error('Error finalizing audio recording:', error);
        });
      };

      recorder.addEventListener('dataavailable', (event: BlobEvent) => {
        if (event.data && event.data.size > 0) {
          chunks.push(event.data);
        }
      });

      recorder.addEventListener('stop', () => {
        markEnding();
        finishTake(new Blob(chunks, { type: recorder.mimeType }));
      });

      // Unplugging or revoking the microphone ends its track. Stopping a visit does not, because track.stop() fires no event.
      const handleLostMicrophone = () => {
        if (attempt !== audioCaptureAttempt.current) return;
        visit.interrupted = true;
        stopAudioRecording();
        setAudioRecordingError(MICROPHONE_DISCONNECTED);
      };
      s.getAudioTracks().forEach((track) => track.addEventListener('ended', handleLostMicrophone));
      recorder.addEventListener('error', handleLostMicrophone);

      recorder.start();
      visit.segments.push(segment);
      markAudioTakeEnding.current = markEnding;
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
  }, [currentComponentHasClickToRecord, dataCollectionEnabled, stopAudioRecording]);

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
    const visit = audioRecordingVisit.current;
    if (canRetryAudioRecording && !isAudioRequestPending && visit && visit.trialName === assetIdentifier) {
      startAudioRecording(visit);
    }
  }, [assetIdentifier, canRetryAudioRecording, isAudioRequestPending, startAudioRecording]);

  const getAudioVisit = useCallback(() => {
    const visit = audioRecordingVisit.current;
    if (!visit || visit.trialName !== assetIdentifier || visit.segments.length === 0) return undefined;
    return { assetIdentifier: visit.key, hasAudioSegmentIndex: true as const };
  }, [assetIdentifier]);

  // A microphone error belongs to the visit that hit it.
  useEffect(() => {
    if (!isPersistentCaptureStudy) setAudioRecordingError(null);
  }, [identifier, isPersistentCaptureStudy]);

  useEffect(() => {
    if (!canRecordAudioVisit || !assetIdentifier || !storageEngine) return undefined;

    const visit: AudioVisit = {
      key: usesGlobalStore ? assetIdentifier : `${assetIdentifier}__audio_${uuidv4()}`,
      trialName: assetIdentifier,
      writer: storageEngine.createAudioRecordingWriter(),
      interrupted: false,
      savedSegments: 0,
      segments: [],
    };
    audioRecordingVisit.current = visit;
    startAudioRecording(visit);
    return () => {
      stopAudioRecording();
      audioRecordingVisit.current = null;
      if (visit.segments.length === 0) return;
      const publishIndex = Promise.all(visit.segments).then((segments) => {
        const index: AudioSegmentIndex = {
          interrupted: visit.interrupted,
          segments: segments.filter((segment) => segment !== null),
        };
        return visit.writer.save(new Blob([JSON.stringify(index)], { type: 'application/json' }), audioSegmentIndexKey(visit.key));
      });
      visit.writer.track(publishIndex).catch((error) => {
        console.error('Error saving audio segment index:', error);
      });
    };
  }, [assetIdentifier, canRecordAudioVisit, startAudioRecording, stopAudioRecording, storageEngine, usesGlobalStore]);

  // Close a visit's recorders when leaving it, or when required capture stops.
  const canRecordPersistentVisit = isPersistentCaptureStudy && isRecordingVisit && !!assetIdentifier
    && dataCollectionEnabled && !isRejected;
  useEffect(() => {
    if (!canRecordPersistentVisit) return undefined;
    return () => {
      stopScreenRecording();
      currentTrialName.current = null;
    };
  }, [
    assetIdentifier, canRecordPersistentVisit, identifier, stopScreenRecording,
  ]);

  useEffect(() => {
    if (!canRecordPersistentVisit || !assetIdentifier || !storageEngine) return;
    currentTrialName.current = identifier;
    startScreenRecording(assetIdentifier);
  }, [
    assetIdentifier,
    canRecordPersistentVisit,
    identifier,
    startScreenRecording,
    storageEngine,
  ]);

  useEffect(() => {
    if (captureEnded || (isPersistentCaptureStudy && isRejected)) stopScreenCapture();
  }, [captureEnded, isPersistentCaptureStudy, isRejected, stopScreenCapture]);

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
    if (captureEndedRef.current || !dataCollectionEnabled) {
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

    const isCurrentAttempt = () => !captureEndedRef.current && isMounted.current && captureAttempt.current === attempt;
    const needsScreen = includeScreen && !screenMediaStream.current;
    const needsWebcam = includeWebcam && !webcamMediaStream.current;
    const needsMicrophone = includeAudio && !audioMediaStream.current;
    let committed = false;
    const stopAcquiredStreams = () => {
      if (screenStream && screenMediaStream.current === screenStream) {
        if (onTabCapture && isCapturingTab()) onTabCapture();
        screenMediaStream.current = null;
      }
      if (webcamStream && webcamMediaStream.current === webcamStream) webcamMediaStream.current = null;
      if (micStream && audioMediaStream.current === micStream) audioMediaStream.current = null;
      [micStream, webcamStream, screenStream].forEach(stopMediaTracks);
    };
    const attachEndedHandler = (stream: MediaStream, medium: CaptureMedium) => {
      const handleEnded = () => {
        const streamRef = medium === 'screen' ? screenMediaStream : medium === 'webcam' ? webcamMediaStream : audioMediaStream;
        if (streamRef.current !== stream) return;

        if (medium === 'screen') setScreenRecordingError(SCREEN_SHARING_STOPPED);
        else if (medium === 'webcam') setWebcamRecordingError(WEBCAM_STOPPED);
        else setAudioRecordingError(MICROPHONE_STOPPED);

        if (!committed) {
          // Cancel this setup and release only the streams opened by this attempt.
          captureAttempt.current += 1;
          isStartingCapture.current = false;
          document.title = pageTitle;
          stopAcquiredStreams();
          return;
        }

        if (medium === 'screen') {
          if (onTabCapture && isCapturingTab()) onTabCapture();
          stopRecorder(screenMediaRecorder.current);
          screenMediaRecorder.current = null;
          setIsScreenCapturing(false);
          setIsScreenRecording(false);
          setEntireScreenConfirmation(null);
        } else if (medium === 'webcam') {
          stopRecorder(webcamMediaRecorder.current);
          webcamMediaRecorder.current = null;
          if (webcamVideoRef.current) webcamVideoRef.current.srcObject = null;
          setIsWebcamCapturing(false);
          setIsWebcamRecording(false);
        } else {
          stopRecorder(audioMediaRecorder.current);
          audioMediaRecorder.current = null;
          stopMediaTracks(analysisAudioStream.current);
          analysisAudioStream.current = null;
          setAnalysisStreamReady(false);
          setIsAudioCapturing(false);
          setIsAudioRecording(false);
        }
        streamRef.current = null;
        stopMediaTracks(stream);
      };
      stream.getTracks().forEach((track) => track.addEventListener('ended', handleEnded));
    };

    document.title = needsScreen ? `RECORD THIS TAB: ${pageTitle}` : pageTitle;

    try {
      if (needsScreen) setScreenRecordingError(null);
      if (needsWebcam) setWebcamRecordingError(null);
      if (needsMicrophone) setAudioRecordingError(null);
      if (needsScreen && requireEntireScreen && !navigator.mediaDevices?.getDisplayMedia) {
        setScreenRecordingError('This browser does not support whole-monitor sharing.');
        return;
      }

      screenStream = needsScreen ? await navigator.mediaDevices.getDisplayMedia({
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
      if (needsScreen && requireEntireScreen && isCurrentAttempt()) {
        const track = screenStream?.getVideoTracks()[0];
        const surface = track?.getSettings().displaySurface;
        const live = track?.readyState === 'live';
        needsEntireScreenConfirmation = surface === undefined;
        if (!live || (surface !== 'monitor' && !needsEntireScreenConfirmation)) {
          stopAcquiredStreams();
          if (!live) {
            setScreenRecordingError('Screen sharing has stopped. Please share an entire monitor again.');
          } else {
            setScreenRecordingError('Please share an entire monitor. A tab or window cannot be used for this study.');
          }
          return;
        }
      }
      if (!isCurrentAttempt() || (needsScreen && !hasLiveTracks(screenStream))) {
        stopAcquiredStreams();
        return;
      }
      if (screenStream) {
        screenMediaStream.current = screenStream;
        attachEndedHandler(screenStream, 'screen');
        if (onTabCapture && isCapturingTab()) onTabCapture();
      }

      requestedMedium = 'webcam';
      webcamStream = needsWebcam ? await navigator.mediaDevices.getUserMedia({
        video: true,
        audio: false,
      }) : null;
      if (!isCurrentAttempt() || (needsWebcam && !hasLiveTracks(webcamStream))) {
        stopAcquiredStreams();
        return;
      }
      if (webcamStream) {
        webcamMediaStream.current = webcamStream;
        attachEndedHandler(webcamStream, 'webcam');
      }

      if (needsMicrophone) {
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
      if (!isCurrentAttempt() || (needsMicrophone && !hasLiveTracks(micStream))) {
        stopAcquiredStreams();
        return;
      }
      if (micStream) {
        audioMediaStream.current = micStream;
        attachEndedHandler(micStream, 'microphone');
      }
      micStream?.getAudioTracks().forEach((track) => {
        track.enabled = !currentComponentHasClickToRecord && !isRecordingPausedRef.current;
      });

      const analysisTrack = micStream?.getAudioTracks()[0]?.clone();
      if (analysisTrack) {
        analysisAudioStream.current = new MediaStream([analysisTrack]);
        setAnalysisStreamReady(true);
      }

      if (webcamStream && webcamVideoRef.current) {
        webcamVideoRef.current.srcObject = webcamStream;
        webcamVideoRef.current.play().catch(() => undefined);
      }

      committed = true;
      if (screenStream) {
        setIsScreenCapturing(true);
        setEntireScreenConfirmation(needsEntireScreenConfirmation ? 'pending' : null);
      }
      if (webcamStream) setIsWebcamCapturing(true);
      if (micStream) setIsAudioCapturing(true);
      if (!needsEntireScreenConfirmation && !entireScreenConfirmationPending && (screenStream || webcamStream || micStream)) {
        setMediaCaptureStarted(true);
      }
    } catch (err) {
      console.error('Error accessing recording media:', err);
      // A canceled attempt only releases its own streams; it must not stop or blame a newer capture.
      const isCurrent = isCurrentAttempt();
      stopAcquiredStreams();
      if (!isCurrent) return;
      // The microphone error already explains a microphone failure.
      if (!microphoneDenied) {
        const setError = requestedMedium === 'screen' ? setScreenRecordingError : setWebcamRecordingError;
        setError('Recording permission denied');
      }
    } finally {
      if (captureAttempt.current === attempt) {
        isStartingCapture.current = false;
        document.title = pageTitle;
      }
    }
  }, [
    currentComponentHasClickToRecord, dataCollectionEnabled, entireScreenConfirmationPending,
    isCapturingTab, onTabCapture, pageTitle, recordScreenFPS, requireEntireScreen,
  ]);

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

  const requestRecordingCapture = (medium?: CaptureMedium) => {
    if (isPermissionComponent) {
      if (isScreenPermission) startScreenCapture();
      else startWebcamCapture();
      return;
    }
    const missing = getMissingCapture();
    startMediaCapture({
      includeScreen: medium ? medium === 'screen' : missing.screen,
      includeWebcam: medium ? medium === 'webcam' : missing.webcam,
      includeAudio: medium ? medium === 'microphone' : missing.microphone,
    });
  };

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

  // Wait for the destination's pause policy instead of applying the loading route's defaults.
  useEffect(() => {
    if (currentComponent !== '__dynamicLoading' && !currentComponentAllowsPauseRecording) {
      setRecordingPaused(false);
    }
  }, [currentComponent, currentComponentAllowsPauseRecording]);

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
    webcamVideoRef,
    studyHasScreenRecording,
    studyHasAudioRecording,
    studyHasWebcamRecording,
    currentComponentHasAudioRecording: pageRecordsAudio,
    currentComponentHasScreenRecording: recordsScreen,
    currentComponentHasWebcamRecording: recordsWebcam,
    showDevelopmentRecordingError: mediaCaptureStarted || captureSetupApplies
      || (!isPermissionComponent && (recordsScreen || recordsWebcam || pageRecordsAudio))
      || (!isPersistentCaptureStudy && !!audioRecordingError),
    isMuted,
    setIsMuted,
    isRecordingPaused,
    setIsRecordingPaused,
    allowPauseRecording: currentComponentAllowsPauseRecording,
    startScreenCapture,
    requiresScreenCapture,
    isReadOnlyScreenVisit: currentComponentHasScreenRecording && !canRecordScreenVisit,
    isScreenPermission,
    isRecordingPermissionPage: isPermissionComponent,
    hasActiveScreenCapture,
    isCapturingTab,
    isRequiredCaptureMissing,
    isRecordingBlocked: participantCaptureRequired && !isPermissionComponent
      && (missingCapture.screen || missingCapture.webcam || missingCapture.microphone),
    missingCapture,
    requestRecordingCapture,
    hasVisitRecording,
    getAudioVisit,
    getVisitEntireScreenVerification,
    entireScreenConfirmationPending,
    entireScreenCompatibilityMessage,
    confirmEntireScreen,
    startWebcamCapture,
    stopScreenCapture,
    startScreenRecording,
    stopScreenRecording,
    screenRecordingError,
    webcamRecordingError,
    audioRecordingError,
    resumesNextTask: {
      screen: !!recordedSources?.has('screen') && !isScreenRecording && isScreenCapturing,
      webcam: !!recordedSources?.has('webcam') && !isWebcamRecording && isWebcamCapturing,
      microphone: !!recordedSources?.has('microphone') && !isAudioRecording && isAudioCapturing,
    },
    screenCaptureStopped: screenRecordingError === SCREEN_SHARING_STOPPED,
    webcamCaptureStopped: webcamRecordingError === WEBCAM_STOPPED,
    microphoneCaptureStopped: audioRecordingError === MICROPHONE_STOPPED,
    isScreenRecording,
    isAudioRecording,
    isWebcamRecording,
    isScreenCapturing,
    isAudioCapturing,
    isWebcamCapturing,
    isMediaCapturing: isScreenCapturing || isWebcamCapturing || isAudioCapturing,
    isMicrophonePermissionGranted: isAudioCapturing || audioOnlyMicrophoneGranted,
    isMicrophoneBlocked,
    canRetryAudioRecording,
    // Submission waits until a required audio-only recording has started.
    isWaitingForAudioRecording,
    getTaskTime,
    isAudioRequestPending,
    retryAudioRecording,
    audioMediaStream,
    screenMediaStream,
    webcamMediaStream,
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
