import {
  describe, expect, test, vi,
} from 'vitest';
import { getRevisitWordmarkUrl, getStudyLogoUrl } from '../studyLogo';

vi.mock('../Prefix', () => ({ PREFIX: '/study/preview/' }));

describe('getStudyLogoUrl', () => {
  test('swaps the bundled wordmark for the compact mark under the deployment prefix', () => {
    expect(getStudyLogoUrl('revisitAssets/revisitLogoSquare.svg')).toBe('/study/preview/revisitAssets/favicon.svg');
  });

  test('preserves custom study logos and their fragments', () => {
    expect(getStudyLogoUrl('my-study/logo.svg#symbol')).toBe('/study/preview/my-study/logo.svg#symbol');
  });
});

describe('getRevisitWordmarkUrl', () => {
  test.each(['light', 'dark'] as const)('pins the wordmark to %s under the deployment prefix', (mode) => {
    expect(getRevisitWordmarkUrl(mode)).toBe(`/study/preview/revisitAssets/revisitLogoSquare.svg#${mode}`);
  });
});
