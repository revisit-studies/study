import { forwardRef, ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  beforeAll, beforeEach, describe, expect, test, vi,
} from 'vitest';
import { useParams } from 'react-router';
import { DEFAULT_THEME } from '@mantine/core';
import { IndividualComponent, StudyConfig } from '../../../../parser/types';
import { ParticipantData, ParticipantDataWithStatus } from '../../../../storage/types';
import { studyComponentToIndividualComponent } from '../../../../utils/handleComponentInheritance';
import { createMockStudyConfig } from '../../../tests/testUtils';
import { StatsView } from '../StatsView';
import { TrialVisualization } from '../TrialVisualization';
import { ResponseVisualization } from '../ResponseVisualization';
import { preloadStudyModules } from '../../../../utils/studyModules';

// Study code under src/public loads on demand; these tests read it synchronously.
beforeAll(async () => {
  await preloadStudyModules([
    'test-response-functions/assets/PartialScore.response.ts',
  ]);
});

// ── mocks ────────────────────────────────────────────────────────────────────

let mockColorScheme = 'light';
beforeEach(() => {
  mockColorScheme = 'light';
  vi.mocked(studyComponentToIndividualComponent).mockImplementation((stepConfig) => stepConfig as IndividualComponent);
});

vi.mock('react-router', () => ({
  useParams: vi.fn(() => ({})),
}));

vi.mock('@mantine/hooks', () => ({
  useDisclosure: () => [true, { toggle: vi.fn() }],
  useResizeObserver: () => [{ current: null }, { width: 800, height: 400 }],
}));

vi.mock('react-vega', () => ({
  VegaLite: ({ spec }: { spec: unknown }) => <div data-vega-spec={JSON.stringify(spec)}>VegaLite</div>,
}));

vi.mock('@mantine/core', async () => ({
  DEFAULT_THEME: (await vi.importActual<{ DEFAULT_THEME: typeof DEFAULT_THEME }>('@mantine/core')).DEFAULT_THEME,
  useMantineTheme: () => DEFAULT_THEME,
  useComputedColorScheme: () => mockColorScheme,
  Box: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  Divider: () => <hr />,
  Flex: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  Paper: forwardRef<HTMLDivElement, { children: ReactNode }>(function Paper({ children }, ref) { // eslint-disable-line prefer-arrow-callback
    return <div ref={ref}>{children}</div>;
  }),
  Text: ({ children }: { children: ReactNode }) => <p>{children}</p>,
  Title: ({ children }: { children: ReactNode }) => <h5>{children}</h5>,
  Collapse: ({ children, expanded: open }: { children: ReactNode; expanded?: boolean }) => (
    open ? <div>{children}</div> : null
  ),
  Code: ({ children }: { children: ReactNode }) => <code>{children}</code>,
  ScrollArea: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  SimpleGrid: ({ children }: { children: ReactNode }) => <div>{children}</div>,
}));

vi.mock('@tabler/icons-react', () => ({
  IconAdjustmentsHorizontal: () => <span>icon-slider</span>,
  IconBubbleText: () => <span>icon-text</span>,
  IconCalendar: () => <span>icon-date</span>,
  IconChartGridDots: () => <span>icon-matrix-cb</span>,
  IconChevronDown: () => <span>icon-chevron</span>,
  IconCodePlus: () => <span>icon-metadata</span>,
  IconCopyCheck: () => <span>icon-buttons</span>,
  IconDots: () => <span>icon-likert</span>,
  IconDragDrop: () => <span>icon-ranking</span>,
  IconGridDots: () => <span>icon-matrix-r</span>,
  IconHtml: () => <span>icon-reactive</span>,
  IconLetterCase: () => <span>icon-textOnly</span>,
  IconNumber123: () => <span>icon-numerical</span>,
  IconRadio: () => <span>icon-radio</span>,
  IconSelect: () => <span>icon-dropdown</span>,
  IconSquares: () => <span>icon-checkbox</span>,
  IconClock: () => <span>icon-time</span>,
}));

vi.mock('../../../../components/interface/StepsPanel', () => ({
  StepsPanel: () => <div>StepsPanel</div>,
}));

vi.mock('../../summary/OverviewStats', () => ({
  OverviewStats: () => <div>OverviewStats</div>,
}));

