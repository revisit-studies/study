import { cleanup, renderHook } from '@testing-library/react';
import {
  afterEach, beforeEach, expect, test, vi,
} from 'vitest';
import type { WindowEventsRef } from '../useWindowEvents';
import { useWindowFocusTracking } from '../useWindowFocusTracking';

const PREFIX = '@REVISIT_COMMS';
const FRAME_ORIGIN = 'https://frame.example';

function makeOpaqueFrame() {
  const element = document.createElement('iframe');
  document.body.appendChild(element);
  const frame = element.contentWindow!;
  vi.spyOn(element, 'contentDocument', 'get').mockReturnValue(null);
  const postMessage = vi.spyOn(frame, 'postMessage').mockImplementation(() => {});

  return {
    element,
    getToken: () => {
      const observe = postMessage.mock.calls.filter(([data]) => data.message.enabled).at(-1);
      if (!observe) throw new Error('Expected focus tracking to start for the frame.');
      return observe[0].message.token as string;
    },
    send: (type: string, message: object, source: Window | null = frame, origin = FRAME_ORIGIN) => window.dispatchEvent(new MessageEvent('message', {
      source,
      origin,
      data: { type: `${PREFIX}/${type}`, message },
    })),
  };
}

function startTracking(element: HTMLIFrameElement) {
  const active = vi.spyOn(document, 'activeElement', 'get').mockReturnValue(element);
  const hasFocus = vi.spyOn(document, 'hasFocus').mockReturnValue(true);
  const events: WindowEventsRef = { current: [] };
  renderHook(() => useWindowFocusTracking(events, 'trial', true, true));
  return { active, hasFocus, events };
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(1000);
});

afterEach(() => {
  cleanup();
  document.body.replaceChildren();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

test('preserves iframe focus timestamps when relays arrive together', () => {
  const frame = makeOpaqueFrame();
  const { events } = startTracking(frame.element);
  const token = frame.getToken();
  const report = (focused: boolean, timestamp: number) => frame.send('FOCUS_STATE', {
    token, focused, timestamp, nestedFrame: false,
  });
  report(true, 1000);

  vi.setSystemTime(3500);
  report(false, 900);
  report(false, 1200);
  report(true, 2400);
  report(false, 2000);
  report(false, 3600);

  expect(events.current).toEqual([
    [1200, 'windowfocus', 'blurred'],
    [2400, 'windowfocus', 'focused'],
  ]);
});

test('switches to polling on a direct handoff from a reporting frame', () => {
  const reporting = makeOpaqueFrame();
  const silent = makeOpaqueFrame();
  const { active, hasFocus, events } = startTracking(reporting.element);
  const token = reporting.getToken();
  reporting.send('FOCUS_STATE', {
    token, focused: true, timestamp: 1000, nestedFrame: false,
  });

  active.mockReturnValue(silent.element);
  reporting.send('FOCUS_STATE', {
    token, focused: false, timestamp: 1000, nestedFrame: false,
  });
  expect(silent.getToken()).not.toBe(token);

  hasFocus.mockReturnValue(false);
  vi.advanceTimersByTime(250);
  hasFocus.mockReturnValue(true);
  vi.advanceTimersByTime(250);

  expect(events.current).toEqual([
    [1250, 'windowfocus', 'sampling'],
    [1250, 'windowfocus', 'blurred', 'estimated'],
    [1500, 'windowfocus', 'focused', 'estimated'],
  ]);
});

test('resumes polling when the reporting document unloads, before the next load', () => {
  const frame = makeOpaqueFrame();
  const { hasFocus, events } = startTracking(frame.element);
  const token = frame.getToken();
  frame.send('FOCUS_STATE', {
    token, focused: true, timestamp: 1000, nestedFrame: false,
  });
  frame.send('FOCUS_TRACKING_ENDED', { token }, null, 'https://other.example');
  frame.send('FOCUS_TRACKING_ENDED', { token: 'old-token' }, null);
  events.sampleFocus?.();
  expect(events.current).toEqual([]);
  frame.send('FOCUS_TRACKING_ENDED', { token }, null);

  hasFocus.mockReturnValue(false);
  vi.advanceTimersByTime(250);
  frame.send('FOCUS_STATE', {
    token, focused: true, timestamp: 1250, nestedFrame: false,
  });
  hasFocus.mockReturnValue(true);
  vi.advanceTimersByTime(250);

  frame.element.dispatchEvent(new Event('load'));
  const replacementToken = frame.getToken();
  expect(replacementToken).not.toBe(token);
  frame.send('FOCUS_STATE', {
    token: replacementToken, focused: true, timestamp: 1500, nestedFrame: false,
  });
  hasFocus.mockReturnValue(false);
  vi.advanceTimersByTime(250);
  frame.send('FOCUS_STATE', {
    token: replacementToken, focused: false, timestamp: 1600, nestedFrame: false,
  });

  expect(events.current).toEqual([
    [1250, 'windowfocus', 'sampling'],
    [1250, 'windowfocus', 'blurred', 'estimated'],
    [1500, 'windowfocus', 'focused', 'estimated'],
    [1600, 'windowfocus', 'blurred'],
  ]);
});

test('keeps sampling when an older helper omits timestamps', () => {
  const frame = makeOpaqueFrame();
  const { hasFocus, events } = startTracking(frame.element);
  frame.send('FOCUS_STATE', { token: frame.getToken(), focused: true, nestedFrame: false });

  hasFocus.mockReturnValue(false);
  vi.advanceTimersByTime(250);

  expect(events.current).toEqual([
    [1250, 'windowfocus', 'sampling'],
    [1250, 'windowfocus', 'blurred', 'estimated'],
  ]);
});
