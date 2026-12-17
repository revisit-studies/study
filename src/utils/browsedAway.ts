import type { EventType } from '../store/types';

/**
 * Returns the stretches of a trial when the study page was hidden, in epoch milliseconds.
 * Visibility is logged only when it changes, so a trial whose first change is to visible started hidden,
 * and a trial that ends hidden stays hidden until its end.
 */
export function getBrowsedAwayIntervals({ startTime, endTime, windowEvents }: {
  startTime: number;
  endTime: number;
  windowEvents?: EventType[];
}): { start: number; end: number }[] {
  const changes = (windowEvents ?? [])
    .filter((event) => event?.[1] === 'visibility' && event[0] >= startTime && event[0] <= endTime)
    .sort((a, b) => a[0] - b[0]);
  const intervals: { start: number; end: number }[] = [];
  let hiddenSince = changes[0]?.[2] === 'visible' ? startTime : undefined;

  changes.forEach(([time, , state]) => {
    if (state === 'hidden') {
      hiddenSince ??= time;
    } else if (state === 'visible' && hiddenSince !== undefined) {
      if (hiddenSince < time) intervals.push({ start: hiddenSince, end: time });
      hiddenSince = undefined;
    }
  });

  if (hiddenSince !== undefined && hiddenSince < endTime) intervals.push({ start: hiddenSince, end: endTime });
  return intervals;
}
