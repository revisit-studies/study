import {
  StrictMode, useEffect, type HTMLAttributes, type ReactNode,
} from 'react';
import {
  render, act, cleanup, waitFor,
} from '@testing-library/react';
import {
  afterEach, beforeEach, describe, expect, test, vi,
} from 'vitest';
import { useRoutes } from 'react-router';
import {
  canResetParticipantSession, getShellUiState, getStartupErrorMessage, getStoredParticipantConfig, Shell, StudyLoadingOverlay,
} from '../Shell';
import type { ParsedConfig, StudyConfig } from '../../parser/types';
import { generateSequenceArray } from '../../utils/handleRandomSequences';
import { getStudyConfig, resolveConfigKey } from '../../utils/fetchConfig';
import { makeGlobalConfig, makeStudyConfig } from '../../tests/utils';
import { studyStoreCreator } from '../../store/store';
import { parseConditionParam } from '../../utils/handleConditionLogic';
import { parseStudyConfig } from '../../parser/parser';
import { InvalidBetweenSubjectsLinkError } from '../../utils/betweenSubjectsUrl';
import { RequestedFactorsUnavailableError, StageCapacityExceededError, StageOnlyDisabledConditionsHaveCapacityError } from '../../storage/engines/types';
import { useStudyColorMode } from '../AppThemeProvider';
import type { ParticipantMetadata } from '../../store/types';
import { StudyModuleLoadError } from '../../utils/studyModules';
import { clearStoredParticipantIds } from '../../storage/initialize';

// ── mutable state ─────────────────────────────────────────────────────────────

let mockStudyId = 'test-study';
let mockSystemColorMode: 'light' | 'dark' = 'light';
let mockSearchParams = new URLSearchParams();
let mockStorageEngine: Record<string, ReturnType<typeof vi.fn>> | null = null;
let routingMountCount = 0;
let routingUnmountCount = 0;
let startupErrorWasBlocked: boolean | undefined;

function RoutingMountProbe() {
  useEffect(() => {
    routingMountCount += 1;
    return () => {
      routingUnmountCount += 1;
    };
  }, []);

  return <div data-testid="routing" />;
}

// ── mocks ─────────────────────────────────────────────────────────────────────

vi.mock('../../routes/utils', () => ({
  useStudyId: () => mockStudyId,
}));

vi.mock('../../utils/fetchConfig', () => ({
  getStudyConfig: vi.fn().mockResolvedValue(null),
  resolveConfigKey: vi.fn(() => 'test-study'),
}));

vi.mock('../../storage/storageEngineHooks', () => ({
  useStorageEngine: () => ({ storageEngine: mockStorageEngine }),
}));

vi.mock('../AppThemeProvider', () => ({
  useStudyColorMode: vi.fn(),
  useAppColorMode: () => ({ colorMode: localStorage.getItem('revisit-user-color-mode') ?? 'light' }),
}));

const studyModuleMocks = vi.hoisted(() => ({ ensure: vi.fn(async () => undefined) }));
vi.mock('../../utils/studyModules', async (importOriginal) => ({
  ...(await importOriginal() as object),
  ensureStudyConfigModules: studyModuleMocks.ensure,
}));

vi.mock('../../utils/handleRandomSequences', () => ({
  generateSequenceArray: vi.fn().mockResolvedValue([{
    id: 'root', order: 'fixed', components: [], skip: [], orderPath: 'root',
  }]),
  isComponentInAllBetweenSubjectsAssignments: vi.fn(() => true),
}));

vi.mock('../../parser/parser', () => ({
  parseStudyConfig: vi.fn().mockResolvedValue({ components: {}, sequences: {} }),
}));

vi.mock('../../utils/handleConditionLogic', () => ({
  filterSequenceByCondition: vi.fn().mockReturnValue({
    id: 'root', order: 'fixed', components: [], skip: [], orderPath: 'root',
  }),
  parseConditionParam: vi.fn(() => []),
  resolveParticipantConditions: vi.fn(() => []),
}));

vi.mock('../../utils/encryptDecryptIndex', () => ({
  encryptIndex: vi.fn((x: number) => String(x)),
}));

vi.mock('../../storage/engines/utils/storageEngineHelpers', () => ({
  hash: vi.fn(() => 'abc123'),
}));

vi.mock('../../utils/getStaticAsset', () => ({
  getStaticAssetByPath: vi.fn(),
  getJsonAssetByPath: vi.fn(),
  rememberStartupAsset: vi.fn(),
}));

vi.mock('../ErrorLoadingConfig', () => ({
  ErrorLoadingConfig: () => <div data-testid="error-loading-config" />,
}));

vi.mock('../StartupErrorScreen', () => ({
  StartupErrorScreen: ({ onResetSession }: { onResetSession?: () => void }) => {
    useEffect(() => {
      // The real error screen focuses its heading in a passive effect.
      startupErrorWasBlocked = Boolean(document.querySelector('[role="alert"]')?.closest('[inert]'));
    }, []);
    return (
      <>
        <div role="alert">startup fallback</div>
        {onResetSession && <button type="button" onClick={onResetSession}>Start a new session</button>}
      </>
    );
  },
}));

vi.mock('../../storage/initialize', () => ({
  clearStoredParticipantIds: vi.fn().mockResolvedValue(undefined),
}));

vi.mock('../../ResourceNotFound', () => ({
  ResourceNotFound: ({ email }: { email?: string }) => <div data-testid="resource-not-found" data-email={email} />,
}));

vi.mock('../StepRenderer', () => ({
  StepRenderer: () => <div data-testid="step-renderer" />,
}));

vi.mock('../../controllers/ComponentController', () => ({
  ComponentController: () => <div data-testid="component-controller" />,
}));

vi.mock('../../utils/NavigateWithParams', () => ({
  NavigateWithParams: () => null,
}));

vi.mock('react-router', () => ({
  useRoutes: vi.fn(() => <div data-testid="routing" />),
  useHref: (to: string) => `/base${to}`,
  useSearchParams: () => [mockSearchParams, vi.fn()],
}));

vi.mock('@mantine/core', () => ({
  Anchor: ({ children, href }: { children: ReactNode; href?: string }) => <a href={href}>{children}</a>,
  Box: ({ children, ...props }: HTMLAttributes<HTMLDivElement>) => <div {...props}>{children}</div>,
  Button: ({ children, onClick }: { children: ReactNode; onClick?: () => void }) => (
    <button type="button" onClick={onClick}>{children}</button>
  ),
  Center: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  Code: ({ children }: { children: ReactNode }) => <pre>{children}</pre>,
  Image: ({ src }: { src: string }) => <img src={src} alt="" />,
  Loader: () => <div data-testid="startup-spinner" />,
  LoadingOverlay: ({ visible, loaderProps }: { visible: boolean; loaderProps?: { children?: ReactNode } }) => (
    visible ? <div data-testid="loading-overlay">{loaderProps?.children}</div> : null
  ),
  Notification: ({ children }: { children: ReactNode }) => <div data-testid="startup-preview-status">{children}</div>,
  Paper: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  Stack: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  Text: ({ children, ...props }: HTMLAttributes<HTMLParagraphElement>) => <p {...props}>{children}</p>,
  Title: ({ children }: { children: ReactNode }) => <h1>{children}</h1>,
}));

vi.mock('react-redux', () => ({
  Provider: ({ children }: { children: ReactNode }) => <div>{children}</div>,
}));

vi.mock('../../store/store', () => ({
  studyStoreCreator: vi.fn().mockResolvedValue({
    store: { getState: vi.fn(() => ({ config: { uiConfig: {} }, metadata: {} })), dispatch: vi.fn(), subscribe: vi.fn() },
    actions: {
      setMetadata: vi.fn((metadata) => ({ type: 'setMetadata', payload: metadata })),
      setParticipantCompleted: vi.fn((completed) => ({ type: 'setParticipantCompleted', payload: completed })),
      setModes: vi.fn((modes) => ({ type: 'setModes', payload: modes })),
    },
  }),
  StudyStoreContext: {
    Provider: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  },
}));

// ── fixtures ──────────────────────────────────────────────────────────────────

const globalConfig = makeGlobalConfig({
  configsList: ['test-study'],
  configs: { 'test-study': { path: 'test-study.json' } },
});

const mockActiveConfig: ParsedConfig<StudyConfig> = {
  ...makeStudyConfig(),
  errors: [],
  warnings: [],
};

const baseSession = {
  participantId: 'p1',
  participantConfigHash: 'abc123', // matches hash() mock default return
  searchParams: {},
  conditions: [],
  sequence: {
    id: 'root', order: 'fixed', components: [], skip: [], orderPath: 'root',
  },
  completed: false,
  answers: {},
  metadata: {
    language: 'en', userAgent: 'test', resolution: {}, ip: '',
  },
};

