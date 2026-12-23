import {
  beforeEach, describe, expect, test, vi,
} from 'vitest';
import type { CloudEvent } from 'firebase-functions/v2';
import type { StorageObjectData } from 'firebase-functions/v2/storage';
import { MAX_EVENT_AGE_MS } from '../convertScreenRecording';
import { handleAudioFinalized } from '../transcribeAudio';

// ── mocks ─────────────────────────────────────────────────────────────────────
const mocks = vi.hoisted(() => {
  const sourceFile = { download: vi.fn() };
  const bucket = { file: vi.fn(() => sourceFile), upload: vi.fn() };
  const longRunningRecognize = vi.fn();
  return {
    sourceFile, bucket, longRunningRecognize, ffmpegFails: false,
  };
});

vi.mock('firebase-admin', () => ({
  storage: vi.fn(() => ({ bucket: vi.fn(() => mocks.bucket) })),
}));

vi.mock('firebase-functions/logger', () => ({
  info: vi.fn(),
  warn: vi.fn(),
  error: vi.fn(),
}));

vi.mock('@google-cloud/speech', () => ({
  SpeechClient: class {
    longRunningRecognize = mocks.longRunningRecognize;
  },
}));

vi.mock('fluent-ffmpeg', () => ({
  default: vi.fn(() => {
    const handlers: Record<string, (arg?: unknown) => void> = {};
    const command = {
      outputOptions: vi.fn(() => command),
      output: vi.fn(() => command),
      on: vi.fn((name: string, handler: (arg?: unknown) => void) => {
        handlers[name] = handler;
        return command;
      }),
      run: vi.fn(() => {
        if (mocks.ffmpegFails) handlers.error?.(new Error('Invalid data found when processing input'));
        else handlers.end?.();
      }),
    };
    return command;
  }),
}));

// ── helpers ───────────────────────────────────────────────────────────────────
const BUCKET = 'project.firebasestorage.app';
const AUDIO = 'study-a/audio/p1_task1';
const GENERATION = 1700000000000001;

function makeEvent(
  data: Partial<StorageObjectData> = {},
  time = new Date().toISOString(),
): CloudEvent<StorageObjectData> {
  return {
    specversion: '1.0',
    id: 'event-id',
    source: 'storage',
    type: 'google.cloud.storage.object.v1.finalized',
    time,
    data: {
      name: AUDIO,
      bucket: BUCKET,
      generation: GENERATION,
      contentType: 'audio/webm;codecs=opus',
      ...data,
    } as StorageObjectData,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.ffmpegFails = false;
  process.env.LANGUAGE_CODE = 'es-ES';
  process.env.MODEL = 'telephony';
  process.env.ENABLE_AUTOMATIC_PUNCTUATION = 'false';
  mocks.sourceFile.download.mockResolvedValue(undefined);
  mocks.bucket.upload.mockResolvedValue([{}]);
  mocks.longRunningRecognize.mockResolvedValue([{}]);
});

// ── handler ───────────────────────────────────────────────────────────────────
describe('handleAudioFinalized', () => {
  test('uploads a WAV and writes the transcript where the app reads it', async () => {
    await handleAudioFinalized(makeEvent());

    expect(mocks.bucket.file).toHaveBeenCalledWith(AUDIO, { generation: GENERATION });
    expect(mocks.bucket.upload).toHaveBeenCalledWith(expect.any(String), {
      destination: `tmp/${AUDIO}.wav`,
      metadata: { contentType: 'audio/wav', metadata: { isTranscodeOutput: 'true' } },
    });
    expect(mocks.longRunningRecognize).toHaveBeenCalledWith({
      config: {
        encoding: 'LINEAR16',
        sampleRateHertz: 16000,
        audioChannelCount: 1,
        languageCode: 'es-ES',
        model: 'telephony',
        enableAutomaticPunctuation: false,
      },
      audio: { uri: `gs://${BUCKET}/tmp/${AUDIO}.wav` },
      outputConfig: { gcsUri: `gs://${BUCKET}/${AUDIO}.wav_transcription.txt` },
    });
  });

  test.each([
    ['its own WAV output', { name: `tmp/${AUDIO}.wav`, contentType: 'audio/wav' }],
    ['transcript edits and tags', { name: 'study-a/audio/transcriptAndTags/tags_tags', contentType: 'audio/webm' }],
    ['snapshot copies', { name: 'study-a-snapshot-2026-01-01T00:00:00/audio/p1_task1' }],
    ['other folders', { name: 'study-a/screenRecording/p1_task1' }],
    ['non-audio content', { name: `${AUDIO}_waveform.peaks.json`, contentType: 'application/json' }],
    ['expired events', {}, new Date(Date.now() - MAX_EVENT_AGE_MS - 1000).toISOString()],
  ])('ignores %s', async (_, data, time?: string) => {
    await handleAudioFinalized(makeEvent(data, time));

    expect(mocks.sourceFile.download).not.toHaveBeenCalled();
    expect(mocks.longRunningRecognize).not.toHaveBeenCalled();
  });

  test('gives up without retrying when FFmpeg cannot decode the audio', async () => {
    mocks.ffmpegFails = true;

    await expect(handleAudioFinalized(makeEvent())).resolves.toBeUndefined();
    expect(mocks.bucket.upload).not.toHaveBeenCalled();
    expect(mocks.longRunningRecognize).not.toHaveBeenCalled();
  });

  test('skips a replaced or deleted upload', async () => {
    mocks.sourceFile.download.mockRejectedValue(Object.assign(new Error('Not Found'), { code: 404 }));

    await expect(handleAudioFinalized(makeEvent())).resolves.toBeUndefined();
    expect(mocks.longRunningRecognize).not.toHaveBeenCalled();
  });

  test('rethrows so the event is retried when Speech-to-Text cannot start the job', async () => {
    mocks.longRunningRecognize.mockRejectedValue(new Error('UNAVAILABLE'));

    await expect(handleAudioFinalized(makeEvent())).rejects.toThrow('UNAVAILABLE');
  });
});
