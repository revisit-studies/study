import { PREFIX } from './Prefix';

const REVISIT_WORDMARK = 'revisitAssets/revisitLogoSquare.svg';

/**
 * The wordmark recolors itself with prefers-color-scheme, which only sees the system theme.
 * Pin it to the app's color mode so it follows the in-app toggle and study color modes.
 */
export function getRevisitWordmarkUrl(colorMode: 'light' | 'dark') {
  return `${PREFIX}${REVISIT_WORDMARK}#${colorMode}`;
}

/** Pin the bundled reVISit wordmark to the study theme; custom study logos are used as-is. */
export function getStudyLogoUrl(path: string, colorMode: 'light' | 'dark') {
  return path === REVISIT_WORDMARK ? getRevisitWordmarkUrl(colorMode) : `${PREFIX}${path}`;
}
