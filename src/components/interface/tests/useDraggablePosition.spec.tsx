import { useRef } from 'react';
import {
  act, cleanup, fireEvent, render, renderHook, screen,
} from '@testing-library/react';
import {
  afterEach, beforeEach, describe, expect, test,
} from 'vitest';
import {
  clampPosition, KEYBOARD_STEP, useDraggablePosition, VIEWPORT_MARGIN,
} from '../useDraggablePosition';

const viewport = { width: 1000, height: 800 };
const size = { width: 200, height: 100 };

function DraggablePanel() {
  const ref = useRef<HTMLDivElement>(null);
  const { position, setPosition, handleProps } = useDraggablePosition(ref);
  return (
    <div ref={ref} data-testid="panel" data-x={position?.x} data-y={position?.y}>
      <div data-testid="handle" tabIndex={0} {...handleProps}>
        <button type="button" onClick={() => setPosition({ x: 100, y: 100 })}>Place</button>
      </div>
    </div>
  );
}

function setUpPanel() {
  render(<DraggablePanel />);
  const panel = screen.getByTestId('panel');
  Object.defineProperties(panel, {
    offsetWidth: { configurable: true, value: size.width },
    offsetHeight: { configurable: true, value: size.height },
  });
  panel.getBoundingClientRect = () => {
    const x = Number(panel.dataset.x ?? 0);
    const y = Number(panel.dataset.y ?? 0);
    return {
      x, y, left: x, top: y, right: x + size.width, bottom: y + size.height, width: size.width, height: size.height, toJSON: () => ({}),
    };
  };
  fireEvent.click(screen.getByRole('button', { name: 'Place' }));
  const read = () => ({ x: Number(panel.dataset.x), y: Number(panel.dataset.y) });
  return { handle: screen.getByTestId('handle'), read };
}

beforeEach(() => {
  Object.defineProperty(window, 'innerWidth', { configurable: true, value: viewport.width });
  Object.defineProperty(window, 'innerHeight', { configurable: true, value: viewport.height });
});

afterEach(() => {
  cleanup();
});

describe('clampPosition', () => {
  test('keeps a position that already fits', () => {
    expect(clampPosition({ x: 100, y: 50 }, size, viewport)).toEqual({ x: 100, y: 50 });
  });

  test('keeps the element inside every edge of the viewport', () => {
    expect(clampPosition({ x: -50, y: -50 }, size, viewport)).toEqual({ x: VIEWPORT_MARGIN, y: VIEWPORT_MARGIN });
    expect(clampPosition({ x: 5000, y: 5000 }, size, viewport)).toEqual({
      x: viewport.width - size.width - VIEWPORT_MARGIN,
      y: viewport.height - size.height - VIEWPORT_MARGIN,
    });
  });

  test('pins an element larger than the viewport to the top-left margin', () => {
    expect(clampPosition({ x: 300, y: 300 }, { width: 2000, height: 2000 }, viewport)).toEqual({ x: VIEWPORT_MARGIN, y: VIEWPORT_MARGIN });
  });
});

describe('useDraggablePosition', () => {
  test('starts without a position', () => {
    const { result } = renderHook(() => useDraggablePosition({ current: null }));
    expect(result.current.position).toBeNull();
  });

  test('drags by the grab offset and stops on release', () => {
    const { handle, read } = setUpPanel();

    fireEvent.pointerDown(handle, {
      pointerId: 1, button: 0, clientX: 120, clientY: 110,
    });
    fireEvent.pointerMove(handle, { pointerId: 1, clientX: 320, clientY: 260 });
    expect(read()).toEqual({ x: 300, y: 250 });

    fireEvent.pointerUp(handle, { pointerId: 1, clientX: 320, clientY: 260 });
    fireEvent.pointerMove(handle, { pointerId: 1, clientX: 600, clientY: 600 });
    expect(read()).toEqual({ x: 300, y: 250 });
  });

  test('keeps the panel inside the viewport while dragging', () => {
    const { handle, read } = setUpPanel();

    fireEvent.pointerDown(handle, {
      pointerId: 1, button: 0, clientX: 100, clientY: 100,
    });
    fireEvent.pointerMove(handle, { pointerId: 1, clientX: 5000, clientY: -500 });

    expect(read()).toEqual({ x: viewport.width - size.width - VIEWPORT_MARGIN, y: VIEWPORT_MARGIN });
  });

  test('ignores drags from other pointers, secondary buttons, and buttons inside the handle', () => {
    const { handle, read } = setUpPanel();

    fireEvent.pointerDown(handle, {
      pointerId: 1, button: 2, clientX: 100, clientY: 100,
    });
    fireEvent.pointerMove(handle, { pointerId: 1, clientX: 400, clientY: 400 });
    fireEvent.pointerDown(screen.getByRole('button', { name: 'Place' }), {
      pointerId: 1, button: 0, clientX: 100, clientY: 100,
    });
    fireEvent.pointerMove(handle, { pointerId: 1, clientX: 400, clientY: 400 });
    fireEvent.pointerDown(handle, {
      pointerId: 1, button: 0, clientX: 100, clientY: 100,
    });
    fireEvent.pointerMove(handle, { pointerId: 2, clientX: 400, clientY: 400 });

    expect(read()).toEqual({ x: 100, y: 100 });
  });

  test('moves with the arrow keys', () => {
    const { handle, read } = setUpPanel();

    fireEvent.keyDown(handle, { key: 'ArrowRight' });
    fireEvent.keyDown(handle, { key: 'ArrowDown' });
    expect(read()).toEqual({ x: 100 + KEYBOARD_STEP, y: 100 + KEYBOARD_STEP });

    fireEvent.keyDown(handle, { key: 'ArrowLeft' });
    fireEvent.keyDown(handle, { key: 'ArrowUp' });
    fireEvent.keyDown(handle, { key: 'Enter' });
    expect(read()).toEqual({ x: 100, y: 100 });
  });

  test('moves back inside the viewport when the window shrinks', () => {
    const { handle, read } = setUpPanel();
    fireEvent.pointerDown(handle, {
      pointerId: 1, button: 0, clientX: 100, clientY: 100,
    });
    fireEvent.pointerMove(handle, { pointerId: 1, clientX: 790, clientY: 690 });
    fireEvent.pointerUp(handle, { pointerId: 1 });
    expect(read()).toEqual({ x: 790, y: 690 });

    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 600 });
    Object.defineProperty(window, 'innerHeight', { configurable: true, value: 500 });
    act(() => { window.dispatchEvent(new Event('resize')); });

    expect(read()).toEqual({ x: 600 - size.width - VIEWPORT_MARGIN, y: 500 - size.height - VIEWPORT_MARGIN });
  });
});
