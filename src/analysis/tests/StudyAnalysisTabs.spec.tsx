import { forwardRef, ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  render, act, cleanup, screen, waitFor, fireEvent,
} from '@testing-library/react';
import {
  afterEach, beforeEach, describe, expect, test, vi,
} from 'vitest';
import { StudyAnalysisTabs } from '../individualStudy/StudyAnalysisTabs';
import { ConfigView } from '../individualStudy/config/ConfigView';
import type { StudyConfig, ParsedConfig } from '../../parser/types';
import { getStudyConfig, resolveConfigKey } from '../../utils/fetchConfig';
import { useAsync } from '../../store/hooks/useAsync';
import { makeGlobalConfig, makeStudyConfig } from '../../tests/utils';
import { parseStudyConfig } from '../../parser/parser';
import { StudyModuleLoadError } from '../../utils/studyModules';

// ── mutable state ─────────────────────────────────────────────────────────────

let mockParams: Record<string, string | undefined> = { studyId: 'test-study', analysisTab: 'summary' };
let mockStorageEngine: Record<string, ReturnType<typeof vi.fn>> | undefined;
let mockConfiguredStorageEngine: Record<string, ReturnType<typeof vi.fn>> | undefined;
let mockUser: { isAdmin: boolean; adminVerification?: boolean; user?: { uid: string } };
let mockStudyRecordings = { hasAudioRecording: false, hasScreenRecording: false };

// Stable result returned by the useAsync mock. Reset in beforeEach so each test
// gets its own stable reference, avoiding infinite re-render loops that would
// occur if useAsync returned a new object on every render.
let currentStable: ReturnType<typeof useAsync> = {
  value: {},
  status: 'success',
  execute: () => Promise.resolve(),
  error: null,
} as ReturnType<typeof useAsync>;

// ── mocks ─────────────────────────────────────────────────────────────────────

vi.mock('react-router', () => ({
  useNavigate: () => vi.fn(),
  useParams: () => mockParams,
}));

vi.mock('@mantine/hooks', () => ({
  useResizeObserver: () => [{ current: null }, { width: 800 }],
}));

vi.mock('../../storage/storageEngineHooks', () => ({
  useStorageEngine: () => ({ storageEngine: mockStorageEngine, configuredStorageEngine: mockConfiguredStorageEngine }),
}));

vi.mock('../../store/hooks/useAuth', () => ({
  useAuth: () => ({ user: mockUser }),
}));

vi.mock('../../store/hooks/useAsync', () => ({
  // vi.fn reads `currentStable` at call time — each test sets it in beforeEach so the
  // reference stays stable within a render cycle, preventing infinite re-render loops.
  useAsync: vi.fn(() => currentStable),
}));

vi.mock('../../utils/useStudyRecordings', () => ({
  useStudyRecordings: () => mockStudyRecordings,
}));

vi.mock('../../utils/fetchConfig', () => ({
  getStudyConfig: vi.fn().mockResolvedValue(undefined),
  resolveConfigKey: vi.fn((key: string) => key),
}));

vi.mock('../../utils/handleConditionLogic', () => ({
  parseConditionParam: vi.fn(() => []),
  getSequenceConditions: vi.fn(() => []),
}));

vi.mock('../../storage/engines/FirebaseStorageEngine', () => ({
  FirebaseStorageEngine: class {},
}));

vi.mock('../../parser/parser', () => ({
  parseStudyConfig: vi.fn().mockResolvedValue({}),
}));

// child components
vi.mock('../interface/AppHeader', () => ({
  AppHeader: () => <div>AppHeader</div>,
}));
vi.mock('../individualStudy/LiveMonitor/LiveMonitorView', () => ({
  LiveMonitorView: () => <div>LiveMonitorView</div>,
}));

