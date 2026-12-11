import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { extname, join } from 'node:path';
import { parse as parseYaml } from 'yaml';

// Link unfurlers (Slack, LinkedIn, messengers) read static HTML and don't run
// the app, and study URLs are otherwise served by the 404.html redirect. So the
// build writes one index.html per study carrying that study's preview tags.

export const SITE_PREVIEW = {
  title: 'Home | ReVISit',
  description: 'reVISit: Reproducible and Powerful Visualization User Studies',
  image: 'revisitAssets/social-card.png',
};

// Unfurlers don't render SVG, so an SVG study logo falls back to the site image.
const RASTER_IMAGE = new Set(['.png', '.jpg', '.jpeg', '.gif', '.webp']);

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

/** The preview for one study: its title and, if it is a raster image, its logo. */
export function studyPreview(config) {
  const title = config?.studyMetadata?.title;
  if (!title) return SITE_PREVIEW;
  const logoPath = config.uiConfig?.logoPath;
  const image = logoPath && RASTER_IMAGE.has(extname(logoPath).toLowerCase()) ? logoPath : SITE_PREVIEW.image;
  return { title, image };
}

function readStudyConfig(path) {
  const text = readFileSync(path, 'utf8');
  return /\.ya?ml$/i.test(path) ? parseYaml(text) : JSON.parse(text);
}

/** Adds preview tags to the built `index.html` and writes a tagged copy into each study folder. */
export function writeLinkPreviews(outDir, siteUrl, { noindex = false } = {}) {
  const template = readFileSync(join(outDir, 'index.html'), 'utf8');
  const { configsList, configs } = JSON.parse(readFileSync(join(outDir, 'global.json'), 'utf8'));

  configsList.forEach((studyId) => {
    let preview = SITE_PREVIEW;
    try {
      preview = studyPreview(readStudyConfig(join(outDir, configs[studyId].path)));
    } catch (error) {
      // A missing or broken config already fails in the app; it shouldn't block the deployment.
      console.warn(`Link preview for ${studyId} uses the site default: ${error.message}`);
    }
    mkdirSync(join(outDir, studyId), { recursive: true });
    const pageUrl = `${siteUrl}${encodeURIComponent(studyId)}/`;
    writeFileSync(join(outDir, studyId, 'index.html'), withPreviewTags(template, preview, siteUrl, { pageUrl, noindex }));
  });

  writeFileSync(join(outDir, 'index.html'), withPreviewTags(template, SITE_PREVIEW, siteUrl, { noindex }));
}
