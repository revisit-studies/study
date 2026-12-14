import type { ReactNode } from 'react';
import { MantineProvider } from '@mantine/core';
import { Provider } from 'react-redux';
import {
  act, cleanup, fireEvent, render, screen, waitFor,
} from '@testing-library/react';
import {
  afterEach, expect, test, vi,
} from 'vitest';
import { ResponseBlock } from '../ResponseBlock';
import { StudyStoreContext, studyStoreCreator } from '../../../store/store';
import { createGlobalStoreSubmission } from '../../../store/globalStoreProvenance';
import { WindowEventsContext } from '../../../store/hooks/useWindowEvents';
import { makeStoredAnswer, makeStudyConfig } from '../../../tests/utils';
import type { IndividualComponent } from '../../../parser/types';
import { generateInitFields } from '../utils';
import { evaluateGlobalStoreUpdates } from '../../../utils/globalStore';

const { openConfirmModal, saveAnswers, saveGlobalStoreSubmission } = vi.hoisted(() => ({
  openConfirmModal: vi.fn<(options: { onCancel: () => void }) => void>(),
  saveAnswers: vi.fn(async (_answers: unknown) => {}),
  saveGlobalStoreSubmission: vi.fn(async () => {}),
}));
vi.mock('@mantine/modals', () => ({ openConfirmModal }));
vi.mock('../../../storage/storageEngineHooks', () => ({ useStorageEngine: () => ({ storageEngine: { saveAnswers, saveGlobalStoreSubmission } }) }));
vi.mock('../../../routes/utils', () => ({
  useCurrentIdentifier: () => 'purchase_0', useCurrentComponent: () => 'purchase', useCurrentStep: () => 0, useStudyId: () => 'study',
}));
vi.mock('react-router', () => ({ useParams: () => ({}), useNavigate: () => vi.fn(), useSearchParams: () => [new URLSearchParams()] }));
vi.mock('../../../store/hooks/useIsAnalysis', () => ({ useIsAnalysis: () => false }));
vi.mock('../customResponseModules', () => ({ getCustomResponseModule: () => null, getCustomResponseModuleLoadError: () => null, getResponseCodeModule: () => ({ validate: (value: unknown, values: Record<string, unknown>) => (Number(value) <= Number(values.limit) ? null : 'Too large') }) }));
vi.mock('../../NextButton', () => ({
  NextButton: ({ checkAnswer, onNext }: { checkAnswer?: ReactNode; onNext: () => void }) => (
    checkAnswer ?? <button type="button" onClick={() => onNext()}>Next</button>
  ),
}));
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

test('captured numerical fields and untouched sliders submit their numeric store actions', () => {
  const original = window.location.href;
  window.history.replaceState({}, '', '?cost=5');
  try {
    const responses: IndividualComponent['response'] = [
      {
        id: 'captured', type: 'numerical', prompt: '', paramCapture: 'cost', onSubmit: [{ variable: 'budget', operation: 'subtract' }],
      },
      {
        id: 'slider', type: 'slider', prompt: '', options: [{ value: 0, label: '0' }, { value: 100, label: '100' }], startingValue: 10, onSubmit: [{ variable: 'budget', operation: 'subtract' }],
      },
    ];
    const values = generateInitFields(responses, {});
    expect(values).toMatchObject({ captured: '5', slider: '10' });
    expect(evaluateGlobalStoreUpdates({ budget: 100 }, { budget: 100 }, responses, values, {}).values.budget).toBe(85);
  } finally {
    window.history.replaceState({}, '', original);
  }
});

test.each(['unsubmitted', 'accepted'])('Check Answer persists grading progress for a %s global trial', async (status) => {
  vi.stubGlobal('matchMedia', vi.fn(() => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() })));
  const component: IndividualComponent = {
    type: 'questionnaire',
    provideFeedback: true,
    trainingAttempts: 3,
    response: [{
      id: 'cost', type: 'numerical', prompt: 'Cost', onSubmit: [{ variable: 'budget', operation: 'subtract' }],
    }],
    correctAnswer: [{ id: 'cost', answer: 42 }],
  };
  const definitions = { budget: { initialValue: 100 } };
  const accepted = makeStoredAnswer({
    identifier: 'purchase_0',
    componentName: 'purchase',
    trialOrder: '0',
    answer: {},
    timedOut: status === 'accepted',
    endTime: status === 'accepted' ? 100 : -1,
    checkAnswer: { attemptsUsed: 1, correct: false, responses: { cost: false } },
  });
  const graph = status === 'accepted' ? createGlobalStoreSubmission(undefined, definitions, accepted, { budget: 100 }, [], {}).graph : undefined;
  const store = await studyStoreCreator('study', makeStudyConfig({ globalVariables: definitions, components: { purchase: component } }), {
    order: 'fixed', orderPath: 'root', components: ['purchase'], skip: [],
  }, {
    userAgent: '', resolution: {}, language: '', ip: null,
  }, { purchase_0: accepted }, {
    dataCollectionEnabled: true, developmentModeEnabled: true, dataSharingEnabled: false,
  }, 'participant', false, false, false, undefined, graph, graph ? 1 : 0);
  render(
    <Provider store={store.store}>
      <StudyStoreContext.Provider value={store}>
        <MantineProvider>
          <WindowEventsContext.Provider value={{ current: [] }}>
            <ResponseBlock config={component} location="belowStimulus" status={accepted} />
          </WindowEventsContext.Provider>
        </MantineProvider>
      </StudyStoreContext.Provider>
    </Provider>,
  );
  const button = screen.getByRole('button', { name: 'Check Answer' }) as HTMLButtonElement;
  expect(button.disabled).toBe(false);
  fireEvent.change(screen.getByRole('textbox', { name: /Cost/ }), { target: { value: '20' } });
  await act(async () => fireEvent.click(button));
  await waitFor(() => expect(store.store.getState().checkAnswer.purchase_0.attemptsUsed).toBe(2));
  const expectedAnswer = status === 'accepted' ? {} : { cost: 20 };
  expect(store.store.getState().answers.purchase_0.answer).toEqual(expectedAnswer);
  expect(store.store.getState().globalStoreGraph?.current).toBe(graph?.current);
  expect(store.store.getState().globalVariables).toEqual({ budget: 100 });
  expect(saveAnswers.mock.lastCall?.[0]).toMatchObject({ purchase_0: { answer: expectedAnswer, checkAnswer: { checkedAnswers: { cost: 20 } } } });
});

