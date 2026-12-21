import { describe, expect, test } from 'vitest';
import { getActiveResultIndex } from '../transcriptTiming';
import { TranscribedAudio } from '../types';

const results = [1.5, 4, 9].map((resultEndTime) => ({
  alternatives: [{ confidence: 1, transcript: 'text' }], languageCode: 'en-us', resultEndTime,
})) as TranscribedAudio['results'];

describe('getActiveResultIndex', () => {
  test.each([
    [0, 0],
    [1.5, 0],
    [1.6, 1],
    [4, 1],
    [6, 2],
    [9, 2],
  ])('at %ss returns result %i', (time, expected) => {
    expect(getActiveResultIndex(results, time)).toBe(expected);
  });

  test('keeps the last result active after the transcript ends', () => {
    expect(getActiveResultIndex(results, 20)).toBe(2);
  });

  test('returns 0 for an empty transcript', () => {
    expect(getActiveResultIndex([], 5)).toBe(0);
  });
});
