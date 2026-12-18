import { MantineProvider } from '@mantine/core';
import { cleanup, render, waitFor } from '@testing-library/react';
import {
  afterEach, beforeEach, describe, expect, test, vi,
} from 'vitest';
import { GlobalConfigParser, getRequestedParticipantId } from '../GlobalConfigParser';
import { parseGlobalConfig } from '../parser/parser';
import { initializeStorageEngine } from '../storage/initialize';
import { makeGlobalConfig } from './utils';
import { useStudyStorageReady } from '../components/StartupContext';

const setStorageEngine = vi.fn();

test('uses the same participant ID precedence as Shell when selecting storage', () => {
  expect(getRequestedParticipantId('?participantId=new&id=old', 'id')).toBe('new');
  expect(getRequestedParticipantId('?id=custom', 'id')).toBe('custom');
  expect(getRequestedParticipantId('?participantId=&id=custom', 'id')).toBe('custom');
});

vi.mock('../parser/parser', () => ({
  parseGlobalConfig: vi.fn(),
  warmStudyConfigValidator: vi.fn(),
}));

vi.mock('../storage/initialize', () => ({
  initializeStorageEngine: vi.fn(),
}));

vi.mock('../storage/storageEngineHooks', () => ({
  useStorageEngine: () => ({
    storageEngine: undefined,
    setStorageEngine,
  }),
}));

vi.mock('../components/ConfigSwitcher', () => ({
  // Reports whether the landing page is told that storage is ready.
  ConfigSwitcher: () => <div data-testid="landing" data-storage-ready={String(useStudyStorageReady())} />,
}));

vi.mock('../components/Shell', () => ({
  Shell: () => null,
}));

vi.mock('../analysis/individualStudy/StudyAnalysisTabs', () => ({
  StudyAnalysisTabs: () => null,
}));

vi.mock('../ProtectedRoute', () => ({
  ProtectedRoute: ({ children }: { children: React.ReactNode }) => children,
}));

vi.mock('../Login', () => ({
  Login: () => null,
}));

vi.mock('../store/hooks/useAuth', () => ({
  AuthProvider: ({ children }: { children: React.ReactNode }) => children,
}));

vi.mock('../components/settings/GlobalSettings', () => ({
  GlobalSettings: () => null,
}));

vi.mock('../utils/NavigateWithParams', () => ({
  NavigateWithParams: () => null,
}));

vi.mock('../analysis/interface/AppHeader', () => ({
  AppHeader: () => null,
}));

vi.mock('../utils/PageTitle', () => ({
  PageTitle: () => null,
}));

describe('GlobalConfigParser startup failures', () => {
  beforeEach(() => {
    vi.stubGlobal('matchMedia', vi.fn().mockReturnValue({
      matches: false,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    }));
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
      text: vi.fn().mockResolvedValue('{}'),
    }));
    vi.mocked(parseGlobalConfig).mockReturnValue(makeGlobalConfig());
    vi.mocked(initializeStorageEngine).mockResolvedValue({} as never);
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  test('renders the landing page while storage is still being selected, so its skeleton replaces no overlay', async () => {
    // Storage initialization never settles in this test.
    vi.mocked(initializeStorageEngine).mockReturnValue(new Promise(() => {}));

    const { findByTestId, container } = render(
      <MantineProvider>
        <GlobalConfigParser />
      </MantineProvider>,
    );

    expect((await findByTestId('landing')).getAttribute('data-storage-ready')).toBe('false');
    expect(container.querySelector('.mantine-LoadingOverlay-root')).toBeNull();
  });

  test('shows the fallback when global-config parsing rejects', async () => {
    const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.mocked(parseGlobalConfig).mockRejectedValue(new Error('invalid global config'));

    const { getByRole } = render(
      <MantineProvider>
        <GlobalConfigParser />
      </MantineProvider>,
    );

    await waitFor(() => expect(getByRole('alert')).toBeDefined());
    expect(consoleSpy).toHaveBeenCalledWith('Error loading global config:', expect.any(Error));
  });

  test('shows the fallback when storage-engine initialization rejects', async () => {
    const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.mocked(initializeStorageEngine).mockRejectedValue(new Error('storage unavailable'));

    const { getByRole } = render(
      <MantineProvider>
        <GlobalConfigParser />
      </MantineProvider>,
    );

    await waitFor(() => expect(getByRole('alert')).toBeDefined());
    expect(consoleSpy).toHaveBeenCalledWith('Error initializing storage engine:', expect.any(Error));
  });
});
