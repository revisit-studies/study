import { onObjectFinalized } from 'firebase-functions/v2/storage';
import * as admin from 'firebase-admin';
import ffmpegPath from 'ffmpeg-static';
import ffmpeg from 'fluent-ffmpeg';
import { handleScreenRecordingFinalized } from './convertScreenRecording';

admin.initializeApp();
if (!ffmpegPath) {
  throw new Error('ffmpeg-static has no FFmpeg binary for this platform');
}
ffmpeg.setFfmpegPath(ffmpegPath);

export const convertScreenRecording = onObjectFinalized(
  {
    // No `bucket`: the trigger uses the default bucket of the project being deployed
    // (FIREBASE_CONFIG, set by `firebase deploy --project ...`), so it can't drift from it.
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
  handleScreenRecordingFinalized,
);
