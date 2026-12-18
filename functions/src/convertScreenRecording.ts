import type { CloudEvent } from 'firebase-functions/v2';
import type { StorageObjectData } from 'firebase-functions/v2/storage';
import * as logger from 'firebase-functions/logger';
import * as admin from 'firebase-admin';
import * as path from 'path';
import * as os from 'os';
import * as fs from 'fs/promises';
import ffmpeg from 'fluent-ffmpeg';

export const SCREEN_RECORDING_PATH = /^[^/]+\/screenRecording\//;
// Snapshot folders are named by createSnapshot in src/storage/engines/types.ts.
const SNAPSHOT_RECORDING_PATH = /^[^/]+-snapshot-\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\/screenRecording\//;

/** Custom metadata key the function writes once an object reaches a terminal state. */
export const CONVERSION_STATUS_KEY = 'conversionStatus';
export type ConversionStatus = 'converted' | 'failed';

/**
 * Events older than this are not retried any further: the source is marked failed instead.
 * Retries are enabled on the trigger, so without this a persistent bug would retry for
 * up to 7 days.
 */
export const MAX_EVENT_AGE_MS = 60 * 60 * 1000;

/** Converted recordings never change again, so they can be cached long-term. */
export const CONVERTED_CACHE_CONTROL = 'public,max-age=31536000';

/** Thrown when FFmpeg cannot decode the input; retrying will not help. */
export class PermanentConversionError extends Error {
  constructor(message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = 'PermanentConversionError';
  }
}

function errorCode(error: unknown): unknown {
  return typeof error === 'object' && error !== null && 'code' in error
    ? (error as { code: unknown }).code
    : undefined;
}

/**
 * 412: the generation-match precondition failed (a newer upload replaced the object).
 * 404: the event's generation no longer exists (replaced or deleted).
 * Either way this event is stale and must not write anything.
 */
export function isStaleObjectError(error: unknown): boolean {
  const code = errorCode(error);
  return code === 412 || code === 404;
}

export function hasTerminalStatus(metadata: Record<string, string> | undefined): boolean {
  if (!metadata) return false;
  // `converted: 'true'` is the marker written by earlier versions of this function.
  return metadata[CONVERSION_STATUS_KEY] !== undefined || metadata.converted === 'true';
}

export function isEventExpired(eventTime: string, now = Date.now()): boolean {
  const time = Date.parse(eventTime);
  return Number.isFinite(time) && now - time > MAX_EVENT_AGE_MS;
}

export function transcodeToWebm(input: string, output: string): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    ffmpeg(input)
      .outputOptions(
        '-c:v',
        'libvpx-vp9',
        // Realtime VP9 keeps encode time within the function timeout for long recordings.
        '-deadline',
        'realtime',
        '-cpu-used',
        '8',
        '-row-mt',
        '1',
        '-c:a',
        'libopus',
        '-f',
        'webm',
      )
      .output(output)
      .on('end', () => resolve())
      .on('error', (err: Error) => reject(new PermanentConversionError(err.message, { cause: err })))
      .run();
  });
}

export async function handleScreenRecordingFinalized(
  event: CloudEvent<StorageObjectData>,
): Promise<void> {
  const {
    bucket: bucketName, name: filePath, generation, metadata,
  } = event.data;

  if (!SCREEN_RECORDING_PATH.test(filePath) || SNAPSHOT_RECORDING_PATH.test(filePath)) return;

  // Prevents a re-trigger loop: the converted upload fires onObjectFinalized again.
  if (hasTerminalStatus(metadata)) {
    logger.info(`Skipping recording with terminal status: ${filePath}`);
    return;
  }

  // Read and write the bucket that fired the event.
  const bucket = admin.storage().bucket(bucketName);
  const sourceFile = bucket.file(filePath, { generation });

  const markFailed = async (reason: string) => {
    try {
      // A metadata patch does not fire onObjectFinalized, so this cannot loop.
      // Custom metadata is merged, so the download token is kept.
      await sourceFile.setMetadata(
        { metadata: { [CONVERSION_STATUS_KEY]: 'failed' satisfies ConversionStatus } },
        { ifGenerationMatch: generation },
      );
      logger.warn(`Marked ${filePath} as failed: ${reason}`);
    } catch (err) {
      if (isStaleObjectError(err)) {
        logger.info(`Skipping stale recording event: ${filePath}`);
        return;
      }
      throw err;
    }
  };

  if (isEventExpired(event.time)) {
    await markFailed('event exceeded the maximum retry age');
    return;
  }

  const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'screen-recording-'));
  const fileName = path.basename(filePath);
  const tmpInput = path.join(tempDir, fileName);
  const tmpOutput = path.join(tempDir, `${fileName}.webm`);

  try {
    logger.info(`Downloading ${filePath}`);
    await sourceFile.download({ destination: tmpInput });
    const [sourceMetadata] = await sourceFile.getMetadata();

    logger.info(`Converting ${filePath} to webm`);
    await transcodeToWebm(tmpInput, tmpOutput);

    logger.info(`Uploading ${filePath}`);
    await bucket.upload(tmpOutput, {
      destination: filePath,
      preconditionOpts: { ifGenerationMatch: generation },
      metadata: {
        contentType: 'video/webm',
        cacheControl: CONVERTED_CACHE_CONTROL,
        metadata: {
          ...sourceMetadata.metadata,
          [CONVERSION_STATUS_KEY]: 'converted' satisfies ConversionStatus,
        },
      },
    });

    logger.info(`Done: ${filePath}`);
  } catch (err) {
    if (isStaleObjectError(err)) {
      logger.info(`Skipping stale recording event: ${filePath}`);
      return;
    }
    if (err instanceof PermanentConversionError) {
      logger.error(`Conversion failed permanently for ${filePath}`, err);
      await markFailed(err.message);
      return;
    }
    // Transient (network, quota, 5xx): rethrow so the trigger retries the event.
    logger.error(`Conversion failed for ${filePath}, will retry`, err);
    throw err;
  } finally {
    try {
      await fs.rm(tempDir, { recursive: true, force: true });
    } catch { /* ignore cleanup failures */ }
  }
}
