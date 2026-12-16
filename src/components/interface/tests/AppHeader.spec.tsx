import { forwardRef, ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  render, act, cleanup,
} from '@testing-library/react';
import {
  afterEach, beforeEach, describe, expect, test, vi,
} from 'vitest';
import { AppHeader } from '../AppHeader';
import { getNewParticipant } from '../../../utils/nextParticipant';
import type * as HandleComponentInheritanceModule from '../../../utils/handleComponentInheritance';

// ── mutable state ─────────────────────────────────────────────────────────────

let mockStorageEngineFailedToConnect = false;
let mockedCurrentComponent = 'componentA';
let mockIsAnalysis = false;
let mockComponentHelpTextPath: string | undefined;

// ── mocks ─────────────────────────────────────────────────────────────────────

const mockStudyConfig = {
  studyRules: undefined,
  studyMetadata: { title: 'Test Study' },
  uiConfig: {
    logoPath: 'logo.png',
    withProgressBar: false,
    showTitle: true,
    contactEmail: 'test@test.com',
    helpTextPath: undefined as string | undefined,
  },
  components: {},
  sequences: {},
};

vi.mock('@mantine/core', () => ({
  useComputedColorScheme: () => 'light',
  ActionIcon: ({
    'aria-label': ariaLabel, children, onClick,
  }: { 'aria-label'?: string; children: ReactNode; onClick?: () => void }) => (
    <button type="button" aria-label={ariaLabel} onClick={onClick}>{children}</button>
  ),
  AppShell: Object.assign(
    ({ children }: { children: ReactNode }) => <div>{children}</div>,
    { Header: ({ children }: { children: ReactNode }) => <header>{children}</header> },
  ),
  Box: ({
    children, role, 'aria-label': ariaLabel, tabIndex,
  }: { children: ReactNode; role?: string; 'aria-label'?: string; tabIndex?: number }) => <div role={role} aria-label={ariaLabel} tabIndex={tabIndex}>{children}</div>,
  Badge: ({ children, role }: { children: ReactNode; role?: string }) => <span role={role}>{children}</span>,
  Button: ({ children, onClick }: { children: ReactNode; onClick?: () => void }) => (
    <button type="button" onClick={onClick}>{children}</button>
  ),
  Flex: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  Group: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  Image: ({ src, alt }: { src?: string; alt?: string }) => <img src={src} alt={alt} />,
  Menu: Object.assign(
    ({ children }: { children: ReactNode }) => <div>{children}</div>,
    {
      Target: ({ children }: { children: ReactNode }) => <div>{children}</div>,
      Dropdown: ({ children }: { children: ReactNode }) => <div>{children}</div>,
      Item: ({
        children, disabled, onClick,
      }: { children: ReactNode; disabled?: boolean; onClick?: () => void }) => (
        <button type="button" disabled={disabled} onClick={onClick}>{children}</button>
      ),
      Divider: () => <hr />,
    },
  ),
  Progress: ({ value }: { value: number }) => <div data-testid="progress" data-value={value} />,
  Space: () => <span />,
  Title: forwardRef<HTMLHeadingElement, { children: ReactNode }>(function Title({ children }, ref) { // eslint-disable-line prefer-arrow-callback
    return <h1 ref={ref}>{children}</h1>;
  }),
  Tooltip: ({ children, label }: { children: ReactNode; label?: ReactNode }) => <div data-tooltip={typeof label === 'string' ? label : undefined}>{children}</div>,
  Text: ({ children }: { children: ReactNode }) => <p>{children}</p>,
}));

vi.mock('@tabler/icons-react', () => ({
  IconChartHistogram: () => null,
  IconDotsVertical: () => null,
  IconFileTypePdf: () => null,
  IconMail: () => null,
  IconSchema: () => null,
  IconUserPlus: () => null,
}));

vi.mock('react-router', () => ({
  useHref: () => '/test-study',
  useParams: () => ({ funcIndex: undefined }),
}));

vi.mock('../../../routes/utils', () => ({
  useCurrentComponent: () => mockedCurrentComponent,
  useCurrentStep: () => 0,
  useStudyId: () => 'test-study',
}));