test('followup: correcting another location refreshes dependent validity', async () => {
  vi.stubGlobal('matchMedia', vi.fn(() => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() })));
  vi.stubGlobal('ResizeObserver', class {
    observe() {}

    unobserve() {}

    disconnect() {}
  });
  const component: IndividualComponent = {
    type: 'questionnaire',
    response: [
      {
        id: 'amount', type: 'numerical', prompt: 'Amount', location: 'aboveStimulus', default: 5, path: 'probe.response.ts',
      },
      {
        id: 'limit', type: 'numerical', prompt: 'Limit', location: 'belowStimulus', default: 3,
      },
    ],
  };
  const config = makeStudyConfig({ globalVariables: { budget: 100 }, components: { purchase: component } });
  const context = await studyStoreCreator('study', config, {
    order: 'fixed', orderPath: 'root', components: ['purchase', 'end'], skip: [],
  }, {
    userAgent: '', resolution: {}, language: '', ip: null,
  }, {}, { dataCollectionEnabled: true, developmentModeEnabled: true, dataSharingEnabled: false }, 'p', false, false);
  render(
    <Provider store={context.store}>
      <StudyStoreContext.Provider value={context}>
        <MantineProvider>
          <WindowEventsContext.Provider value={{ current: [] }}>
            <ResponseBlock config={component} location="aboveStimulus" />
            <ResponseBlock config={component} location="belowStimulus" />
          </WindowEventsContext.Provider>
        </MantineProvider>
      </StudyStoreContext.Provider>
    </Provider>,
  );
  expect(context.store.getState().trialValidation.purchase_0.aboveStimulus.valid).toBe(false);
  fireEvent.change(screen.getByRole('textbox', { name: /Limit/ }), { target: { value: '10' } });
  await waitFor(() => expect(context.store.getState().trialValidation.purchase_0.aboveStimulus.valid).toBe(true));
});

test('canceling manual Next does not let a pending selection reopen the confirmation', async () => {
  vi.useFakeTimers();
  vi.stubGlobal('matchMedia', vi.fn(() => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() })));
  const component: IndividualComponent = {
    type: 'questionnaire',
    response: [{
      id: 'choice',
      type: 'buttons',
      prompt: 'Choose',
      options: ['A', 'B'],
      location: 'aboveStimulus',
      autoAdvanceToNextStep: true,
      autoAdvanceDelay: 1000,
    }],
  };
  const definitions = { budget: { initialValue: 100 } };
  const original = makeStoredAnswer({
    identifier: 'purchase_0', componentName: 'purchase', trialOrder: '0', answer: { choice: 'A' }, endTime: 100,
  });
  const later = makeStoredAnswer({
    identifier: 'review_1', componentName: 'review', trialOrder: '1', endTime: 200,
  });
  const first = createGlobalStoreSubmission(undefined, definitions, original, { budget: 100 }, [], {});
  const second = createGlobalStoreSubmission(first.graph, definitions, later, { budget: 100 }, [], {});
  const config = makeStudyConfig({
    globalVariables: definitions,
    components: { purchase: component, review: { type: 'questionnaire', previousButton: true, response: [] } },
  });
  const context = await studyStoreCreator('study', config, {
    order: 'fixed', orderPath: 'root', components: ['purchase', 'review'], skip: [],
  }, {
    userAgent: '', resolution: {}, language: '', ip: null,
  }, { purchase_0: original, review_1: later }, {
    dataCollectionEnabled: true, developmentModeEnabled: false, dataSharingEnabled: false,
  }, 'participant', false, false, false, undefined, second.graph, 2);
  render(
    <Provider store={context.store}>
      <StudyStoreContext.Provider value={context}>
        <MantineProvider>
          <WindowEventsContext.Provider value={{ current: [] }}>
            <ResponseBlock config={component} location="aboveStimulus" status={original} />
            <ResponseBlock config={component} location="belowStimulus" status={original} />
          </WindowEventsContext.Provider>
        </MantineProvider>
      </StudyStoreContext.Provider>
    </Provider>,
  );

  const selection = screen.getByRole('radio', { name: 'B' });
  const next = screen.getByRole('button', { name: 'Next' });
  fireEvent.click(selection);
  await act(async () => fireEvent.click(next));
  expect(openConfirmModal).toHaveBeenCalledTimes(1);
  await act(async () => { await vi.advanceTimersByTimeAsync(1000); });
  await act(async () => { openConfirmModal.mock.calls[0][0].onCancel(); });

  expect(openConfirmModal).toHaveBeenCalledTimes(1);
  expect(saveGlobalStoreSubmission).not.toHaveBeenCalled();
  expect(context.store.getState().globalStoreGraph?.current).toBe(second.graph.current);
  expect(selection.getAttribute('aria-checked')).toBe('true');

  await act(async () => fireEvent.click(next));
  expect(openConfirmModal).toHaveBeenCalledTimes(2);
});
