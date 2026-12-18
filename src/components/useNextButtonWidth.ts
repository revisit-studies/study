import { useLayoutEffect, useRef, useState } from 'react';
import type { ResponseBlockLocation } from '../parser/types';

export function useNextButtonWidth(identifier: string, location?: ResponseBlockLocation) {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState<number>();

  useLayoutEffect(() => {
    const content = ref.current?.parentElement;
    if (location === 'sidebar' || !content) return undefined;

    // Measure the live trial's siblings, excluding nested stimuli such as startup previews.
    const blocks = [...content.querySelectorAll<HTMLElement>(':scope > .stimulus, :scope > .responseBlock-aboveStimulus, :scope > .responseBlock-belowStimulus')];
    if (blocks.length === 0) return undefined;

    const updateWidth = () => {
      const widths = blocks.flatMap((block) => {
        const bounds = block.getBoundingClientRect();
        // Empty response blocks still have a column width, but should not widen Next.
        return block.matches('.stimulus') || (block.childElementCount > 0 && bounds.height > 0)
          ? [bounds.width]
          : [];
      });
      setWidth(widths.length > 0 ? Math.max(...widths) : undefined);
    };

    updateWidth();
    const observer = new ResizeObserver(updateWidth);
    blocks.forEach((block) => observer.observe(block, { box: 'border-box' }));
    return () => observer.disconnect();
  }, [identifier, location]);

  return { ref, width };
}