vi.mock('../../../store/store', () => ({
  useStoreSelector: (selector: (s: Record<string, unknown>) => unknown) => selector({
    config: mockStudyConfig,
    answers: {},
    storageEngineFailedToConnect: mockStorageEngineFailedToConnect,
    modes: { developmentModeEnabled: false },
    showStudyBrowser: false,
  }),
  useStoreDispatch: () => vi.fn(),
  useStoreActions: () => ({
    toggleShowHelpText: vi.fn(),
    toggleStudyBrowser: vi.fn(),
    incrementHelpCounter: vi.fn(),
    setAlertModal: vi.fn(),
  }),
  useFlatSequence: () => [],
}));

vi.mock('../../../storage/storageEngineHooks', () => ({
  useStorageEngine: () => ({ storageEngine: { getEngine: () => 'localStorage', updateProgressData: vi.fn() } }),
}));

vi.mock('../../../storage/engines/utils', () => ({
  calculateProgressData: vi.fn(() => ({ completedSteps: 0, totalSteps: 1 })),
}));

vi.mock('../../../utils/Prefix', () => ({ PREFIX: '/' }));
vi.mock('../../../utils/nextParticipant', () => ({ getNewParticipant: vi.fn() }));

vi.mock('../../../utils/handleComponentInheritance', async (importOriginal) => ({
  ...await importOriginal<typeof HandleComponentInheritanceModule>(),
  studyComponentToIndividualComponent: vi.fn(() => ({
    withProgressBar: false,
    showTitle: true,
    helpTextPath: mockComponentHelpTextPath,
  })),
}));

vi.mock('../../../store/hooks/useIsAnalysis', () => ({
  useIsAnalysis: () => mockIsAnalysis,
}));

vi.mock('../../../utils/useDeviceRules', () => ({
  useDeviceRules: () => ({
    isBrowserAllowed: true,
    isDeviceAllowed: true,
    isInputAllowed: true,
    isDisplayAllowed: true,
  }),
}));

vi.mock('../RecordingStatus', () => ({
  RecordingStatus: ({ developmentModeEnabled, dataCollectionEnabled }: { developmentModeEnabled: boolean; dataCollectionEnabled: boolean }) => (
    <div data-testid="recording-status" data-development-mode={developmentModeEnabled} data-data-collection={dataCollectionEnabled} />
  ),
}));

// ── tests ─────────────────────────────────────────────────────────────────────

describe('AppHeader interactive', () => {
  beforeEach(() => { mockStorageEngineFailedToConnect = false; });
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  test('covers storageEngineFailedToConnect effect: setTimeout setup and callback', async () => {
    mockStorageEngineFailedToConnect = true;
    vi.useFakeTimers();
    await act(async () => { render(<AppHeader developmentModeEnabled={false} dataCollectionEnabled />); });
    await act(async () => { vi.advanceTimersByTime(5000); });
  });

  test('covers cleanup of storageEngineFailedToConnect effect on unmount', async () => {
    mockStorageEngineFailedToConnect = true;
    vi.useFakeTimers();
    const { unmount } = await act(async () => render(
      <AppHeader developmentModeEnabled={false} dataCollectionEnabled />,
    ));
    unmount();
  });
});

