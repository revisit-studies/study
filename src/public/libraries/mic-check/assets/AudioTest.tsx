import {
  Box, Title,
} from '@mantine/core';
import {
  useEffect,
} from 'react';
import { StimulusParams } from '../../../../store/types';
import { useStoreSelector } from '../../../../store/store';
import { useRecordingContext } from '../../../../store/hooks/useRecording';
import { RecordingAudioWaveform } from '../../../../components/interface/RecordingAudioWaveform';

export function AudioTest({ setAnswer }: StimulusParams<undefined>) {
  const { dataCollectionEnabled } = useStoreSelector((state) => state.modes);
  const { isWaitingForAudioRecording } = useRecordingContext();
  useEffect(() => {
    if (!dataCollectionEnabled) {
      setAnswer({
        status: true,
        answers: {
          audioTest: true,
        },
      });
      return undefined;
    }

    setAnswer({ status: false, answers: {} });
    if (isWaitingForAudioRecording) return undefined;

    // Release the microphone when the participant leaves this page, even if the browser answers late.
    let cancelled = false;
    let stream: MediaStream | null = null;
    let audioContext: AudioContext | null = null;
    let frameId = 0;

    navigator.mediaDevices.getUserMedia({
      audio: true,
    }).then((microphoneStream) => {
      if (cancelled) {
        microphoneStream.getTracks().forEach((track) => track.stop());
        return;
      }
      stream = microphoneStream;
      audioContext = new AudioContext();
      const audioStreamSource = audioContext.createMediaStreamSource(microphoneStream);
      const analyser = audioContext.createAnalyser();

      analyser.minDecibels = -45;
      audioStreamSource.connect(analyser);

      const bufferLength = analyser.frequencyBinCount;
      const domainData = new Uint8Array(bufferLength);

      const detectSound = () => {
        analyser.getByteFrequencyData(domainData);

        if (domainData.some((value) => value > 0)) {
          setAnswer({
            status: true,
            answers: {
              audioTest: true,
            },
          });
          return;
        }

        frameId = window.requestAnimationFrame(detectSound);
      };

      frameId = window.requestAnimationFrame(detectSound);
    }).catch((error) => {
      if (!cancelled) console.error('Error checking microphone:', error);
    });

    return () => {
      cancelled = true;
      window.cancelAnimationFrame(frameId);
      stream?.getTracks().forEach((track) => track.stop());
      if (audioContext && audioContext.state !== 'closed') audioContext.close();
    };
  }, [dataCollectionEnabled, isWaitingForAudioRecording, setAnswer]);

  return (
    <Box p="md">
      <Title order={1} size="h2">
        Audio Recording Permission
      </Title>

      <p>
        This study requires recording of your
        {' '}
        <strong>audio</strong>
        . If you&apos;re not comfortable, you may exit and return the study.
      </p>
      <p>Follow the steps below to grant microphone access and confirm that your audio is working.</p>

      <ol>
        <li>
          <strong>Please allow us to access your microphone.</strong>
          {' '}
          There may be a popup in your browser window asking for access. Click allow to continue.
        </li>
        <li>
          <strong>Speak</strong>
          {' '}
          into your microphone to check if audio is working.
          <Box h={200} w={400} bd="1px solid var(--mantine-color-default-border)" mt="sm">
            {!isWaitingForAudioRecording && <RecordingAudioWaveform height={200} width={400} />}
          </Box>
        </li>
      </ol>

      <strong>Note:</strong>
      <ul>
        <li>
          Once we can confirm that your microphone is on and we hear you say something, the
          {' '}
          <b>Continue</b>
          {' '}
          button will become available.
        </li>
        <li>If you are not comfortable or able to speak English during this study, please return the study.</li>
      </ul>
    </Box>
  );
}

export default AudioTest;
