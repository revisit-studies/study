import {
  afterEach, beforeEach, describe, expect, test, vi,
} from 'vitest';
import { downloadConfigFilesZip } from '../handleDownloadFiles';
import { DeferredModuleLoadError } from '../deferredModules';
import type * as DeferredModules from '../deferredModules';
import { showNotification } from '../notifications';
import { makeStudyConfig } from '../../tests/utils';

const zipLoader = vi.hoisted(() => ({ calls: 0, failure: null as unknown }));

vi.mock('../deferredModules', async (importOriginal) => {
  const actual = await importOriginal<typeof DeferredModules>();
  return {
    ...actual,
    loadJsZip: () => {
      zipLoader.calls += 1;
      return zipLoader.failure ? Promise.reject(zipLoader.failure) : actual.loadJsZip();
    },
  };
});

vi.mock('../notifications', () => ({
  showNotification: vi.fn(),
}));

describe('zip downloads load JSZip on demand', () => {
  let clickSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    zipLoader.calls = 0;
    zipLoader.failure = null;
    vi.mocked(showNotification).mockClear();
    URL.createObjectURL = vi.fn(() => 'blob:mock-object-url');
    URL.revokeObjectURL = vi.fn();
    clickSpy = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
  });

  afterEach(() => {
    clickSpy.mockRestore();
  });

  test('loads JSZip when a zip is requested', async () => {
    await downloadConfigFilesZip({ studyId: 'zip-study', configs: [{ hash: 'h1', config: makeStudyConfig() }], hashes: ['h1'] });

    expect(zipLoader.calls).toBe(1);
    expect(clickSpy).toHaveBeenCalledOnce();
    expect(showNotification).not.toHaveBeenCalled();
  });

  test('asks the user to reload when JSZip cannot be downloaded', async () => {
    const failure = new DeferredModuleLoadError('zip downloads', new TypeError('Failed to fetch dynamically imported module'));
    zipLoader.failure = failure;

    await expect(downloadConfigFilesZip({ studyId: 'zip-study', configs: [], hashes: ['h1'] })).rejects.toBe(failure);

    expect(clickSpy).not.toHaveBeenCalled();
    expect(showNotification).toHaveBeenCalledWith({
      title: 'Download failed',
      message: 'The zip download code could not be downloaded. This can happen after the site is updated. Reload the page and try again.',
      color: 'red',
    });
  });
});
