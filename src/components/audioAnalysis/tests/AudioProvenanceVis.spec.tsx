import { forwardRef, ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  render, act, cleanup, renderHook,
} from '@testing-library/react';
import {
  afterEach, beforeAll, beforeEach, describe, expect, test, vi,
} from 'vitest';
import * as d3 from 'd3';
import { DEFAULT_THEME } from '@mantine/core';
import { WaveSurfer } from 'wavesurfer-react';
import WaveSurferType from 'wavesurfer.js';
import { StoredAnswer, StoredProvenance, TrrackedProvenance } from '../../../store/types';
import { makeStoredAnswer } from '../../../tests/utils';
import { AudioProvenanceVis } from '../AudioProvenanceVis';
import { syncChannel, syncEmitter } from '../../../utils/syncReplay';

// ── mocks ────────────────────────────────────────────────────────────────────

let mockColorScheme = 'light';
let mockSearchParams = new URLSearchParams('participantId=p1');
let mockIsAnalysis = false;
let mockStorageEngine: Record<string, ReturnType<typeof vi.fn>> | null = null;

vi.mock('wavesurfer-react', () => ({
  WaveSurfer: vi.fn(({ children }: { children?: ReactNode }) => <div data-testid="wavesurfer">{children}</div>),
  WaveForm: () => <div data-testid="waveform" />,
}));

vi.mock('@mantine/core', async () => ({
  DEFAULT_THEME: (await vi.importActual<{ DEFAULT_THEME: typeof DEFAULT_THEME }>('@mantine/core')).DEFAULT_THEME,
  useMantineTheme: () => DEFAULT_THEME,
  useComputedColorScheme: () => mockColorScheme,
  Box: forwardRef<HTMLDivElement, { children?: ReactNode }>(function Box({ children }, ref) { // eslint-disable-line prefer-arrow-callback
    return <div ref={ref}>{children}</div>;
  }),
  Group: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
  LoadingOverlay: ({ visible }: { visible: boolean }) => (
    visible ? <div data-testid="loading-overlay" /> : null
  ),
  Stack: forwardRef<HTMLDivElement, { children?: ReactNode }>(function Stack({ children }, ref) { // eslint-disable-line prefer-arrow-callback
    return <div ref={ref}>{children}</div>;
  }),
}));

vi.mock('@mantine/hooks', () => ({
  useResizeObserver: () => [{ current: null }, { width: 500 }],
}));

vi.mock('lodash.throttle', () => ({
  default: (fn: (...args: unknown[]) => unknown) => Object.assign(fn, { cancel: vi.fn() }),
}));

vi.mock('react-router', () => ({
  useLocation: () => ({ search: '' }),
  useNavigate: () => vi.fn(),
  useParams: () => ({ studyId: 'test-study' }),
  useSearchParams: () => {
    const params = mockSearchParams;
    const setParams = vi.fn((updater: (p: URLSearchParams) => void) => {
      if (typeof updater === 'function') updater(params);
    });
    return [params, setParams];
  },
}));

vi.mock('../../../storage/storageEngineHooks', () => ({
  useStorageEngine: () => ({ storageEngine: mockStorageEngine }),
}));

vi.mock('../TaskProvenanceTimeline', () => ({
  TaskProvenanceTimeline: () => <div data-testid="provenance-timeline" />,
}));

vi.mock('../../../store/hooks/useIsAnalysis', () => ({
  useIsAnalysis: () => mockIsAnalysis,
}));

vi.mock('../Timer', () => ({
  Timer: ({ children }: { children?: ReactNode }) => <svg data-testid="timer">{children}</svg>,
}));

vi.mock('../../../store/hooks/useEvent', () => ({
  useEvent: (fn: (...args: unknown[]) => unknown) => fn,
}));

vi.mock('../../../utils/encryptDecryptIndex', () => ({
  encryptIndex: (i: number) => String(i),
}));

vi.mock('../../../utils/parseTrialOrder', () => ({
  parseTrialOrder: vi.fn(() => ({ step: 0, funcIndex: null })),
}));

const mockImportObject = vi.fn();
const mockGetState = vi.fn(() => ({ state: 'mocked' }));

vi.mock('../useUpdateProvenance', () => ({
  useUpdateProvenance: vi.fn(),
}));

const mockReplayContext = {
  audioRef: { current: null },
  updateReplayRef: vi.fn(),
  duration: 0,
  setDuration: vi.fn(),
  seekTime: 0,
  setSeekTime: vi.fn(),
  forceEmitTimeUpdate: vi.fn(),
  replayEvent: { on: vi.fn(), off: vi.fn() },
};

