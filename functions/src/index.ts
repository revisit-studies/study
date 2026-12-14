import { onObjectFinalized } from 'firebase-functions/v2/storage';
import * as admin from 'firebase-admin';
import ffmpegPath from 'ffmpeg-static';
import ffmpeg from 'fluent-ffmpeg';
import { parse as hjsonParse } from 'hjson';
import { handleScreenRecordingFinalized } from './convertScreenRecording';

const firebaseConfig = hjsonParse(process.env.VITE_FIREBASE_CONFIG ?? '{}');
const BUCKET: string = firebaseConfig.storageBucket;

admin.initializeApp();
if (!ffmpegPath) {
  throw new Error('ffmpeg-static has no FFmpeg binary for this platform');
}
ffmpeg.setFfmpegPath(ffmpegPath);

export const convertScreenRecording = onObjectFinalized(
  {
    bucket: BUCKET,
    // One FFmpeg job per instance: VP9 encoding is CPU-bound, so sharing an instance
    // between requests (the default allows 80) only makes every job slower.
    concurrency: 1,
    cpu: 2,
    memory: '2GiB',
    // Maximum for event-driven functions.
    timeoutSeconds: 540,
    maxInstances: 10,
    // Transient failures are retried; the handler is idempotent via generation preconditions
    // and records a terminal status for permanent failures and events past MAX_EVENT_AGE_MS.
    retry: true,
  },
  (event) => handleScreenRecordingFinalized(event, BUCKET),
);
