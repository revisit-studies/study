import { describe, expect, test } from 'vitest';
import type { EventType } from '../../store/types';
import { getBrowsedAwayIntervals } from '../browsedAway';

const trial = (windowEvents?: EventType[]) => ({ startTime: 1000, endTime: 6000, windowEvents });

describe('getBrowsedAwayIntervals', () => {
  test('returns nothing without visibility changes', () => {
    expect(getBrowsedAwayIntervals(trial())).toEqual([]);
    expect(getBrowsedAwayIntervals(trial([[2000, 'mousemove', [1, 2]]]))).toEqual([]);
  });

  test('pairs hidden and visible changes', () => {
    expect(getBrowsedAwayIntervals(trial([
      [2000, 'visibility', 'hidden'],
      [3000, 'visibility', 'visible'],
      [4000, 'visibility', 'hidden'],
      [4500, 'visibility', 'visible'],
    ]))).toEqual([{ start: 2000, end: 3000 }, { start: 4000, end: 4500 }]);
  });

  test('starts at the trial start when the first change is to visible', () => {
    expect(getBrowsedAwayIntervals(trial([
      [1500, 'visibility', 'visible'],
      [2000, 'visibility', 'hidden'],
      [3000, 'visibility', 'visible'],
    ]))).toEqual([{ start: 1000, end: 1500 }, { start: 2000, end: 3000 }]);
  });

  test('runs to the trial end when the trial ends hidden', () => {
    expect(getBrowsedAwayIntervals(trial([[5000, 'visibility', 'hidden']]))).toEqual([{ start: 5000, end: 6000 }]);
  });

  test('limits an observed hidden start to its visit when the answer includes a later visit', () => {
    expect(getBrowsedAwayIntervals(trial([
      [1000, 'visibilityboundary', 'hidden'],
      [3000, 'visibilityboundary', 'visit-end'],
    ]))).toEqual([{ start: 1000, end: 3000 }]);
  });

  test('ignores changes outside the trial, repeats and zero-length stretches', () => {
    expect(getBrowsedAwayIntervals(trial([
      [500, 'visibility', 'hidden'],
      [2000, 'visibility', 'hidden'],
      [2000, 'visibility', 'visible'],
      [3000, 'visibility', 'hidden'],
      [3500, 'visibility', 'hidden'],
      [4000, 'visibility', 'visible'],
      [4500, 'visibility', 'visible'],
      [7000, 'visibility', 'visible'],
    ]))).toEqual([{ start: 3000, end: 4000 }]);
  });

  test('sorts changes by time', () => {
    expect(getBrowsedAwayIntervals(trial([
      [3000, 'visibility', 'visible'],
      [2000, 'visibility', 'hidden'],
    ]))).toEqual([{ start: 2000, end: 3000 }]);
  });
});