vi.mock('../../../store/hooks/useReplay', () => ({
  useReplayContext: () => mockReplayContext,
}));

vi.mock('../../../utils/syncReplay', () => ({
  syncChannel: { postMessage: vi.fn() },
  syncEmitter: { on: vi.fn(), off: vi.fn() },
}));

vi.mock('@trrack/core', () => {
  const Registry = { create: vi.fn(() => ({})) };
  const initializeTrrack = vi.fn(() => ({
    importObject: mockImportObject,
    getState: mockGetState,
    to: vi.fn(),
  }));
  const isRootNode = vi.fn((node: { parent?: string }) => !node.parent);
  return { Registry, initializeTrrack, isRootNode };
});

// ── real component references for sub-component tests ────────────────────────

let RealTaskProvenanceTimeline: typeof import('../TaskProvenanceTimeline').TaskProvenanceTimeline;
let RealTimer: typeof import('../Timer').Timer;
let RealUseUpdateProvenance: typeof import('../useUpdateProvenance').useUpdateProvenance;

beforeAll(async () => {
  RealTaskProvenanceTimeline = ((await vi.importActual('../TaskProvenanceTimeline')) as { TaskProvenanceTimeline: typeof import('../TaskProvenanceTimeline').TaskProvenanceTimeline }).TaskProvenanceTimeline;
  RealTimer = ((await vi.importActual('../Timer')) as { Timer: typeof import('../Timer').Timer }).Timer;
  RealUseUpdateProvenance = ((await vi.importActual('../useUpdateProvenance')) as { useUpdateProvenance: typeof RealUseUpdateProvenance }).useUpdateProvenance;
});

// ── shared fixtures ──────────────────────────────────────────────────────────

function makeNode(
  id: string,
  parent?: string,
  createdOn = 0,
  children: string[] = [],
  overrides: Partial<TrrackedProvenance['nodes'][string]> = {},
) {
  return {
    id,
    parent,
    createdOn,
    children,
    label: id,
    artifacts: [],
    meta: { annotation: [], bookmark: [] },
    state: { type: 'checkpoint', val: {} },
    level: 0,
    event: parent ? 'action' : 'Root',
    sideEffects: { do: [] as { type: string }[], undo: [] },
    ...overrides,
  } as TrrackedProvenance['nodes'][string];
}

const rootNode = makeNode('root');

beforeEach(() => {
  vi.clearAllMocks();
  mockColorScheme = 'light';
  mockReplayContext.duration = 0;
  mockIsAnalysis = false;
  mockStorageEngine = null;
});
afterEach(() => { cleanup(); });

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// SSR tests — TaskProvenanceTimeline (real component via vi.importActual)
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

describe('TaskProvenanceTimeline', () => {
  const xScale = d3.scaleLinear().domain([0, 10]).range([0, 500]);
  const margin = {
    left: 10, right: 10, top: 5, bottom: 5,
  };

  test('renders an SVG element', () => {
    const provenanceGraph = {
      aboveStimulus: undefined,
      belowStimulus: undefined,
      sidebar: undefined,
      stimulus: undefined,
    };
    const html = renderToStaticMarkup(
      <RealTaskProvenanceTimeline xScale={xScale} provenanceGraph={provenanceGraph} width={500} height={50} currentNode={null} trialName="trial_0" startTime={0} margin={margin} />,
    );
    expect(html).toContain('<svg');
  });

  test('renders a baseline horizontal line', () => {
    const provenanceGraph = {
      aboveStimulus: undefined,
      belowStimulus: undefined,
      sidebar: undefined,
      stimulus: undefined,
    };
    const html = renderToStaticMarkup(
      <RealTaskProvenanceTimeline xScale={xScale} provenanceGraph={provenanceGraph} width={500} height={50} currentNode={null} trialName="trial_0" startTime={0} margin={margin} />,
    );
    expect(html).toContain('<line');
    expect(html).toContain('data-testid="task-provenance-baseline"');
    expect(html).toContain('stroke="var(--mantine-color-dimmed)"');
  });

  test('skips null provenanceGraph entries gracefully', () => {
    const provenanceGraph = {
      aboveStimulus: undefined,
      belowStimulus: undefined,
      sidebar: undefined,
      stimulus: undefined,
    };
    const html = renderToStaticMarkup(
      <RealTaskProvenanceTimeline xScale={xScale} provenanceGraph={provenanceGraph} width={500} height={50} currentNode={null} trialName="trial_0" startTime={0} margin={margin} />,
    );
    expect(html).toContain('<svg');
  });

  test('draws only the baseline when the trial has no provenance', () => {
    const html = renderToStaticMarkup(
      <RealTaskProvenanceTimeline xScale={xScale} provenanceGraph={null} width={500} height={50} currentNode={null} trialName="trial_0" startTime={0} margin={margin} />,
    );
    expect(html).toContain('data-testid="task-provenance-baseline"');
  });

  test('applies left margin as marginLeft style', () => {
    const provenanceGraph = {
      aboveStimulus: undefined,
      belowStimulus: undefined,
      sidebar: undefined,
      stimulus: undefined,
    };
    const html = renderToStaticMarkup(
      <RealTaskProvenanceTimeline
        xScale={xScale}
        provenanceGraph={provenanceGraph}
        width={400}
        height={40}
        currentNode={null}
        trialName=""
        startTime={0}
        margin={{
          left: 20, right: 10, top: 5, bottom: 5,
        }}
      />,
    );
    expect(html).toContain('margin-left:20px');
  });
});

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// DOM tests — Timer (real component via vi.importActual)
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

