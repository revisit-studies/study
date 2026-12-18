import { describe, expect, test } from 'vitest';
import {
  CONVERSION_PENDING_WINDOW_MS,
  hasTerminalConversionStatus,
  isScreenRecordingPath,
  isScreenRecordingReady,
} from '../screenRecordingConversion';

const NOW = Date.parse('2026-01-01T12:00:00Z');
const iso = (offsetMs: number) => new Date(NOW - offsetMs).toISOString();

describe('isScreenRecordingPath', () => {
  test('matches screenRecording prefixes only', () => {
    expect(isScreenRecordingPath('screenRecording/p1')).toBe(true);
    expect(isScreenRecordingPath('audio/p1')).toBe(false);
    expect(isScreenRecordingPath('')).toBe(false);
  });
});

describe('hasTerminalConversionStatus', () => {
  test('recognises current and legacy markers', () => {
    expect(hasTerminalConversionStatus(undefined)).toBe(false);
    expect(hasTerminalConversionStatus({ firebaseStorageDownloadTokens: 't' })).toBe(false);
    expect(hasTerminalConversionStatus({ conversionStatus: 'converted' })).toBe(true);
    expect(hasTerminalConversionStatus({ conversionStatus: 'failed' })).toBe(true);
    expect(hasTerminalConversionStatus({ converted: 'true' })).toBe(true);
  });
});

describe('isScreenRecordingReady', () => {
  test('is ready as soon as a terminal status exists', () => {
    expect(isScreenRecordingReady({ conversionStatus: 'converted' }, iso(0), NOW)).toBe(true);
    expect(isScreenRecordingReady({ conversionStatus: 'failed' }, iso(0), NOW)).toBe(true);
  });

  test('is pending within the conversion window', () => {
    expect(isScreenRecordingReady(undefined, iso(0), NOW)).toBe(false);
    expect(isScreenRecordingReady({}, iso(CONVERSION_PENDING_WINDOW_MS - 1), NOW)).toBe(false);
  });

  test('falls back to the original upload after the window', () => {
    expect(isScreenRecordingReady({}, iso(CONVERSION_PENDING_WINDOW_MS), NOW)).toBe(true);
  });

  test('is ready when the creation time is unknown', () => {
    expect(isScreenRecordingReady(undefined, undefined, NOW)).toBe(true);
    expect(isScreenRecordingReady(undefined, 'not-a-date', NOW)).toBe(true);
  });
});
