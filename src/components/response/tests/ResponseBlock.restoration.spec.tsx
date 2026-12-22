import { initializeTrrack, Registry } from '@trrack/core';
import { MantineProvider } from '@mantine/core';
import { Provider } from 'react-redux';
import {
  act, cleanup, fireEvent, render, screen, waitFor,
} from '@testing-library/react';
import {
  afterEach, beforeEach, expect, test, vi,
} from 'vitest';
import { ResponseBlock } from '../ResponseBlock';
import { TrialProvenanceBoundary } from '../../../store/hooks/useTrialProvenance';
import { WindowEventsContext } from '../../../store/hooks/useWindowEvents';
import { studyStoreCreator, StudyStoreContext } from '../../../store/store';
import { makeStudyConfig, makeStoredAnswer } from '../../../tests/utils';
import { createEmptyProvenance } from '../../../store/provenance';
import type { IndividualComponent } from '../../../parser/types';
import type { Sequence, StoredAnswer, StoredProvenance } from '../../../store/types';

const { getProvenance, navigate } = vi.hoisted(() => ({ getProvenance: vi.fn(), navigate: vi.fn() }));
const storageEngine = {
  getProvenance,
  saveAnswers: vi.fn(() => Promise.resolve()),
  saveProvenance: vi.fn(() => Promise.resolve()),
};
vi.mock('../../../storage/storageEngineHooks', () => ({ useStorageEngine: () => ({ storageEngine }) }));
vi.mock('../../../store/hooks/useIsAnalysis', () => ({ useIsAnalysis: () => false }));
vi.mock('../../../routes/utils', () => ({
  useCurrentIdentifier: () => 'trial_0',
  useCurrentComponent: () => 'trial',
  useCurrentStep: () => 0,
  useStudyId: () => 'test-study',
}));
vi.mock('react-router', () => ({ useParams: () => ({}), useNavigate: () => navigate, useSearchParams: () => [new URLSearchParams()] }));
vi.mock('../../NextButton', () => ({
  NextButton: ({ hideNextButton }: { hideNextButton?: boolean }) => (
    <div data-testid="restoration-next" data-hidden={hideNextButton ? 'true' : 'false'} />
  ),
}));

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal('matchMedia', vi.fn(() => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() })));
});
afterEach(() => { cleanup(); vi.useRealTimers(); });

const component: IndividualComponent = {
  type: 'questionnaire',
  response: [
    {
      id: 'controller', type: 'radio', prompt: 'Show details?', options: ['yes', 'no'], location: 'sidebar',
    },
    {
      id: 'dependent',
      type: 'shortText',
      prompt: 'Details',
      visibleIf: { responseId: 'controller', comparison: 'equals', value: 'yes' },
    },
  ],
};
const sequence: Sequence = {
  id: 'root', orderPath: 'root', order: 'fixed', components: ['trial', 'review'], skip: [],
};
const formGraph = (form: Record<string, string>, selectedButtonResponses?: string[]) => initializeTrrack({
  registry: Registry.create(),
  initialState: {
    form, ...(selectedButtonResponses ? { selectedButtonResponses } : {}), showResponseErrors: false, interactionSource: 'click',
  },
}).graph.backend;

