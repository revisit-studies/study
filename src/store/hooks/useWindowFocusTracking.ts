import { useEffect } from 'react';
import type { WindowEventsRef } from './useWindowEvents';

const FOCUS_SAMPLE_INTERVAL = 250;
const FOCUS_TRACKING = '@REVISIT_COMMS/FOCUS_TRACKING';
const FOCUS_STATE = '@REVISIT_COMMS/FOCUS_STATE';
const FOCUS_TRACKING_ENDED = '@REVISIT_COMMS/FOCUS_TRACKING_ENDED';

type FocusRelay = {
  target: Window;
  token: string;
  lastReportedAt: number;
  reportsFocus: boolean;
  origin?: string;
  retiredAt?: number;
  pendingBlurAt?: number;
};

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
    let relay: FocusRelay | undefined;
    const outgoingRelays = new Map<string, FocusRelay>();
    const unloadingFrames = new WeakMap<HTMLIFrameElement, Document>();
    let timer: number | undefined;
    let sampled = false;
    let disposed = false;

    const recordFocus = (focused: boolean, { estimated = false, timestamp = Date.now(), keepSnapshot = false } = {}) => {
      // Historical reports belong in the visit log and leave the live state alone.
      if (timestamp >= lastObservedAt) {
        lastObservedAt = timestamp;
        if (focused === hasFocus && !keepSnapshot) return;
        hasFocus = focused;
      }
      const event = [timestamp, 'windowfocus', focused ? 'focused' : 'blurred'] as const;
      windowEvents.current.push(estimated ? [...event, 'estimated'] : [...event]);
    };

    const sampleFocus = () => {
      if (!sampled) {
        windowEvents.current.push([Date.now(), 'windowfocus', 'sampling']);
        sampled = true;
      }
      recordFocus(document.hasFocus(), { estimated: true });
    };

    const updatePolling = (syncFrames: () => void) => {
      // activeElement still points to the iframe while the tab is in the background.
      const frameIsUnloading = frames.some(({ element, document: frameDocument }) => unloadingFrames.get(element) === frameDocument);
      if (frameIsUnloading || (frames.at(-1)?.document === null && !relay?.reportsFocus)) {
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
        // A local snapshot can close an interval whose iframe blur arrives later.
        recordFocus(document.hasFocus(), { keepSnapshot: !!relay || outgoingRelays.size > 0 });
        // Resolve the new active iframe after the browser finishes routing focus.
        queueMicrotask(syncFrames);
      };
      target.addEventListener('focus', onFocus, { signal });
      target.addEventListener('blur', onFocus, { signal });
    };

    const clearFrameListeners = (keepPending = false) => {
      frameListeners.abort();
      if (relay) {
        if (keepPending && relay.origin !== undefined) {
          relay.retiredAt = Date.now();
          outgoingRelays.set(relay.token, relay);
        }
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

      clearFrameListeners(true);
      frames = nextFrames;
      frameListeners = new AbortController();
      const { signal } = frameListeners;
      frames.forEach(({ element, document: frameDocument }) => {
        element.addEventListener('load', () => {
          unloadingFrames.delete(element);
          syncFrames(true);
        }, { signal });
        const frameWindow = frameDocument?.defaultView;
        if (frameWindow) {
          listenForFocus(frameWindow, syncFrames, signal);
          frameWindow.addEventListener('pagehide', () => {
            unloadingFrames.set(element, frameDocument);
            updatePolling(syncFrames);
          }, { signal });
          frameWindow.addEventListener('pageshow', () => {
            if (unloadingFrames.get(element) === frameDocument) {
              unloadingFrames.delete(element);
              updatePolling(syncFrames);
            }
          }, { signal });
        }
      });

      const leaf = frames.at(-1);
      const remoteWindow = leaf?.document === null ? leaf.element.contentWindow : null;
      if (remoteWindow) {
        relay = {
          target: remoteWindow, token: crypto.randomUUID(), lastReportedAt: Date.now(), reportsFocus: false,
        };
        remoteWindow.postMessage({ type: FOCUS_TRACKING, message: { token: relay.token, enabled: true } }, '*');
      }
      updatePolling(syncFrames);
    };

    const onFrameMessage = (event: MessageEvent) => {
      const { data } = event;
      if (data?.type !== FOCUS_STATE && data?.type !== FOCUS_TRACKING_ENDED) return;
      const token = data.message?.token;
      const observedRelay = relay?.token === token ? relay : outgoingRelays.get(token);
      if (!observedRelay) return;
      // Chromium can clear the source WindowProxy when a document posts during pagehide.
      const detachedRelease = data.type === FOCUS_TRACKING_ENDED && event.source === null
        && event.origin === observedRelay.origin;
      if (event.source !== observedRelay.target && !detachedRelease) return;

      // The previous frame's blur may be the only event when focus moves to a sibling.
      if (relay === observedRelay) syncFrames();
      const { retiredAt } = observedRelay;
      if (relay !== observedRelay && retiredAt === undefined) return;

      if (data.type === FOCUS_TRACKING_ENDED) {
        if (retiredAt !== undefined) {
          outgoingRelays.delete(token);
          // An unmatched iframe blur could come from the handoff itself.
          if (observedRelay.pendingBlurAt !== undefined) sampleFocus();
        } else {
          // The iframe can keep focus while its next document is still loading.
          relay = undefined;
        }
        updatePolling(syncFrames);
        return;
      }

      const { focused, nestedFrame, timestamp } = data.message;
      if (typeof focused !== 'boolean' || typeof nestedFrame !== 'boolean'
        || !Number.isFinite(timestamp) || timestamp < observedRelay.lastReportedAt || timestamp > Date.now()) return;
      observedRelay.lastReportedAt = timestamp;
      if (retiredAt !== undefined) {
        // A return can share the handoff timestamp at millisecond precision.
        if (timestamp > retiredAt || (timestamp === retiredAt && !focused)) return;
        if (!focused) {
          observedRelay.pendingBlurAt ??= timestamp;
          return;
        }
        if (observedRelay.pendingBlurAt !== undefined) {
          recordFocus(false, { timestamp: observedRelay.pendingBlurAt });
          observedRelay.pendingBlurAt = undefined;
        }
      } else {
        observedRelay.origin = event.origin;
        observedRelay.reportsFocus = !nestedFrame;
      }
      recordFocus(focused, { timestamp });
      updatePolling(syncFrames);
    };

    const listeners = new AbortController();
    listenForFocus(window, syncFrames, listeners.signal);
    if (capturingTab) window.addEventListener('message', onFrameMessage, { signal: listeners.signal });
    windowEvents.sampleFocus = () => {
      const wasPolling = timer !== undefined;
      syncFrames();
      if (wasPolling || timer !== undefined || outgoingRelays.size > 0) sampleFocus();
    };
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
