import { describe, expect, test } from 'vitest';
import type { StoredAnswer } from '../../../store/types';
import { getReplayIntervals } from '../replayIntervals';

function answer(windowEvents: StoredAnswer['windowEvents']) {
  return { startTime: 1000, endTime: 6000, windowEvents };
}

describe('getReplayIntervals', () => {
  test('returns nothing without an answer or window events', () => {
    expect(getReplayIntervals(undefined)).toEqual([]);
    expect(getReplayIntervals(answer([]))).toEqual([]);
  });

  test('pairs paused, muted and browsed-away events into trial-relative intervals', () => {
    expect(getReplayIntervals(answer([
      [1500, 'recording', 'muted'],
      [2000, 'recording', 'paused'],
      [2500, 'visibility', 'hidden'],
      [3000, 'recording', 'unmuted'],
      [3500, 'visibility', 'visible'],
      [4000, 'recording', 'resumed'],
    ]))).toEqual([
      { kind: 'mute', start: 500, end: 2000 },
      { kind: 'pause', start: 1000, end: 3000 },
      { kind: 'browsedAway', start: 1500, end: 2500 },
    ]);
  });

  test('runs an interval that is still open to the end of the trial', () => {
    expect(getReplayIntervals(answer([
      [2000, 'visibility', 'hidden'],
      [3000, 'recording', 'paused'],
    ]))).toEqual([
      { kind: 'pause', start: 2000, end: 5000 },
      { kind: 'browsedAway', start: 1000, end: 5000 },
    ]);
  });

  test('ignores pause and mute closing events without an opening one and repeated opening events', () => {
    expect(getReplayIntervals(answer([
      [1100, 'recording', 'unmuted'],
      [1200, 'recording', 'resumed'],
      [2000, 'recording', 'paused'],
      [2500, 'recording', 'paused'],
      [3000, 'recording', 'resumed'],
    ]))).toEqual([{ kind: 'pause', start: 1000, end: 2000 }]);
  });

  test('shows time out of focus during tab capture, including estimated stretches', () => {
    expect(getReplayIntervals(answer([
      [1000, 'windowfocus', 'focused'],
      [2000, 'windowfocus', 'blurred'],
      [2500, 'windowfocus', 'sampling'],
      [3000, 'windowfocus', 'focused'],
      [4000, 'windowfocus', 'blurred', 'estimated'],
      [6000, 'windowfocus', 'visit-end'],
    ]))).toEqual([
      {
        kind: 'outOfFocus', start: 1000, end: 2000, estimated: false,
      },
      {
        kind: 'outOfFocus', start: 3000, end: 5000, estimated: true,
      },
    ]);
  });

  test('clips out-of-focus time to the trial', () => {
    expect(getReplayIntervals(answer([
      [500, 'windowfocus', 'blurred'],
      [1500, 'windowfocus', 'focused'],
      [5500, 'windowfocus', 'blurred'],
      [7000, 'windowfocus', 'focused'],
    ]))).toEqual([
      {
        kind: 'outOfFocus', start: 0, end: 500, estimated: false,
      },
      {
        kind: 'outOfFocus', start: 4500, end: 5000, estimated: false,
      },
    ]);
  });

  test('ignores events outside the trial and unrelated event types', () => {
    expect(getReplayIntervals(answer([
      [999, 'recording', 'paused'],
      [2000, 'focus', 'hidden'],
      [2000, 'mousemove', [1, 2]],
      [2000, 'tabcapture', 'browser'],
      [6001, 'visibility', 'hidden'],
    ]))).toEqual([]);
  });

  test('shows the page as browsed away from the trial start when the trial started hidden', () => {
    // Visibility is logged only on change, so a trial that auto-advanced while hidden leaves the next one starting hidden.
    expect(getReplayIntervals(answer([[1500, 'visibility', 'visible']]))).toEqual([{ kind: 'browsedAway', start: 0, end: 500 }]);
  });

  test('sorts events by time before pairing them', () => {
    expect(getReplayIntervals(answer([
      [3000, 'visibility', 'visible'],
      [2000, 'visibility', 'hidden'],
    ]))).toEqual([{ kind: 'browsedAway', start: 1000, end: 2000 }]);
  });

  test('skips intervals that open and close at the same time', () => {
    expect(getReplayIntervals(answer([
      [2000, 'visibility', 'hidden'],
      [2000, 'visibility', 'visible'],
    ]))).toEqual([]);
  });
});
