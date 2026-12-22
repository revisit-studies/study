import { useEffect, useMemo, useState } from 'react';
import { MantineProvider } from '@mantine/core';
import { Provider } from 'react-redux';
import {
  BrowserRouter, Route, Routes, useNavigate,
} from 'react-router';
import {
  act, cleanup, fireEvent, render, screen, waitFor,
} from '@testing-library/react';
import {
  afterEach, beforeEach, expect, test, vi,
} from 'vitest';
import { ReactComponentController } from '../../../controllers/ReactComponentController';
import { PreviousButton } from '../../../components/PreviousButton';
import { ResponseBlock } from '../../../components/response/ResponseBlock';
import type { ReactComponent, StudyConfig } from '../../../parser/types';
import type { ParticipantData } from '../../../storage/types';
import { useCurrentComponent, useCurrentIdentifier } from '../../../routes/utils';
import { makeStudyConfig } from '../../../tests/utils';
import { encryptIndex } from '../../../utils/encryptDecryptIndex';
import { StudyStoreContext, studyStoreCreator, useStoreSelector } from '../../store';
import type {
  FormElementProvenance, JumpFunctionParameters, StimulusParams, StoredProvenance,
} from '../../types';
import { getResumedProvenanceState } from '../../resumeProvenance';
import { useNextStep } from '../useNextStep';
import { TrialProvenanceBoundary } from '../useTrialProvenance';
import { WindowEventsContext } from '../useWindowEvents';

type GoToNextStep = ReturnType<typeof useNextStep>['goToNextStep'];

const mocks = vi.hoisted(() => ({
  modules: {} as Record<string, { default: unknown }>,
  saveAnswers: vi.fn(async (_answers: unknown) => {}),
  saveGlobalStoreSubmission: vi.fn(async (..._args: unknown[]) => {}),
  nextTrial: vi.fn(),
  // Interaction history by trial, as storage would keep it across a reload.
  provenance: {} as Record<string, unknown>,
}));

vi.mock('../../../utils/studyModules', async (importOriginal) => ({
  ...await importOriginal<object>(),
  getStudyModule: (path: string) => mocks.modules[path],
  getStudyModuleStatus: () => 'loaded',
}));
vi.mock('../../../storage/storageEngineHooks', () => {
  const storageEngine = {
    saveAnswers: mocks.saveAnswers,
    saveGlobalStoreSubmission: mocks.saveGlobalStoreSubmission,
    saveProvenance: async (graph: unknown, identifier: string) => { mocks.provenance[identifier] = graph; },
    getProvenance: async (identifier: string) => mocks.provenance[identifier] ?? null,
  };
  return { useStorageEngine: () => ({ storageEngine }) };
});

let submitTiming: 'immediately' | 'on a zero-delay timer' | 'from an effect';
// The navigation callback from each trial's latest render, as a stimulus timer would hold it.
let callbacks: Record<string, GoToNextStep>;
let navigateTo: (path: string) => void;

function ChoiceStimulus({ setAnswer }: StimulusParams<unknown>) {
  const { goToNextStep } = useNextStep();
  callbacks[useCurrentIdentifier()] = goToNextStep;
  const [chosen, setChosen] = useState<boolean>();
  const submit = (correct: boolean) => {
    setAnswer({ status: true, answers: { participantSelections: correct } });
    if (submitTiming === 'on a zero-delay timer') setTimeout(() => goToNextStep(), 0);
    else goToNextStep();
  };
  const choose = (correct: boolean) => {
    if (submitTiming === 'from an effect') setChosen(correct);
    else submit(correct);
  };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { if (chosen !== undefined) submit(chosen); }, [chosen]);
  return (
    <>
      <button type="button" onClick={() => choose(true)}>Correct</button>
      <button type="button" onClick={() => choose(false)}>Incorrect</button>
    </>
  );
}