async function restore(provenance: Partial<StoredProvenance>, answer = { controller: 'yes', dependent: 'University' }, trialConfig = component) {
  getProvenance.mockResolvedValue(provenance);
  const status = makeStoredAnswer({
    identifier: 'trial_0', componentName: 'trial', startTime: 10, endTime: 20, answer,
  });
  const studyStore = await studyStoreCreator(
    'test-study',
    makeStudyConfig({ components: { trial: trialConfig, review: { type: 'questionnaire', previousButton: true, response: [] } } }),
    sequence,
    {
      userAgent: 'test', resolution: { width: 1000, height: 800 }, language: 'en', ip: null,
    },
    { trial_0: status },
    { dataCollectionEnabled: true, developmentModeEnabled: false, dataSharingEnabled: false },
    'participant',
    false,
    false,
  );
  render(
    <Provider store={studyStore.store}>
      <StudyStoreContext.Provider value={studyStore}>
        <MantineProvider>
          <WindowEventsContext.Provider value={{ current: [] }}>
            <TrialProvenanceBoundary>
              <ResponseBlock config={trialConfig} location="sidebar" status={status} />
              <ResponseBlock config={trialConfig} location="belowStimulus" status={status} />
            </TrialProvenanceBoundary>
          </WindowEventsContext.Provider>
        </MantineProvider>
      </StudyStoreContext.Provider>
    </Provider>,
  );
  await screen.findByRole('radio', { name: 'yes' });
  return studyStore;
}

test('restores conditional answers across response locations without changing either graph', async () => {
  const sidebar = formGraph({ controller: 'yes' });
  const belowStimulus = formGraph({ dependent: 'University' });
  const store = await restore({ sidebar, belowStimulus });
  await waitFor(() => expect((screen.getByRole('textbox') as HTMLInputElement).value).toBe('University'));
  expect(store.store.getState().trialValidation.trial_0.provenanceGraph).toMatchObject({ sidebar, belowStimulus });
});

test('retained controller state overrides older saved answers before conditional answers mount', async () => {
  const store = await restore({ sidebar: formGraph({ controller: 'yes' }), belowStimulus: formGraph({ dependent: 'University' }) }, { controller: 'no', dependent: '' });
  await waitFor(() => expect((screen.getByRole('textbox') as HTMLInputElement).value).toBe('University'));
  expect(store.store.getState().trialValidation.trial_0.sidebar.values).toEqual({ controller: 'yes' });
});

test('hiding a stimulus answer keeps the choice that hid it', async () => {
  const visibleIf = { responseId: 'controller', comparison: 'equals', value: 'yes' } as const;
  const { store, actions } = await restore({}, { controller: 'yes', dependent: '' }, {
    type: 'questionnaire',
    response: [
      {
        id: 'controller', type: 'radio', prompt: 'Show details?', options: ['yes', 'no'],
      },
      { id: 'always', type: 'reactive', prompt: 'Always shown' },
      {
        id: 'conditional', type: 'reactive', prompt: 'Sometimes shown', visibleIf,
      },
    ],
  });
  act(() => { store.dispatch(actions.setReactiveAnswers({ always: 'A', conditional: 'B' })); });
  await waitFor(() => expect(store.getState().trialValidation.trial_0.belowStimulus.values).toEqual({ controller: 'yes', always: 'A', conditional: 'B' }));

  fireEvent.click(screen.getByRole('radio', { name: 'no' }));

  await waitFor(() => expect(store.getState().reactiveAnswers).toEqual({ always: 'A' }));
  expect((screen.getByRole('radio', { name: 'no' }) as HTMLInputElement).checked).toBe(true);
  expect(store.getState().trialValidation.trial_0.belowStimulus.values).toEqual({ controller: 'no', always: 'A' });
});

test('an answer to a hidden stimulus response is not recorded', async () => {
  const visibleIf = { responseId: 'controller', comparison: 'equals', value: 'yes' } as const;
  const { store, actions } = await restore({}, { controller: 'no', dependent: '' }, {
    type: 'questionnaire',
    response: [
      {
        id: 'controller', type: 'radio', prompt: 'Show details?', options: ['yes', 'no'],
      },
      {
        id: 'conditional', type: 'reactive', prompt: 'Sometimes shown', visibleIf,
      },
    ],
  });
  const history = () => store.getState().trialValidation.trial_0.provenanceGraph.belowStimulus;
  await waitFor(() => expect(history()).toBeDefined());
  const before = history();

  act(() => { store.dispatch(actions.setReactiveAnswers({ conditional: 'B' })); });

  await waitFor(() => expect(store.getState().reactiveAnswers).toEqual({}));
  expect(history()).toEqual(before);
});