describe('Timer', () => {
  const xScale = d3.scaleLinear().domain([0, 100]).range([0, 500]);

  test('renders an SVG element', async () => {
    const { container } = await act(async () => render(
      <RealTimer width={500} height={60} debounceUpdateTimer={vi.fn()} xScale={xScale} />,
    ));
    expect(container.querySelector('svg')).not.toBeNull();
  });

  test('calls forceEmitTimeUpdate on mount', async () => {
    await act(async () => render(
      <RealTimer width={500} height={60} debounceUpdateTimer={vi.fn()} xScale={xScale} />,
    ));
    expect(mockReplayContext.forceEmitTimeUpdate).toHaveBeenCalled();
  });

  test('registers timeupdate listener on replayEvent', async () => {
    await act(async () => render(
      <RealTimer width={500} height={60} debounceUpdateTimer={vi.fn()} xScale={xScale} />,
    ));
    expect(mockReplayContext.replayEvent.on).toHaveBeenCalledWith('timeupdate', expect.any(Function));
  });

  test('unregisters listener on unmount', async () => {
    const { unmount } = await act(async () => render(
      <RealTimer width={500} height={60} debounceUpdateTimer={vi.fn()} xScale={xScale} />,
    ));
    await act(async () => { unmount(); });
    expect(mockReplayContext.replayEvent.off).toHaveBeenCalledWith('timeupdate', expect.any(Function));
  });

  test('timeupdate callback calls debounceUpdateTimer', async () => {
    const mockDebounce = vi.fn();
    const { container } = await act(async () => render(
      <RealTimer width={500} height={60} debounceUpdateTimer={mockDebounce} xScale={xScale} />,
    ));
    const entry = mockReplayContext.replayEvent.on.mock.calls.find((call: string[]) => call[0] === 'timeupdate');
    const callback = entry?.[1] as ((t: number) => void) | undefined;
    if (callback) act(() => { callback(2); });
    expect(mockDebounce).toHaveBeenCalledWith(2000, undefined);
    expect(container.querySelector('[data-testid="replay-timer"]')?.getAttribute('data-replay-time')).toBe('2');
  });
});

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// Hook tests — useUpdateProvenance (real hook via vi.importActual)
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

