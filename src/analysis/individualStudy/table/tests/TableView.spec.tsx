import {
  ReactNode, useState, Dispatch, SetStateAction,
} from 'react';
import type { isLightColor } from '@mantine/core';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  render, cleanup, renderHook, act,
} from '@testing-library/react';
import {
  beforeEach, describe, expect, test, vi,
} from 'vitest';
import { useParams } from 'react-router';
import { MantineReactTable, MRT_TableOptions as MrtTableOptions, useMantineReactTable } from 'mantine-react-table';
import { StudyConfig } from '../../../../parser/types';
import { ParticipantDataWithStatus } from '../../../../storage/types';
import { createMockStudyConfig } from '../../../tests/testUtils';
import { makeParticipant as _makeParticipant, makeStoredAnswer } from '../../../../tests/utils';
import { TableView } from '../TableView';
import { MetaCell } from '../MetaCell';

// ── capturedTableOptions ─────────────────────────────────────────────────────

type MrtColumn = {
  header: string;
  accessorFn?: (row: ParticipantDataWithStatus) => unknown;
  Cell: ({ cell }: { cell: { getValue(): unknown } }) => ReactNode;
};

type CapturedTableOptions = {
  columns: MrtColumn[];
  renderDetailPanel: ({ row }: { row: { original: ParticipantDataWithStatus } }) => ReactNode;
  renderTopToolbarCustomActions: () => ReactNode;
};

let capturedTableOptions: CapturedTableOptions | null = null;

// Spy on the real module: TableView renders get a stub table and captured options,
// while the time-column tests restore the real hook to build actual row models.
vi.mock('mantine-react-table', { spy: true });

function captureTableOptions() {
  vi.mocked(MantineReactTable).mockImplementation(() => <div>MantineReactTable</div>);
  vi.mocked(useMantineReactTable).mockImplementation((opts) => {
    capturedTableOptions = opts as unknown as CapturedTableOptions;
    return opts as unknown as ReturnType<typeof useMantineReactTable>;
  });
}

vi.mock('react-router', () => ({
  useParams: vi.fn(() => ({ studyId: 'test-study' })),
}));

vi.mock('@mantine/core', async () => ({
  isLightColor: (await vi.importActual<{ isLightColor: typeof isLightColor }>('@mantine/core')).isLightColor,
  Text: ({ children }: { children: ReactNode }) => <p>{children}</p>,
  Flex: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  Group: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  Space: () => <div />,
  Tooltip: ({ children, label }: { children: ReactNode; label?: ReactNode }) => <div title={String(label)}>{children}</div>,
  Badge: ({ children, c, color }: { children: ReactNode; c?: string; color?: string }) => <span data-foreground={c} data-background={color}>{children}</span>,
  RingProgress: ({ sections }: { sections: { value: number }[] }) => <div>{sections[0]?.value}</div>,
  Stack: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  ActionIcon: ({ children, onClick }: { children: ReactNode; onClick?: () => void }) => <button type="button" onClick={onClick}>{children}</button>,
  Spoiler: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  Box: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  SegmentedControl: ({ data }: { data: { value: string; label: string }[] }) => <div>{data.map(({ value, label }) => <span key={value}>{label}</span>)}</div>,
}));

vi.mock('@tabler/icons-react', () => ({
  IconCheck: () => <span>check</span>,
  IconHourglassEmpty: () => <span>hourglass</span>,
  IconX: () => <span>x-icon</span>,
  IconCopy: () => <span>copy</span>,
}));

vi.mock('../../replay/AllTasksTimeline', () => ({
  AllTasksTimeline: ({ taskOrder, timelineMode }: { taskOrder: string; timelineMode: string }) => (
    <div data-task-order={taskOrder} data-timeline-mode={timelineMode}>AllTasksTimeline</div>
  ),
}));

vi.mock('../../ParticipantRejectModal', () => ({
  ParticipantRejectModal: () => <div>ParticipantRejectModal</div>,
}));
vi.mock('../../ParticipantTimeoutModal', () => ({
  ParticipantTimeoutModal: () => <div>ParticipantTimeoutModal</div>,
}));

