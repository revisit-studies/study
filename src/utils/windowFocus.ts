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
    (type !== 'tabcapture' && type !== 'windowfocus' && type !== 'visibility') || (time >= startTime && time <= endTime)
  ));
  const trackedTabCapture = hasTabCapture(visitEvents);
  if (!capturingTab && !trackedTabCapture) {
    return visitEvents.filter((event) => event[1] !== 'windowfocus');
  }

  return [
    [startTime, 'windowfocus', initialFocus],
    // An iframe can deliver an earlier focus observation after the parent's latest event.
    ...visitEvents.sort(([left], [right]) => left - right),
    ...(trackedTabCapture ? [] : [[endTime, 'tabcapture', 'browser'] satisfies EventType]),
    [endTime, 'windowfocus', 'visit-end'],
  ];
}

export function getWindowFocusIntervals(events: EventType[] | undefined) {
  const intervals: { start: number; end: number; estimated: boolean }[] = [];
  let blur: { time: number; estimated: boolean } | undefined;
  (events ?? []).forEach((event) => {
    if (event?.[1] !== 'windowfocus' || event[2] === 'sampling') return;
    const [time, , state, source] = event;
    const estimated = source === 'estimated';
    if (state === 'blurred') {
      blur ??= { time, estimated };
    } else {
      if (blur && time > blur.time) intervals.push({ start: blur.time, end: time, estimated: blur.estimated || estimated });
      blur = undefined;
    }
  });
  return intervals;
}

export function getOutOfFocusDuration(events: EventType[] | undefined): number | undefined {
  if (!events?.some((event) => event?.[1] === 'windowfocus' && event[2] === 'visit-end')) return undefined;
  return getWindowFocusIntervals(events).reduce((duration, { start, end }) => duration + end - start, 0);
}