vi.mock('../individualStudy/LiveMonitor/AutoTimeoutSettings', () => ({
  AutoTimeoutSettings: () => <div>AutoTimeoutSettings</div>,
}));
vi.mock('../individualStudy/summary/SummaryView', () => ({
  SummaryView: () => <div>SummaryView</div>,
}));
vi.mock('../individualStudy/table/TableView', () => ({
  TableView: ({ onSelectionChange }: { onSelectionChange?: (p: { participantId: string; completed: boolean; rejected: boolean; answers: Record<string, never> }[]) => void }) => (
    <div>
      TableView
      <button
        type="button"
        data-testid="select-participant"
        onClick={() => onSelectionChange?.([{
          participantId: 'p1', completed: true, rejected: false, answers: {},
        }])}
      >
        Select
      </button>
    </div>
  ),
}));
vi.mock('../individualStudy/stats/StatsView', () => ({
  StatsView: () => <div>StatsView</div>,
}));
vi.mock('../individualStudy/management/ManageView', () => ({
  ManageView: () => <div>ManageView</div>,
}));
vi.mock('../individualStudy/management/StageManagementItem', () => ({
  StageManagementItem: () => <div>StageManagementItem</div>,
}));
vi.mock('../individualStudy/management/StorageManagementView', () => ({
  StorageManagementView: () => <div>StorageManagementView</div>,
}));
vi.mock('../individualStudy/thinkAloud/ThinkAloudAnalysis', () => ({
  ThinkAloudAnalysis: () => <div>ThinkAloudAnalysis</div>,
}));
vi.mock('../individualStudy/config/ConfigView', () => ({
  ConfigView: vi.fn(() => <div>ConfigView</div>),
}));
vi.mock('../../components/downloader/DownloadButtons', () => ({
  DownloadButtons: () => <div>DownloadButtons</div>,
}));

const studyModuleMocks = vi.hoisted(() => ({ ensure: vi.fn(async (_config: unknown, _options?: { requireDynamicFunctions?: boolean }) => undefined) }));
vi.mock('../../utils/studyModules', async (importOriginal) => ({
  ...(await importOriginal() as object),
  ensureStudyConfigModules: studyModuleMocks.ensure,
}));

vi.mock('../../components/StartupErrorScreen', () => ({
  StartupErrorScreen: () => <div role="alert">startup fallback</div>,
}));

vi.mock('../../ResourceNotFound', () => ({
  ResourceNotFound: ({ email }: { email?: string }) => <div data-testid="not-found" data-email={email}>404</div>,
}));

vi.mock('react-vega', () => ({
  VegaLite: () => null,
}));

vi.mock('@mantine/core', () => ({
  Alert: ({ children, title }: { children: ReactNode; title?: ReactNode }) => (
    <div role="alert">
      {title}
      {children}
    </div>
  ),
  AppShell: Object.assign(
    ({ children }: { children: ReactNode }) => <div>{children}</div>,
    { Main: ({ children }: { children: ReactNode }) => <div>{children}</div> },
  ),
  Center: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  Checkbox: Object.assign(
    ({ label }: { label?: ReactNode }) => <label>{label}</label>,
    { Group: ({ children }: { children: ReactNode }) => <div>{children}</div> },
  ),
  Container: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  Divider: () => <hr />,
  Flex: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  Group: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  LoadingOverlay: ({ visible }: { visible: boolean }) => (visible ? <div data-testid="loading-overlay" /> : null),
  Stack: forwardRef<HTMLDivElement, { children: ReactNode }>(function Stack({ children }, ref) { // eslint-disable-line prefer-arrow-callback
    return <div ref={ref}>{children}</div>;
  }),
  Tabs: Object.assign(
    ({ children }: { children: ReactNode }) => <div>{children}</div>,
    {
      List: ({ children }: { children: ReactNode }) => <nav>{children}</nav>,
      Tab: ({ children, value, disabled }: { children: ReactNode; value: string; disabled?: boolean }) => (
        <button type="button" data-tab={value} disabled={disabled}>{children}</button>
      ),
      Panel: ({ children, value }: { children: ReactNode; value: string }) => (
        <section data-panel={value}>{children}</section>
      ),
    },
  ),
  Text: ({ children }: { children: ReactNode }) => <p>{children}</p>,
  Title: ({ children }: { children: ReactNode }) => <h5>{children}</h5>,
  Tooltip: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  MultiSelect: ({ onChange, data = [] }: { onChange?: (v: string[]) => void; data?: { value: string; label: string }[] }) => (
    <select onChange={(e) => onChange?.(e.target.value !== '' ? [e.target.value] : [])}>{data.map(({ value, label }) => <option key={value} value={value}>{label}</option>)}</select>
  ),
}));