describe('useUpdateProvenance', () => {
  const setCurrentNode = vi.fn();
  const saveProvenance = vi.fn();

  beforeEach(() => {
    setCurrentNode.mockReset();
    saveProvenance.mockReset();
    mockGetState.mockReturnValue({ state: 'mocked' });
  });

  function makeGraphForHook(nodes: Record<string, TrrackedProvenance['nodes'][string]>, root: string) {
    return { nodes, root, current: root } as TrrackedProvenance;
  }

  test('does nothing when saveProvenance is not provided', () => {
    renderHook(() => RealUseUpdateProvenance('sidebar', 0, makeGraphForHook({ root: rootNode }, 'root'), 'root', setCurrentNode, undefined));
    expect(setCurrentNode).not.toHaveBeenCalled();
  });

  test('clears node when provGraph is undefined and currentNode was set', () => {
    renderHook(() => RealUseUpdateProvenance('sidebar', 0, undefined, 'root', setCurrentNode, saveProvenance));
    expect(setCurrentNode).toHaveBeenCalledWith(null, 'sidebar');
  });

  test('sets root node when currentNode is not set and graph exists', () => {
    renderHook(() => RealUseUpdateProvenance('sidebar', 0, makeGraphForHook({ root: rootNode }, 'root'), undefined, setCurrentNode, saveProvenance));
    expect(setCurrentNode).toHaveBeenCalledWith('root', 'sidebar');
  });

  test('advances to child node when playTime passes child createdOn', () => {
    const child = makeNode('n1', 'root', 2000);
    const graph = makeGraphForHook({ root: { ...rootNode, children: ['n1'] }, n1: child }, 'root');
    renderHook(() => RealUseUpdateProvenance('sidebar', 3000, graph, 'root', setCurrentNode, saveProvenance));
    expect(setCurrentNode).toHaveBeenCalledWith('n1', 'sidebar');
  });

  test('retreats to parent when playTime is before current node createdOn', () => {
    const child = makeNode('n1', 'root', 5000);
    const graph = makeGraphForHook({ root: { ...rootNode, children: ['n1'] }, n1: child }, 'root');
    renderHook(() => RealUseUpdateProvenance('sidebar', 1000, graph, 'n1', setCurrentNode, saveProvenance));
    expect(setCurrentNode).toHaveBeenCalledWith('root', 'sidebar');
  });

  test('reacts to prop changes via re-render', async () => {
    const child = makeNode('n1', 'root', 2000);
    const graph = makeGraphForHook({ root: { ...rootNode, children: ['n1'] }, n1: child }, 'root');
    const { rerender } = renderHook(
      ({ playTime }: { playTime: number }) => RealUseUpdateProvenance('sidebar', playTime, graph, 'root', setCurrentNode, saveProvenance),
      { initialProps: { playTime: 0 } },
    );
    await act(async () => { rerender({ playTime: 3000 }); });
    expect(setCurrentNode).toHaveBeenCalledWith('n1', 'sidebar');
  });
});

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// DOM tests — AudioProvenanceVis
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

const defaultProps = {
  setTimeString: vi.fn(),
  answers: {},
  setTime: vi.fn(),
  taskName: 'trial_0',
  context: 'audioAnalysis' as const,
  saveProvenance: vi.fn(),
  setHasAudio: vi.fn(),
};

const answersWithTask = {
  trial_0: makeStoredAnswer({
    startTime: 1000,
    endTime: 6000,
  }),
};

const stimulusGraph: TrrackedProvenance = {
  current: 'root-id',
  root: 'root-id',
  nodes: { 'root-id': makeNode('root-id', undefined, 500) },
} as TrrackedProvenance;

const answersWithStimulus: Record<string, StoredAnswer & { provenanceGraph: StoredProvenance }> = {
  trial_0: {
    ...makeStoredAnswer({
      startTime: 1000,
      endTime: 6000,
    }),
    provenanceGraph: {
      aboveStimulus: undefined,
      belowStimulus: undefined,
      sidebar: undefined,
      stimulus: stimulusGraph,
    },
  },
};

