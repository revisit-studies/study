/**
 * Helpers for screen recordings that the optional `convertScreenRecording` Firebase function
 * (see functions/src/convertScreenRecording.ts) converts to WebM in place after upload.
 *
 * The function writes `conversionStatus` custom metadata once a recording reaches a terminal
 * state. Until then the stored object is still the browser's original upload.
 */

export const SCREEN_RECORDING_PREFIX = 'screenRecording/';

/** Custom metadata key written by the conversion function. Keep in sync with the function. */
export const CONVERSION_STATUS_KEY = 'conversionStatus';

/**
 * How long a recording without a terminal status is treated as still converting.
 * After this window the original upload is served, which also covers deployments that do not
 * run the conversion function at all. It exceeds the function's 540 s timeout plus a retry.
 */
export const CONVERSION_PENDING_WINDOW_MS = 15 * 60 * 1000;

export function isScreenRecordingPath(prefix: string): boolean {
  return prefix.startsWith(SCREEN_RECORDING_PREFIX);
}

export function hasTerminalConversionStatus(customMetadata: Record<string, string> | undefined): boolean {
  if (!customMetadata) return false;
  // `converted: 'true'` is the marker written by earlier versions of the function.
  return customMetadata[CONVERSION_STATUS_KEY] !== undefined || customMetadata.converted === 'true';
}

/**
 * Whether a screen recording can be read. Returns false while conversion may still be running,
 * so readers never fetch (and cache) the unconverted source.
 */
export function isScreenRecordingReady(
  customMetadata: Record<string, string> | undefined,
  timeCreated: string | undefined,
  now = Date.now(),
): boolean {
  if (hasTerminalConversionStatus(customMetadata)) return true;

  const created = timeCreated ? Date.parse(timeCreated) : Number.NaN;
  if (!Number.isFinite(created)) return true;

  return now - created >= CONVERSION_PENDING_WINDOW_MS;
}
