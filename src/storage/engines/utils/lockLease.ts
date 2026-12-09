/** How long a storage lock stays valid without being renewed. */
export const LOCK_LEASE_MS = 60_000;

/** The holder of a storage lock, with its lease expiry in backend time. */
export type LockHolder = { token?: string; expiresAt: number };

function toMillis(value: unknown): number | undefined {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (value && typeof (value as { toMillis?: unknown }).toMillis === 'function') {
    return (value as { toMillis: () => number }).toMillis();
  }
  return undefined;
}

/**
 * Reads a stored lock document. Current clients store `acquiredAt`, a backend
 * timestamp of the lease start. Older clients store only `expiresAt`, which
 * they computed from a backend clock read. Returns null when nothing holds the lock.
 */
export function parseLockHolder(data: unknown): LockHolder | null {
  if (!data || typeof data !== 'object') return null;
  const lock = data as { token?: string; acquiredAt?: unknown; expiresAt?: unknown };
  const acquiredAt = toMillis(lock.acquiredAt);
  if (acquiredAt !== undefined) return { token: lock.token, expiresAt: acquiredAt + LOCK_LEASE_MS };
  const expiresAt = toMillis(lock.expiresAt);
  return expiresAt ? { token: lock.token, expiresAt } : null;
}

/** Whether a lock is still held by the same lease, unrenewed since it was read. */
export function isSameLockHolder(left: LockHolder, right: LockHolder) {
  return left.token === right.token && left.expiresAt === right.expiresAt;
}

/**
 * Starts measuring how long this browser has held a lease. Returns a function
 * giving the elapsed milliseconds as the larger of the wall clock and the
 * monotonic clock. The monotonic clock can pause while the computer sleeps, and
 * the wall clock can be set back; taking the larger means neither can make a
 * lease look younger than it is.
 */
export function startLeaseClock() {
  const wallStart = Date.now();
  const monotonicStart = performance.now();
  return () => Math.max(Date.now() - wallStart, performance.now() - monotonicStart);
}