describe('AudioProvenanceVis', () => {
  test('recolors the mounted waveform when the theme changes without reloading audio', async () => {
    const { rerender } = render(<AudioProvenanceVis {...defaultProps} answers={answersWithTask} />);
    const waveform = { setOptions: vi.fn(), load: vi.fn(), destroy: vi.fn() };
    const { onMount } = vi.mocked(WaveSurfer).mock.calls.at(-1)![0];
    await act(async () => { onMount?.(waveform as unknown as WaveSurferType); });

    mockColorScheme = 'dark';
    rerender(<AudioProvenanceVis {...defaultProps} answers={answersWithTask} />);
    expect(waveform.setOptions).toHaveBeenLastCalledWith({ waveColor: DEFAULT_THEME.colors.dark[2], progressColor: DEFAULT_THEME.colors.blue[4] });

    mockColorScheme = 'light';
    rerender(<AudioProvenanceVis {...defaultProps} answers={answersWithTask} />);
    expect(waveform.setOptions).toHaveBeenLastCalledWith({ waveColor: DEFAULT_THEME.colors.gray[7], progressColor: DEFAULT_THEME.colors.blue[7] });
    expect(waveform.load).not.toHaveBeenCalled();
    expect(waveform.destroy).not.toHaveBeenCalled();
  });

  test('shades pause and mute intervals at their trial-relative positions', () => {
    mockReplayContext.duration = 5;
    const answers = {
      trial_0: makeStoredAnswer({
        startTime: 1000,
        endTime: 6000,
        windowEvents: [
          [999, 'recording', 'paused'],
          [1000, 'recording', 'muted'],
          [2000, 'recording', 'paused'],
          [2500, 'recording', 'paused'],
          [3000, 'recording', 'unmuted'],
          [4000, 'recording', 'resumed'],
          [6001, 'recording', 'paused'],
        ],
      }),
    };
    const {
      getByRole, getByText, queryAllByRole, rerender,
    } = render(<AudioProvenanceVis {...defaultProps} answers={answers} />);
    const pause = getByRole('img', { name: 'Recordings paused from 00:01 to 00:03' });
    expect(pause.getAttribute('x')).toBe('112');
    expect(pause.getAttribute('width')).toBe('184');
    // A pause stops every recording, so it covers the audio and provenance rows.
    expect(pause.getAttribute('height')).toBe('74');
    expect(getByText('Paused').getAttribute('x')).toBe('132');
    const mute = getByRole('img', { name: 'Microphone muted from 0s to 00:02' });
    expect(mute.getAttribute('x')).toBe('20');
    expect(mute.getAttribute('width')).toBe('184');
    expect(queryAllByRole('img')).toHaveLength(2);

    rerender(<AudioProvenanceVis {...defaultProps} answers={answersWithTask} />);
    expect(queryAllByRole('img')).toHaveLength(0);
  });

  test('shades an open pause through trial end and ignores an unmatched resume', () => {
    mockReplayContext.duration = 5;
    const answers = {
      trial_0: makeStoredAnswer({
        startTime: 1000,
        endTime: 6000,
        windowEvents: [
          [1100, 'recording', 'resumed'],
          [3000, 'recording', 'paused'],
        ],
      }),
    };
    const { getByRole, queryAllByRole } = render(<AudioProvenanceVis {...defaultProps} answers={answers} />);
    const pause = getByRole('img', { name: 'Recordings paused from 00:02 to 00:05' });
    expect(pause.getAttribute('x')).toBe('204');
    expect(pause.getAttribute('width')).toBe('276');
    expect(queryAllByRole('img')).toHaveLength(1);
  });

  test('shows browsed-away stretches on a provenance row even without provenance', () => {
    mockReplayContext.duration = 5;
    const answers = {
      trial_0: makeStoredAnswer({
        startTime: 1000,
        endTime: 6000,
        windowEvents: [
          [2000, 'visibility', 'hidden'],
          [3000, 'visibility', 'visible'],
        ],
      }),
    };
    const { getByRole, queryByTestId, rerender } = render(<AudioProvenanceVis {...defaultProps} answers={answers} />);

    expect(queryByTestId('provenance-timeline')).not.toBeNull();
    const away = getByRole('img', { name: 'Browsed away from 00:01 to 00:02' });
    expect(away.getAttribute('x')).toBe('112');
    expect(away.getAttribute('y')).toBe('49');
    expect(away.getAttribute('height')).toBe('25');

    rerender(<AudioProvenanceVis {...defaultProps} answers={answersWithTask} />);
    expect(queryByTestId('provenance-timeline')).toBeNull();
  });

  test('does not add an empty provenance row for a mute when the trial has no audio or provenance', async () => {
    mockReplayContext.duration = 5;
    const answers = {
      trial_0: makeStoredAnswer({
        startTime: 1000,
        endTime: 6000,
        windowEvents: [
          [1000, 'recording', 'muted'],
          [2000, 'recording', 'unmuted'],
        ],
      }),
    };
    const { queryByTestId } = render(<AudioProvenanceVis {...defaultProps} answers={answers} />);
    const { onMount } = vi.mocked(WaveSurfer).mock.calls.at(-1)![0];
    await act(async () => { onMount?.({ setOptions: vi.fn() } as unknown as WaveSurferType); });

    expect(queryByTestId('provenance-timeline')).toBeNull();
  });

  test('covers only the provenance row with a pause and hides mutes when the trial has no audio', async () => {
    mockReplayContext.duration = 5;
    const answers = {
      trial_0: makeStoredAnswer({
        startTime: 1000,
        endTime: 6000,
        windowEvents: [
          [1000, 'recording', 'muted'],
          [2000, 'recording', 'paused'],
          [4000, 'recording', 'resumed'],
        ],
      }),
    };
    const { getByRole, queryByRole } = render(<AudioProvenanceVis {...defaultProps} answers={answers} />);
    const { onMount } = vi.mocked(WaveSurfer).mock.calls.at(-1)![0];
    await act(async () => { onMount?.({ setOptions: vi.fn() } as unknown as WaveSurferType); });

    const pause = getByRole('img', { name: 'Recordings paused from 00:01 to 00:03' });
    expect(pause.getAttribute('y')).toBe('0');
    expect(pause.getAttribute('height')).toBe('25');
    expect(queryByRole('img', { name: /Microphone muted/ })).toBeNull();
  });

  test('does not load a stale task that is absent from the participant answers', async () => {
    const { queryByTestId } = await act(async () => render(
      <AudioProvenanceVis {...defaultProps} />,
    ));
    expect(queryByTestId('loading-overlay')).toBeNull();
    expect(queryByTestId('wavesurfer')).toBeNull();
  });

  test('shows the loading overlay and renders wavesurfer for a stored task', async () => {
    const { getByTestId } = await act(async () => render(
      <AudioProvenanceVis {...defaultProps} answers={answersWithTask} />,
    ));
    expect(getByTestId('loading-overlay')).toBeDefined();
    expect(getByTestId('wavesurfer')).toBeDefined();
  });

  test('renders in provenanceVis context', async () => {
    const { getByTestId } = await act(async () => render(
      <AudioProvenanceVis {...defaultProps} context="provenanceVis" answers={answersWithTask} />,
    ));
    expect(getByTestId('wavesurfer')).toBeDefined();
  });

  test('renders provenance-timeline when startTime > 0', async () => {
    const { getByTestId } = await act(async () => render(
      <AudioProvenanceVis {...defaultProps} answers={answersWithStimulus} />,
    ));
    expect(getByTestId('provenance-timeline')).toBeDefined();
  });

  test('syncChannel.postMessage fires when answers have trialOrder', async () => {
    await act(async () => render(
      <AudioProvenanceVis {...defaultProps} answers={answersWithTask} />,
    ));
    expect(vi.mocked(syncChannel.postMessage)).toHaveBeenCalled();
  });

  test('_setCurrentNode in provenanceVis calls saveProvenance', async () => {
    const saveProv = vi.fn();
    await act(async () => render(
      <AudioProvenanceVis {...defaultProps} context="provenanceVis" answers={answersWithStimulus} saveProvenance={saveProv} />,
    ));
    expect(saveProv).toHaveBeenCalled();
  });
});