vi.mock('../../../../utils/getSequenceFlatMap', () => ({
  getSequenceFlatMap: vi.fn(() => ['intro', 'trial1', 'trial2', 'end']),
}));

vi.mock('../../../../utils/participantName', () => ({
  participantName: () => 'Test User',
}));

// ── fixtures ─────────────────────────────────────────────────────────────────

const emptyConfig: StudyConfig = createMockStudyConfig();

function makeParticipant(overrides: Partial<ParticipantDataWithStatus> = {}) {
  return _makeParticipant({
    participantId: 'pid-1',
    participantIndex: 1,
    participantConfigHash: 'hash1',
    completed: true,
    metadata: {
      userAgent: 'test-agent',
      resolution: { width: 1920, height: 1080 },
      language: 'en-US',
      ip: '1.2.3.4',
    },
    sequence: {
      orderPath: 'root', order: 'fixed', components: ['trial1'], skip: [],
    },
    ...overrides,
  });
}

const defaultProps = {
  participantsForTimeout: [] as ParticipantDataWithStatus[],
  studyConfig: emptyConfig,
  allConfigs: {} as Record<string, StudyConfig>,
  refresh: async () => [] as ParticipantDataWithStatus[],
  width: 800,
  stageColors: { DEFAULT: '#F05A30' },
  selectedParticipants: [] as ParticipantDataWithStatus[],
  onSelectionChange: vi.fn<Dispatch<SetStateAction<ParticipantDataWithStatus[]>>>(),
};

beforeEach(() => {
  capturedTableOptions = null;
  captureTableOptions();
  vi.mocked(useParams).mockReturnValue({ studyId: 'test-study' });
  Object.defineProperty(window.navigator, 'clipboard', {
    value: { writeText: vi.fn() },
    configurable: true,
  });
});

// ── TableView ─────────────────────────────────────────────────────────────────

