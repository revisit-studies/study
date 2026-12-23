import { StrictMode } from 'react';
import { act, cleanup, renderHook } from '@testing-library/react';
import {
  afterEach, beforeEach, expect, test, vi,
} from 'vitest';
import { useReloadState } from '../useReloadState';

beforeEach(() => {
  sessionStorage.clear();
  vi.spyOn(performance, 'getEntriesByType').mockReturnValue([{ type: 'reload', name: window.location.href } as PerformanceNavigationTiming]);
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  sessionStorage.clear();
});

test('restores the latest controls after a reload and resets on SPA re-entry', () => {
  const first = renderHook(() => useReloadState('filters', ['ALL']));
  act(() => first.result.current[1](['completed']));
  act(() => window.dispatchEvent(new Event('beforeunload')));
  first.unmount();

  const reload = renderHook(() => useReloadState('filters', ['ALL']), { wrapper: StrictMode });
  expect(reload.result.current[0]).toEqual(['completed']);
  reload.unmount();

  const fresh = renderHook(() => useReloadState('filters', ['ALL']));
  expect(fresh.result.current[0]).toEqual(['ALL']);
});

test.each(['navigate', 'back_forward'])('ignores a saved snapshot on a fresh %s visit', (type) => {
  sessionStorage.setItem('filters', '["completed"]');
  vi.mocked(performance.getEntriesByType).mockReturnValue([{ type, name: window.location.href } as PerformanceNavigationTiming]);
  const { result } = renderHook(() => useReloadState('filters', ['ALL']));
  expect(result.current[0]).toEqual(['ALL']);
  expect(sessionStorage.getItem('filters')).toBeNull();
});

test('does not restore another study’s filters', () => {
  sessionStorage.setItem('study-a', '["completed"]');
  const { result } = renderHook(() => useReloadState('study-b', ['ALL']));
  expect(result.current[0]).toEqual(['ALL']);
});

test('resets controls when switching studies without reloading', () => {
  const { result, rerender } = renderHook(({ key }) => useReloadState(key, ['ALL']), { initialProps: { key: 'study-a' } });
  act(() => result.current[1](['completed']));
  rerender({ key: 'study-b' });
  expect(result.current[0]).toEqual(['ALL']);
});

test('ignores invalid snapshots and keeps controls usable without storage', () => {
  sessionStorage.setItem('filters', 'invalid');
  const { result } = renderHook(() => useReloadState('filters', ['ALL']));
  expect(result.current[0]).toEqual(['ALL']);
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('unavailable'); });
  act(() => result.current[1](['completed']));
  act(() => window.dispatchEvent(new Event('beforeunload')));
  expect(result.current[0]).toEqual(['completed']);
});

test('does not restore a snapshot on a different page after the document was reloaded', () => {
  sessionStorage.setItem('filters', '["completed"]');
  vi.mocked(performance.getEntriesByType).mockReturnValue([{ type: 'reload', name: 'http://localhost/another-page' } as PerformanceNavigationTiming]);
  const { result } = renderHook(() => useReloadState('filters', ['ALL']));
  expect(result.current[0]).toEqual(['ALL']);
});