test('an empty retained form does not resurrect older conditional answers', async () => {
  const sidebar = formGraph({ controller: 'no' });
  const belowStimulus = formGraph({});
  const store = await restore({ sidebar, belowStimulus });
  expect(screen.queryByRole('textbox')).toBeNull();
  expect(store.store.getState().trialValidation.trial_0.belowStimulus.values).toEqual({});
  expect(store.store.getState().trialValidation.trial_0.provenanceGraph).toMatchObject({ sidebar, belowStimulus });
});

test('a legacy controller answer restores without adding interactions to the dependent graph', async () => {
  const belowStimulus = formGraph({ dependent: 'University' });
  const store = await restore({ belowStimulus });
  await waitFor(() => expect((screen.getByRole('textbox') as HTMLInputElement).value).toBe('University'));
  expect(store.store.getState().trialValidation.trial_0.belowStimulus.values).toEqual({ dependent: 'University' });
  expect(store.store.getState().trialValidation.trial_0.provenanceGraph.belowStimulus).toEqual(belowStimulus);
});

test('restores only tracked button selections without rewriting older provenance', async () => {
  const trialConfig: IndividualComponent = {
    type: 'questionnaire',
    response: [{
      id: 'controller', type: 'buttons', prompt: 'Choose', options: ['yes', 'no'], location: 'sidebar',
    }, {
      id: 'dependent', type: 'buttons', prompt: 'Lock a choice', options: ['University', 'Library'], allowResponseChange: false,
    }],
  };
  const sidebar = formGraph({ controller: 'yes' }, ['controller']);
  const belowStimulus = formGraph({ dependent: 'University' }, ['dependent']);
  const store = await restore({ sidebar, belowStimulus }, undefined, trialConfig);

  expect(screen.getByRole('radio', { name: 'yes' }).getAttribute('aria-checked')).toBe('true');
  expect((screen.getByRole('radio', { name: 'University' }) as HTMLButtonElement).disabled).toBe(true);
  expect(store.store.getState().buttonSelectionIds.trial_0).toEqual(['dependent']);
  expect(store.store.getState().trialValidation.trial_0.provenanceGraph).toMatchObject({ sidebar, belowStimulus });
});

