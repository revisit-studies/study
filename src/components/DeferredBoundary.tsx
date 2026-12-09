import {
  Component, ErrorInfo, ReactNode, Suspense,
} from 'react';
import {
  Alert, Button, Center, Loader, Text,
} from '@mantine/core';
import { StartupErrorScreen } from './StartupErrorScreen';
import { DeferredModuleLoadError, isDeferredModuleLoadError } from '../utils/deferredModules';

const reloadPage = () => window.location.reload();

export function DeferredLoadError({
  error,
  onReload = reloadPage,
}: {
  error: DeferredModuleLoadError;
  onReload?: () => void;
}) {
  return (
    <Alert color="red" title="This part of the page could not load" role="alert" m="md">
      <Text size="sm">
        {`ReVISit could not download ${error.moduleName}. This can happen after the site is updated. Reload the page and try again.`}
      </Text>
      <Button mt="sm" size="sm" onClick={onReload}>Reload</Button>
    </Alert>
  );
}

export function DeferredLoader() {
  return (
    <Center p="md">
      <Loader aria-label="Loading" />
    </Center>
  );
}

interface DeferredBoundaryProps {
  children: ReactNode;
  /** Shown while the deferred chunk downloads. */
  fallback?: ReactNode;
  /** `page` replaces the whole page with the startup error screen; `inline` shows an alert in place. */
  variant?: 'page' | 'inline';
  /** Places the inline error, for example inside the footer the deferred component would render. */
  renderError?: (error: ReactNode) => ReactNode;
  onReload?: () => void;
}

interface DeferredBoundaryState {
  error: unknown;
}

/**
 * Suspense boundary for a component loaded with `React.lazy` from `utils/deferredModules`.
 * A failed chunk download shows a recoverable error offering a reload; any other
 * error is rethrown to the nearest parent error boundary.
 */
export class DeferredBoundary extends Component<DeferredBoundaryProps, DeferredBoundaryState> {
  constructor(props: DeferredBoundaryProps) {
    super(props);
    this.state = { error: null };
  }

  static getDerivedStateFromError(error: unknown): DeferredBoundaryState {
    return { error };
  }

  componentDidCatch(error: unknown, errorInfo: ErrorInfo) {
    if (isDeferredModuleLoadError(error)) {
      console.error('Failed to load deferred module:', error, errorInfo);
    }
  }

  render() {
    const { error } = this.state;
    const {
      children, fallback, variant = 'inline', renderError = (content: ReactNode) => content, onReload = reloadPage,
    } = this.props;

    if (error) {
      if (!isDeferredModuleLoadError(error)) {
        throw error;
      }
      return variant === 'page'
        ? <StartupErrorScreen error={error} onReload={onReload} />
        : renderError(<DeferredLoadError error={error} onReload={onReload} />);
    }

    return (
      <Suspense fallback={fallback ?? <DeferredLoader />}>
        {children}
      </Suspense>
    );
  }
}
