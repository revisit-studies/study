import {
  Box, Button, Flex, Text, Title,
} from '@mantine/core';
import { useEffect, useMemo, useState } from 'react';
import { useRecordingContext } from '../../../../store/hooks/useRecording';
import { StimulusParams } from '../../../../store/types';
import { RecordingAudioWaveform } from '../../../../components/interface/RecordingAudioWaveform';
import { useStoreSelector } from '../../../../store/store';
import { useStudyConfig } from '../../../../store/hooks/useStudyConfig';
import { ScreenSharePreview } from '../../../../components/interface/ScreenSharePreview';

function ScreenRecordingPermission({ setAnswer }: StimulusParams<undefined>) {
  const {
    studyHasAudioRecording,
    studyHasWebcamRecording,
    webcamVideoRef,
    startScreenCapture: startCapture,
    stopScreenCapture: stopCapture,
    isScreenCapturing: screenCapturing,
    isAudioCapturing: audioCapturing,
    isWebcamCapturing: webcamCapturing,
    isMediaCapturing: mediaCapturing,
    screenRecordingError,
    webcamRecordingError,
    audioRecordingError,
    audioMediaStream,
    entireScreenConfirmationPending,
    entireScreenCompatibilityMessage,
  } = useRecordingContext();

  const { requireEntireScreen } = useStudyConfig().uiConfig;
  const [audioCapturingSuccess, setAudioCapturingSuccess] = useState(false);
  const { dataCollectionEnabled } = useStoreSelector((state) => state.modes);
  const setupComplete = useMemo(
    () => screenCapturing
      && !entireScreenConfirmationPending
      && (!studyHasWebcamRecording || webcamCapturing)
      && (!studyHasAudioRecording || (audioCapturing && audioCapturingSuccess)),
    [
      audioCapturingSuccess,
      audioCapturing,
      entireScreenConfirmationPending,
      screenCapturing,
      studyHasAudioRecording,
      studyHasWebcamRecording,
      webcamCapturing,
    ],
  );

  useEffect(() => {
    if (!dataCollectionEnabled) {
      setAnswer({
        status: true,
        answers: {
          screenRecordingPermission: true,
        },
      });
      return;
    }
    setAnswer({
      status: setupComplete,
      answers: {
        screenRecordingPermission: screenCapturing,
      },
    });
  }, [dataCollectionEnabled, screenCapturing, setAnswer, setupComplete]);

  useEffect(() => {
    if (!audioCapturing) {
      setAudioCapturingSuccess(false);
    }
  }, [audioCapturing]);

  useEffect(() => {
    if (!audioCapturing || !studyHasAudioRecording || !audioMediaStream.current) {
      return undefined;
    }

    const audioContext = new AudioContext();
    const audioStreamSource = audioContext.createMediaStreamSource(audioMediaStream.current);
    const analyser = audioContext.createAnalyser();
    analyser.minDecibels = -45;
    audioStreamSource.connect(analyser);

    const domainData = new Uint8Array(analyser.frequencyBinCount);
    let animationFrame = 0;
    const detectSound = () => {
      analyser.getByteFrequencyData(domainData);
      if (domainData.some((value) => value > 0)) {
        setAudioCapturingSuccess(true);
        return;
      }
      animationFrame = window.requestAnimationFrame(detectSound);
    };
    animationFrame = window.requestAnimationFrame(detectSound);

    return () => {
      window.cancelAnimationFrame(animationFrame);
      audioStreamSource.disconnect();
      analyser.disconnect();
      audioContext.close().catch(() => undefined);
    };
  }, [audioCapturing, audioMediaStream, studyHasAudioRecording]);

  const startLabel = requireEntireScreen ? 'Share entire monitor' : 'Start Recording';
  const recordingTargets = [
    requireEntireScreen ? 'entire monitor' : 'screen',
    ...(studyHasWebcamRecording ? ['webcam'] : []),
    ...(studyHasAudioRecording ? ['audio'] : []),
  ];

  return (
    <Box p="md">
      <Title order={1} size="h2">
        Screen
        {studyHasWebcamRecording && ', Webcam'}
        {studyHasAudioRecording && `${studyHasWebcamRecording ? ',' : ' and'} Audio`}
        {' '}
        Recording Permission
      </Title>

      <p>
        This study requires recording of your
        {' '}
        <strong>{recordingTargets.join(', ')}</strong>
        . If you&apos;re not comfortable, you may exit and return the study.
      </p>
      {requireEntireScreen && <p>Choose one entire monitor in the sharing prompt and use only that monitor during the study.</p>}
      {entireScreenCompatibilityMessage && <p>{entireScreenCompatibilityMessage}</p>}
      <p>Follow the steps below to grant the required permissions.</p>

      <ol>
        <li>
          <strong>Click the button below</strong>
          {' '}
          to enable the required recording streams.
          <Button type="button" onClick={mediaCapturing ? stopCapture : startCapture} disabled={!dataCollectionEnabled} display="block" my="sm">
            {mediaCapturing ? 'Stop Recording' : startLabel}
          </Button>
          <div role="alert">
            {screenRecordingError && <Text c="red" my="md">{screenRecordingError}</Text>}
            {webcamRecordingError && <Text c="red" my="md">{webcamRecordingError}</Text>}
            {audioRecordingError && <Text c="red" my="md">{audioRecordingError}</Text>}
          </div>
          {!requireEntireScreen && <p><i>Please make sure you are recording the correct tab or window. Otherwise, stop and re-share the correct one.</i></p>}
        </li>
        <li>
          <strong>Confirm your preview streams</strong>
          {' '}
          before continuing.
          <Flex mt="sm" gap="md" wrap="wrap">
            <Box>
              <ScreenSharePreview />
            </Box>
            {studyHasWebcamRecording && (
              <Box>
                <p><strong>Webcam Preview</strong></p>
                <video
                  ref={webcamVideoRef}
                  autoPlay
                  playsInline
                  muted
                  style={{ width: '300px', border: '1px solid var(--mantine-color-default-border)', transform: 'scaleX(-1)' }}
                />
              </Box>
            )}
          </Flex>
        </li>
        {studyHasAudioRecording && (
          <li>
            <strong>Speak</strong>
            {' '}
            into your microphone to check if audio is working.
            {audioCapturing ? <Box h={200} w={400} bd="1px solid var(--mantine-color-default-border)"><RecordingAudioWaveform height={200} width={400} /></Box> : <Box h={200} w={400} bd="1px solid var(--mantine-color-default-border)" />}
          </li>
        )}
      </ol>
      <strong>Note:</strong>
      <ul>
        {studyHasAudioRecording && <li>After we hear you say something, the Continue button will be enabled.</li>}
        <li>Please do not stop the recording streams until the entire study is completed.</li>
      </ul>
    </Box>
  );
}

export default ScreenRecordingPermission;
