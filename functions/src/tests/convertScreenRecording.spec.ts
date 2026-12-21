import {
  beforeEach, describe, expect, test, vi,
} from 'vitest';
import * as fs from 'fs/promises';
import * as path from 'path';
import ffmpeg from 'fluent-ffmpeg';
import * as admin from 'firebase-admin';
import type { CloudEvent } from 'firebase-functions/v2';
import type { StorageObjectData } from 'firebase-functions/v2/storage';
import {
  CONVERTED_CACHE_CONTROL,
  MAX_EVENT_AGE_MS,
  handleScreenRecordingFinalized,
  hasTerminalStatus,
  isEventExpired,
  isStaleObjectError,
} from '../convertScreenRecording';

// ── mocks ─────────────────────────────────────────────────────────────────────
const storageMocks = vi.hoisted(() => {
  const sourceFile = {
    download: vi.fn(),
    getMetadata: vi.fn(),
    setMetadata: vi.fn(),
  };
  const bucket = {
    file: vi.fn(() => sourceFile),
    upload: vi.fn(),
  };
  const storageBucket = vi.fn(() => bucket);
  return { sourceFile, bucket, storageBucket };
});

vi.mock('firebase-admin', () => ({
  storage: vi.fn(() => ({ bucket: storageMocks.storageBucket })),
}));

vi.mock('firebase-functions/logger', () => ({
  info: vi.fn(),
  warn: vi.fn(),
  error: vi.fn(),
}));

const ffmpegState = vi.hoisted(() => ({
  outcome: 'end' as 'end' | 'error',
  outputOptions: [] as string[],
}));

vi.mock('fluent-ffmpeg', () => {
  const factory = vi.fn(() => {
    const handlers: Record<string, (arg?: unknown) => void> = {};
    const command = {
      outputOptions: vi.fn((...opts: string[]) => {
        ffmpegState.outputOptions = opts;
        return command;
      }),
      output: vi.fn(() => command),
      on: vi.fn((name: string, handler: (arg?: unknown) => void) => {
        handlers[name] = handler;
        return command;
      }),
      run: vi.fn(() => {
        if (ffmpegState.outcome === 'end') handlers.end?.();
        else handlers.error?.(new Error('Invalid data found when processing input'));
      }),
    };
    return command;
  });
  return { default: factory };
});

// ── helpers ───────────────────────────────────────────────────────────────────
const GENERATION = 1700000000000001;
const RECORDING_PATH = 'study-a/screenRecording/p1_task1';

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
      name: RECORDING_PATH,
      bucket: 'project.firebasestorage.app',
      generation: GENERATION,
      metageneration: 1,
      metadata: { firebaseStorageDownloadTokens: 'token-123' },
      ...data,
    } as StorageObjectData,
  };
}

function httpError(code: number) {
  return Object.assign(new Error(`HTTP ${code}`), { code });
}

const { sourceFile, bucket, storageBucket } = storageMocks;

beforeEach(() => {
  vi.clearAllMocks();
  ffmpegState.outcome = 'end';
  ffmpegState.outputOptions = [];
  sourceFile.download.mockResolvedValue(undefined);
  sourceFile.getMetadata.mockResolvedValue([{ metadata: { firebaseStorageDownloadTokens: 'token-123' } }]);
  sourceFile.setMetadata.mockResolvedValue([{}]);
  bucket.upload.mockResolvedValue([{}]);
});

// ── pure helpers ──────────────────────────────────────────────────────────────
describe('helpers', () => {
  test('isStaleObjectError matches 412 and 404 only', () => {
    expect(isStaleObjectError(httpError(412))).toBe(true);
    expect(isStaleObjectError(httpError(404))).toBe(true);
    expect(isStaleObjectError(httpError(500))).toBe(false);
    expect(isStaleObjectError(new Error('boom'))).toBe(false);
    expect(isStaleObjectError(null)).toBe(false);
  });

  test('hasTerminalStatus recognises current and legacy markers', () => {
    expect(hasTerminalStatus(undefined)).toBe(false);
    expect(hasTerminalStatus({})).toBe(false);
    expect(hasTerminalStatus({ conversionStatus: 'converted' })).toBe(true);
    expect(hasTerminalStatus({ conversionStatus: 'failed' })).toBe(true);
    expect(hasTerminalStatus({ converted: 'true' })).toBe(true);
  });

  test('isEventExpired uses MAX_EVENT_AGE_MS', () => {
    const now = Date.parse('2026-01-01T12:00:00Z');
    expect(isEventExpired(new Date(now - MAX_EVENT_AGE_MS + 1000).toISOString(), now)).toBe(false);
    expect(isEventExpired(new Date(now - MAX_EVENT_AGE_MS - 1000).toISOString(), now)).toBe(true);
    expect(isEventExpired('not-a-date', now)).toBe(false);
  });
});