vi.mock('../../summary/utils', () => ({
  getOverviewStats: vi.fn(() => ({
    participantCounts: {
      total: 5, completed: 3, inProgress: 1, rejected: 1, timedOut: 0, completedLate: 0,
    },
    startDate: null,
    endDate: null,
    avgTime: NaN,
    avgCleanTime: NaN,
    participantsWithInvalidCleanTimeCount: 0,
    correctness: NaN,
  })),
}));

vi.mock('../../../../utils/handleComponentInheritance', () => ({
  studyComponentToIndividualComponent: vi.fn((stepConfig: IndividualComponent) => stepConfig),
}));

// ── fixtures ─────────────────────────────────────────────────────────────────

const emptyConfig: StudyConfig = createMockStudyConfig({
  components: { trial1: { type: 'questionnaire', response: [] } },
  sequence: { order: 'fixed', components: ['trial1'] },
});

const mockParticipant: ParticipantDataWithStatus = {
  participantId: 'p1',
  participantConfigHash: 'hash-1',
  sequence: {
    id: 'root', order: 'fixed', orderPath: 'root', components: [], skip: [],
  },
  participantIndex: 0,
  answers: {},
  searchParams: {},
  metadata: {
    userAgent: '', resolution: { width: 0, height: 0 }, language: '', ip: '',
  },
  completed: true,
  timedOut: false,
  rejected: false,
  participantTags: [],
  stage: 'DEFAULT',
};

const mockTrialConfig: IndividualComponent = {
  type: 'questionnaire',
  response: [],
};

// ── StatsView ─────────────────────────────────────────────────────────────────

describe('StatsView', () => {
  beforeEach(() => {
    vi.mocked(useParams).mockReturnValue({});
  });

  test('shows "No data available" when visibleParticipants is empty', () => {
    const html = renderToStaticMarkup(
      <StatsView studyConfig={emptyConfig} visibleParticipants={[]} />,
    );
    expect(html).toContain('No data available.');
  });

  test('shows StepsPanel and TrialVisualization when participants exist', () => {
    const html = renderToStaticMarkup(
      <StatsView studyConfig={emptyConfig} visibleParticipants={[mockParticipant]} />,
    );
    expect(html).toContain('StepsPanel');
  });

  test('shows OverviewStats when trialId is set and not "end"', () => {
    vi.mocked(useParams).mockReturnValue({ trialId: 'trial1' });
    const html = renderToStaticMarkup(
      <StatsView studyConfig={emptyConfig} visibleParticipants={[mockParticipant]} />,
    );
    expect(html).toContain('OverviewStats');
  });

  test('no OverviewStats when trialId is undefined', () => {
    vi.mocked(useParams).mockReturnValue({});
    const html = renderToStaticMarkup(
      <StatsView studyConfig={emptyConfig} visibleParticipants={[mockParticipant]} />,
    );
    expect(html).not.toContain('OverviewStats');
  });

  test('no OverviewStats when trialId is "end"', () => {
    vi.mocked(useParams).mockReturnValue({ trialId: 'end' });
    const html = renderToStaticMarkup(
      <StatsView studyConfig={emptyConfig} visibleParticipants={[mockParticipant]} />,
    );
    expect(html).not.toContain('OverviewStats');
  });
});

// ── TrialVisualization ───────────────────────────────────────────────────────

describe('TrialVisualization', () => {
  test('shows "No trial selected" when trialId is undefined', () => {
    const html = renderToStaticMarkup(
      <TrialVisualization participantData={[]} studyConfig={emptyConfig} />,
    );
    expect(html).toContain('No trial selected');
  });

  test('shows end-component message when trialId is "end"', () => {
    const html = renderToStaticMarkup(
      <TrialVisualization participantData={[]} studyConfig={emptyConfig} trialId="end" />,
    );
    expect(html).toContain('The end component has no data.');
  });

  test('renders ResponseVisualization items when trialId matches a component', () => {
    vi.mocked(studyComponentToIndividualComponent).mockReturnValue({
      type: 'questionnaire',
      response: [{
        type: 'radio', id: 'q1', prompt: 'Pick one', options: [],
      }],
    });

    const html = renderToStaticMarkup(
      <TrialVisualization participantData={[]} studyConfig={emptyConfig} trialId="trial1" />,
    );
    // Config and Timing metadata block + q1 response block
    expect(html).toContain('Config and Timing');
    expect(html).toContain('q1');
  });
});

// ── ResponseVisualization ────────────────────────────────────────────────────

