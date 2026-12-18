import { useEffect } from 'react';
import type { WindowEventsRef } from './useWindowEvents';

export function useWindowVisibilityTracking(windowEvents: WindowEventsRef) {
  useEffect(() => {
    const recordVisibilityChange = () => {
      windowEvents.current.push([Date.now(), 'visibility', document.visibilityState]);
    };

    document.addEventListener('visibilitychange', recordVisibilityChange);
    return () => document.removeEventListener('visibilitychange', recordVisibilityChange);
  }, [windowEvents]);
}