describe('TableView', () => {
  test('clears checked rows when the parent clears selection after refresh', () => {
    const participant = makeParticipant();
    const view = render(<TableView {...defaultProps} visibleParticipants={[participant]} selectedParticipants={[participant]} />);
    expect(vi.mocked(useMantineReactTable).mock.calls.at(-1)?.[0].state?.rowSelection).toEqual({ [participant.participantId]: true });
    view.rerender(<TableView {...defaultProps} visibleParticipants={[{ ...participant }]} selectedParticipants={[]} />);
    expect(vi.mocked(useMantineReactTable).mock.calls.at(-1)?.[0].state?.rowSelection).toEqual({});
    const options = vi.mocked(useMantineReactTable).mock.calls.at(-1)![0];
    act(() => options.onRowSelectionChange?.(() => ({ [participant.participantId]: true })));
    expect(defaultProps.onSelectionChange.mock.calls.at(-1)?.[0]).toBeTypeOf('function');
    cleanup();
  });

  test('applies batched range selection updates to queued parent state', () => {
    const participants = [makeParticipant({ participantId: 'p1' }), makeParticipant({ participantId: 'p2' })];
    function Harness() {
      const [selected, setSelected] = useState<ParticipantDataWithStatus[]>([]);
      return <TableView {...defaultProps} visibleParticipants={participants} selectedParticipants={selected} onSelectionChange={setSelected} />;
    }
    render(<Harness />);
    const update = vi.mocked(useMantineReactTable).mock.calls.at(-1)![0].onRowSelectionChange!;
    act(() => {
      update((previous) => ({ ...previous, p1: true }));
      update((previous) => ({ ...previous, p2: true }));
    });
    expect(vi.mocked(useMantineReactTable).mock.calls.at(-1)?.[0].state?.rowSelection).toEqual({ p1: true, p2: true });
    cleanup();
  });

  test('uses saved scores in the correctness column', () => {
    const studyConfig = createMockStudyConfig({
      components: {
        trial1: {
          type: 'questionnaire',
          response: [{
            id: 'q1', type: 'numerical', prompt: '', path: 'test-response-functions/assets/PartialScore.response.ts',
          }],
        },
      },
    });
    const participant = makeParticipant({
      answers: {
        trial1_0: makeStoredAnswer({
          componentName: 'trial1',
          answer: { q1: 10 },
          correctAnswer: [{ id: 'q1', answer: 10 }],
          endTime: 100,
          checkAnswer: {
            attemptsUsed: 1,
            correct: false,
            responses: { q1: false },
            scores: { q1: 0.5 },
            answerSnapshot: { q1: 10 },
          },
        }),
      },
    });

    render(<TableView
      {...defaultProps}
      studyConfig={studyConfig}
      allConfigs={{ hash1: studyConfig }}
      visibleParticipants={[participant]}
    />);
    const column = capturedTableOptions!.columns.find(({ header }) => header === 'Correct Answers')!;
    expect(column.accessorFn!(participant)).toEqual([false]);
    cleanup();
  });

  test('includes standalone full-credit saved scores when the configured scorer is unavailable', () => {
    const studyConfig = createMockStudyConfig({
      components: {
        trial1: {
          type: 'questionnaire',
          response: [{
            id: 'q1', type: 'numerical', prompt: '', path: 'missing.response.ts',
          }],
        },
      },
    });
    const participant = makeParticipant({
      answers: {
        trial1_0: makeStoredAnswer({
          componentName: 'trial1',
          answer: { q1: 5 },
          endTime: 100,
          checkAnswer: {
            attemptsUsed: 1,
            correct: true,
            responses: { q1: true },
            scores: { q1: 1 },
            answerSnapshot: { q1: 5 },
          },
        }),
      },
    });

    render(<TableView
      {...defaultProps}
      studyConfig={studyConfig}
      allConfigs={{ hash1: studyConfig }}
      visibleParticipants={[participant]}
    />);
    const column = capturedTableOptions!.columns.find(({ header }) => header === 'Correct Answers')!;
    expect(column.accessorFn!(participant)).toEqual([true]);
    cleanup();
  });

  test('scores historical visibility rules and refreshes when saved configs load', () => {
    const configFor = (value: string) => createMockStudyConfig({
      components: {
        trial1: {
          type: 'questionnaire',
          response: [
            {
              id: 'gate', type: 'radio', prompt: '', options: ['yes', 'no'],
            },
            {
              id: 'followUp',
              type: 'shortText',
              prompt: '',
              visibleIf: { responseId: 'gate', comparison: 'equals', value },
            },
          ],
        },
      },
    });
    const currentConfig = configFor('no');
    const participant = makeParticipant({
      answers: {
        trial1_0: makeStoredAnswer({
          componentName: 'trial1',
          answer: { gate: 'no' },
          correctAnswer: [{ id: 'gate', answer: 'no' }, { id: 'followUp', answer: 'expected' }],
          endTime: 100,
        }),
      },
    });
    const visibleParticipants = [participant];
    const { rerender } = render(<TableView {...defaultProps} studyConfig={currentConfig} visibleParticipants={visibleParticipants} />);
    const score = () => capturedTableOptions!.columns.find((column) => column.header === 'Correct Answers')!.accessorFn!(participant);
    // A known hash must never fall back to the current config.
    expect(score()).toEqual([null]);
    const unknownColumn = capturedTableOptions!.columns.find((column) => column.header === 'Correct Answers')!;
    const unknownHtml = renderToStaticMarkup(unknownColumn.Cell({ cell: { getValue: () => [null] } }));
    expect(unknownHtml).toContain('1 unknown');
    expect(renderToStaticMarkup(capturedTableOptions!.renderDetailPanel({ row: { original: participant } }))).toContain('configuration unavailable');
    expect(unknownColumn.accessorFn!({ ...participant, participantConfigHash: '' })).toEqual([false]);
    rerender(<TableView {...defaultProps} studyConfig={currentConfig} visibleParticipants={visibleParticipants} allConfigs={{ hash1: configFor('yes') }} />);
    expect(score()).toEqual([true]);
    cleanup();
  });

  test('shows "No data available" when visibleParticipants is empty', () => {
    const html = renderToStaticMarkup(
      <TableView {...defaultProps} visibleParticipants={[]} />,
    );
    expect(html).toContain('No data available');
  });

  test('renders MantineReactTable and captures column options when participants exist', () => {
    const html = renderToStaticMarkup(
      <TableView {...defaultProps} visibleParticipants={[makeParticipant()]} />,
    );
    expect(html).toContain('MantineReactTable');
    expect(capturedTableOptions).not.toBeNull();
  });

  test('offers sequence and answer-time ordering beside the timeline controls', () => {
    renderToStaticMarkup(
      <TableView {...defaultProps} visibleParticipants={[makeParticipant()]} />,
    );

    const html = renderToStaticMarkup(capturedTableOptions!.renderTopToolbarCustomActions());
    expect(html).toContain('Order');
    expect(html).toContain('Sequence');
    expect(html).toContain('Answer time');
    expect(html).toContain('Time');
    expect(html).toContain('Uniform');
    expect(html).toContain('ParticipantTimeoutModal');
  });

  test('uses sequence ordering and time sizing by default for participant timelines', () => {
    const participant = makeParticipant();
    renderToStaticMarkup(
      <TableView {...defaultProps} allConfigs={{ hash1: emptyConfig }} visibleParticipants={[participant]} />,
    );

    const html = renderToStaticMarkup(capturedTableOptions!.renderDetailPanel({ row: { original: participant } }));
    expect(html).toContain('data-task-order="sequence"');
    expect(html).toContain('data-timeline-mode="time"');
  });

  // ── Status column ──────────────────────────────────────────────────────────

  test('Status Cell: rejected participant shows x-icon and reason', () => {
    renderToStaticMarkup(
      <TableView {...defaultProps} visibleParticipants={[makeParticipant()]} />,
    );
    const col = capturedTableOptions!.columns.find((c) => c.header === 'Status')!;
    const html = renderToStaticMarkup(col.Cell({
      cell: { getValue: () => ({ rejected: { reason: 'spam' }, status: 'rejected', percent: 0 }) },
    }));
    expect(html).toContain('x-icon');
    expect(html).toContain('spam');
  });

  test('Status Cell: completed participant shows check icon', () => {
    renderToStaticMarkup(
      <TableView {...defaultProps} visibleParticipants={[makeParticipant()]} />,
    );
    const col = capturedTableOptions!.columns.find((c) => c.header === 'Status')!;
    const html = renderToStaticMarkup(col.Cell({
      cell: { getValue: () => ({ rejected: false, status: 'completed', percent: 1 }) },
    }));
    expect(html).toContain('check');
  });

  test('Status Cell: in-progress participant shows RingProgress percent', () => {
    renderToStaticMarkup(
      <TableView {...defaultProps} visibleParticipants={[makeParticipant()]} />,
    );
    const col = capturedTableOptions!.columns.find((c) => c.header === 'Status')!;
    const html = renderToStaticMarkup(col.Cell({
      cell: { getValue: () => ({ rejected: false, status: 'inProgress', percent: 0.5 }) },
    }));
    expect(html).toContain('50'); // 0.5 * 100
  });

  test('Status Cell: timed-out participant is labelled Timed out', () => {
    renderToStaticMarkup(
      <TableView {...defaultProps} visibleParticipants={[makeParticipant()]} />,
    );
    const col = capturedTableOptions!.columns.find((c) => c.header === 'Status')!;
    const html = renderToStaticMarkup(col.Cell({
      cell: { getValue: () => ({ rejected: false, status: 'timedOut', percent: 0.5 }) },
    }));
    expect(html).toContain('Timed out');
  });

  test('Status Cell: a participant who finished after timing out is labelled Late', () => {
    renderToStaticMarkup(
      <TableView {...defaultProps} visibleParticipants={[makeParticipant()]} />,
    );
    const col = capturedTableOptions!.columns.find((c) => c.header === 'Status')!;
    const html = renderToStaticMarkup(col.Cell({
      cell: { getValue: () => ({ rejected: false, status: 'completedLate', percent: 1 }) },
    }));
    expect(html).toContain('Late');
    expect(html).not.toContain('check');
  });

  // ── Stage column ───────────────────────────────────────────────────────────

  test('Stage Cell: empty stage shows N/A badge', () => {
    renderToStaticMarkup(
      <TableView {...defaultProps} visibleParticipants={[makeParticipant()]} />,
    );
    const col = capturedTableOptions!.columns.find((c) => c.header === 'Stage')!;
    const html = renderToStaticMarkup(col.Cell({ cell: { getValue: () => '' } }));
    expect(html).toContain('N/A');
  });

  test.each([['#F05A30', 'black'], ['#fab005', 'black'], ['#2e2e2e', 'white']])('Stage Cell: preserves %s background and chooses readable text', (color, foreground) => {
    renderToStaticMarkup(
      <TableView {...defaultProps} stageColors={{ DEFAULT: color }} visibleParticipants={[makeParticipant()]} />,
    );
    const col = capturedTableOptions!.columns.find((c) => c.header === 'Stage')!;
    const html = renderToStaticMarkup(col.Cell({ cell: { getValue: () => 'DEFAULT' } }));
    expect(html).toContain('DEFAULT');
    expect(html).toContain(`data-foreground="${foreground}"`);
    expect(html).toContain(`data-background="${color}"`);
  });

  // ── Duration column ────────────────────────────────────────────────────────

  test('Duration Cell: valid duration shows formatted time', () => {
    renderToStaticMarkup(
      <TableView {...defaultProps} visibleParticipants={[makeParticipant()]} />,
    );
    const col = capturedTableOptions!.columns.find((c) => c.header === 'Duration')!;
    const html = renderToStaticMarkup(col.Cell({ cell: { getValue: () => new Date(90_000) } }));
    expect(html).toContain('01:30'); // 90 seconds
  });

  test('Duration Cell: missing duration shows "N/A"', () => {
    renderToStaticMarkup(
      <TableView {...defaultProps} visibleParticipants={[makeParticipant()]} />,
    );
    const col = capturedTableOptions!.columns.find((c) => c.header === 'Duration')!;
    const html = renderToStaticMarkup(col.Cell({ cell: { getValue: () => undefined } }));
    expect(html).toContain('N/A');
  });

  // ── Start Time column ──────────────────────────────────────────────────────

  test('Start Time Cell: epoch-0 date shows "None"', () => {
    renderToStaticMarkup(
      <TableView {...defaultProps} visibleParticipants={[makeParticipant()]} />,
    );
    const col = capturedTableOptions!.columns.find((c) => c.header === 'Start Time')!;
    const html = renderToStaticMarkup(col.Cell({ cell: { getValue: () => new Date(0) } }));
    expect(html).toContain('None');
  });

  test('Start Time Cell: valid date shows locale string', () => {
    renderToStaticMarkup(
      <TableView {...defaultProps} visibleParticipants={[makeParticipant()]} />,
    );
    const col = capturedTableOptions!.columns.find((c) => c.header === 'Start Time')!;
    const d = new Date(2026, 0, 15, 10, 30);
    const html = renderToStaticMarkup(col.Cell({ cell: { getValue: () => d } }));
    expect(html).toContain(d.toLocaleDateString([], { hour: '2-digit', minute: '2-digit' }));
  });

  test('Start Time Cell: missing start time shows "None"', () => {
    renderToStaticMarkup(
      <TableView {...defaultProps} visibleParticipants={[makeParticipant()]} />,
    );
    const col = capturedTableOptions!.columns.find((c) => c.header === 'Start Time')!;
    const html = renderToStaticMarkup(col.Cell({ cell: { getValue: () => undefined } }));
    expect(html).toContain('None');
  });

  // ── Time columns in a real table ───────────────────────────────────────────

  describe('time columns with the real table', () => {
    const NOV_1 = new Date(2026, 10, 1, 12).getTime();
    const NOV_20 = new Date(2026, 10, 20, 12).getTime();
    const DEC_3 = new Date(2026, 11, 3, 12).getTime();
    const timed = (participantId: string, ...times: [number, number][]) => makeParticipant({
      participantId,
      answers: Object.fromEntries(times.map(([startTime, endTime], i) => [
        `task_${i}`, makeStoredAnswer({ startTime, endTime }),
      ])),
    });
    // A mix of valid, missing, and zero/unset times, deliberately out of order.
    const participants = [
      timed('dec', [DEC_3, DEC_3 + 5_000]),
      timed('empty'),
      timed('nov1', [NOV_1 + 1_000, NOV_1 + 4_000], [NOV_1, NOV_1 + 2_000]),
      timed('zero', [0, -1], [0, 0]),
      timed('nov20', [NOV_20, NOV_20 + 60_000]),
      timed('startedOnly', [NOV_20 + 1, -1]),
    ];

    function rowIds(
      initialState: MrtTableOptions<ParticipantDataWithStatus>['initialState'],
      data: ParticipantDataWithStatus[] = participants,
    ) {
      renderToStaticMarkup(<TableView {...defaultProps} visibleParticipants={data} />);
      const columns = capturedTableOptions!.columns as unknown as MrtTableOptions<ParticipantDataWithStatus>['columns'];
      vi.mocked(useMantineReactTable).mockRestore(); // use the real hook for the row model
      const { result } = renderHook(() => useMantineReactTable({
        columns,
        data,
        getRowId: (row) => row.participantId,
        initialState,
      }));
      return result.current.getRowModel().rows.map((row) => row.id);
    }

    test.each([false, true])('Start Time sorts with missing values last (desc: %s)', (desc) => {
      const ids = rowIds({ sorting: [{ id: 'Start Time', desc }] });
      const valid = ['nov1', 'nov20', 'startedOnly', 'dec'];
      expect(ids.slice(0, 4)).toEqual(desc ? [...valid].reverse() : valid);
      expect(ids.slice(4).sort()).toEqual(['empty', 'zero']);
    });

    test.each([false, true])('Duration sorts with missing values last (desc: %s)', (desc) => {
      const ids = rowIds({ sorting: [{ id: 'Duration', desc }] });
      const valid = ['nov1', 'dec', 'nov20'];
      expect(ids.slice(0, 3)).toEqual(desc ? [...valid].reverse() : valid);
      expect(ids.slice(3).sort()).toEqual(['empty', 'startedOnly', 'zero']);
    });

    test.each([false, true])('equal Start Times fall through to the secondary sort (Duration desc: %s)', (desc) => {
      const tied = [
        timed('short', [NOV_1, NOV_1 + 1_000]),
        timed('long', [NOV_1, NOV_1 + 9_000]),
        timed('later', [NOV_20, NOV_20 + 5_000]),
      ];
      const ids = rowIds({ sorting: [{ id: 'Start Time', desc: false }, { id: 'Duration', desc }] }, tied);
      expect(ids).toEqual(desc ? ['long', 'short', 'later'] : ['short', 'long', 'later']);
    });

    test('Start Time column filter matches month text', () => {
      const ids = rowIds({ columnFilters: [{ id: 'Start Time', value: 'Nov' }] });
      expect(ids.sort()).toEqual(['nov1', 'nov20', 'startedOnly']);
    });
  });

  // ── Correct Answers column ─────────────────────────────────────────────────

  test('Correct Answers Cell: shows correct and incorrect counts', () => {
    renderToStaticMarkup(
      <TableView {...defaultProps} visibleParticipants={[makeParticipant()]} />,
    );
    const col = capturedTableOptions!.columns.find((c) => c.header === 'Correct Answers')!;
    // 2 correct, 1 incorrect
    const html = renderToStaticMarkup(col.Cell({ cell: { getValue: () => [true, true, false] } }));
    expect(html).toContain('2'); // correct count
    expect(html).toContain('1'); // incorrect count
  });

  test('Correct Answers accessor excludes legacy answers without correctAnswer', () => {
    const legacyAnswer = makeStoredAnswer({ endTime: 2 });
    delete (legacyAnswer as Partial<typeof legacyAnswer>).correctAnswer;
    const participant = makeParticipant({ answers: { legacyAnswer } });

    renderToStaticMarkup(
      <TableView {...defaultProps} visibleParticipants={[participant]} />,
    );
    const col = capturedTableOptions!.columns.find((c) => c.header === 'Correct Answers')!;

    expect(col.accessorFn!(participant)).toEqual([]);
  });

  // ── Metadata column ────────────────────────────────────────────────────────

  test('Metadata Cell: renders MetaCell with participant metadata', () => {
    renderToStaticMarkup(
      <TableView {...defaultProps} visibleParticipants={[makeParticipant()]} />,
    );
    const col = capturedTableOptions!.columns.find((c) => c.header === 'Metadata')!;
    const html = renderToStaticMarkup(col.Cell({
      cell: {
        getValue: () => ({
          userAgent: 'Mozilla/5.0',
          resolution: { width: 1920, height: 1080 },
          ip: '1.2.3.4',
          language: 'en-US',
        }),
      },
    }));
    expect(html).toContain('Mozilla/5.0');
    expect(html).toContain('1.2.3.4');
  });

  // ── Optional columns ──────────────────────────────────────────────────────

  test('includes Name column when studyConfig has participantNameField', () => {
    const configWithName: StudyConfig = {
      ...emptyConfig,
      uiConfig: { ...emptyConfig.uiConfig, participantNameField: 'name' },
    };
    renderToStaticMarkup(
      <TableView {...defaultProps} studyConfig={configWithName} visibleParticipants={[makeParticipant()]} />,
    );
    expect(capturedTableOptions!.columns.find((c) => c.header === 'Name')).toBeDefined();
  });

  test('includes Condition column when any participant has a condition', () => {
    const participantWithCondition = makeParticipant({ searchParams: { condition: 'condA' } });
    renderToStaticMarkup(
      <TableView {...defaultProps} visibleParticipants={[participantWithCondition]} />,
    );
    expect(capturedTableOptions!.columns.find((c) => c.header === 'Condition')).toBeDefined();
  });
});

