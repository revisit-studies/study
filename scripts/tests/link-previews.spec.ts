// @vitest-environment node
import {
  mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import {
  afterEach, beforeEach, describe, expect, it, vi,
} from 'vitest';
import { SITE_PREVIEW, writeLinkPreviews } from '../link-previews.mjs';

const SITE_URL = 'https://example.org/study/';
let outDir: string;

const write = (file: string, content: string) => {
  mkdirSync(path.dirname(path.join(outDir, file)), { recursive: true });
  writeFileSync(path.join(outDir, file), content);
};
const read = (file: string) => readFileSync(path.join(outDir, file), 'utf8');
const meta = (html: string, name: string) => html.match(new RegExp(`<meta (?:property|name)="${name}" content="([^"]*)"`))?.[1];

const canonical = (html: string) => html.match(/<link rel="canonical" href="([^"]*)"/)?.[1];

function build(configs: Record<string, [string, string]>, { siteUrl = SITE_URL, noindex = false } = {}) {
  write('index.html', '<html><head><title>ReVISit</title></head><body></body></html>');
  write('global.json', JSON.stringify({
    configsList: Object.keys(configs),
    configs: Object.fromEntries(Object.entries(configs).map(([id, [file]]) => [id, { path: file }])),
  }));
  Object.values(configs).forEach(([file, content]) => write(file, content));
  writeLinkPreviews(outDir, siteUrl, { noindex });
}

const study: Record<string, [string, string]> = { 'my study': ['my-study/config.json', JSON.stringify({ studyMetadata: { title: 'Study' } })] };

beforeEach(() => {
  outDir = mkdtempSync(path.join(tmpdir(), 'link-previews-'));
});

afterEach(() => rmSync(outDir, { recursive: true, force: true }));

describe('writeLinkPreviews', () => {
  it('gives the root page the site text and logo as a summary card', () => {
    build({});
    const html = read('index.html');
    expect(meta(html, 'og:title')).toBe(SITE_PREVIEW.title);
    expect(meta(html, 'og:description')).toBe(SITE_PREVIEW.description);
    expect(meta(html, 'og:image')).toBe(`${SITE_URL}${SITE_PREVIEW.image}`);
    expect(meta(html, 'twitter:card')).toBe('summary');
  });

  it('writes a page per study with its title and raster logo, from JSON or YAML', () => {
    build({
      'logo-study': ['logo-study/config.json', JSON.stringify({ studyMetadata: { title: 'Bars & "lines"' }, uiConfig: { logoPath: 'logo-study/assets/logo.PNG' } })],
      'yaml-study': ['yaml-study/config.yaml', 'studyMetadata:\n  title: From YAML\nuiConfig:\n  logoPath: yaml-study/logo.jpg\n'],
    });
    const html = read('logo-study/index.html');
    expect(meta(html, 'og:title')).toBe('Bars &amp; &quot;lines&quot;');
    expect(meta(html, 'og:image')).toBe(`${SITE_URL}logo-study/assets/logo.PNG`);
    expect(meta(html, 'og:description')).toBeUndefined();
    expect(html.match(/og:title/g)).toHaveLength(1);
    expect(meta(read('yaml-study/index.html'), 'og:title')).toBe('From YAML');
  });

  it('preserves copied HTML stimuli while generating previews at available paths', () => {
    const rootStimulus = '<!doctype html>\r\n<title>Root stimulus</title>\r\n';
    const assetStimulus = '<!doctype html>\n<title>Nested stimulus</title>\n';
    write('root-stimulus/index.html', rootStimulus);
    write('nested-stimulus/assets/index.html', assetStimulus);

    build({
      'root-stimulus': ['root-stimulus/config.json', JSON.stringify({ studyMetadata: { title: 'Root study' } })],
      'nested-stimulus': ['nested-stimulus/config.json', JSON.stringify({ studyMetadata: { title: 'Nested study' } })],
    });

    expect(meta(read('index.html'), 'og:title')).toBe(SITE_PREVIEW.title);
    expect(meta(read('nested-stimulus/index.html'), 'og:title')).toBe('Nested study');
    expect(read('nested-stimulus/assets/index.html')).toBe(assetStimulus);
    expect(read('root-stimulus/index.html')).toBe(rootStimulus);
  });

  it('uses the site logo when the study logo is an SVG without a raster copy', () => {
    build({ svg: ['svg/config.json', JSON.stringify({ studyMetadata: { title: 'SVG logo' }, uiConfig: { logoPath: 'revisitAssets/revisitLogoSquare.svg' } })] });
    expect(meta(read('svg/index.html'), 'og:image')).toBe(`${SITE_URL}${SITE_PREVIEW.image}`);
  });

  it.each(['', '#symbol', '?v=2'])('uses the raster file next to an SVG study logo (suffix: %j)', (suffix) => {
    write('svg/assets/logo.png', 'png');
    write('svg/assets/logo.jpg', 'jpg');
    build({ svg: ['svg/config.json', JSON.stringify({ studyMetadata: { title: 'SVG logo' }, uiConfig: { logoPath: `svg/assets/logo.SVG${suffix}` } })] });
    expect(meta(read('svg/index.html'), 'og:image')).toBe(`${SITE_URL}svg/assets/logo.png`);
  });

  it('uses the site logo for a logo that is neither raster nor SVG', () => {
    write('other/assets/logo.png', 'png');
    build({ other: ['other/config.json', JSON.stringify({ studyMetadata: { title: 'Other logo' }, uiConfig: { logoPath: 'other/assets/logo.ico' } })] });
    expect(meta(read('other/index.html'), 'og:image')).toBe(`${SITE_URL}${SITE_PREVIEW.image}`);
  });

  it('gives each page its own canonical URL so shared study links keep their address', () => {
    build(study);
    expect(canonical(read('index.html'))).toBe(SITE_URL);
    expect(meta(read('index.html'), 'og:url')).toBe(SITE_URL);
    expect(canonical(read('my study/index.html'))).toBe(`${SITE_URL}my%20study/`);
    expect(meta(read('my study/index.html'), 'og:url')).toBe(`${SITE_URL}my%20study/`);
    expect(meta(read('index.html'), 'robots')).toBeUndefined();
  });

  it('omits the canonical URL when the deployment URL is not absolute', () => {
    build(study, { siteUrl: '/study/' });
    expect(canonical(read('index.html'))).toBeUndefined();
    expect(meta(read('my study/index.html'), 'og:url')).toBeUndefined();
  });

  it('marks every page of a noindex deployment without a conflicting canonical URL', () => {
    build(study, { noindex: true });
    ['index.html', 'my study/index.html'].forEach((file) => {
      const html = read(file);
      expect(meta(html, 'robots')).toBe('noindex');
      expect(canonical(html)).toBeUndefined();
      expect(meta(html, 'og:url')).toBeUndefined();
    });
  });

  it('falls back to the site preview and warns when a config cannot be read', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    build({ broken: ['broken/config.json', '{ not json'] });
    expect(meta(read('broken/index.html'), 'og:title')).toBe(SITE_PREVIEW.title);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('broken'));
    warn.mockRestore();
  });
});
