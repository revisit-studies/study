import { useEffect } from 'react';
import { act, cleanup, render } from '@testing-library/react';
import {
  afterEach, expect, test, vi,
} from 'vitest';
import { StartupInteractionProvider } from '../StartupContext';

function GlobalInput({ onInput }: { onInput: () => void }) {
  useEffect(() => {
    window.addEventListener('keydown', onInput, true);
    window.addEventListener('click', onInput, true);
    return () => {
      window.removeEventListener('keydown', onInput, true);
      window.removeEventListener('click', onInput, true);
    };
  }, [onInput]);
  return null;
}

afterEach(cleanup);

test('blocks global stimulus input through startup and reselection, then removes the barrier on unmount', () => {
  const onInput = vi.fn();
  const { rerender, unmount } = render(
    <StartupInteractionProvider value><GlobalInput onInput={onInput} /></StartupInteractionProvider>,
  );
  const dispatchInput = () => act(() => {
    window.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', cancelable: true }));
    window.dispatchEvent(new MouseEvent('click', { cancelable: true }));
  });
  dispatchInput();
  expect(onInput).not.toHaveBeenCalled();
  rerender(<StartupInteractionProvider value={false}><GlobalInput onInput={onInput} /></StartupInteractionProvider>);
  dispatchInput();
  expect(onInput).toHaveBeenCalledTimes(2);
  rerender(<StartupInteractionProvider value><GlobalInput onInput={onInput} /></StartupInteractionProvider>);
  dispatchInput();
  expect(onInput).toHaveBeenCalledTimes(2);
  unmount();
  expect(window.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', cancelable: true }))).toBe(true);
});

test('reports blocked clicks and key presses only while startup blocks input', () => {
  const onBlockedInput = vi.fn();
  const { rerender } = render(<StartupInteractionProvider value onBlockedInput={onBlockedInput}>{null}</StartupInteractionProvider>);
  act(() => {
    window.dispatchEvent(new MouseEvent('pointerdown', { cancelable: true }));
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', cancelable: true }));
    window.dispatchEvent(new MouseEvent('mousemove', { cancelable: true }));
  });
  expect(onBlockedInput).toHaveBeenCalledTimes(2);
  rerender(<StartupInteractionProvider value={false} onBlockedInput={onBlockedInput}>{null}</StartupInteractionProvider>);
  act(() => {
    window.dispatchEvent(new MouseEvent('pointerdown', { cancelable: true }));
  });
  expect(onBlockedInput).toHaveBeenCalledTimes(2);
});
