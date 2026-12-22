// @vitest-environment node
import { readFileSync } from 'node:fs';
import {
  afterEach, describe, expect, test, vi,
} from 'vitest';
import { getJsonAssetByPath, getStaticAssetByPath } from '../getStaticAsset';

vi.mock('../Prefix', () => ({ PREFIX: '/prefix/' }));

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function mockFetch(text: string, status = 200) {
  vi.stubGlobal('fetch', vi.fn(() => Promise.resolve(new Response(text, { status }))));
}

describe('getStaticAssetByPath', () => {
  test('returns the response text for normal content', async () => {
    mockFetch('hello world');
    await expect(getStaticAssetByPath('/path/to/file.md')).resolves.toBe('hello world');
  });

  test.each(['/missing.md', '/missing.html'])('returns undefined when %s serves the current app shell', async (path) => {
    const appShell = readFileSync(new URL('../../../index.html', import.meta.url), 'utf8');
    mockFetch(appShell);
    await expect(getStaticAssetByPath(path)).resolves.toBeUndefined();
  });

  test('returns a real HTML stimulus unchanged', async () => {
    const html = readFileSync(new URL('../../../public/demo-html/assets/bar-chart-interaction.html', import.meta.url), 'utf8');
    mockFetch(html);
    await expect(getStaticAssetByPath('/demo-html/assets/bar-chart-interaction.html')).resolves.toBe(html);
  });

  test('accepts HTML that uses the old app title', async () => {
    const html = '<!doctype html><html><head><title>ReVISit</title></head><body>A study stimulus</body></html>';
    mockFetch(html);
    await expect(getStaticAssetByPath('/stimulus.html')).resolves.toBe(html);
  });

  test.each([404, 500])('returns undefined for HTTP %i even with a custom response body', async (status) => {
    mockFetch('<html><head></head><body>redirecting…</body></html>', status);
    await expect(getStaticAssetByPath('/missing')).resolves.toBeUndefined();
  });
});

describe('getJsonAssetByPath', () => {
  test('returns parsed JSON object', async () => {
    const payload = { $schema: 'vega', marks: [] };
    vi.stubGlobal('fetch', vi.fn(() => Promise.resolve({
      ok: true,
      json: () => Promise.resolve(payload),
    })));
    await expect(getJsonAssetByPath('chart.json')).resolves.toEqual(payload);
  });

  test('returns undefined and logs error when JSON is malformed', async () => {
    const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.stubGlobal('fetch', vi.fn(() => Promise.resolve({
      ok: true,
      json: () => Promise.reject(new Error('SyntaxError')),
    })));
    await expect(getJsonAssetByPath('bad.json')).resolves.toBeUndefined();
    expect(consoleSpy).toHaveBeenCalled();
  });

  test('prepends PREFIX to the requested path', async () => {
    const fetchSpy = vi.fn(() => Promise.resolve({ ok: true, json: () => Promise.resolve({}) }));
    vi.stubGlobal('fetch', fetchSpy);
    await getJsonAssetByPath('assets/data.json');
    expect(fetchSpy).toHaveBeenCalledWith('/prefix/assets/data.json');
  });

  test('returns undefined for an unsuccessful response even when the body is valid JSON', async () => {
    mockFetch('{"error":"Not found"}', 404);
    await expect(getJsonAssetByPath('missing.json')).resolves.toBeUndefined();
  });
});
