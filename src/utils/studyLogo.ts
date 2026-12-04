import { PREFIX } from './Prefix';

const REVISIT_WORDMARK = 'revisitAssets/revisitLogoSquare.svg';
const REVISIT_MARK = 'revisitAssets/favicon.svg';

/**
 * Study logos are shown at ~40px, where the bundled reVISit wordmark is illegible,
 * so swap it for the compact mark. Custom study logos are used as-is.
 */
export function getStudyLogoUrl(path: string) {
  return `${PREFIX}${path === REVISIT_WORDMARK ? REVISIT_MARK : path}`;
}

/**
 * The wordmark recolors itself with prefers-color-scheme, which only sees the system theme.
 * Pin it to the app's color mode so it follows the in-app toggle and study color modes.
 */
export function getRevisitWordmarkUrl(colorMode: 'light' | 'dark') {
  return `${PREFIX}${REVISIT_WORDMARK}#${colorMode}`;
}
