import { Component, ReactNode, Suspense } from 'react';
import { Center, Loader } from '@mantine/core';
import { StartupErrorScreen } from './StartupErrorScreen';
import { DeferredModuleLoadError } from '../utils/deferredModules';

/**
 * Renders a component from `deferredComponents.ts`: a loader while its chunk downloads, and the
 * startup error screen (with Reload) over the whole page if the download fails. Other errors go to the parent boundary.
 */
export class DeferredBoundary extends Component<{ children: ReactNode; fallback?: ReactNode }, { error: unknown }> {
  constructor(props: { children: ReactNode; fallback?: ReactNode }) {
    super(props);
    this.state = { error: null };
  }

  static getDerivedStateFromError(error: unknown) {
    return { error };
  }

  render() {
    const { error } = this.state;
    if (error) {
      if (!(error instanceof DeferredModuleLoadError)) throw error;
      // Cover the whole page: the boundary may sit in a small slot such as a stimulus, and the
      // participant must not continue past content that failed to load.
      return (
        <div style={{
          position: 'fixed', inset: 0, zIndex: 1000, overflow: 'auto', background: 'var(--mantine-color-body)',
        }}
        >
          <StartupErrorScreen error={error} />
        </div>
      );
    }

    return (
      <Suspense fallback={this.props.fallback ?? <Center p="md"><Loader aria-label="Loading" /></Center>}>
        {this.props.children}
      </Suspense>
    );
  }
}
