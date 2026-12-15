import { useEffect } from 'react';
import type { WindowEventsRef } from './useWindowEvents';

const FOCUS_SAMPLE_INTERVAL = 250;
const FOCUS_TRACKING = '@REVISIT_COMMS/FOCUS_TRACKING';
const FOCUS_STATE = '@REVISIT_COMMS/FOCUS_STATE';
const FOCUS_TRACKING_ENDED = '@REVISIT_COMMS/FOCUS_TRACKING_ENDED';

function getFocusedFrames() {
  const frames: { element: HTMLIFrameElement; document: Document | null }[] = [];
  let active = document.activeElement;
  while (active?.localName === 'iframe') {
    const element = active as HTMLIFrameElement;
    const frameDocument = element.contentDocument;
    frames.push({ element, document: frameDocument });
    active = frameDocument?.activeElement ?? null;
  }
  return frames;
}

export function useWindowFocusTracking(
  windowEvents: WindowEventsRef,
  identifier: string,
  enabled: boolean,
  capturingTab: boolean,
) {
  useEffect(() => {
    if (!enabled) return undefined;
    let hasFocus = document.hasFocus();
    let lastObservedAt = Date.now();
    let frames: ReturnType<typeof getFocusedFrames> = [];
    let frameListeners = new AbortController();
    let relay: {
      target: Window; token: string; startedAt: number; reportsFocus: boolean; origin?: string;
    } | undefined;
    let timer: number | undefined;
    let sampled = false;
    let disposed = false;

    const recordFocus = (focused: boolean, estimated = false, timestamp = Date.now()) => {
      if (timestamp < lastObservedAt) return;
      lastObservedAt = timestamp;
      if (focused === hasFocus) return;
      hasFocus = focused;
      const event = [timestamp, 'windowfocus', focused ? 'focused' : 'blurred'] as const;
      windowEvents.current.push(estimated ? [...event, 'estimated'] : [...event]);
    };

    const sampleFocus = () => {
      if (timer === undefined) return;
      if (!sampled) {
        windowEvents.current.push([Date.now(), 'windowfocus', 'sampling']);
        sampled = true;
      }
      recordFocus(document.hasFocus(), true);
    };

    const updatePolling = (syncFrames: () => void) => {
      // activeElement still points to the iframe while the tab is in the background.
      if (frames.at(-1)?.document === null && !relay?.reportsFocus) {
        timer ??= window.setInterval(() => {
          sampleFocus();
          syncFrames();
        }, FOCUS_SAMPLE_INTERVAL);
      } else {
        window.clearInterval(timer);
        timer = undefined;
      }
    };

    const listenForFocus = (target: Window, syncFrames: () => void, signal: AbortSignal) => {
      const onFocus = (event: FocusEvent) => {
        if (event.target !== event.currentTarget) return;
        recordFocus(document.hasFocus());
        // Resolve the new active iframe after the browser finishes routing focus.
        queueMicrotask(syncFrames);
      };
      target.addEventListener('focus', onFocus, { signal });
      target.addEventListener('blur', onFocus, { signal });
    };

    const clearFrameListeners = () => {
      frameListeners.abort();
      if (relay) {
        relay.target.postMessage({ type: FOCUS_TRACKING, message: { token: relay.token, enabled: false } }, '*');
        relay = undefined;
      }
    };

    const syncFrames = (reloaded = false) => {
      if (!capturingTab || disposed) return;
      const nextFrames = getFocusedFrames();
      if (!reloaded && frames.length === nextFrames.length && frames.every((frame, i) => (
        frame.element === nextFrames[i].element && frame.document === nextFrames[i].document
      ))) return;

      clearFrameListeners();
      frames = nextFrames;
      frameListeners = new AbortController();
      const { signal } = frameListeners;
      frames.forEach(({ element, document: frameDocument }) => {
        element.addEventListener('load', () => syncFrames(true), { signal });
        if (frameDocument?.defaultView) listenForFocus(frameDocument.defaultView, syncFrames, signal);
      });

      const leaf = frames.at(-1);
      const remoteWindow = leaf?.document === null ? leaf.element.contentWindow : null;
      if (remoteWindow) {
        relay = {
          target: remoteWindow, token: crypto.randomUUID(), startedAt: Date.now(), reportsFocus: false,
        };
        remoteWindow.postMessage({ type: FOCUS_TRACKING, message: { token: relay.token, enabled: true } }, '*');
      }
      updatePolling(syncFrames);
    };

    const onFrameMessage = (event: MessageEvent) => {
      const { data } = event;
      const observedRelay = relay;
      if (!observedRelay || (data?.type !== FOCUS_STATE && data?.type !== FOCUS_TRACKING_ENDED)
        || data.message?.token !== observedRelay.token) return;
      // Chromium can clear the source WindowProxy when a document posts during pagehide.
      const detachedRelease = data.type === FOCUS_TRACKING_ENDED && event.source === null
        && event.origin === observedRelay.origin;
      if (event.source !== observedRelay.target && !detachedRelease) return;

      // The previous frame's blur may be the only event when focus moves to a sibling.
      syncFrames();
      if (relay !== observedRelay) return;

      if (data.type === FOCUS_TRACKING_ENDED) {
        // The iframe can keep focus while its next document is still loading.
        relay = undefined;
      } else {
        const { focused, nestedFrame, timestamp } = data.message;
        if (typeof focused !== 'boolean' || typeof nestedFrame !== 'boolean'
          || !Number.isFinite(timestamp) || timestamp < observedRelay.startedAt || timestamp > Date.now()) return;
        observedRelay.origin = event.origin;
        observedRelay.reportsFocus = !nestedFrame;
        recordFocus(focused, false, timestamp);
      }
      updatePolling(syncFrames);
    };

    const listeners = new AbortController();
    listenForFocus(window, syncFrames, listeners.signal);
    if (capturingTab) window.addEventListener('message', onFrameMessage, { signal: listeners.signal });
    windowEvents.sampleFocus = sampleFocus;
    syncFrames();

    return () => {
      disposed = true;
      listeners.abort();
      clearFrameListeners();
      window.clearInterval(timer);
      windowEvents.sampleFocus = undefined;
    };
  }, [windowEvents, identifier, enabled, capturingTab]);
}