function CurrentTrial() {
  const component = useCurrentComponent();
  const identifier = useCurrentIdentifier();
  const config = useStoreSelector((state) => state.config.components[component]) as ReactComponent | undefined;
  const answers = useStoreSelector((state) => state.answers);
  // ComponentController also rebuilds the config it gives response blocks whenever an answer is saved.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const blockConfig = useMemo(() => config && { ...config, response: [...config.response] }, [config, answers]);
  // The study's own Next button is a separate instance of the hook.
  const { goToNextStep, isNextDisabled } = useNextStep();
  navigateTo = useNavigate();
  return (
    <>
      <output aria-label="Current trial">{identifier}</output>
      <button type="button" disabled={isNextDisabled} onClick={() => goToNextStep()}>Next</button>
      <PreviousButton />
      {blockConfig?.response.some(({ location }) => location === 'sidebar') && <ResponseBlock key={identifier} config={blockConfig} status={answers[identifier]} location="sidebar" />}
      {config && <ReactComponentController currentConfig={config} answers={answers} />}
    </>
  );
}

// Testing Library renders everything before an event returns, which would hide a submission that runs before a render.
function clickStimulus(name: 'Correct' | 'Incorrect') {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', false);
  screen.getByRole('button', { name }).click();
}

const trialId = (iteration: number) => `adaptive_0_choice_${iteration}`;

async function waitForTrial(iteration: number) {
  await waitFor(() => {
    expect(screen.getByLabelText('Current trial').textContent).toBe(trialId(iteration));
    expect((screen.getByRole('button', { name: 'Next' }) as HTMLButtonElement).disabled).toBe(false);
  });
}

async function renderStudy(globalVariables?: StudyConfig['globalVariables'], responseLocation?: 'sidebar', savedAnswers: ParticipantData['answers'] = {}) {
  const config = makeStudyConfig({
    globalVariables,
    components: {
      choice: {
        type: 'react-component',
        path: 'choice.tsx',
        response: [{
          id: 'participantSelections', type: 'reactive', prompt: '', hidden: true, location: responseLocation,
        }],
      },
    },
    sequence: { order: 'fixed', components: [{ id: 'adaptive', order: 'dynamic', functionPath: 'adaptive.ts' }] },
  });
  const studyStore = await studyStoreCreator('study', config, {
    order: 'fixed',
    orderPath: 'root',
    components: [{
      id: 'adaptive', order: 'dynamic', orderPath: 'root-0', components: [], skip: [],
    }, 'end'],
    skip: [],
  }, {
    userAgent: '', resolution: {}, language: '', ip: null,
  }, savedAnswers, { dataCollectionEnabled: true, developmentModeEnabled: false, dataSharingEnabled: false }, 'participant', false, false);

  window.history.replaceState({}, '', `/study/${encryptIndex(0)}/${encryptIndex(0)}`);
  render(
    <Provider store={studyStore.store}>
      <StudyStoreContext.Provider value={studyStore}>
        <MantineProvider env="test">
          <WindowEventsContext.Provider value={{ current: [] }}>
            <BrowserRouter>
              <Routes>
                <Route path="/:studyId/:index/:funcIndex?" element={<TrialProvenanceBoundary><CurrentTrial /></TrialProvenanceBoundary>} />
              </Routes>
            </BrowserRouter>
          </WindowEventsContext.Provider>
        </MantineProvider>
      </StudyStoreContext.Provider>
    </Provider>,
  );
  await waitForTrial(0);
  act(() => {
    // The response blocks that normally report these locations are not rendered here.
    (['aboveStimulus', 'belowStimulus', 'sidebar'] as const).forEach((location) => studyStore.store.dispatch(studyStore.actions.updateResponseBlockValidation({
      identifier: trialId(0), location, status: true, values: {},
    })));
  });
  return studyStore;
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal('matchMedia', vi.fn(() => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() })));
  submitTiming = 'immediately';
  callbacks = {};
  mocks.provenance = {};
  mocks.nextTrial.mockImplementation((_: JumpFunctionParameters<unknown>) => ({ component: 'choice' }));
  mocks.modules = { 'choice.tsx': { default: ChoiceStimulus }, 'adaptive.ts': { default: mocks.nextTrial } };
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  window.history.replaceState({}, '', '/');
});

