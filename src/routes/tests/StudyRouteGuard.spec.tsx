import { MantineProvider } from '@mantine/core';
import { render } from '@testing-library/react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  MemoryRouter, Route, Routes, useLocation,
} from 'react-router';
import {
  afterEach, beforeEach, describe, expect, test, vi,
} from 'vitest';
import { StudyRouteGuard } from '../StudyRouteGuard';
import { encryptIndex } from '../../utils/encryptDecryptIndex';
import { makeStoredAnswer, makeStudyConfig } from '../../tests/utils';
import { createGlobalStoreSubmission } from '../../store/globalStoreProvenance';
import { StoreState } from '../../store/types';

const studyConfig = makeStudyConfig({
  components: {
    estimate: {
      type: 'questionnaire',
      response: [{
        type: 'numerical',
        id: 'amount',
        prompt: 'Estimate',
        visibleIf: { globalVariable: 'showEstimate', comparison: 'equals', value: true },
      }],
      correctAnswer: [{ id: 'amount', answer: 10 }],
    },
    intro: { type: 'questionnaire', response: [{ id: 'amount', type: 'numerical', prompt: 'Amount' }] },
    'trials__mixed=%221%22__trial': { type: 'markdown', path: 'intro.md', response: [] },
  },
  sequence: {
    order: 'fixed',
    components: ['intro', { id: 'adaptive', order: 'dynamic', functionPath: 'adaptive.ts' }],
  },
});
const sequence: StoreState['sequence'] = {
  order: 'fixed',
  orderPath: 'root',
  skip: [],
  components: ['intro', {
    id: 'adaptive', order: 'dynamic', orderPath: 'root-1', skip: [], components: [],
  }],
};
const renderStudy = vi.fn(() => <div>Study content</div>);
let answers: StoreState['answers'] = {};
let completed = false;
let clickedPrevious = false;
let skip: StoreState['sequence']['skip'] = [];
let showEstimate: boolean | undefined = true;
let globalStoreGraph: StoreState['globalStoreGraph'];

vi.mock('../../store/hooks/useStudyConfig', () => ({
  useStudyConfig: () => ({ ...studyConfig, globalVariables: showEstimate === undefined ? undefined : { showEstimate } }),
}));

vi.mock('../../store/store', () => ({
  useFlatSequence: () => ['intro', 'adaptive', 'end'],
  useStoreSelector: (selector: (state: Pick<StoreState, 'answers' | 'clickedPrevious' | 'completed' | 'globalStoreGraph' | 'modes' | 'sequence'>) => unknown) => selector({
    answers, clickedPrevious, completed, globalStoreGraph, sequence: { ...sequence, skip }, modes: { developmentModeEnabled: false, dataCollectionEnabled: true, dataSharingEnabled: false },
  }),
}));

function StudyContent() {
  return renderStudy();
}

function renderPath(path: string) {
  return renderToStaticMarkup(
    <MantineProvider>
      <MemoryRouter initialEntries={[`/study/${path}`]}>
        <Routes>
          <Route
            path="/:studyId/:index?/:funcIndex?"
            element={<StudyRouteGuard><StudyContent /></StudyRouteGuard>}
          />
        </Routes>
      </MemoryRouter>
    </MantineProvider>,
  );
}

function expectParticipantLocation(initialStep: string, destination: string) {
  vi.stubGlobal('matchMedia', vi.fn(() => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() })));

  function CurrentLocation() {
    const { pathname, search } = useLocation();
    return <div>{pathname + search}</div>;
  }

  const view = render(
    <MantineProvider>
      <MemoryRouter initialEntries={[`/study/${initialStep}?condition=training`]}>
        <Routes>
          <Route path="/:studyId/:index/:funcIndex?" element={<StudyRouteGuard><CurrentLocation /></StudyRouteGuard>} />
        </Routes>
      </MemoryRouter>
    </MantineProvider>,
  );
  expect(view.getByText(`/study/${destination}?condition=training`)).toBeDefined();
  view.unmount();
}