function setupThemeSession(colorMode: StudyConfig['uiConfig']['colorMode'], savedMetadata?: ParticipantMetadata) {
  const config = { ...mockActiveConfig, uiConfig: { ...mockActiveConfig.uiConfig, colorMode } };
  vi.mocked(getStudyConfig).mockResolvedValue(config);
  mockStorageEngine = {
    initializeStudyDb: vi.fn().mockResolvedValue(undefined),
    saveConfig: vi.fn().mockResolvedValue(undefined),
    getOrCreateSequenceArray: vi.fn().mockResolvedValue(['seq1']),
    getModes: vi.fn().mockResolvedValue({ developmentModeEnabled: false, dataSharingEnabled: false, dataCollectionEnabled: true }),
    initializeParticipantSession: vi.fn(async (_params, _config, metadata) => ({
      ...baseSession, metadata: savedMetadata ?? metadata,
    })),
    getAllConfigsFromHash: vi.fn().mockResolvedValue({ abc123: config }),
    getParticipantCompletionStatus: vi.fn().mockResolvedValue(false),
    isNewlyCreatedParticipant: vi.fn().mockReturnValue(false),
    getAdmissionModes: vi.fn().mockReturnValue(undefined),
    peekCurrentParticipantId: vi.fn().mockResolvedValue(undefined),
    updateParticipantMetadata: vi.fn().mockResolvedValue(undefined),
    isConnected: vi.fn().mockReturnValue(true),
    getEngine: vi.fn().mockReturnValue('firebase'),
  };
}

function makeStartupEngine() {
  return {
    initializeStudyDb: vi.fn().mockResolvedValue(undefined),
    saveConfig: vi.fn().mockResolvedValue(undefined),
    getOrCreateSequenceArray: vi.fn().mockResolvedValue(['seq1']),
    getModes: vi.fn().mockResolvedValue({ developmentModeEnabled: false, dataSharingEnabled: false, dataCollectionEnabled: true }),
    initializeParticipantSession: vi.fn().mockResolvedValue({ ...baseSession, metadata: { ip: '' } }),
    getParticipantCompletionStatus: vi.fn().mockResolvedValue(false),
    isNewlyCreatedParticipant: vi.fn().mockReturnValue(false),
    getAdmissionModes: vi.fn().mockReturnValue(undefined),
    updateParticipantMetadata: vi.fn().mockResolvedValue(undefined),
    peekCurrentParticipantId: vi.fn().mockResolvedValue(undefined),
    isConnected: vi.fn().mockReturnValue(true),
    getEngine: vi.fn().mockReturnValue('firebase'),
  };
}

// ── tests ─────────────────────────────────────────────────────────────────────

