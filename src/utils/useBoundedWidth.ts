import { useLayoutEffect, useRef } from 'react';
import type { CSSProperties } from 'react';

/** Keep the styled box in its original containing block while bounding horizontal overflow. */
export function useBoundedWidth(style: CSSProperties) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const element = ref.current;
    const parent = element?.parentElement;
    if (!element || !parent) return undefined;
    const configuredMaxWidth = typeof style.maxWidth === 'number' ? `${style.maxWidth}px` : style.maxWidth ?? '';
    const configuredMinWidth = typeof style.minWidth === 'number' ? `${style.minWidth}px` : style.minWidth ?? '';
    let frame = 0;
    let appliedStyle = '';
    const update = () => {
      frame = 0;
      element.style.maxWidth = configuredMaxWidth;
      element.style.minWidth = configuredMinWidth;
      const parentStyle = getComputedStyle(parent);
      const available = parent.clientWidth - parseFloat(parentStyle.paddingLeft) - parseFloat(parentStyle.paddingRight);
      const naturalWidth = element.offsetWidth;
      if (naturalWidth > available && available >= 0) {
        const elementStyle = getComputedStyle(element);
        const boxInset = elementStyle.boxSizing === 'content-box'
          ? parseFloat(elementStyle.paddingLeft) + parseFloat(elementStyle.paddingRight)
            + parseFloat(elementStyle.borderLeftWidth) + parseFloat(elementStyle.borderRightWidth)
          : 0;
        element.style.minWidth = '0px';
        element.style.maxWidth = `${Math.max(0, available - boxInset)}px`;
      }
      appliedStyle = element.style.cssText;
    };
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(update);
    };
    const resize = typeof ResizeObserver === 'undefined' ? undefined : new ResizeObserver(schedule);
    resize?.observe(parent);
    resize?.observe(element);
    const content = new MutationObserver((records) => {
      if (records.some((record) => record.target !== element || record.attributeName !== 'style' || element.style.cssText !== appliedStyle)) schedule();
    });
    content.observe(element, {
      childList: true, subtree: true, characterData: true, attributes: true,
    });
    content.observe(document.head, {
      childList: true, subtree: true, characterData: true, attributes: true,
    });
    let ancestor: HTMLElement | null = parent;
    while (ancestor) {
      content.observe(ancestor, { attributes: true });
      ancestor = ancestor.parentElement;
    }
    document.addEventListener('load', schedule, true);
    const fonts = document.fonts;
    fonts?.addEventListener('loadingdone', schedule);
    const interactionEvents = ['pointerover', 'pointerout', 'pointerdown', 'pointerup', 'focusin', 'focusout', 'change'];
    interactionEvents.forEach((event) => element.addEventListener(event, schedule));
    update();
    return () => {
      cancelAnimationFrame(frame);
      resize?.disconnect();
      content.disconnect();
      document.removeEventListener('load', schedule, true);
      fonts?.removeEventListener('loadingdone', schedule);
      interactionEvents.forEach((event) => element.removeEventListener(event, schedule));
      element.style.maxWidth = configuredMaxWidth;
      element.style.minWidth = configuredMinWidth;
    };
  }, [style]);
  return ref;
}
