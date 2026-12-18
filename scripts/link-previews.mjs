import {
  existsSync, mkdirSync, readFileSync, writeFileSync,
} from 'node:fs';
import { extname, join } from 'node:path';
import { parse as parseYaml } from 'yaml';

// Link unfurlers (Slack, LinkedIn, messengers) read static HTML and don't run
// the app, and study URLs are otherwise served by the 404.html redirect. So the
// build writes a study's preview tags to index.html when that path is available.

export const SITE_PREVIEW = {
  title: 'Home | ReVISit',
  description: 'reVISit: Reproducible and Powerful Visualization User Studies',
  image: 'revisitAssets/social-card.png',
};

// Unfurlers don't render SVG, so an SVG study logo uses a raster file of the same
// name next to it (logo.svg -> logo.png), or the site image if there is none.
const RASTER_IMAGE = ['.png', '.jpg', '.jpeg', '.gif', '.webp'];

function escapeAttribute(value) {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

/**
 * Returns `html` with summary-card preview tags; `siteUrl` is the deployment root ending in `/`.
 * An indexable page with an absolute `pageUrl` declares it as its canonical URL; a noindex page asks
 * search engines to skip it.
 */
export function withPreviewTags(html, { title, description, image }, siteUrl, { pageUrl = siteUrl, noindex = false } = {}) {
  const canonicalUrl = !noindex && /^https?:\/\//.test(pageUrl) ? pageUrl : undefined;
  const tags = [
    ...(noindex ? [['name', 'robots', 'noindex']] : []),
    ...(canonicalUrl ? [['property', 'og:url', canonicalUrl]] : []),
    ['property', 'og:type', 'website'],
    ['property', 'og:title', title],
    ...(description ? [['property', 'og:description', description]] : []),
    ['property', 'og:image', `${siteUrl}${image}`],
    ['name', 'twitter:card', 'summary'],
  ].map(([key, name, content]) => `    <meta ${key}="${name}" content="${escapeAttribute(content)}" />`);
  if (canonicalUrl) tags.unshift(`    <link rel="canonical" href="${escapeAttribute(canonicalUrl)}" />`);
  return html.replace('</head>', `${tags.join('\n')}\n  </head>`);
}

/** The raster image to preview for `logoPath`: the logo itself, or the raster file next to an SVG logo. */
function rasterLogo(logoPath, exists) {
  const [assetPath] = logoPath.split(/[?#]/, 1);
  const extension = extname(assetPath).toLowerCase();
  if (RASTER_IMAGE.includes(extension)) return logoPath;
  if (extension !== '.svg') return undefined;
  const base = assetPath.slice(0, -extension.length);
  return RASTER_IMAGE.map((raster) => `${base}${raster}`).find(exists);
}

/**
 * The preview for one study: its title and a raster version of its logo.
 * `exists` reports whether a `public`-relative path is in the build.
 */
export function studyPreview(config, exists = () => false) {
  const title = config?.studyMetadata?.title;
  if (!title) return SITE_PREVIEW;
  const logoPath = config.uiConfig?.logoPath;
  return { title, image: (logoPath && rasterLogo(logoPath, exists)) || SITE_PREVIEW.image };
}

function readStudyConfig(path) {
  const text = readFileSync(path, 'utf8');
  return /\.ya?ml$/i.test(path) ? parseYaml(text) : JSON.parse(text);
}

/** Adds preview tags to the built `index.html` and to study folders without an `index.html`. */
export function writeLinkPreviews(outDir, siteUrl, { noindex = false } = {}) {
  const template = readFileSync(join(outDir, 'index.html'), 'utf8');
  const { configsList, configs } = JSON.parse(readFileSync(join(outDir, 'global.json'), 'utf8'));

  configsList.forEach((studyId) => {
    let preview = SITE_PREVIEW;
    try {
      preview = studyPreview(readStudyConfig(join(outDir, configs[studyId].path)), (file) => existsSync(join(outDir, file)));
    } catch (error) {
      // A missing or broken config already fails in the app; it shouldn't block the deployment.
      console.warn(`Link preview for ${studyId} uses the site default: ${error.message}`);
    }
    mkdirSync(join(outDir, studyId), { recursive: true });
    const pageUrl = `${siteUrl}${encodeURIComponent(studyId)}/`;
    try {
      writeFileSync(join(outDir, studyId, 'index.html'), withPreviewTags(template, preview, siteUrl, { pageUrl, noindex }), { flag: 'wx' });
    } catch (error) {
      // Vite may have already copied an HTML stimulus to this path from public/.
      if (error.code !== 'EEXIST') throw error;
    }
  });

  writeFileSync(join(outDir, 'index.html'), withPreviewTags(template, SITE_PREVIEW, siteUrl, { noindex }));
}