describe('Shell', () => {
  beforeEach(() => {
    vi.mocked(studyStoreCreator).mockImplementation(async (_id, config, _sequence, metadata) => ({
      store: {
        getState: () => ({ config, metadata }),
        dispatch: vi.fn(),
        subscribe: vi.fn(),
      },
      actions: { setMetadata: vi.fn(), setParticipantCompleted: vi.fn(), setModes: vi.fn() },
    }) as unknown as Awaited<ReturnType<typeof studyStoreCreator>>);
    mockStudyId = 'test-study';
    mockSystemColorMode = 'light';
    localStorage.removeItem('revisit-user-color-mode');
    vi.stubGlobal('matchMedia', vi.fn((query: string) => ({
      matches: query === '(prefers-color-scheme: dark)' && mockSystemColorMode === 'dark',
    })));
    mockSearchParams = new URLSearchParams();
    mockStorageEngine = null;
    routingMountCount = 0;
    routingUnmountCount = 0;
    startupErrorWasBlocked = undefined;
    vi.mocked(getStudyConfig).mockResolvedValue(null);
    vi.mocked(resolveConfigKey).mockReturnValue('test-study');
    vi.mocked(parseConditionParam).mockReturnValue([]);
    vi.mocked(useRoutes).mockReturnValue(<div data-testid="routing" />);
    // jsdom doesn't provide window.screen.orientation; stub it so Shell.tsx doesn't throw
    vi.stubGlobal('screen', {
      width: 1920,
      height: 1080,
      availWidth: 1920,
      availHeight: 1080,
      colorDepth: 24,
      pixelDepth: 24,
      orientation: { type: 'landscape-primary' },
    });
    // Always stub fetch so initializeUserStoreRouting never makes real network calls
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('network')));
  });

  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.clearAllMocks();
    vi.unstubAllGlobals();
    localStorage.removeItem('revisit-user-color-mode');
  });

  test.each([
    ['userPreference', 'dark'], ['light', 'light'], ['dark', 'dark'], [undefined, 'light'],
  ] as const)('captures %s once as %s and preserves it when IP metadata arrives', async (configuredMode, expectedMode) => {
    mockSystemColorMode = 'dark';
    setupThemeSession(configuredMode);
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify({ ip: '1.2.3.4' }))));
    const view = render(<Shell globalConfig={globalConfig} />);
    await waitFor(() => expect(mockStorageEngine!.updateParticipantMetadata).toHaveBeenCalledWith(
      expect.objectContaining({ colorMode: expectedMode, ip: '1.2.3.4' }),
    ));
    expect(mockStorageEngine!.initializeParticipantSession).toHaveBeenCalledWith({}, expect.anything(), expect.objectContaining({ colorMode: expectedMode }), undefined, expect.objectContaining({ sequenceArray: expect.any(Promise) }));
    await expect(mockStorageEngine!.initializeParticipantSession.mock.calls[0][4].sequenceArray).resolves.toEqual(['seq1']);
    mockSystemColorMode = 'light';
    view.rerender(<Shell globalConfig={globalConfig} />);
    expect(useStudyColorMode).toHaveBeenLastCalledWith(expectedMode);
    expect(mockStorageEngine!.initializeParticipantSession).toHaveBeenCalledTimes(1);
  });

  test.each(['light', 'dark'] as const)('uses system %s instead of the saved app preference', async (systemMode) => {
    mockSystemColorMode = systemMode;
    const appPreference = systemMode === 'dark' ? 'light' : 'dark';
    localStorage.setItem('revisit-user-color-mode', appPreference);
    setupThemeSession('userPreference');

    const view = render(<Shell globalConfig={globalConfig} />);

    await waitFor(() => expect(mockStorageEngine!.initializeParticipantSession).toHaveBeenCalledWith({}, expect.anything(), expect.objectContaining({ colorMode: systemMode }), undefined, expect.objectContaining({ sequenceArray: expect.any(Promise) })));
    await waitFor(() => expect(useStudyColorMode).toHaveBeenLastCalledWith(systemMode));
    expect(localStorage.getItem('revisit-user-color-mode')).toBe(appPreference);
    mockSystemColorMode = appPreference;
    localStorage.setItem('revisit-user-color-mode', systemMode);
    view.rerender(<Shell globalConfig={globalConfig} />);
    expect(useStudyColorMode).toHaveBeenLastCalledWith(systemMode);
    expect(mockStorageEngine!.initializeParticipantSession).toHaveBeenCalledTimes(1);
  });

  test.each([false, true])('uses the persisted participant mode on resume/replay (replay=%s)', async (isReplay) => {
    if (isReplay) mockSearchParams = new URLSearchParams('participantId=p1');
    setupThemeSession('userPreference', { ...baseSession.metadata, colorMode: 'dark' });
    render(<Shell globalConfig={globalConfig} />);
    await waitFor(() => expect(useStudyColorMode).toHaveBeenLastCalledWith('dark'));
    if (isReplay) {
      expect(fetch).not.toHaveBeenCalled();
    } else {
      // A resume with no recorded load time and no new IP does not rewrite the participant record.
      await waitFor(() => expect(fetch).toHaveBeenCalled());
      await new Promise((resolve) => { setTimeout(resolve, 20); });
    }
    expect(mockStorageEngine!.updateParticipantMetadata).not.toHaveBeenCalled();
  });

  test.each([true, false])('follows the modes admission acted on (collection enabled at admission: %s)', async (enabled) => {
    // A Study Designer changed data collection between Shell's read and admission.
    setupThemeSession('light');
    mockStorageEngine!.getModes.mockResolvedValue({ developmentModeEnabled: false, dataSharingEnabled: false, dataCollectionEnabled: !enabled });
    mockStorageEngine!.getAdmissionModes.mockReturnValue({ developmentModeEnabled: false, dataSharingEnabled: false, dataCollectionEnabled: enabled });
    const { getByTestId } = render(<Shell globalConfig={globalConfig} />);
    await waitFor(() => expect(getByTestId('routing')).toBeDefined());
    const participantStore = vi.mocked(studyStoreCreator).mock.calls.find((call) => call[6] === baseSession.participantId);
    expect(participantStore?.[5].dataCollectionEnabled).toBe(enabled);
    expect(mockStorageEngine!.getParticipantCompletionStatus).toHaveBeenCalledTimes(enabled ? 1 : 0);
    expect(mockStorageEngine!.getAdmissionModes).toHaveBeenCalledWith(baseSession.participantId);
  });

  test('records the phases of a new participant\'s load with the IP in one metadata write', async () => {
    setupThemeSession('light');
    mockStorageEngine!.isNewlyCreatedParticipant.mockReturnValue(true);
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify({ ip: '1.2.3.4' }))));
    render(<Shell globalConfig={globalConfig} />);
    await waitFor(() => expect(mockStorageEngine!.updateParticipantMetadata).toHaveBeenCalled());
    expect(mockStorageEngine!.updateParticipantMetadata).toHaveBeenCalledTimes(1);
    const [metadata] = mockStorageEngine!.updateParticipantMetadata.mock.calls[0];
    expect(metadata.ip).toBe('1.2.3.4');
    const timing = metadata.loadTiming;
    expect(timing).toMatchObject({ attempt: 0 });
    // Saving the config and loading the sequence array run in parallel, so only
    // the sequential phases have a fixed order.
    const phases = [timing.configLoadedMs, timing.storageReadyMs, timing.studyDatabaseReadyMs, timing.participantJoinedMs, timing.readyMs];
    [...phases, timing.configSavedMs, timing.sequenceArrayLoadedMs].forEach((phase) => expect(phase).toEqual(expect.any(Number)));
    expect(phases).toEqual([...phases].sort((left, right) => left - right));
    [timing.configSavedMs, timing.sequenceArrayLoadedMs].forEach((phase) => {
      expect(phase).toBeGreaterThanOrEqual(timing.studyDatabaseReadyMs);
      expect(phase).toBeLessThanOrEqual(timing.participantJoinedMs);
    });
  });

  test.each([
    ['the same IP', '1.2.3.4', undefined],
    ['no IP', '', undefined],
    ['a new IP', '5.6.7.8', '5.6.7.8'],
  ])('a returning participant\'s load with %s keeps the first load\'s timing and writes only a new IP', async (_label, fetchedIp, writtenIp) => {
    const firstLoad = { ...baseSession.metadata, ip: '1.2.3.4', loadTiming: { recordedAt: 1, readyMs: 900 } } as unknown as ParticipantMetadata;
    setupThemeSession('light', firstLoad);
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify({ ip: fetchedIp }))));
    const { queryByTestId } = render(<Shell globalConfig={globalConfig} />);
    await waitFor(() => expect(queryByTestId('study-loading-barrier')).toBeNull());
    await waitFor(() => expect(fetch).toHaveBeenCalled());
    if (writtenIp) {
      await waitFor(() => expect(mockStorageEngine!.updateParticipantMetadata).toHaveBeenCalledWith({ ...firstLoad, ip: writtenIp }));
    } else {
      // Each write replaces the whole participant record, so skip it when nothing changed.
      await new Promise((resolve) => { setTimeout(resolve, 20); });
      expect(mockStorageEngine!.updateParticipantMetadata).not.toHaveBeenCalled();
    }
  });

  test('a returning participant does not wait for the sequence array', async () => {
    vi.mocked(getStudyConfig).mockResolvedValue(mockActiveConfig);
    const engine = makeStartupEngine();
    // Never resolves: only reserving a new slot needs it.
    engine.getOrCreateSequenceArray.mockReturnValue(new Promise(() => {}));
    mockStorageEngine = engine;
    const { queryByTestId } = render(<Shell globalConfig={globalConfig} />);
    await waitFor(() => expect(queryByTestId('study-loading-barrier')).toBeNull());
    expect(engine.initializeParticipantSession).toHaveBeenCalledWith(
      expect.anything(),
      expect.anything(),
      expect.anything(),
      undefined,
      expect.objectContaining({ sequenceArray: expect.any(Promise) }),
    );
  });

  test('a failed sequence array download does not stop a returning participant', async () => {
    vi.mocked(getStudyConfig).mockResolvedValue(mockActiveConfig);
    const engine = makeStartupEngine();
    engine.getOrCreateSequenceArray.mockRejectedValue(new Error('storage unavailable'));
    mockStorageEngine = engine;
    const { queryByTestId, getByTestId } = render(<Shell globalConfig={globalConfig} />);
    await waitFor(() => expect(queryByTestId('study-loading-barrier')).toBeNull());
    expect(engine.initializeParticipantSession).toHaveBeenCalled();
    expect(getByTestId('study-interface').getAttribute('aria-busy')).toBe('false');
  });

  test('still checks completion for a participant created during this startup', async () => {
    vi.mocked(getStudyConfig).mockResolvedValue(mockActiveConfig);
    const engine = makeStartupEngine();
    engine.isNewlyCreatedParticipant.mockReturnValue(true);
    mockStorageEngine = engine;
    const { queryByTestId } = render(<Shell globalConfig={globalConfig} />);
    await waitFor(() => expect(queryByTestId('study-loading-barrier')).toBeNull());
    // Another tab can resume and finish the session before this check runs.
    expect(engine.getParticipantCompletionStatus).toHaveBeenCalledWith(baseSession.participantId);
  });

  test.each([false, true])('keeps the initial dark preference during startup recovery (disconnected=%s)', async (disconnected) => {
    const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      vi.stubEnv('VITE_STORAGE_ENGINE', 'firebase');
      mockSystemColorMode = 'dark';
      setupThemeSession('userPreference');
      mockStorageEngine!.initializeStudyDb.mockRejectedValue(new Error('db init failed'));
      mockStorageEngine!.isConnected.mockReturnValue(!disconnected);
      mockStorageEngine!.peekCurrentParticipantId = vi.fn().mockResolvedValue(undefined);

      const view = render(<Shell globalConfig={globalConfig} />);
      await waitFor(() => expect(studyStoreCreator).toHaveBeenCalled());
      expect(vi.mocked(studyStoreCreator).mock.calls[0][3].colorMode).toBe('dark');
      await waitFor(() => expect(useStudyColorMode).toHaveBeenLastCalledWith('dark'));
      mockSystemColorMode = 'light';
      view.rerender(<Shell globalConfig={globalConfig} />);
      expect(useStudyColorMode).toHaveBeenLastCalledWith('dark');
    } finally {
      consoleSpy.mockRestore();
      vi.unstubAllEnvs();
    }
  });

  test.each([
    ['dark', 'dark'], ['light', 'light'], ['userPreference', 'light'], [undefined, 'light'],
  ] as const)('uses historical %s for legacy replay without recording a new preference', async (configuredMode, expectedMode) => {
    mockSystemColorMode = 'dark';
    mockSearchParams = new URLSearchParams('participantId=p1');
    setupThemeSession(configuredMode, baseSession.metadata);
    render(<Shell globalConfig={globalConfig} />);
    await waitFor(() => expect(studyStoreCreator).toHaveBeenCalled());
    await waitFor(() => expect(useStudyColorMode).toHaveBeenLastCalledWith(expectedMode));
    expect(mockStorageEngine!.updateParticipantMetadata).not.toHaveBeenCalled();
  });

  test('applies config color mode and clears the old config when navigating to another study', async () => {
    vi.mocked(getStudyConfig).mockResolvedValue({
      ...mockActiveConfig,
      uiConfig: { ...mockActiveConfig.uiConfig, colorMode: 'dark' },
    });
    const view = render(<Shell globalConfig={globalConfig} />);
    await waitFor(() => expect(useStudyColorMode).toHaveBeenLastCalledWith('dark'));

    mockStudyId = 'another-study';
    vi.mocked(resolveConfigKey).mockReturnValue('another-study');
    vi.mocked(getStudyConfig).mockReturnValue(new Promise(() => {}));
    view.rerender(<Shell globalConfig={globalConfig} />);
    expect(useStudyColorMode).toHaveBeenLastCalledWith(undefined);
    expect(view.getByTestId('loading-overlay')).toBeDefined();
  });

  test('shows loading context only after startup remains pending for 1.5 seconds', () => {
    vi.useFakeTimers();

    const { getByTestId, getByRole, queryByRole } = render(<StudyLoadingOverlay visible />);

    expect(getByTestId('loading-overlay')).toBeDefined();
    expect(queryByRole('status')).toBeNull();

    act(() => vi.advanceTimersByTime(1499));
    expect(queryByRole('status')).toBeNull();

    act(() => vi.advanceTimersByTime(1));
    expect(getByRole('status').textContent).toBe('Loading your study. This may take a moment.');
    expect(getByRole('status').getAttribute('aria-live')).toBe('polite');
    expect(getByRole('status').getAttribute('aria-atomic')).toBe('true');
  });

  test.each([false, true])('blocks Firebase index failures outside development mode (resuming: %s)', async (resuming) => {
    const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      vi.stubEnv('VITE_STORAGE_ENGINE', 'firebase');
      if (resuming) mockSearchParams = new URLSearchParams('participantId=existing');
      setupThemeSession('light');
      const indexUrl = 'https://console.firebase.google.com/example';
      mockStorageEngine!.initializeParticipantSession.mockRejectedValue(new Error(`The query requires an index. ${indexUrl}`));
      mockStorageEngine!.peekCurrentParticipantId = vi.fn().mockResolvedValue(undefined);

      render(<Shell globalConfig={globalConfig} />);
      await waitFor(() => expect(vi.mocked(studyStoreCreator).mock.calls.some((args) => args[10]?.title === 'Failed to connect to the storage engine')).toBe(true));
      const storeArguments = vi.mocked(studyStoreCreator).mock.calls.find((args) => args[10]?.title === 'Failed to connect to the storage engine')!;
      expect(storeArguments[5]?.dataCollectionEnabled).toBe(false);
      expect(storeArguments[10]).toEqual({
        show: true,
        title: 'Failed to connect to the storage engine',
        message: resuming ? 'This study session could not be resumed.' : 'There was a problem loading the study.',
      });
      expect(storeArguments[10]?.message).not.toContain(indexUrl);
    } finally {
      consoleSpy.mockRestore();
      vi.unstubAllEnvs();
    }
  });

  test('explains Firebase index ownership and one-time project scope', () => {
    const message = getStartupErrorMessage(
      new Error('The query requires an index. You can create it here: https://console.firebase.google.com/example'),
    );

    expect(message).toContain('one-time setup for this Firebase project/database');
    expect(message).toContain('does not need to be repeated for each study');
    expect(message).toContain('study owner (Study Designer)');
    expect(message).toContain('https://console.firebase.google.com/example');
  });

  test('cancels the loading message when startup completes before the delay', () => {
    vi.useFakeTimers();
    const clearTimeoutSpy = vi.spyOn(window, 'clearTimeout');

    const { queryByRole, queryByTestId, rerender } = render(<StudyLoadingOverlay visible />);

    rerender(<StudyLoadingOverlay visible={false} />);
    act(() => vi.advanceTimersByTime(1500));

    expect(clearTimeoutSpy).toHaveBeenCalled();
    expect(queryByTestId('loading-overlay')).toBeNull();
    expect(queryByRole('status')).toBeNull();
  });

  test('removes loading context as soon as startup completes', () => {
    vi.useFakeTimers();

    const { getByRole, queryByRole, rerender } = render(<StudyLoadingOverlay visible />);

    act(() => vi.advanceTimersByTime(1500));
    expect(getByRole('status')).toBeDefined();

    rerender(<StudyLoadingOverlay visible={false} />);
    expect(queryByRole('status')).toBeNull();
  });

  test('shows a status pill over a ready preview that escalates with time and acknowledges blocked input', () => {
    vi.useFakeTimers();

    const {
      getByRole, getByTestId, queryByTestId, rerender,
    } = render(<StudyLoadingOverlay visible previewReady />);

    expect(queryByTestId('loading-overlay')).toBeNull();
    expect(getByTestId('study-loading-barrier').getAttribute('role')).toBeNull();
    expect(getByRole('status').textContent).toBe('Preparing your study…');
    act(() => vi.advanceTimersByTime(1500));
    expect(getByRole('status').textContent).toBe('Still preparing your study. This can take a few seconds.');
    rerender(<StudyLoadingOverlay visible previewReady blockedInputCount={1} />);
    expect(getByRole('status').textContent).toBe('Almost ready. Next will unlock in a moment.');
  });

  test('removes loading context once study content is ready while completion verification continues', () => {
    vi.useFakeTimers();

    const {
      getByRole, getByTestId, queryByRole, rerender,
    } = render(<StudyLoadingOverlay visible />);

    act(() => vi.advanceTimersByTime(1500));
    expect(getByRole('status')).toBeDefined();

    rerender(<StudyLoadingOverlay visible showMessage={false} />);

    expect(getByTestId('loading-overlay')).toBeDefined();
    expect(queryByRole('status')).toBeNull();
  });

  test('does not describe ready study content as still loading during completion verification', () => {
    expect(getShellUiState({
      isValidStudyId: true,
      hasRoutes: true,
      hasStore: true,
      isCompletionCheckResolved: false,
    })).toEqual({
      isLoading: true,
      showLoadingMessage: false,
    });
  });

  test('shows loading overlay when routes are not yet initialized', async () => {
    const { getByTestId } = await act(async () => render(<Shell globalConfig={globalConfig} />));
    expect(getByTestId('loading-overlay')).toBeDefined();
  });

  test('mounts the study interface behind an inert barrier while participant startup resolves once', async () => {
    vi.mocked(getStudyConfig).mockResolvedValue(mockActiveConfig);
    const pendingInitialization = new Promise<void>(() => {});

    mockStorageEngine = {
      initializeStudyDb: vi.fn(() => pendingInitialization),
    };

    const { getByTestId } = render(
      <StrictMode>
        <Shell globalConfig={globalConfig} />
      </StrictMode>,
    );

    await waitFor(() => expect(getByTestId('routing')).toBeDefined());
    expect(getByTestId('study-loading-barrier')).toBeDefined();
    expect(getByTestId('study-interface').getAttribute('aria-busy')).toBe('true');
    expect(getByTestId('study-interface').hasAttribute('inert')).toBe(true);
    expect(mockStorageEngine.initializeStudyDb).toHaveBeenCalledTimes(1);
    const preview = vi.mocked(studyStoreCreator).mock.calls[0];
    expect(preview[1].components).toEqual({});
    expect(preview[2].components).toEqual([]);
  });

  test('keeps the preview store mounted until participant completion is authoritative', async () => {
    vi.mocked(getStudyConfig).mockResolvedValue(mockActiveConfig);
    const pendingCompletion = new Promise<boolean>(() => {});
    mockStorageEngine = {
      initializeStudyDb: vi.fn().mockResolvedValue(undefined),
      saveConfig: vi.fn().mockResolvedValue(undefined),
      getOrCreateSequenceArray: vi.fn().mockResolvedValue(['seq1']),
      getModes: vi.fn().mockResolvedValue({
        developmentModeEnabled: false,
        dataSharingEnabled: false,
        dataCollectionEnabled: true,
      }),
      initializeParticipantSession: vi.fn().mockResolvedValue(baseSession),
      getParticipantCompletionStatus: vi.fn(() => pendingCompletion),
      isNewlyCreatedParticipant: vi.fn().mockReturnValue(false),
      getAdmissionModes: vi.fn().mockReturnValue(undefined),
      peekCurrentParticipantId: vi.fn().mockResolvedValue(undefined),
      getAllConfigsFromHash: vi.fn().mockResolvedValue({}),
      isConnected: vi.fn().mockReturnValue(true),
      getEngine: vi.fn().mockReturnValue('firebase'),
    };

    const { getByTestId } = render(<Shell globalConfig={globalConfig} />);

    await waitFor(() => expect(mockStorageEngine!.getParticipantCompletionStatus).toHaveBeenCalled());
    expect(getByTestId('study-loading-barrier')).toBeDefined();
    expect(getByTestId('study-interface').hasAttribute('inert')).toBe(true);
  });

  test('routes transient provider startup failures to blocking retry', async () => {
    vi.mocked(getStudyConfig).mockResolvedValue(mockActiveConfig);
    mockStorageEngine = {
      initializeStudyDb: vi.fn().mockRejectedValue(new Error('provider unavailable')),
      getModes: vi.fn().mockResolvedValue({
        developmentModeEnabled: false,
        dataSharingEnabled: false,
        dataCollectionEnabled: true,
      }),
      peekCurrentParticipantId: vi.fn().mockResolvedValue(undefined),
      isConnected: vi.fn().mockReturnValue(true),
      getEngine: vi.fn().mockReturnValue(import.meta.env.VITE_STORAGE_ENGINE),
    };
    vi.spyOn(console, 'error').mockImplementation(() => undefined);

    const { getByRole } = render(<Shell globalConfig={globalConfig} />);

    await waitFor(() => expect(getByRole('alert')).toBeDefined());
    await waitFor(() => expect(startupErrorWasBlocked).toBe(false));
    expect(vi.mocked(studyStoreCreator)).toHaveBeenCalledTimes(1);
  });

  test('shows startup fallback when study config loading rejects', async () => {
    const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => { });
    vi.mocked(getStudyConfig).mockRejectedValue(new Error('study config failed'));

    const { getByRole } = render(<Shell globalConfig={globalConfig} />);

    await waitFor(() => expect(getByRole('alert').textContent).toBe('startup fallback'));
    expect(consoleSpy).toHaveBeenCalledWith('Error loading study config:', expect.any(Error));
  });

  test('shows detailed config errors without initializing the participant store', async () => {
    vi.mocked(getStudyConfig).mockResolvedValue({
      errors: [{
        message: 'There was an issue validating your config file',
        instancePath: 'root',
        params: {},
        category: 'invalid-config',
      }],
      warnings: [],
    } as unknown as ParsedConfig<StudyConfig>);
    mockStorageEngine = {
      initializeStudyDb: vi.fn(),
    };

    const { getByTestId, getByText, queryByTestId } = render(
      <Shell globalConfig={globalConfig} />,
    );

    await waitFor(() => expect(getByTestId('error-loading-config')).toBeDefined());
    expect(getByText('Error loading config')).toBeDefined();
    expect(queryByTestId('loading-overlay')).toBeNull();
    expect(mockStorageEngine.initializeStudyDb).not.toHaveBeenCalled();
    expect(vi.mocked(studyStoreCreator)).not.toHaveBeenCalled();
  });

  test('shows ResourceNotFound for an invalid study ID', async () => {
    vi.mocked(resolveConfigKey).mockReturnValue(null);
    const { getByTestId } = await act(async () => render(<Shell globalConfig={globalConfig} />));
    expect(getByTestId('resource-not-found').getAttribute('data-email')).toBeNull();
  });

  test('__revisit-widget: canonicalStudyId returns routeStudyId', async () => {
    mockStudyId = '__revisit-widget';
    const { getByTestId } = await act(async () => render(<Shell globalConfig={globalConfig} />));
    // Widget is a valid study (isValidStudyId = true) but no activeConfig yet → loading
    expect(getByTestId('loading-overlay')).toBeDefined();
  });

  test('__revisit-widget: registers message listener, posts READY, handles CONFIG message', async () => {
    mockStudyId = '__revisit-widget';
    const addEventSpy = vi.spyOn(window, 'addEventListener');
    const postMessageSpy = vi.spyOn(window.parent, 'postMessage').mockImplementation(() => { });

    const { unmount } = await act(async () => render(<Shell globalConfig={globalConfig} />));

    expect(addEventSpy).toHaveBeenCalledWith('message', expect.any(Function));
    expect(postMessageSpy).toHaveBeenCalledWith({ type: 'revisitWidget/READY' }, '*');

    vi.mocked(parseStudyConfig).mockResolvedValueOnce(mockActiveConfig);
    // Dispatch CONFIG to cover the listener body
    await act(async () => {
      window.dispatchEvent(new MessageEvent('message', {
        data: { type: 'revisitWidget/CONFIG', payload: '{}' },
      }));
    });
    await waitFor(() => expect(vi.mocked(parseStudyConfig)).toHaveBeenCalled());

    // Unmount triggers cleanup (removeEventListener)
    unmount();

    addEventSpy.mockRestore();
    postMessageSpy.mockRestore();
  });

  test('happy path: initializeUserStoreRouting runs and renders study', async () => {
    vi.mocked(getStudyConfig).mockResolvedValue(mockActiveConfig);
    vi.mocked(useRoutes).mockReturnValue(<RoutingMountProbe />);
    let resolveStudyInitialization: (() => void) | undefined;
    const studyInitialization = new Promise<void>((resolve) => {
      resolveStudyInitialization = resolve;
    });

    mockStorageEngine = {
      initializeStudyDb: vi.fn(() => studyInitialization),
      saveConfig: vi.fn().mockResolvedValue(undefined),
      getOrCreateSequenceArray: vi.fn().mockResolvedValue(['seq1']),
      getModes: vi.fn().mockResolvedValue({ developmentModeEnabled: false, dataSharingEnabled: false, dataCollectionEnabled: true }),
      initializeParticipantSession: vi.fn().mockResolvedValue(baseSession),
      getParticipantCompletionStatus: vi.fn().mockResolvedValue(false),
      isNewlyCreatedParticipant: vi.fn().mockReturnValue(false),
      getAdmissionModes: vi.fn().mockReturnValue(undefined),
      peekCurrentParticipantId: vi.fn().mockResolvedValue(undefined),
      getAllConfigsFromHash: vi.fn().mockResolvedValue({}),
      isConnected: vi.fn().mockReturnValue(true),
      getEngine: vi.fn().mockReturnValue('firebase'),
    };

    const { queryByTestId, getByTestId } = render(<Shell globalConfig={globalConfig} />);
    await waitFor(() => expect(mockStorageEngine!.initializeStudyDb).toHaveBeenCalled(), { timeout: 3000 });
    await waitFor(() => expect(routingMountCount).toBe(1), { timeout: 3000 });
    await act(async () => resolveStudyInitialization?.());
    await waitFor(() => expect(vi.mocked(studyStoreCreator)).toHaveBeenCalled(), { timeout: 3000 });
    expect(mockStorageEngine.initializeParticipantSession).toHaveBeenCalledWith(
      expect.any(Object),
      mockActiveConfig,
      expect.any(Object),
      undefined,
      {
        modesDocument: {
          developmentModeEnabled: false,
          dataSharingEnabled: false,
          dataCollectionEnabled: true,
        },
        sequenceArray: expect.any(Promise),
      },
    );
    await expect(mockStorageEngine.initializeParticipantSession.mock.calls[0][4].sequenceArray).resolves.toEqual(['seq1']);
    await waitFor(() => expect(fetch).toHaveBeenCalled());
    await waitFor(() => expect(queryByTestId('study-loading-barrier')).toBeNull(), { timeout: 3000 });
    expect(getByTestId('study-interface').getAttribute('aria-busy')).toBe('false');
    expect(getByTestId('study-interface').hasAttribute('inert')).toBe(false);
    expect(routingMountCount).toBe(2);
    expect(routingUnmountCount).toBe(1);
  });

  test('keeps finalized participant state when data collection is disabled', async () => {
    vi.mocked(getStudyConfig).mockResolvedValue(mockActiveConfig);
    const engine = makeStartupEngine();
    engine.getModes.mockResolvedValue({ developmentModeEnabled: false, dataSharingEnabled: false, dataCollectionEnabled: false });
    engine.initializeParticipantSession.mockResolvedValue({ ...baseSession, finalized: true });
    mockStorageEngine = engine;
    const { queryByTestId } = render(<Shell globalConfig={globalConfig} />);
    await waitFor(() => expect(queryByTestId('study-loading-barrier')).toBeNull());
    const participantStore = await vi.mocked(studyStoreCreator).mock.results.at(-1)!.value;
    expect(participantStore.actions.setParticipantCompleted).toHaveBeenCalledWith(true);
  });

  test.each([false, true])('regression: does not refresh IP for a completed session with finalized=%s', async (finalized) => {
    vi.mocked(getStudyConfig).mockResolvedValue({ ...mockActiveConfig, globalVariables: { budget: { initialValue: 100 } } });
    const engine = makeStartupEngine();
    engine.initializeParticipantSession.mockResolvedValue({ ...baseSession, finalized });
    engine.getParticipantCompletionStatus.mockResolvedValue(!finalized);
    mockStorageEngine = engine;
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(JSON.stringify({ ip: '192.0.2.1' })));
    const { queryByTestId } = render(<Shell globalConfig={globalConfig} />);
    await waitFor(() => expect(queryByTestId('study-loading-barrier')).toBeNull());
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(engine.updateParticipantMetadata).not.toHaveBeenCalled();
  });

  test('regression: discards an IP lookup that resolves after participant completion', async () => {
    vi.mocked(getStudyConfig).mockResolvedValue(mockActiveConfig);
    const engine = makeStartupEngine();
    mockStorageEngine = engine;
    let resolveIp!: (response: Response) => void;
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(() => new Promise<Response>((resolve) => { resolveIp = resolve; }));
    render(<Shell globalConfig={globalConfig} />);
    await waitFor(() => expect(fetchSpy).toHaveBeenCalled());
    const participantStore = await vi.mocked(studyStoreCreator).mock.results.at(-1)!.value;
    const state = participantStore.store.getState();
    vi.spyOn(participantStore.store, 'getState').mockReturnValue({ ...state, completed: true });
    await act(async () => resolveIp(new Response(JSON.stringify({ ip: '192.0.2.1' }))));
    expect(engine.updateParticipantMetadata).not.toHaveBeenCalled();
    expect(participantStore.actions.setMetadata).not.toHaveBeenCalled();
  });

  test('regression: completed startup preserves saved conditions without syncing URL overrides', async () => {
    vi.mocked(getStudyConfig).mockResolvedValue(mockActiveConfig);
    mockSearchParams = new URLSearchParams('condition=other');
    vi.mocked(parseConditionParam).mockReturnValue(['other']);
    const engine = {
      ...makeStartupEngine(),
      updateParticipantSearchParams: vi.fn().mockResolvedValue(undefined),
      updateStudyCondition: vi.fn().mockResolvedValue(undefined),
    };
    engine.getModes.mockResolvedValue({ developmentModeEnabled: true, dataCollectionEnabled: true, dataSharingEnabled: false });
    engine.initializeParticipantSession.mockResolvedValue({ ...baseSession, finalized: true });
    mockStorageEngine = engine;
    const { queryByTestId } = render(<Shell globalConfig={globalConfig} />);
    await waitFor(() => expect(queryByTestId('study-loading-barrier')).toBeNull());
    expect(engine.updateParticipantSearchParams).not.toHaveBeenCalled();
    expect(engine.updateStudyCondition).not.toHaveBeenCalled();
  });

  test('waits for the study code a participant needs before building the study', async () => {
    vi.mocked(getStudyConfig).mockResolvedValue(mockActiveConfig);
    studyModuleMocks.ensure.mockClear();
    const engine = makeStartupEngine();
    mockStorageEngine = engine;
    const { queryByTestId } = render(<Shell globalConfig={globalConfig} />);
    await waitFor(() => expect(queryByTestId('study-loading-barrier')).toBeNull());
    expect(studyModuleMocks.ensure).toHaveBeenCalledTimes(1);
    expect(studyModuleMocks.ensure.mock.invocationCallOrder[0])
      .toBeLessThan(vi.mocked(studyStoreCreator).mock.invocationCallOrder.at(-1)!);
  });

  test('shows a startup error instead of a blank study when study code cannot be downloaded', async () => {
    const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.stubEnv('VITE_STORAGE_ENGINE', 'firebase');
    try {
      vi.mocked(getStudyConfig).mockResolvedValue(mockActiveConfig);
      studyModuleMocks.ensure.mockRejectedValueOnce(new StudyModuleLoadError(['my-study/assets/Chart.tsx']));
      mockStorageEngine = makeStartupEngine();
      const { findByRole } = render(<Shell globalConfig={globalConfig} />);
      expect((await findByRole('alert')).textContent).toBe('startup fallback');
    } finally {
      consoleSpy.mockRestore();
      vi.unstubAllEnvs();
    }
  });

  test('starts the config save, sequence and settings reads together', async () => {
    vi.mocked(getStudyConfig).mockResolvedValue(mockActiveConfig);
    const engine = makeStartupEngine();
    let finishSave!: (activated: boolean) => void;
    engine.saveConfig.mockImplementation(() => new Promise<boolean>((resolve) => { finishSave = resolve; }));
    mockStorageEngine = engine;
    const { queryByTestId } = render(<Shell globalConfig={globalConfig} />);
    await waitFor(() => expect(engine.saveConfig).toHaveBeenCalled());
    expect(engine.getOrCreateSequenceArray).toHaveBeenCalled();
    expect(engine.getModes).toHaveBeenCalledTimes(1);
    await act(async () => finishSave(false));
    await waitFor(() => expect(queryByTestId('study-loading-barrier')).toBeNull());
    // Settings read alongside an unchanged config are current.
    expect(engine.getModes).toHaveBeenCalledTimes(1);
  });

  test('re-reads settings after activating a changed config', async () => {
    vi.mocked(getStudyConfig).mockResolvedValue(mockActiveConfig);
    const engine = makeStartupEngine();
    engine.saveConfig.mockResolvedValue(true);
    engine.getModes
      .mockResolvedValueOnce({
        developmentModeEnabled: false, dataSharingEnabled: false, dataCollectionEnabled: true, stage: 'stale',
      })
      .mockResolvedValue({
        developmentModeEnabled: false, dataSharingEnabled: false, dataCollectionEnabled: true, stage: 'activated',
      });
    mockStorageEngine = engine;
    const { queryByTestId } = render(<Shell globalConfig={globalConfig} />);
    await waitFor(() => expect(queryByTestId('study-loading-barrier')).toBeNull());
    expect(engine.getModes).toHaveBeenCalledTimes(2);
    expect(engine.initializeParticipantSession.mock.calls[0][4]).toMatchObject({ modesDocument: { stage: 'activated' } });
  });

  test('does not start metadata work when completion resolves after unmount', async () => {
    vi.mocked(getStudyConfig).mockResolvedValue(mockActiveConfig);
    const engine = makeStartupEngine();
    let resolveCompletion!: (completed: boolean) => void;
    engine.getParticipantCompletionStatus.mockImplementation(() => new Promise<boolean>((resolve) => {
      resolveCompletion = resolve;
    }));
    mockStorageEngine = engine;
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    const { unmount } = render(<Shell globalConfig={globalConfig} />);
    await waitFor(() => expect(engine.getParticipantCompletionStatus).toHaveBeenCalled());
    unmount();
    await act(async () => resolveCompletion(false));
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(engine.updateParticipantMetadata).not.toHaveBeenCalled();
    fetchSpy.mockRestore();
  });

  test('does not write metadata when an IP request resolves after unmount', async () => {
    vi.mocked(getStudyConfig).mockResolvedValue(mockActiveConfig);
    const engine = makeStartupEngine();
    mockStorageEngine = engine;
    let resolveIp!: (response: Response) => void;
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(() => new Promise<Response>((resolve) => {
      resolveIp = resolve;
    }));
    const { unmount } = render(<Shell globalConfig={globalConfig} />);
    await waitFor(() => expect(fetchSpy).toHaveBeenCalled());
    unmount();
    await act(async () => resolveIp(new Response(JSON.stringify({ ip: '192.0.2.1' }))));
    expect(engine.updateParticipantMetadata).not.toHaveBeenCalled();
    fetchSpy.mockRestore();
  });

  test('initializes each replacement widget config once and releases the barrier', async () => {
    mockStudyId = '__revisit-widget';
    const engine = makeStartupEngine();
    engine.getModes.mockResolvedValue({ developmentModeEnabled: false, dataSharingEnabled: false, dataCollectionEnabled: false });
    mockStorageEngine = engine;
    const replacementConfig = { ...mockActiveConfig, studyMetadata: { ...mockActiveConfig.studyMetadata, title: 'Replacement' } };
    vi.mocked(parseStudyConfig).mockResolvedValueOnce(mockActiveConfig).mockResolvedValueOnce(replacementConfig);
    const { queryByTestId } = render(<StrictMode><Shell globalConfig={globalConfig} /></StrictMode>);
    const sendConfig = async () => act(async () => {
      window.dispatchEvent(new MessageEvent('message', { data: { type: 'revisitWidget/CONFIG', payload: '{}' } }));
    });
    await sendConfig();
    await waitFor(() => expect(engine.initializeParticipantSession).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(queryByTestId('study-loading-barrier')).toBeNull());
    await sendConfig();
    await waitFor(() => expect(engine.initializeParticipantSession).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(queryByTestId('study-loading-barrier')).toBeNull());
    expect(engine.saveConfig).toHaveBeenLastCalledWith(replacementConfig);
  });

  test.each(['p1', ''])('does not collect or overwrite participant metadata during replay (participantId=%s)', async (participantId) => {
    mockSearchParams = new URLSearchParams({ participantId });
    vi.mocked(getStudyConfig).mockResolvedValue(mockActiveConfig);

    mockStorageEngine = {
      initializeStudyDb: vi.fn().mockResolvedValue(undefined),
      saveConfig: vi.fn().mockResolvedValue(undefined),
      getOrCreateSequenceArray: vi.fn().mockResolvedValue(['seq1']),
      getModes: vi.fn().mockResolvedValue({ developmentModeEnabled: false, dataSharingEnabled: false, dataCollectionEnabled: true }),
      initializeParticipantSession: vi.fn().mockResolvedValue(baseSession),
      updateParticipantMetadata: vi.fn().mockResolvedValue(undefined),
      getParticipantCompletionStatus: vi.fn().mockResolvedValue(false),
      isNewlyCreatedParticipant: vi.fn().mockReturnValue(false),
      getAdmissionModes: vi.fn().mockReturnValue(undefined),
      peekCurrentParticipantId: vi.fn().mockResolvedValue(undefined),
      getAllConfigsFromHash: vi.fn().mockResolvedValue({}),
      isConnected: vi.fn().mockReturnValue(true),
      getEngine: vi.fn().mockReturnValue('firebase'),
    };

    render(<Shell globalConfig={globalConfig} />);
    await waitFor(() => expect(vi.mocked(studyStoreCreator)).toHaveBeenCalled(), { timeout: 3000 });
    await waitFor(() => expect(mockStorageEngine!.getParticipantCompletionStatus).toHaveBeenCalled());

    expect(fetch).not.toHaveBeenCalled();
    expect(mockStorageEngine.updateParticipantMetadata).not.toHaveBeenCalled();
  });

  test('passes the contact email to the unmatched-route fallback outside the study provider', async () => {
    vi.mocked(getStudyConfig).mockResolvedValue(mockActiveConfig);

    mockStorageEngine = {
      initializeStudyDb: vi.fn().mockResolvedValue(undefined),
      saveConfig: vi.fn().mockResolvedValue(undefined),
      getOrCreateSequenceArray: vi.fn().mockResolvedValue(['seq1']),
      getModes: vi.fn().mockResolvedValue({ developmentModeEnabled: false, dataSharingEnabled: false, dataCollectionEnabled: true }),
      initializeParticipantSession: vi.fn().mockResolvedValue(baseSession),
      getParticipantCompletionStatus: vi.fn().mockResolvedValue(false),
      isNewlyCreatedParticipant: vi.fn().mockReturnValue(false),
      getAdmissionModes: vi.fn().mockReturnValue(undefined),
      peekCurrentParticipantId: vi.fn().mockResolvedValue(undefined),
      getAllConfigsFromHash: vi.fn().mockResolvedValue({}),
      isConnected: vi.fn().mockReturnValue(true),
      getEngine: vi.fn().mockReturnValue('firebase'),
    };

    vi.mocked(useRoutes).mockReturnValue(null);
    const { getByTestId } = render(<Shell globalConfig={globalConfig} />);
    await waitFor(() => expect(mockStorageEngine!.initializeStudyDb).toHaveBeenCalled(), { timeout: 3000 });
    await waitFor(() => expect(getByTestId('resource-not-found').getAttribute('data-email'))
      .toBe(mockActiveConfig.uiConfig.contactEmail));
  });

  test('passes the canonical prepared array into participant startup', async () => {
    vi.mocked(getStudyConfig).mockResolvedValue(mockActiveConfig);

    mockStorageEngine = {
      initializeStudyDb: vi.fn().mockResolvedValue(undefined),
      saveConfig: vi.fn().mockResolvedValue(undefined),
      getOrCreateSequenceArray: vi.fn().mockResolvedValue(['saved-order']),
      getModes: vi.fn().mockResolvedValue({ developmentModeEnabled: false, dataSharingEnabled: false, dataCollectionEnabled: true }),
      initializeParticipantSession: vi.fn().mockResolvedValue(baseSession),
      getParticipantCompletionStatus: vi.fn().mockResolvedValue(false),
      isNewlyCreatedParticipant: vi.fn().mockReturnValue(false),
      getAdmissionModes: vi.fn().mockReturnValue(undefined),
      peekCurrentParticipantId: vi.fn().mockResolvedValue(undefined),
      getAllConfigsFromHash: vi.fn().mockResolvedValue({}),
      isConnected: vi.fn().mockReturnValue(true),
      getEngine: vi.fn().mockReturnValue('firebase'),
    };

    render(<Shell globalConfig={globalConfig} />);
    await waitFor(() => expect(mockStorageEngine!.initializeParticipantSession).toHaveBeenCalledWith({}, expect.anything(), expect.anything(), undefined, { modesDocument: expect.anything(), sequenceArray: expect.any(Promise) }));
    await expect(mockStorageEngine!.initializeParticipantSession.mock.calls[0][4].sequenceArray).resolves.toEqual(['saved-order']);
    expect(mockStorageEngine!.getOrCreateSequenceArray).toHaveBeenCalledWith(expect.any(String), expect.any(Function));
  });

  test('shows the study-full screen when the current stage is at capacity', async () => {
    const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => { });
    vi.mocked(getStudyConfig).mockResolvedValue(mockActiveConfig);
    mockStorageEngine = {
      initializeStudyDb: vi.fn().mockResolvedValue(undefined),
      saveConfig: vi.fn().mockResolvedValue(undefined),
      getOrCreateSequenceArray: vi.fn().mockResolvedValue(['seq1']),
      getModes: vi.fn().mockResolvedValue({ developmentModeEnabled: false, dataSharingEnabled: false, dataCollectionEnabled: true }),
      initializeParticipantSession: vi.fn().mockRejectedValue(new StageCapacityExceededError('LIMITED')),
      peekCurrentParticipantId: vi.fn().mockResolvedValue(undefined),
      isConnected: vi.fn().mockReturnValue(true),
      getEngine: vi.fn().mockReturnValue('firebase'),
    };

    const { getByText, queryByTestId } = render(<Shell globalConfig={globalConfig} />);

    await waitFor(() => expect(getByText('Study full')).toBeDefined(), { timeout: 3000 });
    expect(getByText(/no more participants can join the LIMITED stage/i)).toBeDefined();
    expect(queryByTestId('routing')).toBeNull();
    consoleSpy.mockRestore();
  });

  test.each([
    [new InvalidBetweenSubjectsLinkError('fontSize'), 'Invalid study link', /invalid value for the factor "fontSize"/],
    [new RequestedFactorsUnavailableError(), 'Enrollment unavailable', /no more participants can join with the factor values/i],
  ])('explains factor link enrollment errors', async (error, heading, message) => {
    const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => { });
    vi.mocked(getStudyConfig).mockResolvedValue(mockActiveConfig);
    mockStorageEngine = {
      ...makeStartupEngine(),
      initializeParticipantSession: vi.fn().mockRejectedValue(error),
    };
    const view = render(<Shell globalConfig={globalConfig} />);

    expect(await view.findByRole('heading', { name: heading })).toBeDefined();
    expect(view.getByText(message)).toBeDefined();
    expect(view.queryByTestId('routing')).toBeNull();
    consoleSpy.mockRestore();
  });

  test('explains when only disabled study versions have remaining capacity', async () => {
    const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => { });
    vi.mocked(getStudyConfig).mockResolvedValue(mockActiveConfig);
    mockStorageEngine = {
      initializeStudyDb: vi.fn().mockResolvedValue(undefined),
      saveConfig: vi.fn().mockResolvedValue(undefined),
      getOrCreateSequenceArray: vi.fn().mockResolvedValue(['seq1']),
      getModes: vi.fn().mockResolvedValue({ developmentModeEnabled: false, dataSharingEnabled: false, dataCollectionEnabled: true }),
      initializeParticipantSession: vi.fn().mockRejectedValue(new StageOnlyDisabledConditionsHaveCapacityError('LIMITED')),
      peekCurrentParticipantId: vi.fn().mockResolvedValue(undefined),
      isConnected: vi.fn().mockReturnValue(true),
      getEngine: vi.fn().mockReturnValue('firebase'),
    };

    const { getByText } = render(<Shell globalConfig={globalConfig} />);

    await waitFor(() => expect(getByText('Study full')).toBeDefined(), { timeout: 3000 });
    expect(getByText(/this study is full and cannot accept more participants/i)).toBeDefined();
    expect(getByText(/if you think you are seeing this page in error/i)).toBeDefined();
    expect(getByText(/study id: test-study/i)).toBeDefined();
    consoleSpy.mockRestore();
  });

  test('covers study condition update path', async () => {
    vi.mocked(getStudyConfig).mockResolvedValue(mockActiveConfig);
    vi.mocked(parseConditionParam).mockReturnValue(['condA']);

    mockStorageEngine = {
      initializeStudyDb: vi.fn().mockResolvedValue(undefined),
      saveConfig: vi.fn().mockResolvedValue(undefined),
      getOrCreateSequenceArray: vi.fn().mockResolvedValue(['seq1']),
      getModes: vi.fn().mockResolvedValue({ developmentModeEnabled: true, dataSharingEnabled: true, dataCollectionEnabled: true }),
      initializeParticipantSession: vi.fn().mockResolvedValue({
        ...baseSession,
        conditions: ['condA'],
        searchParams: { condition: 'condA' },
      }),
      updateParticipantSearchParams: vi.fn().mockResolvedValue(undefined),
      updateStudyCondition: vi.fn().mockResolvedValue(undefined),
      getParticipantCompletionStatus: vi.fn().mockResolvedValue(false),
      isNewlyCreatedParticipant: vi.fn().mockReturnValue(false),
      getAdmissionModes: vi.fn().mockReturnValue(undefined),
      peekCurrentParticipantId: vi.fn().mockResolvedValue(undefined),
      getAllConfigsFromHash: vi.fn().mockResolvedValue({}),
      isConnected: vi.fn().mockReturnValue(true),
      getEngine: vi.fn().mockReturnValue('firebase'),
    };

    render(<Shell globalConfig={globalConfig} />);
    await waitFor(() => expect(mockStorageEngine!.updateStudyCondition).toHaveBeenCalled(), { timeout: 3000 });
  });

  test('covers participantConfigHash mismatch → getAllConfigsFromHash', async () => {
    vi.mocked(getStudyConfig).mockResolvedValue(mockActiveConfig);

    mockStorageEngine = {
      initializeStudyDb: vi.fn().mockResolvedValue(undefined),
      saveConfig: vi.fn().mockResolvedValue(undefined),
      getOrCreateSequenceArray: vi.fn().mockResolvedValue(['seq1']),
      getModes: vi.fn().mockResolvedValue({ developmentModeEnabled: false, dataSharingEnabled: false, dataCollectionEnabled: true }),
      initializeParticipantSession: vi.fn().mockResolvedValue({
        ...baseSession,
        participantConfigHash: 'differentHash', // differs from hash() mock ('abc123')
      }),
      getParticipantCompletionStatus: vi.fn().mockResolvedValue(false),
      isNewlyCreatedParticipant: vi.fn().mockReturnValue(false),
      getAdmissionModes: vi.fn().mockReturnValue(undefined),
      peekCurrentParticipantId: vi.fn().mockResolvedValue(undefined),
      getAllConfigsFromHash: vi.fn().mockResolvedValue({ differentHash: mockActiveConfig }),
      isConnected: vi.fn().mockReturnValue(true),
      getEngine: vi.fn().mockReturnValue('firebase'),
    };

    render(<Shell globalConfig={globalConfig} />);
    await waitFor(() => expect(mockStorageEngine!.getAllConfigsFromHash).toHaveBeenCalled(), { timeout: 3000 });
  });

  test('covers catch block when initializeStudyDb rejects', async () => {
    const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => { });
    vi.mocked(getStudyConfig).mockResolvedValue(mockActiveConfig);

    mockStorageEngine = {
      initializeStudyDb: vi.fn().mockRejectedValue(new Error('db init failed')),
      isConnected: vi.fn().mockReturnValue(true),
      getEngine: vi.fn().mockReturnValue('firebase'),
      getModes: vi.fn().mockResolvedValue({ developmentModeEnabled: true, dataSharingEnabled: true, dataCollectionEnabled: true }),
      getParticipantCompletionStatus: vi.fn().mockResolvedValue(false),
      isNewlyCreatedParticipant: vi.fn().mockReturnValue(false),
      getAdmissionModes: vi.fn().mockReturnValue(undefined),
      peekCurrentParticipantId: vi.fn().mockResolvedValue(undefined),
    };

    render(<Shell globalConfig={globalConfig} />);
    await waitFor(() => expect(vi.mocked(studyStoreCreator)).toHaveBeenCalled(), { timeout: 3000 });

    consoleSpy.mockRestore();
  });

  test('shows startup fallback when participant-store recovery also fails', async () => {
    const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => { });
    vi.mocked(getStudyConfig).mockResolvedValue(mockActiveConfig);
    vi.mocked(studyStoreCreator)
      .mockResolvedValueOnce({
        store: { getState: vi.fn(), dispatch: vi.fn(), subscribe: vi.fn() },
        actions: {
          setMetadata: vi.fn(),
          setParticipantCompleted: vi.fn(),
          setModes: vi.fn(),
        },
      } as never)
      .mockRejectedValueOnce(new Error('fallback store failed'));

    mockStorageEngine = {
      initializeStudyDb: vi.fn().mockRejectedValue(new Error('participant init failed')),
      isConnected: vi.fn().mockReturnValue(true),
      getEngine: vi.fn().mockReturnValue('firebase'),
      getModes: vi.fn().mockResolvedValue({
        developmentModeEnabled: false,
        dataSharingEnabled: false,
        dataCollectionEnabled: true,
      }),
      peekCurrentParticipantId: vi.fn().mockResolvedValue(undefined),
    };

    const { getByRole } = render(<Shell globalConfig={globalConfig} />);

    await waitFor(() => expect(getByRole('alert').textContent).toBe('startup fallback'));
    expect(consoleSpy).toHaveBeenCalledWith(
      'Error initializing fallback study store:',
      expect.any(Error),
    );
  });

  describe('stale participant session config', () => {
    function makeStaleSessionEngine() {
      return {
        ...makeStartupEngine(),
        initializeParticipantSession: vi.fn().mockResolvedValue({
          ...baseSession,
          participantConfigHash: 'missingHash',
        }),
        // Cloud engines resolve a missing config object to {}.
        getAllConfigsFromHash: vi.fn().mockResolvedValue({ missingHash: {} }),
        // A connected, correctly configured engine, so the failure is not treated as a storage outage.
        getEngine: vi.fn().mockReturnValue(import.meta.env.VITE_STORAGE_ENGINE),
      };
    }

    test('shows a retryable startup error instead of crashing on a missing config', async () => {
      const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => { });
      vi.mocked(getStudyConfig).mockResolvedValue(mockActiveConfig);
      mockStorageEngine = makeStaleSessionEngine();

      const { getByRole, queryByRole } = render(<Shell globalConfig={globalConfig} />);

      await waitFor(() => expect(getByRole('alert').textContent).toBe('startup fallback'));
      expect(consoleSpy).toHaveBeenCalledWith(
        'Error initializing user store routing:',
        expect.objectContaining({ message: expect.stringContaining('missingHash') }),
      );
      // makeStartupEngine's study is not in development mode.
      expect(queryByRole('button', { name: 'Start a new session' })).toBeNull();
    });

    test('offers a session reset in development mode that clears both stores and reloads the study', async () => {
      vi.spyOn(console, 'error').mockImplementation(() => { });
      const locationMock = { href: '' };
      vi.stubGlobal('location', locationMock);
      vi.mocked(getStudyConfig).mockResolvedValue(mockActiveConfig);
      const engine = makeStaleSessionEngine();
      engine.getModes.mockResolvedValue({ developmentModeEnabled: true, dataSharingEnabled: false, dataCollectionEnabled: true });
      mockStorageEngine = engine;

      try {
        const { findByRole } = render(<Shell globalConfig={globalConfig} />);

        (await findByRole('button', { name: 'Start a new session' })).click();
        expect(vi.mocked(clearStoredParticipantIds)).toHaveBeenCalledWith(engine, 'test-study');
        await waitFor(() => expect(locationMock.href).toBe('/base/test-study'));
      } finally {
        vi.unstubAllGlobals();
      }
    });

    test('does not offer a session reset while viewing a specific participant', async () => {
      vi.spyOn(console, 'error').mockImplementation(() => { });
      vi.mocked(getStudyConfig).mockResolvedValue(mockActiveConfig);
      mockSearchParams = new URLSearchParams('participantId=p1');
      const engine = makeStaleSessionEngine();
      engine.getModes.mockResolvedValue({ developmentModeEnabled: true, dataSharingEnabled: false, dataCollectionEnabled: true });
      mockStorageEngine = engine;

      const { getByRole, queryByRole } = render(<Shell globalConfig={globalConfig} />);

      await waitFor(() => expect(getByRole('alert').textContent).toBe('startup fallback'));
      expect(queryByRole('button', { name: 'Start a new session' })).toBeNull();
    });
  });
});