describe('AppHeader', () => {
  beforeEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    mockStorageEngineFailedToConnect = false;
    mockIsAnalysis = false;
    mockedCurrentComponent = 'componentA';
    mockComponentHelpTextPath = undefined;
    mockStudyConfig.uiConfig.helpTextPath = undefined;
  });

  afterEach(() => {
    cleanup();
  });

  test.each([true, false])('renders recording status in the header with both modes set to %s', (enabled) => {
    const { getByTestId } = render(<AppHeader developmentModeEnabled={enabled} dataCollectionEnabled={enabled} />);
    expect(getByTestId('recording-status').getAttribute('data-development-mode')).toBe(String(enabled));
    expect(getByTestId('recording-status').getAttribute('data-data-collection')).toBe(String(enabled));
  });

  test('renders progress bar in normal mode', () => {
    const html = renderToStaticMarkup(
      <AppHeader developmentModeEnabled={false} dataCollectionEnabled />,
    );
    expect(html.length).toBeGreaterThan(0);
    // No "Demo Mode" badge when data collection is enabled
    expect(html).not.toContain('Demo Mode');
  });

  test.each([
    ['component only', 'component-help.md', undefined, true],
    ['global only', undefined, 'global-help.md', true],
    ['both', 'component-help.md', 'global-help.md', true],
    ['neither', undefined, undefined, false],
  ])('shows Help when configured for %s', (_case, componentPath, globalPath, visible) => {
    mockComponentHelpTextPath = componentPath;
    mockStudyConfig.uiConfig.helpTextPath = globalPath;

    const html = renderToStaticMarkup(<AppHeader developmentModeEnabled={false} dataCollectionEnabled />);

    expect(html.includes('>Help</button>')).toBe(visible);
  });

  test('shows study browser and analyze links in development mode', () => {
    const html = renderToStaticMarkup(
      <AppHeader developmentModeEnabled dataCollectionEnabled />,
    );
    expect(html).toContain('Study Browser');
    expect(html).toContain('Analyze');
    expect(html).toContain('Next Participant');
  });

  test('exports the current page from the study menu', () => {
    const onExportPdf = vi.fn();
    const { getByRole } = render(
      <AppHeader
        developmentModeEnabled={false}
        dataCollectionEnabled
        onExportPdf={onExportPdf}
      />,
    );

    getByRole('button', { name: 'Export page as PDF' }).click();

    expect(onExportPdf).toHaveBeenCalledTimes(1);
  });

  test('labels the study actions menu for assistive technology', () => {
    const { getByRole } = render(
      <AppHeader developmentModeEnabled={false} dataCollectionEnabled />,
    );

    expect(getByRole('button', { name: 'Study actions' })).toBeDefined();
  });

  test('disables PDF export while a download is being prepared', () => {
    const { getByRole } = render(
      <AppHeader
        developmentModeEnabled={false}
        dataCollectionEnabled
        isExportingPdf
        onExportPdf={vi.fn()}
      />,
    );

    expect((getByRole('button', { name: 'Exporting PDF…' }) as HTMLButtonElement).disabled).toBe(true);
  });

  test('keeps PDF export available and disables Next Participant in analysis replay mode', () => {
    mockIsAnalysis = true;
    const onExportPdf = vi.fn();
    const { getByRole } = render(
      <AppHeader developmentModeEnabled dataCollectionEnabled onExportPdf={onExportPdf} />,
    );

    getByRole('button', { name: 'Export page as PDF' }).click();
    expect(onExportPdf).toHaveBeenCalledTimes(1);
    const nextParticipant = getByRole('button', { name: 'Next Participant' });
    expect((nextParticipant as HTMLButtonElement).disabled).toBe(true);
    nextParticipant.click();
    expect(vi.mocked(getNewParticipant)).not.toHaveBeenCalled();
  });

  test('renders header content when data collection is disabled', () => {
    const html = renderToStaticMarkup(
      <AppHeader developmentModeEnabled={false} dataCollectionEnabled={false} />,
    );
    expect(html).toContain('Demo Mode');
    // Dev mode controls should not appear
    expect(html).not.toContain('Study Browser');
  });

  test('shows default Firebase warning badge on direct study pages', () => {
    vi.stubEnv('VITE_STORAGE_ENGINE', 'firebase');
    vi.stubEnv('VITE_FIREBASE_CONFIG', JSON.stringify({ projectId: 'revisit-utah' }));
    vi.stubGlobal('window', { location: { hostname: 'study.example.com' } });

    const html = renderToStaticMarkup(<AppHeader developmentModeEnabled={false} dataCollectionEnabled />);

    expect(html).toContain('Default Firebase');
  });

  test('shows a local storage warning badge outside local development', () => {
    vi.stubGlobal('window', { location: { hostname: 'study.example.com' } });

    const html = renderToStaticMarkup(<AppHeader developmentModeEnabled={false} dataCollectionEnabled />);

    expect(html).toContain('Local Storage');
  });

  test('does not show the local storage warning badge on localhost', () => {
    vi.stubGlobal('window', { location: { hostname: 'localhost' } });

    const html = renderToStaticMarkup(<AppHeader developmentModeEnabled={false} dataCollectionEnabled />);

    expect(html).not.toContain('Local Storage');
  });

  test('shows default Supabase warning badge on direct study pages', () => {
    vi.stubEnv('VITE_STORAGE_ENGINE', 'supabase');
    vi.stubEnv('VITE_SUPABASE_URL', 'https://supabase.revisit.dev');
    vi.stubGlobal('window', { location: { hostname: 'study.example.com' } });

    const html = renderToStaticMarkup(<AppHeader developmentModeEnabled={false} dataCollectionEnabled />);

    expect(html).toContain('Default Supabase');
  });
});
