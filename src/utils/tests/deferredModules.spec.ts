import { describe, expect, test } from 'vitest';
import {
  DeferredModuleLoadError, deferModule, isDeferredModuleLoadError, loadJsZip, loadYaml,
} from '../deferredModules';

describe('deferModule', () => {
  test('resolves with the loaded module', async () => {
    const module = { value: 42 };
    const load = deferModule('the test module', () => Promise.resolve(module));

    await expect(load()).resolves.toBe(module);
  });

  test('wraps a failed download in a DeferredModuleLoadError that names the module', async () => {
    const cause = new TypeError('Failed to fetch dynamically imported module');
    const load = deferModule('the test module', () => Promise.reject(cause));

    const error = await load().catch((e: unknown) => e);

    expect(error).toBeInstanceOf(DeferredModuleLoadError);
    expect(isDeferredModuleLoadError(error)).toBe(true);
    expect((error as DeferredModuleLoadError).moduleName).toBe('the test module');
    expect((error as DeferredModuleLoadError).message).toBe('Failed to load the test module');
    expect((error as DeferredModuleLoadError).cause).toBe(cause);
  });

  test('retries the import on each call after a failure', async () => {
    let attempts = 0;
    const load = deferModule('the test module', () => {
      attempts += 1;
      return attempts === 1 ? Promise.reject(new Error('offline')) : Promise.resolve('loaded');
    });

    await expect(load()).rejects.toBeInstanceOf(DeferredModuleLoadError);
    await expect(load()).resolves.toBe('loaded');
    expect(attempts).toBe(2);
  });

  test('does not classify other errors as failed downloads', () => {
    expect(isDeferredModuleLoadError(new Error('render failure'))).toBe(false);
    expect(isDeferredModuleLoadError('Failed to load')).toBe(false);
  });
});

describe('deferred utility modules', () => {
  test('load the zip and YAML libraries', async () => {
    const [{ default: JSZip }, { parseDocument }] = await Promise.all([loadJsZip(), loadYaml()]);

    expect(new JSZip().file('a.txt', 'a').file('a.txt')).not.toBeNull();
    expect(parseDocument('a: 1').toJSON()).toEqual({ a: 1 });
  });
});