describe('ResponseVisualization', () => {
  const answeredParticipant = {
    ...mockParticipant,
    answers: {
      trial1_0: {
        answer: { q1: 'A' },
        startTime: 1,
        endTime: 2,
        componentName: 'trial1',
        trialOrder: '0',
        windowEvents: [],
        timedOut: false,
      },
    },
  } as unknown as ParticipantData;

  const baseProps = {
    participantData: [answeredParticipant] as ParticipantData[],
    trialId: 'trial1',
    trialConfig: mockTrialConfig,
  };

  test.each(['light', 'dark'])('themes analysis chart furniture in %s mode without changing data colors', (scheme) => {
    mockColorScheme = scheme;
    const html = renderToStaticMarkup(
      <ResponseVisualization
        {...baseProps}
        response={{
          id: 'q1', type: 'radio', prompt: '', options: ['A', 'B'],
        }}
        trialConfig={{ ...mockTrialConfig, correctAnswer: [{ id: 'q1', answer: 'A' }] }}
      />,
    );
    const doc = new DOMParser().parseFromString(html, 'text/html');
    const spec = JSON.parse(doc.querySelector('[data-vega-spec]')!.getAttribute('data-vega-spec')!);
    const text = scheme === 'dark' ? DEFAULT_THEME.colors.dark[0] : DEFAULT_THEME.black;
    expect(spec.config.background).toBe(scheme === 'dark' ? DEFAULT_THEME.colors.dark[7] : DEFAULT_THEME.white);
    expect(spec.config.axis).toMatchObject({ labelColor: text, titleColor: text });
    expect(spec.config.header).toEqual({ labelColor: text, titleColor: text });
    expect(spec.config.legend).toEqual({ labelColor: text, titleColor: text });
    expect(spec.encoding.color.scale.range).toEqual(['#69DB7C', '#FFD43B', '#ADB5BD', '#868E96']);
  });

  test('uses canonical acceptance results to color accepted list values', () => {
    const participantWithAcceptedAlias = {
      ...answeredParticipant,
      answers: {
        trial1_0: {
          ...answeredParticipant.answers.trial1_0,
          answer: { q1: 'uSa' },
        },
      },
    } as unknown as ParticipantData;
    const html = renderToStaticMarkup(
      <ResponseVisualization
        {...baseProps}
        participantData={[participantWithAcceptedAlias]}
        response={{
          id: 'q1', type: 'radio', prompt: '', options: ['USA'],
        }}
        trialConfig={{
          ...mockTrialConfig,
          correctAnswer: [
            {
              id: 'q1', answer: 'United States', acceptableAnswers: ['USA'], caseSensitive: false,
            },
          ],
        }}
      />,
    );
    const doc = new DOMParser().parseFromString(html, 'text/html');
    const spec = JSON.parse(doc.querySelector('[data-vega-spec]')!.getAttribute('data-vega-spec')!);

    expect(spec.data.values[0].result).toBe('correct');
    expect(spec.data.values[0].order).toBe(0);
    expect(spec.encoding.order.field).toBe('order');
  });

  test('preserves correctness on flattened matrix chart data', () => {
    const participantWithMatrixAnswer = {
      ...answeredParticipant,
      answers: {
        trial1_0: {
          ...answeredParticipant.answers.trial1_0,
          answer: { q1: { Q1: 'A|B' } },
        },
      },
    } as unknown as ParticipantData;
    const html = renderToStaticMarkup(
      <ResponseVisualization
        {...baseProps}
        participantData={[participantWithMatrixAnswer]}
        response={{
          id: 'q1', type: 'matrix-checkbox', prompt: '', questionOptions: ['Q1'], answerOptions: ['A', 'B'],
        }}
        trialConfig={{
          ...mockTrialConfig,
          correctAnswer: [{ id: 'q1', answer: [['A', 'B']] }],
        }}
      />,
    );
    const doc = new DOMParser().parseFromString(html, 'text/html');
    const spec = JSON.parse(doc.querySelector('[data-vega-spec]')!.getAttribute('data-vega-spec')!);

    expect(spec.data.values).toEqual([
      {
        question: 'Q1', value: 'A', result: 'correct', order: 0,
      },
      {
        question: 'Q1', value: 'B', result: 'correct', order: 0,
      },
    ]);
  });

  test('colors matrix alternatives using configured order for numeric row IDs', () => {
    const participant = {
      ...answeredParticipant,
      answers: {
        trial1_0: {
          ...answeredParticipant.answers.trial1_0,
          answer: { q1: { 10: 'A', 2: 'B' } },
        },
      },
    } as unknown as ParticipantData;
    const html = renderToStaticMarkup(
      <ResponseVisualization
        {...baseProps}
        participantData={[participant]}
        response={{
          id: 'q1', type: 'matrix-checkbox', prompt: '', questionOptions: ['10', '2'], answerOptions: ['A', 'B'],
        }}
        trialConfig={{ ...mockTrialConfig, correctAnswer: [{ id: 'q1', acceptableAnswers: [[['A'], ['B']]] }] }}
      />,
    );
    const doc = new DOMParser().parseFromString(html, 'text/html');
    const spec = JSON.parse(doc.querySelector('[data-vega-spec]')!.getAttribute('data-vega-spec')!);

    expect(spec.data.values).toEqual([
      {
        question: '2', value: 'B', result: 'correct', order: 0,
      },
      {
        question: '10', value: 'A', result: 'correct', order: 0,
      },
    ]);
  });

  test('metadata type: shows icon and config JSON code block', () => {
    const html = renderToStaticMarkup(
      <ResponseVisualization
        {...baseProps}
        response={{ id: 'Config and Timing', type: 'metadata' }}
      />,
    );
    expect(html).toContain('icon-metadata');
    expect(html).toContain('Config and Timing');
    // JSON of trialConfig rendered in Code block (quotes are HTML-entity encoded)
    expect(html).toContain('questionnaire');
  });

  test('metadata type: renders VegaLite timing histogram in right panel', () => {
    const html = renderToStaticMarkup(
      <ResponseVisualization
        {...baseProps}
        response={{ id: 'Config and Timing', type: 'metadata' }}
      />,
    );
    expect(html).toContain('VegaLite');
  });

  test('shortText type: shows text icon and Response Values section', () => {
    const html = renderToStaticMarkup(
      <ResponseVisualization
        {...baseProps}
        response={{ type: 'shortText', id: 'q1', prompt: 'Enter text' }}
      />,
    );
    expect(html).toContain('icon-text');
    expect(html).toContain('Response Values');
  });

  test('textOnly type: shows N/A for response values', () => {
    const html = renderToStaticMarkup(
      <ResponseVisualization
        {...baseProps}
        response={{ type: 'textOnly', id: 'q1', prompt: '' }}
      />,
    );
    expect(html).toContain('N/A');
  });

  test('radio type: shows radio icon and VegaLite chart', () => {
    const html = renderToStaticMarkup(
      <ResponseVisualization
        {...baseProps}
        response={{
          type: 'radio', id: 'q1', prompt: 'Pick one', options: ['A', 'B'],
        }}
      />,
    );
    expect(html).toContain('icon-radio');
    expect(html).toContain('VegaLite');
  });

  test('sorts date responses chronologically across years', () => {
    const participantWithDate = (date: string) => ({
      ...mockParticipant,
      answers: {
        trial1_0: {
          answer: { date },
          startTime: 1,
          endTime: 2,
          componentName: 'trial1',
          trialOrder: '0',
          windowEvents: [],
          timedOut: false,
        },
      },
    }) as unknown as ParticipantData;
    const html = renderToStaticMarkup(
      <ResponseVisualization
        {...baseProps}
        participantData={[
          participantWithDate('01/01/2026'),
          participantWithDate('12/31/2025'),
        ]}
        response={{ type: 'date', id: 'date', prompt: 'Select a date.' }}
      />,
    );

    expect(html).toContain('sort&quot;:[&quot;12/31/2025&quot;,&quot;01/01/2026&quot;]');
  });

  test('radio type: shows the no-data message when answers exist but lack this response', () => {
    const participantWithoutQ1 = {
      ...mockParticipant,
      answers: {
        trial1_0: {
          answer: { other: 'B' },
          startTime: 1,
          endTime: 2,
          componentName: 'trial1',
          trialOrder: '0',
          windowEvents: [],
          timedOut: false,
        },
      },
    } as unknown as ParticipantData;
    const html = renderToStaticMarkup(
      <ResponseVisualization
        {...baseProps}
        participantData={[participantWithoutQ1]}
        response={{
          type: 'radio', id: 'q1', prompt: 'Pick one', options: ['A', 'B'],
        }}
      />,
    );
    expect(html).toContain('No responses for this task yet.');
    expect(html).not.toContain('VegaLite');
  });

  test('radio type: shows a no-data message instead of a chart when there are no responses', () => {
    const html = renderToStaticMarkup(
      <ResponseVisualization
        {...baseProps}
        participantData={[]}
        response={{
          type: 'radio', id: 'q1', prompt: 'Pick one', options: ['A', 'B'],
        }}
      />,
    );
    expect(html).toContain('No responses for this task yet.');
    expect(html).not.toContain('VegaLite');
  });

  test('numerical type: shows numerical icon and VegaLite chart', () => {
    const html = renderToStaticMarkup(
      <ResponseVisualization
        {...baseProps}
        response={{ type: 'numerical', id: 'q1', prompt: 'Enter number' }}
      />,
    );
    expect(html).toContain('icon-numerical');
    expect(html).toContain('VegaLite');
  });

  test('uses saved response scores without replacing their classification in Vega transforms', () => {
    const participant = {
      ...mockParticipant,
      answers: {
        trial1_0: {
          answer: {
            q1: 5,
          },
          startTime: 1,
          endTime: 2,
          componentName: 'trial1',
          trialOrder: '0',
          windowEvents: [],
          timedOut: false,
          checkAnswer: {
            attemptsUsed: 1,
            correct: true,
            responses: { q1: true },
            scores: { q1: 1 },
            answerSnapshot: { q1: 5 },
          },
        },
      },
    } as unknown as ParticipantData;
    const html = renderToStaticMarkup(
      <ResponseVisualization
        {...baseProps}
        participantData={[participant]}
        response={{
          type: 'numerical',
          id: 'q1',
          prompt: 'Enter number',
          path: 'test-response-functions/assets/PartialScore.response.ts',
        }}
        trialConfig={{ ...mockTrialConfig, correctAnswer: [{ id: 'q1', answer: 10 }] }}
      />,
    );
    const doc = new DOMParser().parseFromString(html, 'text/html');
    const spec = JSON.parse(doc.querySelector('[data-vega-spec]')!.getAttribute('data-vega-spec')!);

    expect(spec.data.values[0].result).toBe('correct');
    expect(spec.data.values[0].order).toBe(0);
    expect(spec.transform.some((transform: { calculate?: string }) => transform.calculate?.includes('result'))).toBe(false);
  });

  test.each([
    { rules: [{ id: 'q1', answer: 10, correctnessThreshold: 0.7 }], expected: 'correct' },
    { rules: [], expected: 'partial' },
  ])('uses saved dynamic grading rules for chart classification: $expected', ({ rules, expected }) => {
    const answer = { q1: 5 };
    const participant = {
      ...mockParticipant,
      answers: {
        trial1_0: {
          answer,
          correctAnswer: rules,
          startTime: 1,
          endTime: 2,
          componentName: 'trial1',
          trialOrder: '0',
          checkAnswer: {
            attemptsUsed: 1, correct: expected === 'correct', responses: {}, scores: { q1: 0.75 }, answerSnapshot: answer,
          },
        },
      },
    } as unknown as ParticipantData;
    const response = { type: 'numerical' as const, id: 'q1', prompt: 'Score' };
    const html = renderToStaticMarkup(<ResponseVisualization
      {...baseProps}
      participantData={[participant]}
      response={response}
      trialConfig={{ ...mockTrialConfig, response: [response], correctAnswer: [{ id: 'q1', answer: 10, correctnessThreshold: expected === 'correct' ? 1 : 0.7 }] }}
    />);
    const doc = new DOMParser().parseFromString(html, 'text/html');
    const spec = JSON.parse(doc.querySelector('[data-vega-spec]')!.getAttribute('data-vega-spec')!);
    expect(spec.data.values[0].result).toBe(expected);
  });

  test('classifies saved scores using the participant archived correctness threshold', () => {
    const participant = {
      ...mockParticipant,
      answers: {
        trial1_0: {
          answer: { q1: 5 },
          startTime: 1,
          endTime: 2,
          componentName: 'trial1',
          trialOrder: '0',
          windowEvents: [],
          timedOut: false,
          checkAnswer: {
            attemptsUsed: 1,
            correct: false,
            responses: { q1: false },
            scores: { q1: 0.75 },
            answerSnapshot: { q1: 5 },
          },
        },
      },
    } as unknown as ParticipantData;
    const response = { type: 'numerical' as const, id: 'q1', prompt: 'Enter number' };
    const html = renderToStaticMarkup(
      <ResponseVisualization
        {...baseProps}
        participantData={[participant]}
        response={response}
        trialConfig={{
          ...mockTrialConfig,
          response: [response],
          correctAnswer: [{ id: 'q1', answer: 10, correctnessThreshold: 0.8 }],
        }}
        allConfigs={{
          'hash-1': {
            ...emptyConfig,
            components: {
              trial1: {
                type: 'questionnaire',
                response: [response],
                correctAnswer: [{ id: 'q1', answer: 10, correctnessThreshold: 0.7 }],
              },
            },
          },
        }}
      />,
    );
    const doc = new DOMParser().parseFromString(html, 'text/html');
    const spec = JSON.parse(doc.querySelector('[data-vega-spec]')!.getAttribute('data-vega-spec')!);

    expect(spec.data.values[0].result).toBe('correct');
  });

  test('does not classify a populated default marked Don\'t Know as correct at a zero threshold', () => {
    const response = {
      type: 'numerical' as const,
      id: 'q1',
      prompt: 'Enter number',
      withDontKnow: true,
    };
    const participant = {
      ...mockParticipant,
      answers: {
        trial1_0: {
          answer: { q1: 10, 'q1-dontKnow': true },
          startTime: 1,
          endTime: 2,
          componentName: 'trial1',
          trialOrder: '0',
          windowEvents: [],
          timedOut: false,
          checkAnswer: {
            attemptsUsed: 1,
            correct: false,
            responses: { q1: false },
            scores: { q1: 1 },
            answerSnapshot: { q1: 10, 'q1-dontKnow': true },
          },
        },
      },
    } as unknown as ParticipantData;
    const html = renderToStaticMarkup(
      <ResponseVisualization
        {...baseProps}
        participantData={[participant]}
        response={response}
        trialConfig={{
          ...mockTrialConfig,
          response: [response],
          correctAnswer: [{ id: 'q1', answer: 10, correctnessThreshold: 0 }],
        }}
      />,
    );
    const doc = new DOMParser().parseFromString(html, 'text/html');
    const spec = JSON.parse(doc.querySelector('[data-vega-spec]')!.getAttribute('data-vega-spec')!);

    expect(spec.data.values[0].result).toBe('incorrect');
    expect(spec.data.values[0].order).toBe(2);
  });

  test('marks classification unknown when the participant archived config is unavailable', () => {
    const participant = {
      ...mockParticipant,
      answers: {
        trial1_0: {
          answer: { q1: 'A' },
          startTime: 1,
          endTime: 2,
          componentName: 'trial1',
          trialOrder: '0',
          windowEvents: [],
          timedOut: false,
        },
      },
    } as unknown as ParticipantData;
    const html = renderToStaticMarkup(
      <ResponseVisualization
        {...baseProps}
        participantData={[participant]}
        response={{
          type: 'radio', id: 'q1', prompt: 'Pick one', options: ['A', 'B'],
        }}
        trialConfig={{ ...mockTrialConfig, correctAnswer: [{ id: 'q1', answer: 'A' }] }}
        allConfigs={{}}
      />,
    );
    const doc = new DOMParser().parseFromString(html, 'text/html');
    const spec = JSON.parse(doc.querySelector('[data-vega-spec]')!.getAttribute('data-vega-spec')!);

    expect(spec.data.values[0].result).toBe('unknown');
  });

  test('shows response score classifications for scorer-only charts', () => {
    const participant = {
      ...mockParticipant,
      answers: {
        trial1_0: {
          answer: { q1: 5 },
          startTime: 1,
          endTime: 2,
          componentName: 'trial1',
          trialOrder: '0',
          windowEvents: [],
          timedOut: false,
        },
      },
    } as unknown as ParticipantData;
    const response = {
      type: 'numerical' as const,
      id: 'q1',
      prompt: 'Enter number',
      path: 'test-response-functions/assets/PartialScore.response.ts',
    };
    const html = renderToStaticMarkup(
      <ResponseVisualization
        {...baseProps}
        participantData={[participant]}
        response={response}
        trialConfig={{ ...mockTrialConfig, response: [response], correctAnswer: [] }}
      />,
    );
    const doc = new DOMParser().parseFromString(html, 'text/html');
    const spec = JSON.parse(doc.querySelector('[data-vega-spec]')!.getAttribute('data-vega-spec')!);

    expect(spec.data.values[0].result).toBe('unknown');
    expect(spec.encoding.color.field).toBe('result');
  });

  test('uses the saved controller score to exclude historically hidden response charts', () => {
    const participant = {
      ...mockParticipant,
      answers: {
        trial1_0: {
          answer: { controller: 10, followUp: 'answer' },
          startTime: 1,
          endTime: 2,
          componentName: 'trial1',
          trialOrder: '0',
          windowEvents: [],
          timedOut: false,
          checkAnswer: {
            attemptsUsed: 1,
            correct: false,
            responses: { controller: false },
            scores: { controller: 0.5 },
            answerSnapshot: { controller: 10, followUp: 'answer' },
          },
        },
      },
    } as unknown as ParticipantData;
    const html = renderToStaticMarkup(
      <ResponseVisualization
        {...baseProps}
        participantData={[participant]}
        response={{
          type: 'numerical',
          id: 'followUp',
          prompt: 'Follow up',
          visibleIf: { responseId: 'controller', comparison: 'isCorrect', value: true },
        }}
        trialConfig={{
          ...mockTrialConfig,
          response: [
            {
              type: 'numerical',
              id: 'controller',
              prompt: 'Score',
              path: 'test-response-functions/assets/PartialScore.response.ts',
            },
            {
              type: 'numerical',
              id: 'followUp',
              prompt: 'Follow up',
              visibleIf: { responseId: 'controller', comparison: 'isCorrect', value: true },
            },
          ],
          correctAnswer: [{ id: 'controller', answer: 10 }, { id: 'followUp', answer: 3 }],
        }}
      />,
    );

    expect(html).toContain('No responses for this task yet.');
  });

  test('slider type: shows slider icon and VegaLite chart', () => {
    const html = renderToStaticMarkup(
      <ResponseVisualization
        {...baseProps}
        response={{
          type: 'slider', id: 'q1', prompt: 'Rate', options: [{ label: 'Lo', value: 0 }, { label: 'Hi', value: 100 }],
        }}
      />,
    );
    expect(html).toContain('icon-slider');
    expect(html).toContain('VegaLite');
  });

  test('likert type: shows likert icon and VegaLite chart', () => {
    const html = renderToStaticMarkup(
      <ResponseVisualization
        {...baseProps}
        response={{
          type: 'likert', id: 'q1', prompt: 'Rate', numItems: 5,
        }}
      />,
    );
    expect(html).toContain('icon-likert');
    expect(html).toContain('VegaLite');
  });

  test('matrix-radio type: shows matrix icon and VegaLite chart', () => {
    const html = renderToStaticMarkup(
      <ResponseVisualization
        {...baseProps}
        response={{
          type: 'matrix-radio', id: 'q1', prompt: 'Matrix', questionOptions: ['Q1'], answerOptions: ['A', 'B'],
        }}
      />,
    );
    expect(html).toContain('icon-matrix-r');
    expect(html).toContain('VegaLite');
  });

  test('matrix-checkbox type: shows matrix-cb icon and VegaLite chart', () => {
    const html = renderToStaticMarkup(
      <ResponseVisualization
        {...baseProps}
        response={{
          type: 'matrix-checkbox', id: 'q1', prompt: 'Matrix', questionOptions: ['Q1'], answerOptions: ['A', 'B'],
        }}
      />,
    );
    expect(html).toContain('icon-matrix-cb');
    expect(html).toContain('VegaLite');
  });

  test('shows Response Specification JSON for non-metadata types', () => {
    const html = renderToStaticMarkup(
      <ResponseVisualization
        {...baseProps}
        response={{
          type: 'radio', id: 'q1', prompt: 'Pick one', options: ['A'],
        }}
      />,
    );
    expect(html).toContain('Response Specification');
  });

  test('shows Correct Answer block when trialConfig has a matching correctAnswer', () => {
    const trialConfigWithAnswer: IndividualComponent = {
      ...mockTrialConfig,
      correctAnswer: [{ id: 'q1', answer: 'A' }],
    };

    const html = renderToStaticMarkup(
      <ResponseVisualization
        participantData={[]}
        trialId="trial1"
        trialConfig={trialConfigWithAnswer}
        response={{
          type: 'radio', id: 'q1', prompt: 'Pick one', options: ['A', 'B'],
        }}
      />,
    );
    expect(html).toContain('Correct Answer');
  });
});
