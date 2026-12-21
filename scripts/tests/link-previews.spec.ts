// @vitest-environment node
import {
  mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build as viteBuild } from 'vite';
import {
  afterEach, beforeEach, describe, expect, it, vi,
} from 'vitest';
import { getStaticAssetByPath } from '../../src/utils/getStaticAsset';
import { SITE_PREVIEW, writeLinkPreviews } from '../link-previews.mjs';

const SITE_URL = 'https://example.org/study/';
const VITE_CONFIG = fileURLToPath(new URL('../../vite.config.ts', import.meta.url));
let outDir: string;

const write = (file: string, content: string | Buffer) => {
  mkdirSync(path.dirname(path.join(outDir, file)), { recursive: true });
  writeFileSync(path.join(outDir, file), content);
};
const read = (file: string) => readFileSync(path.join(outDir, file), 'utf8');
const meta = (html: string, name: string) => html.match(new RegExp(`<meta (?:property|name)="${name}" content="([^"]*)"`))?.[1];

const canonical = (html: string) => html.match(/<link rel="canonical" href="([^"]*)"/)?.[1];

function build(configs: Record<string, [string, string]>, { siteUrl = SITE_URL, noindex = false } = {}) {
  write('index.html', '<html><head><title>ReVISit</title></head><body><div id="root"></div></body></html>');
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

afterEach(() => {
  vi.unstubAllGlobals();
  rmSync(outDir, { recursive: true, force: true });
});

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
      'logo-study': ['logo-study/config.json', JSON.stringify({ studyMetadata: { title: 'Bars & "lines" <chart>' }, uiConfig: { logoPath: 'logo-study/assets/logo.PNG' } })],
      'yaml-study': ['yaml-study/config.yaml', 'studyMetadata:\n  title: From YAML\nuiConfig:\n  logoPath: yaml-study/logo.jpg\n'],
    });
    const html = read('logo-study/index.html');
    expect(meta(html, 'og:title')).toBe('Bars &amp; &quot;lines&quot; &lt;chart&gt;');
    expect(meta(html, 'og:image')).toBe(`${SITE_URL}logo-study/assets/logo.PNG`);
    expect(meta(html, 'og:description')).toBeUndefined();
    expect(html.match(/og:title/g)).toHaveLength(1);
    expect(meta(read('yaml-study/index.html'), 'og:title')).toBe('From YAML');
  });

  it.each([
    ['Choosing between $$ and luxury', 'Choosing between $$ and luxury'],
    ['Compare $5 and $10', 'Compare $5 and $10'],
    ["How many $'s are there?", "How many $'s are there?"],
    ['Compare $& and luxury', 'Compare $&amp; and luxury'],
    ['Compare $` and luxury', 'Compare $` and luxury'],
  ])('preserves the title %j and a single application root', (title, escapedTitle) => {
    build({ literal: ['literal/config.json', JSON.stringify({ studyMetadata: { title } })] });
    const html = read('literal/index.html');
    expect(html.match(/id="root"/g)).toHaveLength(1);
    expect(meta(html, 'og:title')).toBe(escapedTitle);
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

describe('Vite link previews', () => {
  const buildProject = (copyPublicDir = true) => viteBuild({
    configFile: VITE_CONFIG,
    root: outDir,
    publicDir: 'study-files',
    logLevel: 'silent',
    build: { emptyOutDir: false, copyPublicDir },
  });
  const globalConfig = JSON.stringify({
    configsList: ['stimulus', 'ordinary'],
    configs: {
      stimulus: { path: 'stimulus/config.json' },
      ordinary: { path: 'ordinary/config.json' },
    },
  });
  const studyConfig = (title: string) => JSON.stringify({ studyMetadata: { title } });
  const rootStimulus = Buffer.from('<!doctype html>\r\n<title>Root stimulus</title>\r\n');
  const entryScript = (html: string) => html.match(/<script[^>]+src="([^"]+)"/)?.[1];

  beforeEach(() => {
    const appShell = readFileSync(new URL('../../index.html', import.meta.url), 'utf8');
    write('index.html', appShell.replace('/src/main.tsx', '/entry.js'));
    write('entry.js', 'document.body.dataset.build = "first";');
    write('study-files/stimulus/index.html', rootStimulus);
  });

  it('refreshes generated previews on a reused output while preserving copied stimuli', async () => {
    const assetStimulus = Buffer.from('<!doctype html>\n<title>Nested stimulus</title>\n');
    write('study-files/global.json', globalConfig);
    write('study-files/stimulus/config.json', studyConfig('Stimulus study'));
    write('study-files/ordinary/config.json', studyConfig('Before'));
    write('study-files/ordinary/assets/index.html', assetStimulus);

    await buildProject();

    const firstPreview = read('dist/ordinary/index.html');
    expect(meta(firstPreview, 'og:title')).toBe('Before');
    const firstScript = entryScript(firstPreview);
    expect(firstScript).toBeTruthy();
    expect(readFileSync(path.join(outDir, 'dist/stimulus/index.html'))).toEqual(rootStimulus);

    write('entry.js', 'document.body.dataset.build = "second";');
    write('study-files/ordinary/config.json', studyConfig('After'));
    await buildProject();

    const rootPage = read('dist/index.html');
    const secondPreview = read('dist/ordinary/index.html');
    expect(meta(rootPage, 'og:title')).toBe(SITE_PREVIEW.title);
    expect(meta(secondPreview, 'og:title')).toBe('After');
    expect(entryScript(secondPreview)).toBe(entryScript(rootPage));
    expect(entryScript(secondPreview)).not.toBe(firstScript);
    expect(readFileSync(path.join(outDir, 'dist/stimulus/index.html'))).toEqual(rootStimulus);
    expect(readFileSync(path.join(outDir, 'dist/ordinary/assets/index.html'))).toEqual(assetStimulus);

    vi.stubGlobal('fetch', vi.fn()
      .mockResolvedValueOnce(new Response(secondPreview))
      .mockResolvedValueOnce(new Response(read('dist/stimulus/index.html'))));
    await expect(getStaticAssetByPath('/ordinary/missing.html')).resolves.toBeUndefined();
    await expect(getStaticAssetByPath('/stimulus/index.html')).resolves.toBe(rootStimulus.toString('utf8'));
  });

  it('generates a preview when the configured public directory is not copied', async () => {
    write('dist/global.json', globalConfig);
    write('dist/stimulus/config.json', studyConfig('Stimulus study'));
    write('dist/ordinary/config.json', studyConfig('Ordinary study'));

    await buildProject(false);

    expect(meta(read('dist/stimulus/index.html'), 'og:title')).toBe('Stimulus study');
    expect(readFileSync(path.join(outDir, 'study-files/stimulus/index.html'))).toEqual(rootStimulus);
  });
});
