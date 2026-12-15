import { useLayoutEffect, useRef } from 'react';
import type { RecordingState, RecordingStateEvent } from '../types';
import type { WindowEventsRef } from './useWindowEvents';

export interface RecordingStateSnapshot {
  /** Whether the current component records screen, webcam, or audio. */
  hasRecording: boolean;
  /** Whether the current component records audio. */
  hasAudioRecording: boolean;
  isRecordingPaused: boolean;
  allowPauseRecording: boolean;
  isMuted: boolean;
  clickToRecord: boolean;
}

interface LoggedState {
  identifier: string;
  paused: boolean;
  muted: boolean;
}

/** The state a trial starts in, before the participant changes anything. */
export function getInitialRecordingState(state: RecordingStateSnapshot) {
  return {
    // A pause carries over from the previous trial unless this component does not allow pausing.
    paused: state.hasRecording && state.allowPauseRecording && state.isRecordingPaused,
    // Click-to-record trials always start muted.
    muted: state.hasAudioRecording && state.clickToRecord,
  };
}

export function getCurrentRecordingState(state: RecordingStateSnapshot) {
  return {
    paused: state.hasRecording && state.isRecordingPaused,
    muted: state.hasAudioRecording && state.isMuted,
  };
}

/** Events for the difference between two states, in a stable order. */
export function getRecordingStateChanges(
  previous: { paused: boolean; muted: boolean },
  next: { paused: boolean; muted: boolean },
): RecordingState[] {
  const changes: RecordingState[] = [];
  if (previous.paused !== next.paused) changes.push(next.paused ? 'paused' : 'resumed');
  if (previous.muted !== next.muted) changes.push(next.muted ? 'muted' : 'unmuted');
  return changes;
}

/**
 * Logs recording state changes into the current trial's window events.
 * Each trial starts with an event for any state that is already paused or muted, then logs every change.
 */
export function useRecordingStateEvents(
  windowEvents: WindowEventsRef,
  identifier: string,
  state: RecordingStateSnapshot,
  enabled: boolean,
) {
  const logged = useRef<LoggedState | null>(null);
  const {
    hasRecording, hasAudioRecording, isRecordingPaused, allowPauseRecording, isMuted, clickToRecord,
  } = state;

  useLayoutEffect(() => {
    if (!enabled) {
      logged.current = null;
      return;
    }
    const snapshot = {
      hasRecording, hasAudioRecording, isRecordingPaused, allowPauseRecording, isMuted, clickToRecord,
    };
    const push = (changes: RecordingState[]) => {
      const timestamp = Date.now();
      changes.forEach((change) => {
        const event: RecordingStateEvent = [timestamp, 'recording', change];
        windowEvents.current.push(event);
      });
    };

    if (logged.current?.identifier !== identifier) {
      // Previous and asynchronous submission can leave unsaved recording events in the shared
      // buffer. Those events belong to the departed visit, even if its answer was never saved.
      const events = windowEvents.current;
      for (let index = events.length - 1; index >= 0; index -= 1) {
        if (events[index][1] === 'recording') events.splice(index, 1);
      }

      // Mute and pause can still have the previous visit's values on this first render.
      const initial = getInitialRecordingState(snapshot);
      push(getRecordingStateChanges({ paused: false, muted: false }, initial));
      logged.current = { identifier, ...initial };
      return;
    }

    const current = getCurrentRecordingState(snapshot);
    push(getRecordingStateChanges(logged.current, current));
    logged.current = { identifier, ...current };
  }, [allowPauseRecording, clickToRecord, enabled, hasAudioRecording, hasRecording, identifier, isMuted, isRecordingPaused, windowEvents]);
}
