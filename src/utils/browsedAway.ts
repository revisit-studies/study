import type { EventType } from '../store/types';

/**
 * Returns the stretches of a trial when the study page was hidden, in epoch milliseconds.
 * A visit that starts hidden records that observation and its end, so it can be
 * measured even without a visibility change and when the answer is revisited.
 * The first change to visible still implies a hidden start for earlier data.
 */
export function getBrowsedAwayIntervals({ startTime, endTime, windowEvents }: {
  startTime: number;
  endTime: number;
  windowEvents?: EventType[];
}): { start: number; end: number }[] {
  const changes = (windowEvents ?? [])
    .filter((event) => (event?.[1] === 'visibility' || event?.[1] === 'visibilityboundary') && event[0] >= startTime && event[0] <= endTime)
    .sort((a, b) => a[0] - b[0]);
  const intervals: { start: number; end: number }[] = [];
  let hiddenSince = changes[0]?.[1] === 'visibility' && changes[0][2] === 'visible' ? startTime : undefined;

  changes.forEach(([time, , state]) => {
    if (state === 'hidden') {
      hiddenSince ??= time;
    } else if ((state === 'visible' || state === 'visit-end') && hiddenSince !== undefined) {
      if (hiddenSince < time) intervals.push({ start: hiddenSince, end: time });
      hiddenSince = undefined;
    }
  });

  if (hiddenSince !== undefined && hiddenSince < endTime) intervals.push({ start: hiddenSince, end: endTime });
  return intervals;
}
