import { act, render, renderHook } from '@testing-library/react';
import {
  afterEach, describe, expect, test, vi,
} from 'vitest';
import { useFetchStylesheet } from '../fetchStylesheet';

vi.mock('../Prefix', () => ({ PREFIX: '/prefix/' }));

afterEach(() => {
  document.head.querySelectorAll('link[data-stylesheet-path]').forEach((el) => el.remove());
});

describe('useFetchStylesheet', () => {
  test('does nothing when stylesheetPath is undefined', () => {
    const before = document.head.querySelectorAll('link').length;
    renderHook(() => useFetchStylesheet(undefined));
    expect(document.head.querySelectorAll('link').length).toBe(before);
  });

  test('appends a link element with the prefixed href when path is provided', () => {
    renderHook(() => useFetchStylesheet('styles/theme.css'));
    const link = document.head.querySelector<HTMLLinkElement>('link[data-stylesheet-path="styles/theme.css"]');
    expect(link).toBeTruthy();
    expect(link?.rel).toBe('stylesheet');
    expect(link?.href).toContain('/prefix/styles/theme.css');
  });

  test('removes the link element when the hook unmounts', async () => {
    const { unmount } = renderHook(() => useFetchStylesheet('styles/remove-me.css'));
    expect(document.head.querySelector('link[data-stylesheet-path="styles/remove-me.css"]')).toBeTruthy();
    unmount();
    await act(async () => {});
    expect(document.head.querySelector('link[data-stylesheet-path="styles/remove-me.css"]')).toBeNull();
  });

  test('updates the link href when the path changes', async () => {
    const { rerender } = renderHook(({ path }: { path: string | undefined }) => useFetchStylesheet(path), {
      initialProps: { path: 'styles/v1.css' as string | undefined },
    });
    expect(document.head.querySelector('link[data-stylesheet-path="styles/v1.css"]')).toBeTruthy();

    rerender({ path: 'styles/v2.css' });
    await act(async () => {});
    expect(document.head.querySelector('link[data-stylesheet-path="styles/v1.css"]')).toBeNull();
    expect(document.head.querySelector('link[data-stylesheet-path="styles/v2.css"]')).toBeTruthy();
  });

  test('keeps one loaded link when a component replaces another that uses the same stylesheet', async () => {
    function Styled() {
      useFetchStylesheet('styles/shared.css');
      return null;
    }
    const view = render(<Styled key="preview" />);
    const link = document.head.querySelector('link[data-stylesheet-path="styles/shared.css"]');

    view.rerender(<Styled key="live" />);
    await act(async () => {});
    expect(document.head.querySelectorAll('link[data-stylesheet-path="styles/shared.css"]')).toHaveLength(1);
    expect(document.head.querySelector('link[data-stylesheet-path="styles/shared.css"]')).toBe(link);

    view.unmount();
    await act(async () => {});
    expect(document.head.querySelector('link[data-stylesheet-path="styles/shared.css"]')).toBeNull();
  });
});