test.each([
  { timing: 'immediately', correct: true },
  { timing: 'immediately', correct: false },
  { timing: 'on a zero-delay timer', correct: true },
  { timing: 'on a zero-delay timer', correct: false },
] as const)('saves $correct once and adapts to it when a stimulus advances $timing', async ({ timing, correct }) => {
  submitTiming = timing;
  const { store } = await renderStudy();

  clickStimulus(correct ? 'Correct' : 'Incorrect');
  await waitForTrial(1);

  const saved = { [trialId(0)]: expect.objectContaining({ answer: { participantSelections: correct } }) };
  expect(mocks.saveAnswers).toHaveBeenCalledTimes(1);
  expect(mocks.saveAnswers).toHaveBeenCalledWith(expect.objectContaining(saved));
  expect(store.getState().answers).toMatchObject(saved);
  expect(mocks.nextTrial).toHaveBeenLastCalledWith(expect.objectContaining({ answers: expect.objectContaining(saved) }));
});

test.each([true, false])('saves %s when the study uses global variables', async (correct) => {
  const { store } = await renderStudy({ score: { initialValue: 0 } });

  clickStimulus(correct ? 'Correct' : 'Incorrect');
  await waitFor(() => expect(screen.getByLabelText('Current trial').textContent).toBe(trialId(1)));

  const saved = { [trialId(0)]: expect.objectContaining({ answer: { participantSelections: correct } }) };
  expect(store.getState().globalStoreError).toBeUndefined();
  expect(mocks.saveGlobalStoreSubmission).toHaveBeenCalledTimes(1);
  expect(mocks.saveGlobalStoreSubmission.mock.calls[0][0]).toMatchObject(saved);
  expect(mocks.nextTrial).toHaveBeenLastCalledWith(expect.objectContaining({ answers: expect.objectContaining(saved) }));
});

test.each([true, false])('saves %s over the older copy in a sidebar response', async (correct) => {
  const { store } = await renderStudy(undefined, 'sidebar');
  // The sidebar holds its own copy, which only catches up with the stimulus after a render.
  expect(store.getState().trialValidation[trialId(0)].sidebar.values).toHaveProperty('participantSelections');

  clickStimulus(correct ? 'Correct' : 'Incorrect');
  await waitForTrial(1);

  const saved = { [trialId(0)]: expect.objectContaining({ answer: { participantSelections: correct } }) };
  expect(mocks.saveAnswers).toHaveBeenCalledWith(expect.objectContaining(saved));
  expect(mocks.nextTrial).toHaveBeenLastCalledWith(expect.objectContaining({ answers: expect.objectContaining(saved) }));
});

test('keeps the answer when a trial is reopened after a reload', async () => {
  const { store } = await renderStudy(undefined, 'sidebar');
  clickStimulus('Correct');
  await waitForTrial(1);
  const history = mocks.provenance[trialId(0)] as StoredProvenance;
  expect((getResumedProvenanceState(history.sidebar!) as FormElementProvenance).form).toEqual({ participantSelections: true });
  const savedAnswers = structuredClone(store.getState().answers);
  cleanup();

  await renderStudy(undefined, 'sidebar', savedAnswers);
  fireEvent.click(screen.getByRole('button', { name: 'Next' }));
  await waitForTrial(1);
  fireEvent.click(screen.getByRole('button', { name: 'Previous' }));
  await waitForTrial(0);
  mocks.saveAnswers.mockClear();
  fireEvent.click(screen.getByRole('button', { name: 'Next' }));
  await waitForTrial(1);

  expect(mocks.saveAnswers).toHaveBeenLastCalledWith(expect.objectContaining({
    [trialId(0)]: expect.objectContaining({ answer: { participantSelections: true } }),
  }));
});

test('records an answer submitted from an effect', async () => {
  submitTiming = 'from an effect';
  await renderStudy(undefined, 'sidebar');
  clickStimulus('Correct');
  await waitForTrial(1);
  expect(mocks.saveAnswers).toHaveBeenLastCalledWith(expect.objectContaining({
    [trialId(0)]: expect.objectContaining({ answer: { participantSelections: true } }),
  }));
  const history = mocks.provenance[trialId(0)] as StoredProvenance;
  expect((getResumedProvenanceState(history.sidebar!) as FormElementProvenance).form).toEqual({ participantSelections: true });
});