async function restoreLockedAutoAdvance(
  checkAnswer?: StoredAnswer['checkAnswer'],
  expectedAnswer = 'A',
  withDontKnow = false,
  options: { allowResponseChange?: boolean; selectedButtonResponses?: string[]; autoAdvanceDelay?: number; trainingAttempts?: number; allowFailedTraining?: boolean; nextHasPreviousButton?: boolean; choiceLocation?: 'aboveStimulus' | 'belowStimulus'; includeText?: boolean; includeOptionalAutoAdvance?: boolean; optionalAutoAdvanceFirst?: boolean; optionalAutoAdvanceDefault?: boolean; includeOtherButton?: boolean; choiceRequired?: boolean; initialChoice?: string; endTime?: number; provideFeedback?: boolean } = {},
) {
  const optionalAutoAdvanceResponse = {
    id: 'optional',
    type: 'buttons' as const,
    prompt: 'Optional choice',
    options: ['X', 'Y'],
    required: false,
    autoAdvanceToNextStep: true,
    ...(options.optionalAutoAdvanceDefault ? { default: 'X' } : {}),
  };
  const autoAdvanceComponent: IndividualComponent = {
    type: 'questionnaire',
    hideNextButton: true,
    provideFeedback: options.provideFeedback ?? true,
    trainingAttempts: options.trainingAttempts,
    allowFailedTraining: options.allowFailedTraining,
    response: [...(options.includeOptionalAutoAdvance && options.optionalAutoAdvanceFirst ? [optionalAutoAdvanceResponse] : []), {
      id: 'choice',
      type: 'buttons',
      prompt: 'Choose',
      options: ['A', 'B'],
      required: options.choiceRequired,
      default: 'A',
      ...(withDontKnow ? { withDontKnow: true } : {}),
      autoAdvanceToNextStep: true,
      autoAdvanceDelay: options.autoAdvanceDelay ?? 10,
      allowResponseChange: options.allowResponseChange ?? false,
      location: options.choiceLocation ?? 'belowStimulus',
    }, ...(options.includeOptionalAutoAdvance && !options.optionalAutoAdvanceFirst ? [optionalAutoAdvanceResponse] : []), ...(options.includeOtherButton ? [{
      id: 'other',
      type: 'buttons' as const,
      prompt: 'Other choice',
      options: ['X', 'Y'],
      required: false,
    }] : []), ...(options.includeText ? [{ id: 'note', type: 'shortText' as const, prompt: 'Note' }] : [])],
    correctAnswer: [{ id: 'choice', answer: expectedAnswer }, ...(options.includeText ? [{ id: 'note', answer: 'good' }] : [])],
  };
  const choiceForm = initializeTrrack({
    registry: Registry.create(),
    initialState: {
      form: { choice: options.initialChoice ?? 'A', ...(withDontKnow ? { 'choice-dontKnow': false } : {}), ...(options.includeText && options.choiceLocation !== 'aboveStimulus' ? { note: 'good' } : {}) },
      selectedButtonResponses: options.selectedButtonResponses ?? ['choice'],
      showResponseErrors: false,
      interactionSource: 'click',
    },
  }).graph.backend;
  const textForm = options.includeText && options.choiceLocation === 'aboveStimulus'
    ? formGraph({ note: 'good' }) : undefined;
  const status = makeStoredAnswer({
    identifier: 'trial_0',
    componentName: 'trial',
    startTime: 10,
    endTime: options.endTime ?? -1,
    answer: { choice: options.initialChoice ?? 'A', ...(withDontKnow ? { 'choice-dontKnow': false } : {}), ...(options.includeText ? { note: 'good' } : {}) },
    checkAnswer,
  });
  const provenance = { ...createEmptyProvenance(), belowStimulus: textForm ?? choiceForm, ...(options.choiceLocation === 'aboveStimulus' ? { aboveStimulus: choiceForm } : {}) };
  getProvenance.mockResolvedValue(provenance);
  const studyStore = await studyStoreCreator(
    'test-study',
    makeStudyConfig({ components: { trial: autoAdvanceComponent, review: { type: 'questionnaire', previousButton: options.nextHasPreviousButton, response: [] } } }),
    sequence,
    {
      userAgent: 'test', resolution: { width: 1000, height: 800 }, language: 'en', ip: null,
    },
    { trial_0: status },
    { dataCollectionEnabled: true, developmentModeEnabled: false, dataSharingEnabled: false },
    'participant',
    false,
    false,
  );
  if (status.endTime === -1) {
    studyStore.store.dispatch(studyStore.actions.restoreTrialProvenance({
      identifier: status.identifier, provenance, responseValues: {},
    }));
  }
  let unmount = () => {};
  const mount = () => {
    const view = render(
      <Provider store={studyStore.store}>
        <StudyStoreContext.Provider value={studyStore}>
          <MantineProvider>
            <WindowEventsContext.Provider value={{ current: [] }}>
              <TrialProvenanceBoundary>
                {options.choiceLocation === 'aboveStimulus' && <ResponseBlock config={autoAdvanceComponent} location="aboveStimulus" status={status} />}
                <ResponseBlock config={autoAdvanceComponent} location="belowStimulus" status={status} />
              </TrialProvenanceBoundary>
            </WindowEventsContext.Provider>
          </MantineProvider>
        </StudyStoreContext.Provider>
      </Provider>,
    );
    const { unmount: unmountView } = view;
    unmount = unmountView;
  };
  mount();

  return Object.assign(studyStore, { unmount: () => unmount(), remount: mount });
}

