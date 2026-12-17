import {
  useCallback, useEffect, useRef, useState,
  type KeyboardEvent, type PointerEvent, type RefObject,
} from 'react';

export interface Position {
  x: number;
  y: number;
}

interface Size {
  width: number;
  height: number;
}

export const VIEWPORT_MARGIN = 8;
export const KEYBOARD_STEP = 10;

/** Keeps an element of the given size fully inside the viewport, with a small margin. */
export function clampPosition(position: Position, size: Size, viewport: Size, margin = VIEWPORT_MARGIN): Position {
  const maxX = Math.max(margin, viewport.width - size.width - margin);
  const maxY = Math.max(margin, viewport.height - size.height - margin);
  return {
    x: Math.min(Math.max(position.x, margin), maxX),
    y: Math.min(Math.max(position.y, margin), maxY),
  };
}

const KEYBOARD_OFFSETS: Record<string, Position> = {
  ArrowLeft: { x: -KEYBOARD_STEP, y: 0 },
  ArrowRight: { x: KEYBOARD_STEP, y: 0 },
  ArrowUp: { x: 0, y: -KEYBOARD_STEP },
  ArrowDown: { x: 0, y: KEYBOARD_STEP },
};

/**
 * Position state for a fixed-position element that is dragged by a handle.
 * Spread `handleProps` on the handle. Pointer drags that start on a button inside the handle are ignored.
 */
export function useDraggablePosition(elementRef: RefObject<HTMLElement | null>) {
  const [position, setPosition] = useState<Position | null>(null);
  const drag = useRef<{ pointerId: number; offsetX: number; offsetY: number } | null>(null);

  const clamp = useCallback((next: Position, size?: Size) => {
    const element = elementRef.current;
    return clampPosition(
      next,
      size ?? { width: element?.offsetWidth ?? 0, height: element?.offsetHeight ?? 0 },
      { width: window.innerWidth, height: window.innerHeight },
    );
  }, [elementRef]);

  useEffect(() => {
    const handleResize = () => setPosition((current) => (current ? clamp(current) : current));
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, [clamp]);

  const onPointerDown = useCallback((event: PointerEvent<HTMLElement>) => {
    const element = elementRef.current;
    if (event.button !== 0 || !element || (event.target as Element).closest('button')) {
      return;
    }
    const rect = element.getBoundingClientRect();
    drag.current = { pointerId: event.pointerId, offsetX: event.clientX - rect.left, offsetY: event.clientY - rect.top };
    event.currentTarget.setPointerCapture?.(event.pointerId);
    event.preventDefault();
  }, [elementRef]);

  const onPointerMove = useCallback((event: PointerEvent<HTMLElement>) => {
    const { current } = drag;
    if (!current || current.pointerId !== event.pointerId) {
      return;
    }
    setPosition(clamp({ x: event.clientX - current.offsetX, y: event.clientY - current.offsetY }));
  }, [clamp]);

  const endDrag = useCallback((event: PointerEvent<HTMLElement>) => {
    if (drag.current?.pointerId === event.pointerId) {
      drag.current = null;
    }
  }, []);

  const onKeyDown = useCallback((event: KeyboardEvent<HTMLElement>) => {
    const offset = KEYBOARD_OFFSETS[event.key];
    if (!offset || event.target !== event.currentTarget) {
      return;
    }
    event.preventDefault();
    setPosition((current) => (current ? clamp({ x: current.x + offset.x, y: current.y + offset.y }) : current));
  }, [clamp]);

  return {
    position,
    setPosition,
    clamp,
    handleProps: {
      onPointerDown,
      onPointerMove,
      onPointerUp: endDrag,
      onPointerCancel: endDrag,
      onKeyDown,
    },
  };
}
