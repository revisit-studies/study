import {
  describe, expect, test, vi,
} from 'vitest';
import { memoizeValidator } from '../memoizeValidator';

describe('memoizeValidator', () => {
  test('builds nothing until first use, then reuses the result', () => {
    const create = vi.fn(() => ({ compiled: true }));
    const get = memoizeValidator(create);
    expect(create).not.toHaveBeenCalled();

    const first = get();

    expect(get()).toBe(first);
    expect(create).toHaveBeenCalledTimes(1);
  });
});