test('rearms auto-advance for a restored locked button selection without showing Next', async () => {
  vi.useFakeTimers();
  const store = await restoreLockedAutoAdvance();
  await act(async () => {});
  expect(screen.getByTestId('restoration-next').getAttribute('data-hidden')).toBe('true');
  expect(navigate).not.toHaveBeenCalled();
  await act(async () => { await vi.advanceTimersByTimeAsync(10); });
  expect(navigate).toHaveBeenCalledTimes(1);
  expect(store.store.getState().checkAnswer.trial_0?.attemptsUsed).toBe(1);
  expect(store.store.getState().buttonSelectionIds.trial_0).toContain('choice');
});

test('resubmits a restored correct locked response without consuming another training attempt', async () => {
  const store = await restoreLockedAutoAdvance({
    attemptsUsed: 1,
    correct: true,
    responses: { choice: true },
    checkedAnswers: { choice: 'A' },
  });
  await waitFor(() => expect(navigate).toHaveBeenCalledTimes(1));
  expect(store.store.getState().checkAnswer.trial_0?.attemptsUsed).toBe(1);
});

test.each([false, true])('keeps a completed trial in place on return with feedback=%s', async (provideFeedback) => {
  vi.useFakeTimers();
  const store = await restoreLockedAutoAdvance(provideFeedback ? {
    attemptsUsed: 1,
    correct: true,
    responses: { choice: true },
    checkedAnswers: { choice: 'A' },
  } : undefined, 'A', false, { endTime: 20, provideFeedback, nextHasPreviousButton: true });
  await act(async () => { await vi.advanceTimersByTimeAsync(500); });

  expect(screen.getByRole('radio', { name: 'A' }).getAttribute('aria-checked')).toBe('true');
  expect(screen.getByTestId('restoration-next').getAttribute('data-hidden')).toBe('false');
  expect(navigate).not.toHaveBeenCalled();
  expect(storageEngine.saveAnswers).not.toHaveBeenCalled();
  expect(storageEngine.saveProvenance).not.toHaveBeenCalled();
  expect(store.store.getState().answers.trial_0.endTime).toBe(20);
});

test('starts auto-advance when a participant makes a new selection on a completed trial', async () => {
  vi.useFakeTimers();
  await restoreLockedAutoAdvance(undefined, 'A', false, {
    endTime: 20, provideFeedback: false, allowResponseChange: true, nextHasPreviousButton: true,
  });
  await act(async () => { await vi.advanceTimersByTimeAsync(500); });
  expect(navigate).not.toHaveBeenCalled();

  fireEvent.click(screen.getByRole('radio', { name: 'B' }));
  await act(async () => { await vi.advanceTimersByTimeAsync(500); });
  expect(navigate).toHaveBeenCalledTimes(1);
});

test('keeps Next hidden during a restored feedback delay with another unanswered optional auto-advance response', async () => {
  const store = await restoreLockedAutoAdvance({
    attemptsUsed: 1,
    correct: true,
    responses: { choice: true },
    checkedAnswers: { choice: 'A' },
  }, 'A', false, { autoAdvanceDelay: 500, includeOptionalAutoAdvance: true, optionalAutoAdvanceFirst: true });

  await waitFor(() => expect(store.store.getState().buttonAutoAdvanceContinuationOwner.trial_0?.responseId).toBe('choice'));
  await waitFor(() => expect(screen.getByTestId('restoration-next').getAttribute('data-hidden')).toBe('true'));
  expect(navigate).not.toHaveBeenCalled();
  await waitFor(() => expect(navigate).toHaveBeenCalledTimes(1));
});