// ── handler ───────────────────────────────────────────────────────────────────
describe('handleScreenRecordingFinalized', () => {
  test('ignores objects outside screenRecording paths', async () => {
    await handleScreenRecordingFinalized(makeEvent({ name: 'study-a/audio/p1_task1' }));

    expect(admin.storage).not.toHaveBeenCalled();
    expect(sourceFile.download).not.toHaveBeenCalled();
  });

  test('ignores a pending recording copied into a snapshot', async () => {
    await handleScreenRecordingFinalized(makeEvent({
      name: 'dev-study-a-snapshot-2026-12-17T12:34:56/screenRecording/p1_task1',
      metadata: undefined,
    }));

    expect(admin.storage).not.toHaveBeenCalled();
    expect(ffmpeg).not.toHaveBeenCalled();
  });

  test.each<Record<string, string>>([
    { conversionStatus: 'converted' },
    { conversionStatus: 'failed' },
    { converted: 'true' },
  ])('skips objects that already have a terminal status %o', async (metadata) => {
    await handleScreenRecordingFinalized(makeEvent({ metadata }));

    expect(sourceFile.download).not.toHaveBeenCalled();
    expect(bucket.upload).not.toHaveBeenCalled();
  });

  test('converts the event generation and preserves download token metadata', async () => {
    await handleScreenRecordingFinalized(makeEvent());

    expect(storageBucket).toHaveBeenCalledWith('project.firebasestorage.app');
    expect(bucket.file).toHaveBeenCalledWith(RECORDING_PATH, { generation: GENERATION });
    expect(ffmpegState.outputOptions).toEqual(expect.arrayContaining(['libvpx-vp9', 'libopus', 'webm']));
    expect(bucket.upload).toHaveBeenCalledTimes(1);

    const [, options] = bucket.upload.mock.calls[0];
    expect(options).toEqual({
      destination: RECORDING_PATH,
      preconditionOpts: { ifGenerationMatch: GENERATION },
      metadata: {
        contentType: 'video/webm',
        cacheControl: CONVERTED_CACHE_CONTROL,
        metadata: {
          firebaseStorageDownloadTokens: 'token-123',
          conversionStatus: 'converted',
        },
      },
    });
    expect(sourceFile.setMetadata).not.toHaveBeenCalled();
  });

  test('converts an unmarked live recording even if its study ID contains snapshot', async () => {
    const name = 'prod-study-snapshot-demo/screenRecording/p1_task1';
    await handleScreenRecordingFinalized(makeEvent({ name, metadata: undefined }));

    expect(ffmpeg).toHaveBeenCalledOnce();
    expect(bucket.upload).toHaveBeenCalledWith(
      expect.any(String),
      expect.objectContaining({ destination: name }),
    );
  });

  test('uses an invocation-unique temp directory and removes it afterwards', async () => {
    await Promise.all([
      handleScreenRecordingFinalized(makeEvent()),
      handleScreenRecordingFinalized(makeEvent()),
    ]);

    const dirs = sourceFile.download.mock.calls.map(([opts]) => path.dirname(opts.destination));
    expect(dirs).toHaveLength(2);
    expect(dirs[0]).not.toBe(dirs[1]);
    dirs.forEach((dir) => expect(path.basename(dir)).toMatch(/^screen-recording-/));

    await Promise.all(dirs.map(async (dir) => {
      await expect(fs.access(dir)).rejects.toThrow();
    }));
  });

  test('treats a failed upload precondition as a stale event', async () => {
    bucket.upload.mockRejectedValue(httpError(412));

    await expect(handleScreenRecordingFinalized(makeEvent())).resolves.toBeUndefined();
    expect(sourceFile.setMetadata).not.toHaveBeenCalled();
  });

  test('treats a missing source generation as a stale event', async () => {
    sourceFile.download.mockRejectedValue(httpError(404));

    await expect(handleScreenRecordingFinalized(makeEvent())).resolves.toBeUndefined();
    expect(ffmpeg).not.toHaveBeenCalled();
    expect(bucket.upload).not.toHaveBeenCalled();
  });

  test('rethrows transient failures so the event is retried', async () => {
    bucket.upload.mockRejectedValue(httpError(503));

    await expect(handleScreenRecordingFinalized(makeEvent())).rejects.toMatchObject({ code: 503 });
    expect(sourceFile.setMetadata).not.toHaveBeenCalled();
  });

  test('marks undecodable input as failed without retrying', async () => {
    ffmpegState.outcome = 'error';

    await expect(handleScreenRecordingFinalized(makeEvent())).resolves.toBeUndefined();
    expect(bucket.upload).not.toHaveBeenCalled();
    expect(sourceFile.setMetadata).toHaveBeenCalledWith(
      { metadata: { conversionStatus: 'failed' } },
      { ifGenerationMatch: GENERATION },
    );
  });

  test('ignores a stale precondition while marking failure', async () => {
    ffmpegState.outcome = 'error';
    sourceFile.setMetadata.mockRejectedValue(httpError(412));

    await expect(handleScreenRecordingFinalized(makeEvent())).resolves.toBeUndefined();
  });

  test('stops retrying and marks failed once the event is too old', async () => {
    const oldTime = new Date(Date.now() - MAX_EVENT_AGE_MS - 60_000).toISOString();

    await handleScreenRecordingFinalized(makeEvent({}, oldTime));

    expect(sourceFile.download).not.toHaveBeenCalled();
    expect(sourceFile.setMetadata).toHaveBeenCalledWith(
      { metadata: { conversionStatus: 'failed' } },
      { ifGenerationMatch: GENERATION },
    );
  });
});