// ── MetaCell ─────────────────────────────────────────────────────────────────

describe('MetaCell', () => {
  test('renders all metadata fields', () => {
    const html = renderToStaticMarkup(
      <MetaCell
        metaData={{
          userAgent: 'TestAgent/1.0',
          resolution: { width: 2560, height: 1440 },
          ip: '10.0.0.1',
          language: 'fr-FR',
        }}
      />,
    );
    expect(html).toContain('TestAgent/1.0');
    expect(html).toContain('2560');
    expect(html).toContain('10.0.0.1');
    expect(html).toContain('fr-FR');
  });

  test('renders gracefully when metaData is undefined', () => {
    const html = renderToStaticMarkup(<MetaCell metaData={undefined} />);
    expect(html).toContain('Resolution');
    expect(html).toContain('User Agent');
  });
});

test('release regression: grades a visible response with its saved global store context', () => {
  const studyConfig = createMockStudyConfig({
    components: {
      trial1: {
        type: 'questionnaire',
        response: [{
          id: 'q1', type: 'shortText', prompt: 'Q', visibleIf: { globalVariable: 'show', comparison: 'equals', value: true },
        }],
        correctAnswer: [{ id: 'q1', answer: 'right' }],
      },
    },
  });
  const participant = makeParticipant({
    answers: {
      trial1_0: makeStoredAnswer({
        componentName: 'trial1',
        answer: { q1: 'wrong' },
        endTime: 100,
        correctAnswer: [{ id: 'q1', answer: 'right' }],
        globalStoreEntry: { show: true },
      }),
    },
  });
  try {
    render(<TableView {...defaultProps} studyConfig={studyConfig} allConfigs={{ hash1: studyConfig }} visibleParticipants={[participant]} />);
    const column = capturedTableOptions!.columns.find(({ header }) => header === 'Correct Answers')!;
    expect(column.accessorFn!(participant)).toEqual([false]);
  } finally { cleanup(); }
});