test('cancels a restored continuation when its optional answer is cleared in another response location', async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  const store = await restoreLockedAutoAdvance({
    attemptsUsed: 1,
    correct: true,
    responses: { choice: true },
    checkedAnswers: { choice: 'A' },
  }, 'A', false, {
    allowResponseChange: true,
    autoAdvanceDelay: 5000,
    choiceRequired: false,
    includeOptionalAutoAdvance: true,
    optionalAutoAdvanceFirst: true,
    optionalAutoAdvanceDefault: true,
    nextHasPreviousButton: true,
    choiceLocation: 'aboveStimulus',
  });

  await waitFor(() => expect(store.store.getState().buttonAutoAdvanceContinuationOwner.trial_0).toMatchObject({
    responseId: 'choice',
    location: 'belowStimulus',
  }));
  await act(async () => {
    store.store.dispatch(store.actions.setButtonSelection({ identifier: 'trial_0', responseId: 'choice', selected: false }));
    store.store.dispatch(store.actions.updateResponseBlockValidation({
      identifier: 'trial_0', location: 'aboveStimulus', status: true, values: { choice: '' }, replaceValues: true,
    }));
  });
  await waitFor(() => expect(store.store.getState().buttonAutoAdvanceContinuationOwner.trial_0).toBeUndefined());
  await act(async () => { await vi.advanceTimersByTimeAsync(5000); });

  expect(navigate).not.toHaveBeenCalled();
});

test('restarts the restored continuation delay after unmount and Previous-style remount', async () => {
  vi.useFakeTimers();
  vi.setSystemTime(0);
  const store = await restoreLockedAutoAdvance({
    attemptsUsed: 1,
    correct: true,
    responses: { choice: true },
    checkedAnswers: { choice: 'A' },
  }, 'A', false, { autoAdvanceDelay: 5000 });

  expect(store.store.getState().buttonAutoAdvanceContinuationOwner.trial_0).toBeDefined();
  expect(navigate).not.toHaveBeenCalled();
  await act(async () => { store.unmount(); });
  expect(store.store.getState().buttonAutoAdvanceContinuationOwner.trial_0).toBeUndefined();

  await act(async () => { store.remount(); });
  expect(store.store.getState().buttonAutoAdvanceContinuationOwner.trial_0?.dueAt).toBeGreaterThan(Date.now());
  await act(async () => { await vi.advanceTimersByTimeAsync(4999); });
  expect(navigate).not.toHaveBeenCalled();
  await act(async () => { await vi.advanceTimersByTimeAsync(1); });
  expect(navigate).toHaveBeenCalledTimes(1);
});

test('keeps restored auto-advance running when a different non-auto-advance button changes', async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  await restoreLockedAutoAdvance({
    attemptsUsed: 1,
    correct: true,
    responses: { choice: true },
    checkedAnswers: { choice: 'A', other: '' },
  }, 'A', false, {
    allowResponseChange: true,
    autoAdvanceDelay: 250,
    includeOtherButton: true,
  });

  fireEvent.click(screen.getByRole('radio', { name: 'Y' }));
  await act(async () => { await vi.advanceTimersByTimeAsync(250); });

  expect(navigate).toHaveBeenCalledTimes(1);
});

test('continues a restored correct response when response changes were allowed', async () => {
  const store = await restoreLockedAutoAdvance({
    attemptsUsed: 1,
    correct: true,
    responses: { choice: true },
    checkedAnswers: { choice: 'A' },
  }, 'A', false, { allowResponseChange: true });
  expect(screen.getByTestId('restoration-next').getAttribute('data-hidden')).toBe('true');
  await waitFor(() => expect(navigate).toHaveBeenCalledTimes(1));
  expect(store.store.getState().checkAnswer.trial_0?.attemptsUsed).toBe(1);
});