test('keeps a changed answer in the history of a revisited trial', async () => {
  const { store } = await renderStudy(undefined, 'sidebar');
  clickStimulus('Incorrect');
  await waitForTrial(1);
  fireEvent.click(screen.getByRole('button', { name: 'Previous' }));
  await waitForTrial(0);
  clickStimulus('Correct');
  await waitForTrial(1);

  expect(store.getState().answers[trialId(0)].answer).toEqual({ participantSelections: true });
  const history = store.getState().trialValidation[trialId(0)].provenanceGraph.sidebar!;
  expect((getResumedProvenanceState(history) as FormElementProvenance).form).toEqual({ participantSelections: true });
});

test('records the answer in the history of a sidebar response when the study uses global variables', async () => {
  await renderStudy({ score: { initialValue: 0 } }, 'sidebar');
  clickStimulus('Correct');
  await waitFor(() => expect(screen.getByLabelText('Current trial').textContent).toBe(trialId(1)));

  expect(mocks.saveGlobalStoreSubmission.mock.calls[0][0]).toMatchObject({ [trialId(0)]: { answer: { participantSelections: true } } });
  const history = mocks.saveGlobalStoreSubmission.mock.calls[0][4] as StoredProvenance;
  expect((getResumedProvenanceState(history.sidebar!) as FormElementProvenance).form).toEqual({ participantSelections: true });

  // Returning restores the accepted history, which must still contain the submitted state.
  fireEvent.click(screen.getByRole('button', { name: 'Previous' }));
  await waitForTrial(0);
});

test('Next still works when only a trailing slash changes in the URL', async () => {
  await renderStudy();
  const path = `${window.location.pathname}/`;
  act(() => navigateTo(path));
  expect(window.location.pathname).toBe(path);

  fireEvent.click(screen.getByRole('button', { name: 'Next' }));
  await waitForTrial(1);
});

test('a delayed callback from an earlier trial neither submits nor advances', async () => {
  const { store } = await renderStudy();
  const delayed = callbacks[trialId(0)];
  // Another control advances first, so the stimulus's own duplicate-submit guard is not set.
  fireEvent.click(screen.getByRole('button', { name: 'Next' }));
  await waitForTrial(1);
  fireEvent.click(screen.getByRole('button', { name: 'Next' }));
  await waitForTrial(2);
  mocks.saveAnswers.mockClear();
  const { answers } = store.getState();
  const { href } = window.location;

  await act(async () => { await delayed(); });

  expect(window.location.href).toBe(href);
  expect(mocks.saveAnswers).not.toHaveBeenCalled();
  expect(store.getState().answers).toBe(answers);
});

test('a pending stimulus callback cannot submit again while navigation is still rendering', async () => {
  await renderStudy();
  const delayed = callbacks[trialId(0)];

  await act(async () => {
    screen.getByRole('button', { name: 'Next' }).click();
    await delayed();
  });
  await waitForTrial(1);

  expect(mocks.saveAnswers).toHaveBeenCalledTimes(1);
});

test.each([undefined, { score: { initialValue: 0 } }])('a delayed callback from an earlier visit does not submit a revisited trial (global variables: %o)', async (globalVariables) => {
  const { store, actions } = await renderStudy(globalVariables);
  act(() => {
    store.dispatch(actions.updateResponseBlockValidation({
      identifier: trialId(0), location: 'stimulus', status: true, values: { participantSelections: true },
    }));
  });
  const delayed = callbacks[trialId(0)];
  fireEvent.click(screen.getByRole('button', { name: 'Next' }));
  await waitForTrial(1);
  fireEvent.click(screen.getByRole('button', { name: 'Previous' }));
  await waitForTrial(0);
  mocks.saveAnswers.mockClear();
  mocks.saveGlobalStoreSubmission.mockClear();
  const { answers } = store.getState();
  const { href } = window.location;

  await act(async () => { await delayed(); });

  expect(window.location.href).toBe(href);
  expect(mocks.saveAnswers).not.toHaveBeenCalled();
  expect(mocks.saveGlobalStoreSubmission).not.toHaveBeenCalled();
  expect(store.getState().answers).toBe(answers);

  // The revisit's own controls still work.
  fireEvent.click(screen.getByRole('button', { name: 'Next' }));
  await waitForTrial(1);
});