describe('getStoredParticipantConfig', () => {
  test('returns a stored config with components and a sequence', () => {
    expect(getStoredParticipantConfig({ h: mockActiveConfig }, 'h')).toBe(mockActiveConfig);
  });

  test.each([
    ['missing', {}],
    ['null', { h: null }],
    ['empty (cloud engine not-found result)', { h: {} }],
    ['without components', { h: { ...mockActiveConfig, components: undefined } }],
  ])('throws a descriptive error when the config is %s', (_label, configs) => {
    expect(() => getStoredParticipantConfig(configs, 'h')).toThrow(/participant session \(h\) could not be loaded/);
  });
});

describe('canResetParticipantSession', () => {
  test('requires development mode and a participant startup error', () => {
    expect(canResetParticipantSession({ developmentModeEnabled: true, isParticipantStartupError: true })).toBe(true);
    expect(canResetParticipantSession({ developmentModeEnabled: false, isParticipantStartupError: true })).toBe(false);
    // Modes that could not be read count as production.
    expect(canResetParticipantSession({ isParticipantStartupError: true })).toBe(false);
    expect(canResetParticipantSession({ developmentModeEnabled: true, isParticipantStartupError: false })).toBe(false);
  });

  test('is never offered while viewing a specific participant', () => {
    expect(canResetParticipantSession({
      developmentModeEnabled: true, isParticipantStartupError: true, viewingParticipantId: 'p1',
    })).toBe(false);
  });
});

test('followup: runtime sequence warnings cannot mutate the saved config', async () => {
  const config = { ...mockActiveConfig, warnings: [] };
  vi.mocked(getStudyConfig).mockResolvedValue(config);
  const engine = makeStartupEngine();
  engine.getOrCreateSequenceArray.mockImplementation(async (_hash, generate) => generate());
  mockStorageEngine = engine;
  const generate = vi.mocked(generateSequenceArray).mockImplementationOnce((_config, warnings = []) => {
    warnings.push({
      message: 'runtime warning', instancePath: '/factors/', params: {}, category: 'sequence-validation',
    });
    return [];
  });
  render(<Shell globalConfig={globalConfig} />);
  await waitFor(() => expect(engine.initializeParticipantSession).toHaveBeenCalled());
  expect(config.warnings).toEqual([]);
  generate.mockRestore();
});