test('grades an editable answer changed during restored continuation before advancing', async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  const store = await restoreLockedAutoAdvance({
    attemptsUsed: 1,
    correct: true,
    responses: { choice: true },
    checkedAnswers: { choice: 'A' },
  }, 'A', false, {
    allowResponseChange: true,
    autoAdvanceDelay: 250,
    trainingAttempts: 3,
    allowFailedTraining: false,
    nextHasPreviousButton: true,
  });
  const incorrectOption = screen.getByRole('radio', { name: 'B' });
  expect(incorrectOption).not.toHaveProperty('disabled', true);
  fireEvent.click(incorrectOption);
  await act(async () => { await vi.advanceTimersByTimeAsync(250); });
  expect(store.store.getState().trialValidation.trial_0.belowStimulus.values).toMatchObject({ choice: 'B' });
  expect(store.store.getState().checkAnswer.trial_0?.attemptsUsed).toBe(2);
  expect(store.store.getState().checkAnswer.trial_0).toMatchObject({ correct: false, checkedAnswers: { choice: 'B' } });
  expect(screen.getByText('Incorrect Answer')).toBeTruthy();
  expect(navigate).not.toHaveBeenCalled();
  await act(async () => { await vi.advanceTimersByTimeAsync(300); });
  expect(navigate).not.toHaveBeenCalled();
});

test('grades a text edit during a restored locked button continuation', async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  const store = await restoreLockedAutoAdvance({
    attemptsUsed: 1,
    correct: true,
    responses: { choice: true, note: true },
    checkedAnswers: { choice: 'A', note: 'good' },
  }, 'A', false, {
    includeText: true,
    autoAdvanceDelay: 250,
    trainingAttempts: 3,
    allowFailedTraining: false,
    nextHasPreviousButton: true,
  });
  fireEvent.change(screen.getByRole('textbox', { name: /Note/ }), { target: { value: 'bad' } });
  await act(async () => { await vi.advanceTimersByTimeAsync(250); });
  expect(store.store.getState().checkAnswer.trial_0).toMatchObject({
    attemptsUsed: 2,
    correct: false,
    checkedAnswers: { choice: 'A', note: 'bad' },
  });
  expect(screen.getByText('Incorrect Answer')).toBeTruthy();
  expect(navigate).not.toHaveBeenCalled();
});

test('waits for grading when an editable button in another location changes during restored continuation', async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  const store = await restoreLockedAutoAdvance({
    attemptsUsed: 1,
    correct: true,
    responses: { choice: true },
    checkedAnswers: { choice: 'A' },
  }, 'A', false, {
    choiceLocation: 'aboveStimulus',
    allowResponseChange: true,
    autoAdvanceDelay: 250,
    trainingAttempts: 3,
    allowFailedTraining: false,
    nextHasPreviousButton: true,
  });
  await act(async () => { await vi.advanceTimersByTimeAsync(100); });
  fireEvent.click(screen.getByRole('radio', { name: 'B' }));
  await act(async () => { await vi.advanceTimersByTimeAsync(150); });
  expect(store.store.getState().checkAnswer.trial_0?.attemptsUsed).toBe(1);
  expect(navigate).not.toHaveBeenCalled();
  await act(async () => { await vi.advanceTimersByTimeAsync(100); });
  expect(store.store.getState().checkAnswer.trial_0).toMatchObject({
    attemptsUsed: 2,
    correct: false,
    checkedAnswers: { choice: 'B' },
  });
  expect(navigate).not.toHaveBeenCalled();
});

test('regrades a restored answer changed after its saved correct feedback', async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  const store = await restoreLockedAutoAdvance({
    attemptsUsed: 1,
    correct: true,
    responses: { choice: true },
    checkedAnswers: { choice: 'A' },
  }, 'A', false, {
    initialChoice: 'B',
    allowResponseChange: true,
    autoAdvanceDelay: 250,
    trainingAttempts: 3,
    allowFailedTraining: false,
    nextHasPreviousButton: true,
  });
  await act(async () => { await vi.advanceTimersByTimeAsync(250); });
  expect(store.store.getState().checkAnswer.trial_0).toMatchObject({
    attemptsUsed: 2,
    correct: false,
    checkedAnswers: { choice: 'B' },
  });
  expect(navigate).not.toHaveBeenCalled();
});

