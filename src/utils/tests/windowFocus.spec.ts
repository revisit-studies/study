import { describe, expect, test } from 'vitest';
import type { EventType } from '../../store/types';
import { getCleanedDuration } from '../getCleanedDuration';
import { getOutOfFocusDuration, getVisitWindowEvents, getWindowFocusIntervals } from '../windowFocus';

describe('window focus', () => {
  test('bounds out-of-focus time to the visits with tab capture', () => {
    const firstVisit = getVisitWindowEvents([
      [80, 'windowfocus', 'blurred'],
      [150, 'windowfocus', 'blurred'],
      [170, 'windowfocus', 'blurred'],
      [190, 'windowfocus', 'focused'],
      [230, 'windowfocus', 'blurred'],
    ], 100, 300, 'focused', true);
    const secondVisit = getVisitWindowEvents([
      [430, 'tabcapture', 'browser'],
      [450, 'windowfocus', 'focused'],
    ], 400, 500, 'blurred', false);
    const events = [...firstVisit, ...secondVisit];

    expect(getWindowFocusIntervals(events)).toEqual([[150, 190], [230, 300], [400, 450]]);
    expect(getOutOfFocusDuration(events)).toBe(160);
    expect(getCleanedDuration({ startTime: 100, endTime: 500, windowEvents: events })).toBe(-1);
  });

  test('reports zero for a focused tab-capture visit and leaves older data unknown', () => {
    expect(getOutOfFocusDuration(getVisitWindowEvents([], 100, 300, 'focused', true))).toBe(0);
    expect(getOutOfFocusDuration([])).toBeUndefined();
  });

  test('retains visibility transitions for an uncaptured visit without saving focus transitions', () => {
    const visibility: EventType[] = [[150, 'visibility', 'hidden'], [170, 'visibility', 'visible']];
    const events = getVisitWindowEvents([
      [90, 'tabcapture', 'browser'],
      [150, 'windowfocus', 'blurred'],
      ...visibility,
      [170, 'windowfocus', 'focused'],
    ], 100, 300, 'focused', false);

    expect(events).toEqual(visibility);
    expect(getCleanedDuration({ startTime: 100, endTime: 300, windowEvents: events })).toBe(180);
  });
});
