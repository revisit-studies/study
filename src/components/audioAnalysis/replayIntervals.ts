import type { StoredAnswer } from '../../store/types';
import { getBrowsedAwayIntervals } from '../../utils/browsedAway';
import { getWindowFocusIntervals } from '../../utils/windowFocus';

export type ReplayIntervalKind = 'pause' | 'mute' | 'browsedAway' | 'outOfFocus';

/** A stretch of a trial, in milliseconds from the trial's start. */
export type ReplayInterval = {
  kind: ReplayIntervalKind;
  start: number;
  end: number;
  /** Set when the out-of-focus time was estimated rather than observed. */
  estimated?: boolean;
};

type ToggledKind = 'pause' | 'mute';

/** The window event values that start and end each toggled interval. */
const TRANSITIONS: Record<string, { kind: ToggledKind; opens: boolean } | undefined> = {
  'recording:paused': { kind: 'pause', opens: true },
  'recording:resumed': { kind: 'pause', opens: false },
  'recording:muted': { kind: 'mute', opens: true },
  'recording:unmuted': { kind: 'mute', opens: false },
};

export const REPLAY_INTERVAL_LABELS: Record<ReplayIntervalKind, string> = {
  pause: 'Recordings paused',
  mute: 'Microphone muted',
  browsedAway: 'Browsed away',
  // Matches the all-tasks timeline.
  outOfFocus: 'Study out of focus',
};

/**
 * Turns a trial's window events into paused, muted, browsed-away and out-of-focus intervals.
 * Events outside the trial are ignored, a closing pause or mute event without an opening one is ignored,
 * and an interval still open when the trial ends runs to the trial's end.
 * Browsed-away intervals come from the shared visibility helper, so they match the all-tasks timeline and cleaned durations.
 * Out-of-focus intervals come from the window focus events logged while a tab is being captured,
 * where switching tabs does not hide the page.
 */
export function getReplayIntervals(answer?: Pick<StoredAnswer, 'windowEvents' | 'startTime' | 'endTime'>): ReplayInterval[] {
  if (!answer?.windowEvents) return [];

  const { startTime, endTime } = answer;
  const intervals: ReplayInterval[] = [];
  const starts: Partial<Record<ToggledKind, number>> = {};

  const finish = (kind: ToggledKind, end: number) => {
    const start = starts[kind];
    if (start !== undefined && start < end) {
      intervals.push({ kind, start: start - startTime, end: end - startTime });
    }
    delete starts[kind];
  };

  answer.windowEvents
    .filter((event) => event && event[0] >= startTime && event[0] <= endTime)
    .map(([time, type, value]) => ({ time, transition: TRANSITIONS[`${type}:${value}`] }))
    .filter((event) => event.transition)
    .sort((a, b) => a.time - b.time)
    .forEach(({ time, transition }) => {
      const { kind, opens } = transition!;
      if (opens) {
        starts[kind] ??= time;
      } else {
        finish(kind, time);
      }
    });

  finish('pause', endTime);
  finish('mute', endTime);

  getBrowsedAwayIntervals(answer).forEach(({ start, end }) => {
    intervals.push({ kind: 'browsedAway', start: start - startTime, end: end - startTime });
  });

  getWindowFocusIntervals(answer.windowEvents).forEach(({ start, end, estimated }) => {
    const clampedStart = Math.max(start, startTime);
    const clampedEnd = Math.min(end, endTime);
    if (clampedStart < clampedEnd) {
      intervals.push({
        kind: 'outOfFocus', start: clampedStart - startTime, end: clampedEnd - startTime, estimated,
      });
    }
  });

  return intervals;
}