test('does not consume another attempt after a restored training limit is exhausted', async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  const store = await restoreLockedAutoAdvance({
    attemptsUsed: 1,
    correct: true,
    responses: { choice: true },
    checkedAnswers: { choice: 'A' },
  }, 'A', false, {
    allowResponseChange: true,
    autoAdvanceDelay: 250,
    trainingAttempts: 1,
    allowFailedTraining: true,
    nextHasPreviousButton: true,
  });
  await act(async () => { await vi.advanceTimersByTimeAsync(100); });
  fireEvent.click(screen.getByRole('radio', { name: 'B' }));
  await act(async () => { await vi.advanceTimersByTimeAsync(250); });
  expect(store.store.getState().checkAnswer.trial_0?.attemptsUsed).toBe(1);
  expect(navigate).toHaveBeenCalledTimes(1);
});

test('does not advance an exhausted incorrect response when failed training is disallowed', async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  const store = await restoreLockedAutoAdvance({
    attemptsUsed: 1,
    correct: false,
    responses: { choice: false },
    checkedAnswers: { choice: 'A' },
  }, 'B', false, {
    autoAdvanceDelay: 250,
    trainingAttempts: 1,
    allowFailedTraining: false,
  });
  await act(async () => { await vi.advanceTimersByTimeAsync(250); });
  expect(store.store.getState().checkAnswer.trial_0?.attemptsUsed).toBe(1);
  expect(navigate).not.toHaveBeenCalled();
});

test('does not continue a restored default answer without a recorded button selection', async () => {
  const store = await restoreLockedAutoAdvance({
    attemptsUsed: 1,
    correct: true,
    responses: { choice: true },
    checkedAnswers: { choice: 'A' },
  }, 'A', false, { allowResponseChange: true, selectedButtonResponses: [] });
  await waitFor(() => expect(store.store.getState().buttonAutoAdvanceContinuationOwner.trial_0).toBeUndefined());
  expect(navigate).not.toHaveBeenCalled();
  expect(store.store.getState().checkAnswer.trial_0?.attemptsUsed).toBe(1);
});

test('continues a restored exhausted attempt when failed training is allowed', async () => {
  const store = await restoreLockedAutoAdvance({
    attemptsUsed: 2,
    correct: false,
    responses: { choice: false },
    checkedAnswers: { choice: 'A' },
  }, 'B', false, { allowResponseChange: true });
  await waitFor(() => expect(navigate).toHaveBeenCalledTimes(1));
  expect(store.store.getState().checkAnswer.trial_0?.attemptsUsed).toBe(2);
});

test('does not regrade an unchanged restored incorrect response automatically', async () => {
  vi.useFakeTimers();
  const store = await restoreLockedAutoAdvance({
    attemptsUsed: 1,
    correct: false,
    responses: { choice: false },
    checkedAnswers: { choice: 'A' },
  }, 'B');
  await act(async () => {});
  expect(store.store.getState().buttonAutoAdvancePending.trial_0?.responseId).toBe('choice');
  await act(async () => { await vi.advanceTimersByTimeAsync(10); });
  expect(store.store.getState().buttonAutoAdvancePending.trial_0).toBeUndefined();
  expect(store.store.getState().checkAnswer.trial_0?.attemptsUsed).toBe(1);
  expect(navigate).not.toHaveBeenCalled();
});

test('regrades a restored button when its dont-know answer changed since feedback', async () => {
  const store = await restoreLockedAutoAdvance({
    attemptsUsed: 1,
    correct: false,
    responses: { choice: false },
    checkedAnswers: { choice: 'A', 'choice-dontKnow': true },
  }, 'A', true);
  await waitFor(() => expect(navigate).toHaveBeenCalledTimes(1));
  expect(store.store.getState().checkAnswer.trial_0?.attemptsUsed).toBe(2);
});
