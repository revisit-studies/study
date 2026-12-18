import { useEffect } from 'react';
import type { WindowEventsRef } from './useWindowEvents';

export function useWindowVisibilityTracking(windowEvents: WindowEventsRef) {
  useEffect(() => {
    const recordVisibilityChange = () => {
      windowEvents.current.push([Date.now(), 'visibility', document.visibilityState]);
    };

    document.addEventListener('visibilitychange', recordVisibilityChange);
    windowEvents.visibilityAtSubscription = { time: Date.now(), state: document.visibilityState };
    return () => {
      document.removeEventListener('visibilitychange', recordVisibilityChange);
      windowEvents.visibilityAtSubscription = undefined;
    };
  }, [windowEvents]);
}
