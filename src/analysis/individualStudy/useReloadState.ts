import { useEffect, useState } from 'react';

/** Keep analysis controls through a browser reload, but not a fresh page visit. */
export function useReloadState<T>(key: string, initialValue: T) {
  const [value, setValue] = useState<T>(() => {
    try {
      const navigation = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined;
      const isReload = navigation?.type === 'reload' && new URL(navigation.name).pathname === window.location.pathname;
      const saved = sessionStorage.getItem(key);
      return isReload && saved !== null ? JSON.parse(saved) as T : initialValue;
    } catch {
      // Storage can be unavailable, or a previous snapshot can be invalid.
      return initialValue;
    }
  });
  const [previousKey, setPreviousKey] = useState(key);
  if (previousKey !== key) {
    setPreviousKey(key);
    setValue(initialValue);
  }

  useEffect(() => {
    // Consume the snapshot so re-entering this page in the SPA starts fresh,
    // even when the document was originally loaded by a reload.
    try {
      sessionStorage.removeItem(key);
    } catch {
      // The controls still work when browser storage is unavailable.
    }
    const save = () => {
      try {
        sessionStorage.setItem(key, JSON.stringify(value));
      } catch {
        // Reload persistence is optional when browser storage is unavailable.
      }
    };
    window.addEventListener('beforeunload', save);
    return () => window.removeEventListener('beforeunload', save);
  }, [key, value]);

  return [value, setValue] as const;
}
