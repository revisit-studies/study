import { useEffect, useState } from 'react';

export type AsyncResourceStatus = 'unresolved' | 'loading' | 'success' | 'missing' | 'error';

interface AsyncResourceState<T> {
  key?: string;
  status: AsyncResourceStatus;
  value?: T;
}

export function useAsyncResource<T>(
  requestKey: string | undefined,
  load: (key: string) => Promise<T | undefined>,
  /** Returns a value that is already loaded, so it renders without a loading state. */
  peek?: (key: string) => T | undefined,
): AsyncResourceState<T> {
  const [state, setState] = useState<AsyncResourceState<T>>(() => {
    const value = requestKey === undefined ? undefined : peek?.(requestKey);
    if (value !== undefined) return { key: requestKey, status: 'success', value };
    return { key: requestKey, status: requestKey === undefined ? 'unresolved' : 'loading' };
  });

  useEffect(() => {
    let cancelled = false;

    if (requestKey === undefined) {
      setState({ key: requestKey, status: 'unresolved' });
      return () => {
        cancelled = true;
      };
    }

    const peeked = peek?.(requestKey);
    if (peeked !== undefined) {
      setState((current) => (current.key === requestKey && current.value === peeked
        ? current : { key: requestKey, status: 'success', value: peeked }));
      return () => {
        cancelled = true;
      };
    }

    setState({ key: requestKey, status: 'loading' });
    Promise.resolve()
      .then(() => load(requestKey))
      .then((value) => {
        if (!cancelled) {
          setState({
            key: requestKey,
            status: value === undefined ? 'missing' : 'success',
            value,
          });
        }
      })
      .catch(() => {
        if (!cancelled) {
          setState({ key: requestKey, status: 'error' });
        }
      });

    return () => {
      cancelled = true;
    };
  }, [load, peek, requestKey]);

  if (state.key !== requestKey) {
    return {
      key: requestKey,
      status: requestKey === undefined ? 'unresolved' : 'loading',
    };
  }

  return state;
}