describe('AudioProvenanceVis — syncEmitter listeners', () => {
  test('a synchronized participant switch clears the previous participant history selection', async () => {
    mockSearchParams = new URLSearchParams('participantId=p1&globalStoreNode=old-node&revisitPageId=shared');
    await act(async () => render(<AudioProvenanceVis {...defaultProps} answers={answersWithTask} />));
    const listener = vi.mocked(syncEmitter.on).mock.calls.find(([event]) => event === 'participantId')?.[1];
    await act(async () => { listener?.('p2'); });
    expect(mockSearchParams.get('participantId')).toBe('p2');
    expect(mockSearchParams.has('globalStoreNode')).toBe(false);
    expect(mockSearchParams.get('revisitPageId')).toBe('shared');
    mockSearchParams = new URLSearchParams('participantId=p1');
  });

  test('participantId listener is registered', async () => {
    await act(async () => render(
      <AudioProvenanceVis {...defaultProps} answers={answersWithTask} />,
    ));
    expect(vi.mocked(syncEmitter.on).mock.calls.find(([event]) => event === 'participantId')).toBeDefined();
  });

  test('trialOrderListener with matching answer', async () => {
    await act(async () => render(
      <AudioProvenanceVis {...defaultProps} answers={answersWithTask} />,
    ));
    const entry = vi.mocked(syncEmitter.on).mock.calls.find(([event]) => event === 'trialOrder');
    const listener = entry?.[1] as ((v: string) => void) | undefined;
    expect(listener).toBeDefined();
    await act(async () => { listener?.('0'); });
  });

  test('cleanup removes syncEmitter listeners on unmount', async () => {
    const { unmount } = await act(async () => render(
      <AudioProvenanceVis {...defaultProps} />,
    ));
    unmount();
    expect(vi.mocked(syncEmitter.off)).toHaveBeenCalledWith('participantId', expect.any(Function));
    expect(vi.mocked(syncEmitter.off)).toHaveBeenCalledWith('trialOrder', expect.any(Function));
  });
});

