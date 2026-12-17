import {
  afterEach, describe, expect, it, vi,
} from 'vitest';
import { onLateStyles } from '../lateStyles';

describe('onLateStyles', () => {
  afterEach(() => {
    document.head.innerHTML = '';
    delete (document as { fonts?: unknown }).fonts;
  });

  it('calls back when web fonts or stylesheets finish loading, until cleaned up', () => {
    const fonts = new EventTarget();
    Object.defineProperty(document, 'fonts', { value: fonts, configurable: true });
    const stylesheet = document.head.appendChild(Object.assign(document.createElement('link'), { rel: 'stylesheet' }));
    const icon = document.head.appendChild(Object.assign(document.createElement('link'), { rel: 'icon' }));
    const callback = vi.fn();

    const cleanup = onLateStyles(callback);
    fonts.dispatchEvent(new Event('loadingdone'));
    stylesheet.dispatchEvent(new Event('load'));
    icon.dispatchEvent(new Event('load'));
    expect(callback).toHaveBeenCalledTimes(2);

    cleanup();
    fonts.dispatchEvent(new Event('loadingdone'));
    stylesheet.dispatchEvent(new Event('load'));
    expect(callback).toHaveBeenCalledTimes(2);
  });
});
