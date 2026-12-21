import type { CloudEvent } from 'firebase-functions/v2';
import type { StorageObjectData } from 'firebase-functions/v2/storage';
import * as logger from 'firebase-functions/logger';
import { defineBoolean, defineString } from 'firebase-functions/params';
import * as admin from 'firebase-admin';
import { SpeechClient } from '@google-cloud/speech';
import * as path from 'path';
import * as os from 'os';
import * as fs from 'fs/promises';
import ffmpeg from 'fluent-ffmpeg';
import {
  PermanentConversionError, SNAPSHOT_FOLDER, isEventExpired, isStaleObjectError,
} from './convertScreenRecording';

// Defaults live in functions/.env; a deployment overrides them in functions/.env.<projectId>.
const LANGUAGE_CODE = defineString('LANGUAGE_CODE', { description: 'BCP-47 code of the transcription language' });
const MODEL = defineString('MODEL', { description: 'Speech-to-Text v1 recognition model' });
const ENABLE_AUTOMATIC_PUNCTUATION = defineBoolean('ENABLE_AUTOMATIC_PUNCTUATION', { description: 'Add punctuation to transcripts' });

/** Task audio is saved as <study>/audio/<participantId>_<task>; subfolders hold edits. */
export const AUDIO_PATH = /^[^/]+\/audio\/[^/]+$/;

const SAMPLE_RATE_HERTZ = 16000;

let speechClient: SpeechClient | undefined;

export function transcodeToWav(input: string, output: string): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    ffmpeg(input)
      // 16 kHz mono 16-bit PCM, the format Speech-to-Text recommends.
      .outputOptions('-vn', '-ac', '1', '-ar', `${SAMPLE_RATE_HERTZ}`, '-c:a', 'pcm_s16le', '-f', 'wav')
      .output(output)
      .on('end', () => resolve())
      .on('error', (err: Error) => reject(new PermanentConversionError(err.message, { cause: err })))
      .run();
  });
}

/**
 * Transcribes task audio the way the retired googlecloud/speech-to-text extension did:
 * the WAV is uploaded to tmp/<name>.wav, outside the study folders, and Speech-to-Text
 * writes its LongRunningRecognizeResponse JSON to <name>.wav_transcription.txt, which the
 * app reads.
 * The function returns once the transcription has started.
 *
 * Behavior follows the extension's source (Apache-2.0):
 * https://github.com/GoogleCloudPlatform/firebase-extensions/tree/main/speech-to-text
 */
export async function handleAudioFinalized(event: CloudEvent<StorageObjectData>): Promise<void> {
  const {
    bucket: bucketName, name: filePath, generation, contentType,
  } = event.data;

  // AUDIO_PATH also excludes this function's own WAV uploads under tmp/.
  if (!AUDIO_PATH.test(filePath) || SNAPSHOT_FOLDER.test(filePath)) return;
  if (!contentType?.startsWith('audio/')) return;

  if (isEventExpired(event.time)) {
    logger.error(`Giving up on transcribing ${filePath}: event exceeded the maximum retry age`);
    return;
  }

  const bucket = admin.storage().bucket(bucketName);
  const wavPath = `tmp/${filePath}.wav`;
  const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'audio-'));
  const tmpInput = path.join(tempDir, 'input');
  const tmpOutput = path.join(tempDir, 'output.wav');

  try {
    logger.info(`Downloading ${filePath}`);
    await bucket.file(filePath, { generation }).download({ destination: tmpInput });

    logger.info(`Converting ${filePath} to WAV`);
    await transcodeToWav(tmpInput, tmpOutput);
    await bucket.upload(tmpOutput, {
      destination: wavPath,
      // isTranscodeOutput is the extension's marker, so an installed extension skips this file.
      metadata: { contentType: 'audio/wav', metadata: { isTranscodeOutput: 'true' } },
    });

    logger.info(`Starting transcription of ${wavPath}`);
    speechClient ??= new SpeechClient();
    // Speech-to-Text writes the transcript itself, so don't wait for the operation:
    // long audio can take longer than the function timeout, and a timeout would be
    // retried, starting (and billing) the same transcription again.
    await speechClient.longRunningRecognize({
      config: {
        encoding: 'LINEAR16',
        sampleRateHertz: SAMPLE_RATE_HERTZ,
        audioChannelCount: 1,
        languageCode: LANGUAGE_CODE.value(),
        model: MODEL.value(),
        enableAutomaticPunctuation: ENABLE_AUTOMATIC_PUNCTUATION.value(),
      },
      audio: { uri: `gs://${bucketName}/${wavPath}` },
      outputConfig: { gcsUri: `gs://${bucketName}/${filePath}.wav_transcription.txt` },
    });
  } catch (err) {
    if (isStaleObjectError(err)) {
      logger.info(`Skipping stale audio event: ${filePath}`);
      return;
    }
    if (err instanceof PermanentConversionError) {
      logger.error(`Could not convert ${filePath} to WAV`, err);
      return;
    }
    // Transient (network, quota, 5xx): rethrow so the trigger retries the event.
    logger.error(`Transcription failed for ${filePath}, will retry`, err);
    throw err;
  } finally {
    try {
      await fs.rm(tempDir, { recursive: true, force: true });
    } catch { /* ignore cleanup failures */ }
  }
}