describe('AudioProvenanceVis — waveform loading', () => {
  const cachedPeaks = { peaks: [[0.1, -0.2]], duration: 5 };
  const decodedPeaks = [[0.3, -0.4]];

  function makeWaveSurfer() {
    return {
      load: vi.fn(async (_url: string, _peaks?: number[][], _duration?: number) => { }),
      exportPeaks: vi.fn(() => decodedPeaks),
      getDuration: vi.fn(() => 4.5),
      getMediaElement: vi.fn(() => document.createElement('audio')),
      getWidth: vi.fn(() => 100),
      seekTo: vi.fn(),
      on: vi.fn(),
      empty: vi.fn(),
      setOptions: vi.fn(),
    };
  }

  function makeStorageEngine(overrides: Record<string, ReturnType<typeof vi.fn>> = {}) {
    return {
      getAudioUrl: vi.fn().mockResolvedValue('https://example.com/audio.webm'),
      getScreenRecordingUrl: vi.fn().mockResolvedValue(null),
      getWaveformPeaks: vi.fn().mockResolvedValue(null),
      saveWaveformPeaks: vi.fn().mockResolvedValue(undefined),
      ...overrides,
    };
  }

  async function mountWaveSurfer(waveSurfer: ReturnType<typeof makeWaveSurfer>, answers: Record<string, StoredAnswer> = answersWithTask) {
    render(<AudioProvenanceVis {...defaultProps} answers={answers} />);
    const { onMount } = vi.mocked(WaveSurfer).mock.calls.at(-1)![0];
    await act(async () => { await onMount?.(waveSurfer as unknown as WaveSurferType); });
  }

  beforeEach(() => {
    mockIsAnalysis = true;
    mockSearchParams = new URLSearchParams('participantId=p1');
  });

  test('decodes the audio and caches its peaks when nothing is cached', async () => {
    mockStorageEngine = makeStorageEngine();
    const waveSurfer = makeWaveSurfer();

    await mountWaveSurfer(waveSurfer);

    expect(waveSurfer.load).toHaveBeenCalledWith('https://example.com/audio.webm', undefined, 5);
    expect(mockStorageEngine.saveWaveformPeaks).toHaveBeenCalledWith({ peaks: decodedPeaks, duration: 4.5 }, 'trial_0', 'p1');
    expect(mockStorageEngine.getScreenRecordingUrl).not.toHaveBeenCalled();
    expect(defaultProps.setHasAudio).toHaveBeenLastCalledWith(true);
  });

  test.each([0, 12])('loads the waveform using the saved trial duration when replay duration is %s', async (replayDuration) => {
    mockReplayContext.duration = replayDuration;
    mockStorageEngine = makeStorageEngine();
    const waveSurfer = makeWaveSurfer();
    const view = render(<AudioProvenanceVis {...defaultProps} answers={answersWithTask} />);
    const { onMount } = vi.mocked(WaveSurfer).mock.calls.at(-1)![0];

    await act(async () => { await onMount?.(waveSurfer as unknown as WaveSurferType); });

    expect(waveSurfer.load).toHaveBeenCalledWith('https://example.com/audio.webm', undefined, 5);
    expect(view.queryByTestId('loading-overlay')).toBeNull();
    expect(defaultProps.setHasAudio).toHaveBeenLastCalledWith(true);
    expect(mockReplayContext.audioRef.current).toBe(waveSurfer.getMediaElement.mock.results[0].value);
  });

  test('draws cached peaks without decoding or re-caching the audio', async () => {
    mockStorageEngine = makeStorageEngine({ getWaveformPeaks: vi.fn().mockResolvedValue(cachedPeaks) });
    const waveSurfer = makeWaveSurfer();

    await mountWaveSurfer(waveSurfer);

    expect(waveSurfer.load).toHaveBeenCalledTimes(1);
    expect(waveSurfer.load).toHaveBeenCalledWith('https://example.com/audio.webm', cachedPeaks.peaks, cachedPeaks.duration);
    expect(waveSurfer.exportPeaks).not.toHaveBeenCalled();
    expect(mockStorageEngine.saveWaveformPeaks).not.toHaveBeenCalled();
    expect(defaultProps.setHasAudio).toHaveBeenLastCalledWith(true);
  });

  test('decodes the audio when loading cached peaks fails', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => { });
    mockStorageEngine = makeStorageEngine({ getWaveformPeaks: vi.fn().mockResolvedValue(cachedPeaks) });
    const waveSurfer = makeWaveSurfer();
    waveSurfer.load.mockRejectedValueOnce(new Error('bad peaks'));

    await mountWaveSurfer(waveSurfer);

    expect(waveSurfer.load).toHaveBeenLastCalledWith('https://example.com/audio.webm', undefined, 5);
    expect(mockStorageEngine.saveWaveformPeaks).toHaveBeenCalledWith({ peaks: decodedPeaks, duration: 4.5 }, 'trial_0', 'p1');
    expect(defaultProps.setHasAudio).toHaveBeenLastCalledWith(true);
    warn.mockRestore();
  });

  test('decodes the audio when reading the cache fails', async () => {
    mockStorageEngine = makeStorageEngine({ getWaveformPeaks: vi.fn().mockRejectedValue(new Error('read failed')) });
    const waveSurfer = makeWaveSurfer();

    await mountWaveSurfer(waveSurfer);

    expect(waveSurfer.load).toHaveBeenCalledWith('https://example.com/audio.webm', undefined, 5);
    expect(defaultProps.setHasAudio).toHaveBeenLastCalledWith(true);
  });

  test('still shows the waveform when caching the peaks fails', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => { });
    mockStorageEngine = makeStorageEngine({ saveWaveformPeaks: vi.fn().mockRejectedValue(new Error('denied')) });
    const waveSurfer = makeWaveSurfer();

    await mountWaveSurfer(waveSurfer);
    await act(async () => { });

    expect(warn).toHaveBeenCalledWith('Failed to cache waveform peaks:', expect.any(Error));
    expect(defaultProps.setHasAudio).toHaveBeenLastCalledWith(true);
    warn.mockRestore();
  });

  test('draws audio from an older screen recording that has no separate audio file', async () => {
    mockStorageEngine = makeStorageEngine({
      getAudioUrl: vi.fn().mockResolvedValue(null),
      getScreenRecordingUrl: vi.fn().mockResolvedValue('https://example.com/screen.webm'),
    });
    const waveSurfer = makeWaveSurfer();

    await mountWaveSurfer(waveSurfer);

    expect(mockStorageEngine.getScreenRecordingUrl).toHaveBeenCalledWith('trial_0', 'p1');
    expect(waveSurfer.load).toHaveBeenCalledWith('https://example.com/screen.webm', undefined, 5);
    expect(mockStorageEngine.saveWaveformPeaks).toHaveBeenCalledWith({ peaks: decodedPeaks, duration: 4.5 }, 'trial_0', 'p1');
    expect(defaultProps.setHasAudio).toHaveBeenLastCalledWith(true);
  });

  test('shows no waveform when the task has no audio or screen recording', async () => {
    mockStorageEngine = makeStorageEngine({ getAudioUrl: vi.fn().mockResolvedValue(null) });
    const waveSurfer = makeWaveSurfer();

    await mountWaveSurfer(waveSurfer);

    expect(waveSurfer.load).not.toHaveBeenCalled();
    expect(waveSurfer.empty).toHaveBeenCalled();
    expect(defaultProps.setHasAudio).toHaveBeenLastCalledWith(false);
  });

  test('reads and caches peaks under the answer asset identifier', async () => {
    mockStorageEngine = makeStorageEngine();
    const waveSurfer = makeWaveSurfer();

    await mountWaveSurfer(waveSurfer, {
      trial_0: makeStoredAnswer({ startTime: 1000, endTime: 6000, assetIdentifier: 'trial_0__attempt_2' }),
    });

    expect(mockStorageEngine.getAudioUrl).toHaveBeenCalledWith('trial_0__attempt_2', 'p1');
    expect(mockStorageEngine.getWaveformPeaks).toHaveBeenCalledWith('trial_0__attempt_2', 'p1');
    expect(mockStorageEngine.saveWaveformPeaks).toHaveBeenCalledWith(expect.anything(), 'trial_0__attempt_2', 'p1');
  });

  test('does not cache peaks from a load that was replaced before it finished', async () => {
    mockStorageEngine = makeStorageEngine();
    const waveSurfer = makeWaveSurfer();
    let finishLoad!: () => void;
    waveSurfer.load.mockImplementationOnce(() => new Promise<void>((resolve) => { finishLoad = resolve; }));

    render(<AudioProvenanceVis {...defaultProps} answers={answersWithTask} />);
    const { onMount } = vi.mocked(WaveSurfer).mock.calls.at(-1)![0];
    let firstLoad!: Promise<void> | void;
    await act(async () => { firstLoad = onMount?.(waveSurfer as unknown as WaveSurferType); });
    await act(async () => { await onMount?.(null); });
    await act(async () => { finishLoad(); await firstLoad; });

    expect(mockStorageEngine.saveWaveformPeaks).not.toHaveBeenCalled();
  });
});