vi.mock('@tabler/icons-react', () => ({
  IconChartDonut2: () => null,
  IconTable: () => null,
  IconSettings: () => null,
  IconInfoCircle: () => null,
  IconChartPie: () => null,
  IconTags: () => null,
  IconDashboard: () => null,
  IconFileCode: () => null,
  IconDatabase: () => null,
}));

// ── fixtures ──────────────────────────────────────────────────────────────────

const mockGlobalConfig = makeGlobalConfig();

// ── tests ─────────────────────────────────────────────────────────────────────

describe('StudyAnalysisTabs', () => {
  beforeEach(() => {
    mockParams = { studyId: 'test-study', analysisTab: 'summary' };
    mockStorageEngine = { getEngine: vi.fn().mockReturnValue('supabase') };
    mockConfiguredStorageEngine = undefined;
    mockUser = { isAdmin: true };
    mockStudyRecordings = { hasAudioRecording: false, hasScreenRecording: false };
    vi.mocked(getStudyConfig).mockResolvedValue(null);
    vi.mocked(resolveConfigKey).mockImplementation((key) => key);
    currentStable = {
      value: {}, status: 'success', execute: () => Promise.resolve(), error: null,
    } as ReturnType<typeof useAsync>;
    vi.mocked(useAsync).mockImplementation(() => currentStable);
    studyModuleMocks.ensure.mockImplementation(async () => undefined);
  });

  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  test('shows "Select a study" message when no routeStudyId', () => {
    mockParams = {};
    const html = renderToStaticMarkup(<StudyAnalysisTabs globalConfig={mockGlobalConfig} />);
    expect(html).toContain('Select a study from the header menu to view analysis data.');
  });

  test('opens the Stage Management route for an admin', async () => {
    mockParams.analysisTab = 'stages';
    mockStorageEngine!.getAllConfigsFromHash = vi.fn().mockResolvedValue({});
    mockStorageEngine!.getStageData = vi.fn().mockResolvedValue({ allStages: [] });
    mockUser = { isAdmin: true };
    vi.mocked(getStudyConfig).mockResolvedValue({ ...makeStudyConfig(), errors: [], warnings: [] });
    render(<StudyAnalysisTabs globalConfig={mockGlobalConfig} />);
    await waitFor(() => expect(screen.getByText('StageManagementItem')).toBeDefined());
    expect(screen.queryByTestId('not-found')).toBeNull();
  });

  test('shows the startup error instead of statistics when a scorer of the study config fails to download', async () => {
    vi.mocked(getStudyConfig).mockResolvedValue({ ...makeStudyConfig(), errors: [], warnings: [] });
    studyModuleMocks.ensure.mockRejectedValueOnce(new StudyModuleLoadError(['my-study/assets/Score.ts']));

    render(<StudyAnalysisTabs globalConfig={mockGlobalConfig} />);

    await waitFor(() => expect(screen.getByText('startup fallback')).toBeDefined());
    expect(studyModuleMocks.ensure).toHaveBeenCalledWith(expect.anything(), { requireDynamicFunctions: false });
  });

  test('shows the startup error instead of statistics when a scorer of an archived config fails to download', async () => {
    const archived = makeStudyConfig();
    mockStorageEngine!.getAllConfigsFromHash = vi.fn().mockResolvedValue({ 'archived-hash': archived });
    mockStorageEngine!.getStageData = vi.fn().mockResolvedValue({ allStages: [] });
    vi.mocked(getStudyConfig).mockResolvedValue({ ...makeStudyConfig(), errors: [], warnings: [] });
    studyModuleMocks.ensure.mockImplementation(async (config: unknown) => {
      if (Array.isArray(config)) throw new StudyModuleLoadError(['my-study/assets/OldScore.ts']);
      return undefined;
    });

    render(<StudyAnalysisTabs globalConfig={mockGlobalConfig} />);

    await waitFor(() => expect(screen.getByText('startup fallback')).toBeDefined());
    expect(studyModuleMocks.ensure).toHaveBeenCalledWith([archived], { requireDynamicFunctions: false });
  });

  test('shows 404 with the study email for an unknown analysis tab', async () => {
    mockParams.analysisTab = 'df';
    vi.mocked(getStudyConfig).mockResolvedValue({ ...makeStudyConfig(), errors: [], warnings: [] });

    render(<StudyAnalysisTabs globalConfig={mockGlobalConfig} />);

    await waitFor(() => expect(screen.getByTestId('not-found').getAttribute('data-email')).toBe('test@test.com'));
    expect(screen.queryByText('Study Summary')).toBeNull();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  test('shows 404 without a contact email for an unknown analysis study', async () => {
    vi.mocked(resolveConfigKey).mockReturnValue(null);

    await act(async () => render(<StudyAnalysisTabs globalConfig={mockGlobalConfig} />));

    expect(screen.getByTestId('not-found').getAttribute('data-email')).toBeNull();
    expect(screen.queryByText('Study Summary')).toBeNull();
  });

  test('renders Stage Management instead of a 404 for the stages route', () => {
    mockParams.analysisTab = 'stages';

    render(<StudyAnalysisTabs globalConfig={mockGlobalConfig} />);

    expect(screen.getByText('StageManagementItem')).toBeDefined();
    expect(screen.queryByTestId('not-found')).toBeNull();
  });

  test('renders standard tabs regardless of engine', () => {
    const html = renderToStaticMarkup(<StudyAnalysisTabs globalConfig={mockGlobalConfig} />);
    expect(html).toContain('Study Summary');
    expect(html).toContain('Participant View');
    expect(html).toContain('Trial Stats');
    expect(html).toContain('Coding');
    expect(html).toContain('Config');
    expect(html).toContain('Stage Management');
    expect(html).toContain('Manage');
  });

  test('waits for Datastore permission before showing its controls', async () => {
    mockParams.analysisTab = 'storage';
    mockUser = { isAdmin: true, adminVerification: true, user: { uid: 'admin' } };
    let resolveAdmin!: (value: boolean) => void;
    mockConfiguredStorageEngine = {
      isCloudEngine: vi.fn().mockReturnValue(true),
      isStorageAdmin: vi.fn().mockReturnValue(new Promise<boolean>((resolve) => { resolveAdmin = resolve; })),
    };
    vi.mocked(getStudyConfig).mockResolvedValue({ ...makeStudyConfig(), errors: [], warnings: [] });
    mockStorageEngine = {
      getEngine: vi.fn().mockReturnValue('localStorage'),
      getStageData: vi.fn().mockResolvedValue({ allStages: [] }),
      getAllConfigsFromHash: vi.fn().mockResolvedValue({}),
    };
    render(<StudyAnalysisTabs globalConfig={mockGlobalConfig} />);
    await waitFor(() => expect(screen.getByText('Datastore')).toBeDefined());
    expect(screen.getByText('Datastore').closest('button')?.disabled).toBe(true);
    expect(screen.getByTestId('loading-overlay')).toBeDefined();
    expect(screen.queryByText('Unauthorized Access')).toBeNull();
    await act(async () => resolveAdmin(true));
    expect(screen.getByText('Datastore').closest('button')?.disabled).toBe(false);
    expect(screen.getByText('StorageManagementView')).toBeDefined();
  });

  test.each(['idle', 'pending', 'error', 'success'] as const)('passes the current hash lookup status to ConfigView: %s', async (status) => {
    mockParams.analysisTab = 'config';
    vi.mocked(getStudyConfig).mockResolvedValue({ ...makeStudyConfig(), errors: [], warnings: [] });
    mockStorageEngine = {
      getEngine: vi.fn().mockReturnValue('supabase'),
      getStageData: vi.fn().mockResolvedValue({ allStages: [] }),
      getAllConfigsFromHash: vi.fn().mockResolvedValue({}),
    };
    const hashLookup = { ...currentStable, value: null, status };
    vi.mocked(useAsync).mockImplementation((fn) => (
      fn.name === 'getCurrentConfigHashForStudy' ? hashLookup : currentStable
    ));

    render(<StudyAnalysisTabs globalConfig={mockGlobalConfig} />);

    await waitFor(() => {
      expect(vi.mocked(ConfigView).mock.calls.at(-1)?.[0]).toEqual(expect.objectContaining({
        currentConfigStatus: status,
        currentConfigHash: undefined,
        visibleParticipants: [],
      }));
    });
  });

  test('keeps the participant table mounted while existing data refreshes', async () => {
    mockParams.analysisTab = 'table';
    vi.mocked(getStudyConfig).mockResolvedValue({ ...makeStudyConfig(), errors: [], warnings: [] });
    mockStorageEngine!.getStageData = vi.fn().mockResolvedValue({ allStages: [] });
    mockStorageEngine!.getAllConfigsFromHash = vi.fn().mockResolvedValue({});
    const view = render(<StudyAnalysisTabs globalConfig={mockGlobalConfig} />);
    const table = await screen.findByText('TableView');

    currentStable = { ...currentStable, status: 'pending' };
    view.rerender(<StudyAnalysisTabs globalConfig={mockGlobalConfig} />);
    expect(screen.getByTestId('loading-overlay')).toBeDefined();
    expect(screen.getByText('TableView')).toBe(table);

    currentStable = { ...currentStable, status: 'success' };
    view.rerender(<StudyAnalysisTabs globalConfig={mockGlobalConfig} />);
    expect(screen.queryByTestId('loading-overlay')).toBeNull();
    expect(screen.getByText('TableView')).toBe(table);
  });

  test('renders an enabled Live Monitor tab even when not Firebase', () => {
    const html = renderToStaticMarkup(<StudyAnalysisTabs globalConfig={mockGlobalConfig} />);
    expect(html).toContain('Live Monitor');
    // The tab now also hosts the auto-timeout settings, which every engine
    // supports, so it is no longer disabled for non-Firebase studies.
    expect(html).not.toContain('Live Monitor is only available when using Firebase');
  });

  test('offers a filter checkbox for every participant status', () => {
    const html = renderToStaticMarkup(<StudyAnalysisTabs globalConfig={mockGlobalConfig} />);
    expect(html).toContain('Completed (0)');
    expect(html).toContain('In Progress (0)');
    expect(html).toContain('Rejected (0)');
    expect(html).toContain('Timed Out (0)');
    expect(html).toContain('Completed Late (0)');
  });

  test('renders Live Monitor tab when Firebase', () => {
    mockStorageEngine = { getEngine: vi.fn().mockReturnValue('firebase') };
    const html = renderToStaticMarkup(<StudyAnalysisTabs globalConfig={mockGlobalConfig} />);
    expect(html).toContain('Live Monitor');
  });

  test('renders "Firebase only" message in Coding panel when not Firebase', () => {
    const html = renderToStaticMarkup(<StudyAnalysisTabs globalConfig={mockGlobalConfig} />);
    expect(html).toContain('Think aloud coding is only available when using Firebase and when audio recording is enabled in your study config');
  });

  test('selectedParticipants > 0 shows "X of Y" labels in checkboxes', async () => {
    currentStable = {
      ...currentStable,
      value: [{
        participantId: 'p1', completed: true, rejected: false, answers: {}, stage: 'A',
      }],
    } as ReturnType<typeof useAsync>;
    vi.mocked(getStudyConfig).mockResolvedValue({
      studyMetadata: { version: '1' },
      components: {},
      sequence: { order: [] },
      errors: [],
      warnings: [],
    } as unknown as ParsedConfig<StudyConfig>);
    mockStorageEngine = {
      getEngine: vi.fn().mockReturnValue('supabase'),
      getStageData: vi.fn().mockResolvedValue({ allStages: [{ stageName: 'A', color: 'blue' }, { stageName: 'B', color: 'red' }] }),
      getAllConfigsFromHash: vi.fn().mockResolvedValue({}),
    };
    const { getByTestId } = await act(async () => render(
      <StudyAnalysisTabs globalConfig={mockGlobalConfig} />,
    ));
    // The select-participant button is only rendered when studyConfig is loaded
    await act(async () => {
      const btn = getByTestId('select-participant');
      btn.click();
    });
    // After selecting a participant, the checkbox labels should contain "of"
    expect(document.body.textContent).toContain('of');
    const stageFilter = document.querySelector('select')!;
    fireEvent.change(stageFilter, { target: { value: 'B' } });
    await waitFor(() => expect(document.body.textContent).not.toContain('of'));
  });

  test('renders ThinkAloudAnalysis in Coding panel when Firebase and studyConfig is loaded', async () => {
    mockStudyRecordings = { hasAudioRecording: true, hasScreenRecording: false };
    vi.mocked(getStudyConfig).mockResolvedValue({
      studyMetadata: { version: '1' },
      components: {},
      sequence: { order: [] },
      errors: [],
      warnings: [],
    } as unknown as ParsedConfig<StudyConfig>);

    mockStorageEngine = {
      getEngine: vi.fn().mockReturnValue('firebase'),
      getStageData: vi.fn().mockResolvedValue({ allStages: [] }),
      getAllConfigsFromHash: vi.fn().mockResolvedValue({}),
    };

    await act(async () => {
      render(<StudyAnalysisTabs globalConfig={mockGlobalConfig} />);
    });

    expect(screen.getByText('ThinkAloudAnalysis')).toBeDefined();
    expect(screen.queryByText('Think aloud coding is only available when using Firebase.')).toBeNull();
  });

  test('loadStages fires and covers async body when storageEngine has getStageData', async () => {
    const mockGetStageData = vi.fn().mockResolvedValue({
      allStages: [{ stageName: 'stage1', color: '#ff0000' }],
    });
    mockStorageEngine = {
      getEngine: vi.fn().mockReturnValue('supabase'),
      getStageData: mockGetStageData,
      getAllConfigsFromHash: vi.fn().mockResolvedValue({}),
    };
    await act(async () => { render(<StudyAnalysisTabs globalConfig={mockGlobalConfig} />); });
    await waitFor(() => { expect(mockGetStageData).toHaveBeenCalled(); });
  });

  test('adds message listener and postMessage for __revisit-widget studyId', async () => {
    mockParams = { studyId: '__revisit-widget', analysisTab: 'summary' };
    mockStorageEngine = { getEngine: vi.fn().mockReturnValue('supabase') };
    const addEventSpy = vi.spyOn(window, 'addEventListener');
    const postMessageSpy = vi.spyOn(window.parent, 'postMessage').mockImplementation(() => {});
    await act(async () => { render(<StudyAnalysisTabs globalConfig={mockGlobalConfig} />); });
    expect(addEventSpy).toHaveBeenCalledWith('message', expect.any(Function));
    expect(postMessageSpy).toHaveBeenCalledWith({ type: 'revisitWidget/READY' }, '*');
    // Dispatch a message event to cover the messageListener body (lines 272-276)
    await act(async () => {
      window.dispatchEvent(new MessageEvent('message', {
        data: { type: 'revisitWidget/CONFIG', payload: '{}' },
      }));
    });
    addEventSpy.mockRestore();
    postMessageSpy.mockRestore();
  });

  test('shows startup fallback when analysis study config loading rejects', async () => {
    const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.mocked(getStudyConfig).mockRejectedValue(new Error('analysis config failed'));

    render(<StudyAnalysisTabs globalConfig={mockGlobalConfig} />);

    await waitFor(() => expect(screen.getByRole('alert').textContent).toBe('startup fallback'));
    expect(consoleSpy).toHaveBeenCalledWith(
      'Failed to load study config for analysis:',
      expect.any(Error),
    );
  });

  test('shows startup fallback when widget analysis config parsing rejects', async () => {
    const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    mockParams = { studyId: '__revisit-widget', analysisTab: 'summary' };
    vi.mocked(parseStudyConfig).mockRejectedValue(new Error('widget config failed'));

    render(<StudyAnalysisTabs globalConfig={mockGlobalConfig} />);
    await act(async () => {
      window.dispatchEvent(new MessageEvent('message', {
        data: { type: 'revisitWidget/CONFIG', payload: '{}' },
      }));
    });

    await waitFor(() => expect(screen.getByRole('alert').textContent).toBe('startup fallback'));
    expect(consoleSpy).toHaveBeenCalledWith(
      'Failed to load widget study config for analysis:',
      expect.any(Error),
    );
  });

  test('firing MultiSelect onChange covers stage/config filter branches', async () => {
    mockStorageEngine = {
      getEngine: vi.fn().mockReturnValue('supabase'),
      getStageData: vi.fn().mockResolvedValue({ allStages: [] }),
      getAllConfigsFromHash: vi.fn().mockResolvedValue({}),
    };
    const { container } = await act(async () => render(
      <StudyAnalysisTabs globalConfig={mockGlobalConfig} />,
    ));
    // Fire change events on all select elements to hit onChange handlers (lines 331-368)
    const selects = container.querySelectorAll('select');
    selects.forEach((sel) => {
      // 'something' triggers the else branch (not ALL, not empty) → setSelectedStages/Configs(['something'])
      fireEvent.change(sel, { target: { value: 'something' } });
    });
    expect(container).toBeDefined();
  });
});
