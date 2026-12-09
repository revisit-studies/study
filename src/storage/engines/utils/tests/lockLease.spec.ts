import {
  afterEach, describe, expect, test, vi,
} from 'vitest';
import {
  LOCK_LEASE_MS, isSameLockHolder, parseLockHolder, startLeaseClock,
} from '../lockLease';

describe('parseLockHolder', () => {
  test('treats a missing lock as free', () => {
    expect(parseLockHolder(undefined)).toBeNull();
    expect(parseLockHolder({ token: 'released' })).toBeNull();
  });

  test('derives the expiry from a backend timestamp', () => {
    const acquiredAt = { toMillis: () => 1_000 };
    expect(parseLockHolder({ token: 'a', acquiredAt, expiresAt: Number.MAX_SAFE_INTEGER }))
      .toEqual({ token: 'a', expiresAt: 1_000 + LOCK_LEASE_MS });
  });

  test('accepts a numeric lease start', () => {
    expect(parseLockHolder({ token: 'a', acquiredAt: 5 })).toEqual({ token: 'a', expiresAt: 5 + LOCK_LEASE_MS });
  });

  test('reads locks written by older clients from their expiry', () => {
    expect(parseLockHolder({ token: 'legacy', expiresAt: 42 })).toEqual({ token: 'legacy', expiresAt: 42 });
  });
});

describe('isSameLockHolder', () => {
  test('detects a renewal by the same holder', () => {
    expect(isSameLockHolder({ token: 'a', expiresAt: 1 }, { token: 'a', expiresAt: 1 })).toBe(true);
    expect(isSameLockHolder({ token: 'a', expiresAt: 1 }, { token: 'a', expiresAt: 2 })).toBe(false);
    expect(isSameLockHolder({ token: 'a', expiresAt: 1 }, { token: 'b', expiresAt: 1 })).toBe(false);
  });
});

describe('startLeaseClock', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  test('counts time the monotonic clock missed while asleep', () => {
    const wall = vi.spyOn(Date, 'now').mockReturnValue(0);
    vi.spyOn(performance, 'now').mockReturnValue(0);
    const elapsed = startLeaseClock();
    wall.mockReturnValue(120_000);
    expect(elapsed()).toBe(120_000);
  });

  test('ignores a wall clock set backwards', () => {
    const wall = vi.spyOn(Date, 'now').mockReturnValue(100_000);
    const monotonic = vi.spyOn(performance, 'now').mockReturnValue(0);
    const elapsed = startLeaseClock();
    wall.mockReturnValue(0);
    monotonic.mockReturnValue(30_000);
    expect(elapsed()).toBe(30_000);
  });
});
