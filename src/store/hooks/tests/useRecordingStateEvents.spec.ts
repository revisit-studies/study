import { renderHook } from '@testing-library/react';
import {
  afterEach, beforeEach, describe, expect, test, vi,
} from 'vitest';
import type { EventType } from '../../types';
import type { WindowEventsRef } from '../useWindowEvents';
import {
  getCurrentRecordingState,
  getInitialRecordingState,
  getRecordingStateChanges,
  useRecordingStateEvents,
  type RecordingStateSnapshot,
} from '../useRecordingStateEvents';

const baseState: RecordingStateSnapshot = {
  hasRecording: true,
  hasAudioRecording: true,
  isRecordingPaused: false,
  allowPauseRecording: true,
  isMuted: false,
  clickToRecord: false,
};

function setUp(initial: Partial<RecordingStateSnapshot> = {}, identifier = 'trial_0', enabled = true) {
  const windowEvents = { current: [] as EventType[] } as WindowEventsRef;
  const hook = renderHook(
    (props: { identifier: string; state: RecordingStateSnapshot; enabled: boolean }) => useRecordingStateEvents(windowEvents, props.identifier, props.state, props.enabled),
    { initialProps: { identifier, state: { ...baseState, ...initial }, enabled } },
  );
  const states = () => windowEvents.current.map((event) => event[2]);
  return { ...hook, windowEvents, states };
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(1000);
});

afterEach(() => {
  vi.useRealTimers();
});

describe('recording state helpers', () => {
  test('a click-to-record trial starts muted', () => {
    expect(getInitialRecordingState({ ...baseState, clickToRecord: true, isMuted: false })).toEqual({ paused: false, muted: true });
  });

  test('a pause carries into the next trial only when that trial allows pausing', () => {
    expect(getInitialRecordingState({ ...baseState, isRecordingPaused: true }).paused).toBe(true);
    expect(getInitialRecordingState({ ...baseState, isRecordingPaused: true, allowPauseRecording: false }).paused).toBe(false);
  });

  test('ignores mute and pause on components that do not record', () => {
    const state = {
      ...baseState, hasRecording: false, hasAudioRecording: false, isRecordingPaused: true, isMuted: true, clickToRecord: true,
    };
    expect(getInitialRecordingState(state)).toEqual({ paused: false, muted: false });
    expect(getCurrentRecordingState(state)).toEqual({ paused: false, muted: false });
  });

  test('ignores mute on components that only record the screen', () => {
    expect(getCurrentRecordingState({ ...baseState, hasAudioRecording: false, isMuted: true }).muted).toBe(false);
  });

  test('lists pause changes before mute changes', () => {
    expect(getRecordingStateChanges({ paused: false, muted: false }, { paused: true, muted: true })).toEqual(['paused', 'muted']);
    expect(getRecordingStateChanges({ paused: true, muted: true }, { paused: false, muted: false })).toEqual(['resumed', 'unmuted']);
    expect(getRecordingStateChanges({ paused: true, muted: false }, { paused: true, muted: false })).toEqual([]);
  });
});

describe('useRecordingStateEvents', () => {
  test('logs nothing when a trial starts unpaused and unmuted', () => {
    const { states } = setUp();
    expect(states()).toEqual([]);
  });

  test('logs pause and resume with timestamps', () => {
    const { rerender, windowEvents } = setUp();

    vi.setSystemTime(2000);
    rerender({ identifier: 'trial_0', state: { ...baseState, isRecordingPaused: true }, enabled: true });
    vi.setSystemTime(5000);
    rerender({ identifier: 'trial_0', state: baseState, enabled: true });

    expect(windowEvents.current).toEqual([[2000, 'recording', 'paused'], [5000, 'recording', 'resumed']]);
  });

  test('logs mute and unmute', () => {
    const { rerender, states } = setUp();
    rerender({ identifier: 'trial_0', state: { ...baseState, isMuted: true }, enabled: true });
    rerender({ identifier: 'trial_0', state: baseState, enabled: true });
    expect(states()).toEqual(['muted', 'unmuted']);
  });

  test('logs the starting state of a click-to-record trial without a stale unmute', () => {
    const { rerender, states } = setUp();

    // The first render of the new trial still has the previous trial's mute state.
    rerender({ identifier: 'trial_1', state: { ...baseState, clickToRecord: true, isMuted: false }, enabled: true });
    rerender({ identifier: 'trial_1', state: { ...baseState, clickToRecord: true, isMuted: true }, enabled: true });
    expect(states()).toEqual(['muted']);

    rerender({ identifier: 'trial_1', state: { ...baseState, clickToRecord: true, isMuted: false }, enabled: true });
    expect(states()).toEqual(['muted', 'unmuted']);
  });

  test('logs a pause that carries into the next trial', () => {
    const { rerender, windowEvents, states } = setUp({ isRecordingPaused: true });
    expect(states()).toEqual(['paused']);

    // The previous trial's events are saved and cleared when the participant moves on.
    windowEvents.current.splice(0);
    rerender({ identifier: 'trial_1', state: { ...baseState, isRecordingPaused: true }, enabled: true });

    expect(states()).toEqual(['paused']);
  });

  test('does not log a pause cleared on a component that does not allow pausing', () => {
    const { rerender, states } = setUp({ isRecordingPaused: true });
    rerender({ identifier: 'trial_1', state: { ...baseState, isRecordingPaused: true, allowPauseRecording: false }, enabled: true });
    rerender({ identifier: 'trial_1', state: { ...baseState, isRecordingPaused: false, allowPauseRecording: false }, enabled: true });
    expect(states()).toEqual([]);
  });

  test('drops the abandoned visit’s events before logging a carried pause', () => {
    const { rerender, windowEvents } = setUp({}, 'trial_b');
    vi.setSystemTime(2000);
    rerender({ identifier: 'trial_b', state: { ...baseState, isRecordingPaused: true }, enabled: true });

    vi.setSystemTime(3000);
    rerender({ identifier: 'trial_a', state: { ...baseState, isRecordingPaused: true }, enabled: true });
    expect(windowEvents.current).toEqual([[3000, 'recording', 'paused']]);
  });

  test('keeps events for a failed submission retry and drops late events when navigation succeeds', () => {
    const { rerender, windowEvents } = setUp();
    vi.setSystemTime(2000);
    rerender({ identifier: 'trial_0', state: { ...baseState, isRecordingPaused: true }, enabled: true });
    const submission = windowEvents.current.slice();
    vi.setSystemTime(3000);
    rerender({ identifier: 'trial_0', state: baseState, enabled: true });
    expect(windowEvents.current).toEqual([[2000, 'recording', 'paused'], [3000, 'recording', 'resumed']]);

    // Successful submission removes its snapshot before navigating.
    windowEvents.current.splice(0, submission.length);
    rerender({ identifier: 'trial_1', state: baseState, enabled: true });
    expect(windowEvents.current).toEqual([]);
  });

  test('logs nothing while disabled, then starts fresh', () => {
    const { rerender, states } = setUp({ isRecordingPaused: true }, 'trial_0', false);
    rerender({ identifier: 'trial_0', state: { ...baseState, isMuted: true, isRecordingPaused: true }, enabled: false });
    expect(states()).toEqual([]);

    rerender({ identifier: 'trial_0', state: { ...baseState, isRecordingPaused: true }, enabled: true });
    expect(states()).toEqual(['paused']);
  });
});
