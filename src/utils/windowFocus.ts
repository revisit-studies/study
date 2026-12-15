import type { EventType, WindowFocusState } from '../store/types';

export function hasTabCapture(events: EventType[] | undefined): boolean {
  return !!events?.some((event) => event?.[1] === 'tabcapture');
}

export function getVisitWindowEvents(
  events: EventType[],
  startTime: number,
  endTime: number,
  initialFocus: WindowFocusState,
  capturingTab: boolean,
): EventType[] {
  const visitEvents = events.filter(([time, type]) => (
    (type !== 'tabcapture' && type !== 'windowfocus') || (time >= startTime && time <= endTime)
  ));
  const trackedTabCapture = hasTabCapture(visitEvents);
  if (!capturingTab && !trackedTabCapture) {
    return visitEvents.filter((event) => event[1] !== 'windowfocus');
  }

  return [
    [startTime, 'windowfocus', initialFocus],
    ...visitEvents,
    ...(trackedTabCapture ? [] : [[endTime, 'tabcapture', 'browser'] satisfies EventType]),
    [endTime, 'windowfocus', 'visit-end'],
  ];
}

export function getWindowFocusIntervals(events: EventType[] | undefined): [number, number][] {
  const intervals: [number, number][] = [];
  let blurredAt: number | undefined;
  (events ?? []).forEach((event) => {
    if (event?.[1] !== 'windowfocus') return;
    const [time, , state] = event;
    if (state === 'blurred') {
      blurredAt ??= time;
    } else {
      if (blurredAt !== undefined && time > blurredAt) intervals.push([blurredAt, time]);
      blurredAt = undefined;
    }
  });
  return intervals;
}

export function getOutOfFocusDuration(events: EventType[] | undefined): number | undefined {
  if (!events?.some((event) => event?.[1] === 'windowfocus' && event[2] === 'visit-end')) return undefined;
  return getWindowFocusIntervals(events).reduce((duration, [start, end]) => duration + end - start, 0);
}
