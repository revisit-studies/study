import {
  afterEach, describe, expect, test, vi,
} from 'vitest';
import { getConnectionType, getDocumentLoadedMs, markLoadPhase } from '../loadTiming';

afterEach(() => {
  vi.restoreAllMocks();
  performance.clearMarks();
});

describe('markLoadPhase', () => {
  test('returns whole milliseconds since the page began loading and leaves a mark', () => {
    vi.spyOn(performance, 'now').mockReturnValue(1234.6);
    expect(markLoadPhase('ready')).toBe(1235);
    expect(performance.getEntriesByName('revisit:ready', 'mark')).toHaveLength(1);
  });

  test('still returns the time when marks are unavailable', () => {
    vi.spyOn(performance, 'mark').mockImplementation(() => { throw new Error('unsupported'); });
    vi.spyOn(performance, 'now').mockReturnValue(10);
    expect(markLoadPhase('ready')).toBe(10);
  });
});

describe('browser details', () => {
  test('reads when the document finished loading', () => {
    vi.spyOn(performance, 'getEntriesByType').mockReturnValue([{ domContentLoadedEventEnd: 812.4 } as PerformanceNavigationTiming]);
    expect(getDocumentLoadedMs()).toBe(812);
  });

  test('omits the document time when the browser has none', () => {
    vi.spyOn(performance, 'getEntriesByType').mockReturnValue([]);
    expect(getDocumentLoadedMs()).toBeUndefined();
  });

  test('reports the connection type only where the browser does', () => {
    vi.stubGlobal('navigator', { connection: { effectiveType: '4g' } });
    expect(getConnectionType()).toBe('4g');
    vi.stubGlobal('navigator', {});
    expect(getConnectionType()).toBeUndefined();
    vi.unstubAllGlobals();
  });
});