describe('StudyRouteGuard', () => {
  beforeEach(() => {
    renderStudy.mockClear();
    answers = {};
    completed = false;
    clickedPrevious = false;
    skip = [];
    showEstimate = true;
    globalStoreGraph = undefined;
  });

  afterEach(() => vi.unstubAllGlobals());

  test.each([
    '', encryptIndex(0), encryptIndex(2),
    `${encryptIndex(1)}/${encryptIndex(0)}`,
    'reviewer-intro', `reviewer-${encodeURIComponent('trials__mixed=%221%22__trial')}`,
    '__trainingFailed', '__timedOut',
  ])('preserves valid navigation to %s', (path) => {
    expect(renderPath(path)).toContain('Study content');
    expect(renderStudy).toHaveBeenCalledOnce();
  });

  test.each([
    `${encryptIndex(0)}\u0100`, 'invalid-base64', btoa('not ciphertext'),
    encryptIndex(-1), encryptIndex(1.5), encryptIndex(3),
    encryptIndex(Number.MAX_SAFE_INTEGER + 1),
    `${encryptIndex(1)}/\u0100`, `${encryptIndex(1)}/${encryptIndex(-1)}`,
    `${encryptIndex(1)}/${encryptIndex(1)}`, `${encryptIndex(1)}/${encryptIndex(999)}`,
    `${encryptIndex(0)}/${encryptIndex(0)}`,
    'reviewer-missing', '__missing',
  ])('shows 404 without mounting study content for %s', (path) => {
    const html = renderPath(path);
    expect(html).toContain('404');
    expect(html).toContain('href="mailto:test@test.com"');
    expect(renderStudy).not.toHaveBeenCalled();
  });

  test.each([0, 1, 2])('allows saved iterations and the next iteration %i after restoring answers', (iteration) => {
    [0, 1].forEach((ordinal) => {
      const identifier = `adaptive_1_intro_${ordinal}`;
      answers[identifier] = makeStoredAnswer({ identifier, componentName: 'intro', trialOrder: `1_${ordinal}` });
    });

    expect(renderPath(`${encryptIndex(1)}/${encryptIndex(iteration)}`)).toContain('Study content');
  });

  test('separates the support email from the preceding word', () => {
    const identifier = 'adaptive_1_estimate_0';
    answers[identifier] = makeStoredAnswer({
      identifier,
      componentName: 'estimate',
      trialOrder: '1_0',
      correctAnswer: [{ id: 'amount', answer: '{{missing}}' }],
    });

    expect(renderPath(`${encryptIndex(1)}/${encryptIndex(0)}`)).toMatch(/to the study team at <a/);
  });

  test('blocks a dynamic trial once its invalid grading rule is generated', () => {
    const path = `${encryptIndex(1)}/${encryptIndex(0)}`;
    expect(renderPath(path)).toContain('Study content');
    renderStudy.mockClear();

    const identifier = 'adaptive_1_estimate_0';
    answers[identifier] = makeStoredAnswer({
      identifier,
      componentName: 'estimate',
      trialOrder: '1_0',
      endTime: -1,
      correctAnswer: [{ id: 'amount', acceptableAnswers: ['{{missing}}'] }],
    });

    const html = renderPath(path);
    expect(html).toContain('This study can’t continue');
    expect(html).toContain('Grading rule field: /correctAnswer/0/acceptableAnswers/0');
    expect(html).not.toContain('{{missing}}');
    expect(renderStudy).not.toHaveBeenCalled();
    answers[identifier] = { ...answers[identifier], endTime: 1 };
    expect(renderPath(path)).toContain('This study can’t continue');
    expect(renderPath(`${path}?participantId=historical`)).toContain('Study content');

    completed = true;
    expect(renderPath(path)).toContain('Study content');
    completed = false;

    showEstimate = false;
    expect(renderPath(path)).toContain('Study content');
  });

  test.each([
    ['intro_0', '0', encryptIndex(0)],
    ['adaptive_1_intro_0', '1_0', `${encryptIndex(1)}/${encryptIndex(0)}`],
  ])('resumes past submitted trial %s with an unresolved grading rule', (earlier, trialOrder, initialStep) => {
    showEstimate = undefined;
    const later = 'adaptive_1_intro_1';
    answers = {
      adaptive_1_intro_0: makeStoredAnswer({
        identifier: 'adaptive_1_intro_0', componentName: 'intro', trialOrder: '1_0', endTime: 1,
      }),
      [earlier]: makeStoredAnswer({
        identifier: earlier,
        componentName: 'intro',
        trialOrder,
        endTime: 1,
        correctAnswer: [{ id: 'amount', answer: '{{oldRule}}' }],
      }),
      [later]: makeStoredAnswer({
        identifier: later, componentName: 'intro', trialOrder: '1_1', endTime: 2,
      }),
    };
    expectParticipantLocation(initialStep, `${encryptIndex(1)}/${encryptIndex(1)}`);
  });

  test.each([
    ['intro_0', '0', encryptIndex(0), encryptIndex(1)],
    ['adaptive_1_intro_0', '1_0', `${encryptIndex(1)}/${encryptIndex(0)}`, `${encryptIndex(1)}/${encryptIndex(1)}`],
  ])('continues when %s is the latest submitted trial and has an unresolved grading rule', (identifier, trialOrder, initialStep, nextStep) => {
    showEstimate = undefined;
    answers[identifier] = makeStoredAnswer({
      identifier,
      componentName: 'intro',
      trialOrder,
      endTime: 1,
      correctAnswer: [{ id: 'amount', answer: '{{oldRule}}' }],
    });

    expectParticipantLocation(initialStep, nextStep);
  });

  test('uses the saved answer to follow a configured skip when resuming', () => {
    showEstimate = undefined;
    skip = [{
      check: 'response',
      name: 'intro',
      responseId: 'amount',
      comparison: 'equal',
      value: 20,
      to: 'end',
    }];
    const identifier = 'intro_0';
    answers[identifier] = makeStoredAnswer({
      identifier,
      componentName: 'intro',
      trialOrder: '0',
      endTime: 1,
      answer: { amount: 20 },
      correctAnswer: [{ id: 'amount', answer: '{{oldRule}}' }],
    });

    expectParticipantLocation(encryptIndex(0), encryptIndex(2));
  });

  test('resumes past an unresolved submission without counting later dynamic drafts in its skip rule', () => {
    showEstimate = undefined;
    skip = [{
      check: 'block', condition: 'numCorrect', value: 1, to: 'end',
    }];
    const identifier = 'intro_0';
    const draft = 'adaptive_1_estimate_0';
    answers = {
      [identifier]: makeStoredAnswer({
        identifier,
        componentName: 'intro',
        trialOrder: '0',
        endTime: 1,
        answer: { amount: 20 },
        correctAnswer: [{ id: 'amount', answer: '{{oldRule}}' }],
      }),
      [draft]: makeStoredAnswer({
        identifier: draft,
        componentName: 'estimate',
        trialOrder: '1_0',
        endTime: -1,
        answer: { amount: 10 },
        correctAnswer: [{ id: 'amount', answer: 10 }],
      }),
    };

    expectParticipantLocation(encryptIndex(0), encryptIndex(1));
  });

  test('resumes a global-store study using the accepted submission and its resulting store', () => {
    skip = [{
      check: 'globalVariable', variable: 'showEstimate', comparison: 'equals', value: false, to: 'end',
    }];
    const identifier = 'intro_0';
    answers[identifier] = makeStoredAnswer({
      identifier,
      componentName: 'intro',
      trialOrder: '0',
      endTime: 1,
      answer: { amount: 20 },
      correctAnswer: [{ id: 'amount', answer: '{{oldRule}}' }],
    });
    const accepted = createGlobalStoreSubmission(undefined, { showEstimate: true }, answers[identifier], { showEstimate: false }, [], {});
    globalStoreGraph = accepted.graph;

    expectParticipantLocation(encryptIndex(0), encryptIndex(2));
  });

  test.each([false, true])('blocks an unresolved rule when the participant has gone back to edit (global store: %s)', (usesGlobalStore) => {
    showEstimate = usesGlobalStore ? true : undefined;
    clickedPrevious = true;
    const identifier = 'intro_0';
    answers[identifier] = makeStoredAnswer({
      identifier,
      componentName: 'intro',
      trialOrder: '0',
      endTime: 1,
      correctAnswer: [{ id: 'amount', answer: '{{oldRule}}' }],
    });

    if (usesGlobalStore) {
      globalStoreGraph = createGlobalStoreSubmission(undefined, { showEstimate: true }, answers[identifier], { showEstimate: true }, [], {}).graph;
    }

    expect(renderPath(encryptIndex(0))).toContain('This study can’t continue');
    expect(renderStudy).not.toHaveBeenCalled();
  });

  test('does not allow jumping past a gap in saved iterations', () => {
    [0, 2].forEach((ordinal) => {
      const identifier = `adaptive_1_intro_${ordinal}`;
      answers[identifier] = makeStoredAnswer({ identifier, componentName: 'intro', trialOrder: `1_${ordinal}` });
    });

    expect(renderPath(`${encryptIndex(1)}/${encryptIndex(3)}`)).toContain('404');
    expect(renderStudy).not.toHaveBeenCalled();
    expect(renderPath(`${encryptIndex(1)}/${encryptIndex(1)}`)).toContain('Study content');
  });

  test.each(['other_1_intro_0', 'adaptive_2_intro_0', 'adaptive_1___dynamicLoading_0'])('does not count unrelated or unresolved answer %s as a valid iteration', (identifier) => {
    answers[identifier] = makeStoredAnswer({
      identifier,
      componentName: identifier.includes('__dynamicLoading') ? '__dynamicLoading' : 'intro',
      trialOrder: '1_0',
    });

    expect(renderPath(`${encryptIndex(1)}/${encryptIndex(1)}`)).toContain('404');
    expect(renderStudy).not.toHaveBeenCalled();
    expect(renderPath(`${encryptIndex(1)}/${encryptIndex(0)}`)).toContain('Study content');
  });
});
