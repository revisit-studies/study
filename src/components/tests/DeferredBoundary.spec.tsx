import { Component, ReactNode, lazy } from 'react';
import { MantineProvider } from '@mantine/core';
import {
  act, cleanup, render, screen,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {
  afterEach, beforeEach, describe, expect, test, vi,
} from 'vitest';
import { DeferredBoundary } from '../DeferredBoundary';
import { DeferredModuleLoadError, deferModule } from '../../utils/deferredModules';

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function Deferred() {
  return <p>Deferred content</p>;
}

class ParentBoundary extends Component<{ children: ReactNode }, { error: unknown }> {
  constructor(props: { children: ReactNode }) {
    super(props);
    this.state = { error: null };
  }

  static getDerivedStateFromError(error: unknown) {
    return { error };
  }

  render() {
    const { error } = this.state;
    return error ? <p>{`Parent caught: ${(error as Error).message}`}</p> : this.props.children;
  }
}

function renderWithTheme(ui: ReactNode) {
  return render(<MantineProvider>{ui}</MantineProvider>);
}

const chunkFailure = () => new TypeError('Failed to fetch dynamically imported module: /assets/Vega-old.js');

describe('DeferredBoundary', () => {
  beforeEach(() => {
    vi.stubGlobal('matchMedia', vi.fn().mockReturnValue({
      matches: false,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    }));
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  test('shows a loader while the chunk downloads, then the component', async () => {
    const chunk = deferred<{ default: typeof Deferred }>();
    const LazyDeferred = lazy(deferModule('the test component', () => chunk.promise));

    renderWithTheme(
      <DeferredBoundary>
        <LazyDeferred />
      </DeferredBoundary>,
    );

    expect(screen.getByLabelText('Loading')).toBeDefined();
    expect(screen.queryByText('Deferred content')).toBeNull();

    await act(async () => chunk.resolve({ default: Deferred }));

    expect(await screen.findByText('Deferred content')).toBeDefined();
    expect(screen.queryByLabelText('Loading')).toBeNull();
  });

  test('shows a custom fallback while loading', () => {
    const LazyDeferred = lazy(() => new Promise<{ default: typeof Deferred }>(() => {}));

    renderWithTheme(
      <DeferredBoundary fallback={<p>Loading analysis</p>}>
        <LazyDeferred />
      </DeferredBoundary>,
    );

    expect(screen.getByText('Loading analysis')).toBeDefined();
  });

  test('shows a recoverable inline error when the chunk fails to download', async () => {
    const user = userEvent.setup();
    const onReload = vi.fn();
    const LazyDeferred = lazy(deferModule('the Vega stimulus', () => Promise.reject(chunkFailure())));

    renderWithTheme(
      <>
        <p>Rest of the page</p>
        <DeferredBoundary onReload={onReload}>
          <LazyDeferred />
        </DeferredBoundary>
      </>,
    );

    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('This part of the page could not load');
    expect(alert.textContent).toContain('ReVISit could not download the Vega stimulus.');
    expect(screen.getByText('Rest of the page')).toBeDefined();

    await user.click(screen.getByRole('button', { name: 'Reload' }));
    expect(onReload).toHaveBeenCalledOnce();
  });

  test('places the inline error with renderError', async () => {
    const LazyDeferred = lazy(deferModule('the replay controls', () => Promise.reject(chunkFailure())));

    renderWithTheme(
      <DeferredBoundary renderError={(error) => <footer data-testid="footer">{error}</footer>}>
        <LazyDeferred />
      </DeferredBoundary>,
    );

    const footer = await screen.findByTestId('footer');
    expect(footer.textContent).toContain('ReVISit could not download the replay controls.');
  });

  test('uses the startup error screen for a page boundary', async () => {
    const user = userEvent.setup();
    const onReload = vi.fn();
    const LazyDeferred = lazy(deferModule('the analysis page', () => Promise.reject(chunkFailure())));

    renderWithTheme(
      <DeferredBoundary variant="page" onReload={onReload}>
        <LazyDeferred />
      </DeferredBoundary>,
    );

    expect(await screen.findByRole('heading', { name: 'ReVISit could not load' })).toBeDefined();
    await user.click(screen.getByRole('button', { name: 'Reload' }));
    expect(onReload).toHaveBeenCalledOnce();
  });

  test('passes errors other than failed downloads to the parent error boundary', async () => {
    function Broken(): ReactNode {
      throw new Error('render failure');
    }
    const LazyBroken = lazy(() => Promise.resolve({ default: Broken }));

    renderWithTheme(
      <ParentBoundary>
        <DeferredBoundary>
          <LazyBroken />
        </DeferredBoundary>
      </ParentBoundary>,
    );

    expect(await screen.findByText('Parent caught: render failure')).toBeDefined();
    expect(screen.queryByRole('button', { name: 'Reload' })).toBeNull();
  });

  test('logs failed downloads', async () => {
    const LazyDeferred = lazy(deferModule('the video stimulus', () => Promise.reject(chunkFailure())));

    renderWithTheme(
      <DeferredBoundary>
        <LazyDeferred />
      </DeferredBoundary>,
    );

    await screen.findByRole('alert');
    expect(console.error).toHaveBeenCalledWith(
      'Failed to load deferred module:',
      expect.any(DeferredModuleLoadError),
      expect.anything(),
    );
  });
});
