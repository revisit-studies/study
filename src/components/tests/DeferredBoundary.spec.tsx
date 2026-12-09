import { Component, ReactNode, lazy } from 'react';
import { MantineProvider } from '@mantine/core';
import {
  act, cleanup, render, screen,
} from '@testing-library/react';
import {
  afterEach, beforeEach, describe, expect, test, vi,
} from 'vitest';
import { DeferredBoundary } from '../DeferredBoundary';
import { deferModule } from '../../utils/deferredModules';

class ParentBoundary extends Component<{ children: ReactNode }, { error: unknown }> {
  constructor(props: { children: ReactNode }) {
    super(props);
    this.state = { error: null };
  }

  static getDerivedStateFromError(error: unknown) {
    return { error };
  }

  render() {
    return this.state.error ? <p>Parent caught the error</p> : this.props.children;
  }
}

describe('DeferredBoundary', () => {
  beforeEach(() => {
    vi.stubGlobal('matchMedia', vi.fn().mockReturnValue({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  test('shows a loader while the chunk downloads, then the component', async () => {
    type Chunk = { default: () => ReactNode };
    let resolveChunk: (chunk: Chunk) => void = () => {};
    const LazyContent = lazy(deferModule(() => new Promise<Chunk>((resolve) => { resolveChunk = resolve; })));
    render(<MantineProvider><DeferredBoundary><LazyContent /></DeferredBoundary></MantineProvider>);

    expect(screen.getByLabelText('Loading')).toBeDefined();
    await act(async () => resolveChunk({ default: () => <p>Deferred content</p> }));

    expect(screen.getByText('Deferred content')).toBeDefined();
  });

  test('offers a reload when the chunk fails to download', async () => {
    const reload = vi.fn();
    vi.stubGlobal('location', { ...window.location, reload });
    const LazyContent = lazy(deferModule(() => Promise.reject(new TypeError('Failed to fetch dynamically imported module'))));
    render(<MantineProvider><DeferredBoundary><LazyContent /></DeferredBoundary></MantineProvider>);

    expect(await screen.findByRole('heading', { name: 'ReVISit could not load' })).toBeDefined();
    screen.getByRole('button', { name: 'Reload' }).click();
    expect(reload).toHaveBeenCalledOnce();
  });

  test('passes render errors to the parent boundary', async () => {
    const LazyBroken = lazy(() => Promise.resolve({
      default: (): ReactNode => { throw new Error('render failure'); },
    }));
    render(<MantineProvider><ParentBoundary><DeferredBoundary><LazyBroken /></DeferredBoundary></ParentBoundary></MantineProvider>);

    expect(await screen.findByText('Parent caught the error')).toBeDefined();
  });
});
