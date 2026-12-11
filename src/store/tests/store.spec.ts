import { createElement } from 'react';
import { Provider } from 'react-redux';
import { initializeTrrack, Registry } from '@trrack/core';
import { renderHook } from '@testing-library/react';
import {
  describe, expect, test, vi,
} from 'vitest';
import { createGlobalStoreSubmission } from '../globalStoreProvenance';
import { initializeResumedTrrack } from '../resumeProvenance';
import { createEmptyProvenance } from '../provenance';
import {
  studyStoreCreator, useAreResponsesValid, useFlatSequence, useStoreActions, StudyStoreContext,
} from '../store';
import type { ResponseBlockLocation, StudyConfig } from '../../parser/types';
import type { Sequence, StoredAnswer, TrrackedProvenance } from '../types';
import type { ParticipantData } from '../../storage/types';
import type { REVISIT_MODE } from '../../storage/engines/types';
import { makeStoredAnswer } from '../../tests/utils';
import { getSequenceFlatMap } from '../../utils/getSequenceFlatMap';

// ── mocks ─────────────────────────────────────────────────────────────────────

vi.mock('../../utils/handleComponentInheritance', () => ({
  studyComponentToIndividualComponent: (_comp: object, _config: object) => ({
    response: [],
    correctAnswer: [],
  }),
}));

vi.mock('../../utils/handleResponseRandomization', () => ({
  randomizeOptions: vi.fn(() => ({})),
  randomizeQuestionOrder: vi.fn(() => ({})),
  randomizeForm: vi.fn(() => []),
}));

vi.mock('../../utils/getSequenceFlatMap', () => ({
  getSequenceFlatMap: vi.fn(() => ['intro', 'end']),
}));

// ── fixtures ──────────────────────────────────────────────────────────────────

const minimalConfig: StudyConfig = {
  $schema: '',
  studyMetadata: {
    title: 'Test',
    version: '1.0',
    authors: [],
    date: '2024-01-01',
    description: '',
    organizations: [],
  },
  uiConfig: {
    contactEmail: 'test@test.com',
    logoPath: '',
    withProgressBar: false,
    withSidebar: false,
    sidebarWidth: 0,
    studyEndMsg: '',
    windowEventDebounceTime: 100,
    showTitleBar: false,
  },
  components: {
    intro: { type: 'markdown', path: 'intro.md', response: [] },
  },
  sequence: {
    order: 'fixed',
    components: ['intro', 'end'],
  },
};

const minimalSequence: Sequence = {
  id: 'root',
  orderPath: 'root',
  order: 'fixed',
  components: ['intro', 'end'],
  skip: [],
};

const emptyAnswers: ParticipantData['answers'] = {};

const modes: Record<REVISIT_MODE, boolean> = {
  dataCollectionEnabled: true,
  developmentModeEnabled: false,
  dataSharingEnabled: false,
};

const metadata = {
  userAgent: 'test-agent',
  resolution: { width: 1920, height: 1080 },
  language: 'en',
  ip: null,
};

// ── tests ─────────────────────────────────────────────────────────────────────

describe('studyStoreCreator', () => {
  test('stores dynamically generated answer rules without changing their configured ranges', async () => {
    const config: StudyConfig = {
      ...minimalConfig,
      components: {
        intro: {
          ...minimalConfig.components.intro,
          correctAnswer: [{
            id: 'q1', answer: 24, acceptableLow: 23, acceptableHigh: 25,
          }],
        },
      },
    };
    const { store, actions } = await studyStoreCreator('test', config, minimalSequence, metadata, {}, modes, 'p1', false, false);

    store.dispatch(actions.pushToFuncSequence({
      component: 'intro',
      funcName: 'dynamic',
      index: 1,
      funcIndex: 0,
      parameters: {},
      correctAnswer: [{
        id: 'q1', answer: 24, acceptableLow: 23, acceptableHigh: 25,
      }],
    }));
    expect(store.getState().answers.dynamic_1_intro_0.correctAnswer?.[0]).toEqual({
      id: 'q1', answer: 24, acceptableLow: 23, acceptableHigh: 25,
    });
  });

  test('reports invalid dynamic answer bounds as a config error', async () => {
    const config: StudyConfig = minimalConfig;
    const { store, actions } = await studyStoreCreator('test', config, minimalSequence, metadata, {}, modes, 'p1', false, false);

    store.dispatch(actions.pushToFuncSequence({
      component: 'intro',
      funcName: 'dynamic',
      index: 1,
      funcIndex: 0,
      parameters: {},
      correctAnswer: [{
        id: 'q1', answer: 0, acceptableLow: 7, acceptableHigh: 10,
      }],
    }));

    expect(store.getState().dynamicConfigError).toMatchObject({
      message: 'answer must be greater than or equal to acceptableLow (7)',
      instancePath: '/components/intro/correctAnswer/0',
      category: 'invalid-config',
    });
    expect(store.getState().answers.dynamic_1_intro_0).toBeUndefined();
  });

  test('invalidating a visited unsubmitted trial reinitializes its context and retains its old provenance', async () => {
    const later = makeStoredAnswer({
      identifier: 'later_1', componentName: 'intro', trialOrder: '1', endTime: -1,
    });
    const earlier = makeStoredAnswer({
      identifier: 'intro_0', componentName: 'intro', trialOrder: '0', answer: { cost: 10 },
    });
    const { store, actions } = await studyStoreCreator('test', minimalConfig, minimalSequence, metadata, { later_1: later }, modes, 'p1', false, false);
    const saved = initializeTrrack({ registry: Registry.create(), initialState: { budgetAtEntry: 70 } }).graph.backend;
    store.dispatch(actions.setButtonSelection({ identifier: 'later_1', responseId: 'q1', selected: true }));
    store.dispatch(actions.setButtonAutoAdvancePending({ identifier: 'later_1', responseId: 'q1', dueAt: Date.now() + 1000 }));
    store.dispatch(actions.restoreTrialProvenance({ identifier: 'later_1', provenance: { ...createEmptyProvenance(), stimulus: saved }, responseValues: {} }));
    const revised = createGlobalStoreSubmission(undefined, { budget: 100 }, earlier, { budget: 90 }, [], {});
    store.dispatch(actions.acceptGlobalStoreSubmission({
      graph: revised.graph, revision: 1, answers: { intro_0: earlier, later_1: later }, invalidateAfter: '0',
    }));
    const retained = store.getState().trialValidation.later_1.provenanceGraph.stimulus!;
    expect(store.getState().buttonSelectionIds.later_1).toBeUndefined();
    expect(store.getState().buttonAutoAdvancePending.later_1).toBeUndefined();
    const resumed = initializeResumedTrrack({ registry: Registry.create(), initialState: { budgetAtEntry: 90 } }, retained);
    expect(resumed.getState()).toEqual({ budgetAtEntry: 90 });
    expect(resumed.graph.backend.nodes[saved.root]).toMatchObject({ id: saved.root, state: saved.nodes[saved.root].state, createdOn: saved.nodes[saved.root].createdOn });
  });

  test('creates a store with dispatch and getState', async () => {
    const { store } = await studyStoreCreator(
      'test-study',
      minimalConfig,
      minimalSequence,
      metadata,
      emptyAnswers,
      modes,
      'participant-1',
      false,
      false,
    );
    expect(typeof store.dispatch).toBe('function');
    expect(typeof store.getState).toBe('function');
  });

  test('initial state has the correct studyId', async () => {
    const { store } = await studyStoreCreator(
      'my-study',
      minimalConfig,
      minimalSequence,
      metadata,
      emptyAnswers,
      modes,
      'participant-1',
      false,
      false,
    );
    expect(store.getState().studyId).toBe('my-study');
  });

  test('initial state has showStudyBrowser=true', async () => {
    const { store } = await studyStoreCreator(
      'test',
      minimalConfig,
      minimalSequence,
      metadata,
      emptyAnswers,
      modes,
      'p1',
      false,
      false,
    );
    expect(store.getState().showStudyBrowser).toBe(true);
  });

  test('actions object is defined', async () => {
    const { actions } = await studyStoreCreator(
      'test',
      minimalConfig,
      minimalSequence,
      metadata,
      emptyAnswers,
      modes,
      'p1',
      false,
      false,
    );
    expect(typeof actions.saveTrialAnswer).toBe('function');
    expect(typeof actions.toggleStudyBrowser).toBe('function');
    expect(typeof actions.setReactiveAnswers).toBe('function');
  });

  test('toggleStudyBrowser action toggles showStudyBrowser', async () => {
    const { store, actions } = await studyStoreCreator(
      'test',
      minimalConfig,
      minimalSequence,
      metadata,
      emptyAnswers,
      modes,
      'p1',
      false,
      false,
    );
    expect(store.getState().showStudyBrowser).toBe(true);
    store.dispatch(actions.toggleStudyBrowser());
    expect(store.getState().showStudyBrowser).toBe(false);
    store.dispatch(actions.toggleStudyBrowser());
    expect(store.getState().showStudyBrowser).toBe(true);
  });

  test('setAnalysisIsPlaying action updates analysisIsPlaying', async () => {
    const { store, actions } = await studyStoreCreator(
      'test',
      minimalConfig,
      minimalSequence,
      metadata,
      emptyAnswers,
      modes,
      'p1',
      false,
      false,
    );
    store.dispatch(actions.setAnalysisIsPlaying(true));
    expect(store.getState().analysisIsPlaying).toBe(true);
  });

  test('setMatrixAnswersRadio sets matrix answer', async () => {
    const { store, actions } = await studyStoreCreator(
      'test',
      minimalConfig,
      minimalSequence,
      metadata,
      emptyAnswers,
      modes,
      'p1',
      false,
      false,
    );
    store.dispatch(actions.setMatrixAnswersRadio({ responseId: 'r1', questionKey: 'q1', val: 'A' }));
    expect(store.getState().matrixAnswers.r1.q1).toBe('A');
  });

  test('setMatrixAnswersRadio with null clears matrix answers', async () => {
    const { store, actions } = await studyStoreCreator(
      'test',
      minimalConfig,
      minimalSequence,
      metadata,
      emptyAnswers,
      modes,
      'p1',
      false,
      false,
    );
    store.dispatch(actions.setMatrixAnswersRadio({ responseId: 'r1', questionKey: 'q1', val: 'A' }));
    store.dispatch(actions.setMatrixAnswersRadio(null));
    expect(store.getState().matrixAnswers).toEqual({});
  });

  test('setRankingAnswers sets ranking answer', async () => {
    const { store, actions } = await studyStoreCreator(
      'test',
      minimalConfig,
      minimalSequence,
      metadata,
      emptyAnswers,
      modes,
      'p1',
      false,
      false,
    );
    store.dispatch(actions.setRankingAnswers({ responseId: 'rank1', values: { item1: '1', item2: '2' } }));
    expect(store.getState().rankingAnswers.rank1).toEqual({ item1: '1', item2: '2' });
  });

  test('setParticipantCompleted action updates completed', async () => {
    const { store, actions } = await studyStoreCreator(
      'test',
      minimalConfig,
      minimalSequence,
      metadata,
      emptyAnswers,
      modes,
      'p1',
      false,
      false,
    );
    store.dispatch(actions.setParticipantCompleted(true));
    expect(store.getState().completed).toBe(true);
  });

  test('setClickedPrevious action updates clickedPrevious', async () => {
    const { store, actions } = await studyStoreCreator(
      'test',
      minimalConfig,
      minimalSequence,
      metadata,
      emptyAnswers,
      modes,
      'p1',
      false,
      false,
    );
    store.dispatch(actions.setClickedPrevious(true));
    expect(store.getState().clickedPrevious).toBe(true);
  });

  test('setConfig action updates config', async () => {
    const { store, actions } = await studyStoreCreator('test', minimalConfig, minimalSequence, metadata, emptyAnswers, modes, 'p1', false, false);
    store.dispatch(actions.setConfig(minimalConfig));
    expect(store.getState().config).toEqual(minimalConfig);
  });

  test('toggleShowHelpText action toggles showHelpText', async () => {
    const { store, actions } = await studyStoreCreator('test', minimalConfig, minimalSequence, metadata, emptyAnswers, modes, 'p1', false, false);
    store.dispatch(actions.toggleShowHelpText());
    expect(store.getState().showHelpText).toBe(true);
  });

  test('setAlertModal action updates alertModal', async () => {
    const { store, actions } = await studyStoreCreator('test', minimalConfig, minimalSequence, metadata, emptyAnswers, modes, 'p1', false, false);
    store.dispatch(actions.setAlertModal({ show: true, message: 'Test', title: 'Alert' }));
    expect(store.getState().alertModal).toEqual({ show: true, message: 'Test', title: 'Alert' });
  });

  test('setReactiveAnswers action updates reactiveAnswers', async () => {
    const { store, actions } = await studyStoreCreator('test', minimalConfig, minimalSequence, metadata, emptyAnswers, modes, 'p1', false, false);
    store.dispatch(actions.setReactiveAnswers({ r1: 'A' }));
    expect(store.getState().reactiveAnswers).toEqual({ r1: 'A' });
  });

  test('checkAnswer state starts empty and setCheckAnswerResult records a result per identifier', async () => {
    const { store, actions } = await studyStoreCreator('test', minimalConfig, minimalSequence, metadata, emptyAnswers, modes, 'p1', false, false);
    expect(store.getState().checkAnswer).toEqual({});
    store.dispatch(actions.setCheckAnswerResult({
      identifier: 'intro_0', attemptsUsed: 1, correct: false, responses: { q1: false }, scores: { q1: 0.5 },
    }));
    expect(store.getState().checkAnswer.intro_0).toEqual({
      attemptsUsed: 1, correct: false, responses: { q1: false }, scores: { q1: 0.5 },
    });
    store.dispatch(actions.setCheckAnswerResult({
      identifier: 'intro_0', attemptsUsed: 2, correct: true, responses: { q1: true },
    }));
    expect(store.getState().checkAnswer.intro_0).toEqual({ attemptsUsed: 2, correct: true, responses: { q1: true } });
  });

  test('saveAnalysisState action updates analysisProvState', async () => {
    const { store, actions } = await studyStoreCreator('test', minimalConfig, minimalSequence, metadata, emptyAnswers, modes, 'p1', false, false);
    store.dispatch(actions.saveAnalysisState({ prov: { nodes: [] }, location: 'stimulus' }));
    expect(store.getState().analysisProvState.stimulus).toEqual({ nodes: [] });
  });

  test('setAnalysisHasAudio, HasScreenRecording, CanPlayScreenRecording, HasProvenance', async () => {
    const { store, actions } = await studyStoreCreator('test', minimalConfig, minimalSequence, metadata, emptyAnswers, modes, 'p1', false, false);
    store.dispatch(actions.setAnalysisHasAudio(true));
    expect(store.getState().analysisHasAudio).toBe(true);
    store.dispatch(actions.setAnalysisHasScreenRecording(true));
    expect(store.getState().analysisHasScreenRecording).toBe(true);
    store.dispatch(actions.setAnalysisCanPlayScreenRecording(true));
    expect(store.getState().analysisCanPlayScreenRecording).toBe(true);
    store.dispatch(actions.setAnalysisHasProvenance(true));
    expect(store.getState().analysisHasProvenance).toBe(true);
  });

  test('setProvenanceJumpTime action updates provenanceJumpTime', async () => {
    const { store, actions } = await studyStoreCreator('test', minimalConfig, minimalSequence, metadata, emptyAnswers, modes, 'p1', false, false);
    store.dispatch(actions.setProvenanceJumpTime(42));
    expect(store.getState().provenanceJumpTime).toBe(42);
  });

  test('setMatrixAnswersCheckbox sets and clears checkbox answers', async () => {
    const { store, actions } = await studyStoreCreator('test', minimalConfig, minimalSequence, metadata, emptyAnswers, modes, 'p1', false, false);
    const choiceOptions = [{ value: 'A', label: 'A' }, { value: 'B', label: 'B' }];
    store.dispatch(actions.setMatrixAnswersCheckbox({
      responseId: 'r1', questionKey: 'q1', value: 'A', label: 'A', isChecked: true, choiceOptions,
    }));
    expect(store.getState().matrixAnswers.r1.q1).toBe('A');
    store.dispatch(actions.setMatrixAnswersCheckbox({
      responseId: 'r1', questionKey: 'q1', value: 'B', label: 'B', isChecked: true, choiceOptions,
    }));
    expect(store.getState().matrixAnswers.r1.q1).toContain('B');
    store.dispatch(actions.setMatrixAnswersCheckbox({
      responseId: 'r1', questionKey: 'q1', value: 'A', label: 'A', isChecked: false, choiceOptions,
    }));
    expect(store.getState().matrixAnswers.r1.q1).not.toContain('A');
    store.dispatch(actions.setMatrixAnswersCheckbox(null));
    expect(store.getState().matrixAnswers).toEqual({});
  });

  test('emptyAnswers skips components not in config (return null path)', async () => {
    vi.mocked(getSequenceFlatMap).mockReturnValueOnce(['intro', 'dynamicComp', 'end']);
    const { store } = await studyStoreCreator('test', minimalConfig, minimalSequence, metadata, emptyAnswers, modes, 'p1', false, false);
    expect(store.getState().answers.intro_0).toBeDefined();
    expect(store.getState().answers.dynamicComp_1).toBeUndefined();
  });

  test('setRankingAnswers with null clears ranking answers', async () => {
    const { store, actions } = await studyStoreCreator('test', minimalConfig, minimalSequence, metadata, emptyAnswers, modes, 'p1', false, false);
    store.dispatch(actions.setRankingAnswers({ responseId: 'r1', values: { a: '1' } }));
    store.dispatch(actions.setRankingAnswers(null));
    expect(store.getState().rankingAnswers).toEqual({});
  });

  test('updateResponseBlockValidation updates trialValidation for known identifier', async () => {
    const { store, actions } = await studyStoreCreator('test', minimalConfig, minimalSequence, metadata, emptyAnswers, modes, 'p1', false, false);
    store.dispatch(actions.updateResponseBlockValidation({
      location: 'stimulus',
      identifier: 'intro_0',
      status: true,
      values: { r1: 'A' },
    }));
    expect(store.getState().trialValidation.intro_0?.stimulus?.valid).toBe(true);
    store.dispatch(actions.updateResponseBlockValidation({
      location: 'aboveStimulus',
      identifier: 'intro_0',
      status: false,
      values: {},
    }));
    expect(store.getState().trialValidation.intro_0?.aboveStimulus?.valid).toBe(false);
    store.dispatch(actions.updateResponseBlockValidation({
      location: 'stimulus',
      identifier: 'unknown_99',
      status: true,
      values: {},
    }));
  });

  test('deprecated answer reporting records provenance traversal as a compatibility fallback', async () => {
    const { store, actions } = await studyStoreCreator('test', minimalConfig, minimalSequence, metadata, emptyAnswers, modes, 'p1', false, false);
    const rootNode = {
      id: 'root', createdOn: 100, children: ['child'],
    } as TrrackedProvenance['nodes'][string];
    const childNode = {
      id: 'child', parent: 'root', createdOn: 200, children: [],
    } as unknown as TrrackedProvenance['nodes'][string];
    const makeGraph = (current: string, includeChild = true): TrrackedProvenance => ({
      root: 'root',
      current,
      nodes: includeChild
        ? { root: rootNode, child: childNode }
        : { root: { ...rootNode, children: [] } },
    } as TrrackedProvenance);
    const dispatchProvenance = (provenanceGraph: TrrackedProvenance) => store.dispatch(
      actions.updateResponseBlockValidation({
        location: 'stimulus',
        identifier: 'intro_0',
        status: true,
        values: {},
        provenanceGraph,
      }),
    );
    const now = vi.spyOn(Date, 'now');

    now.mockReturnValueOnce(1000);
    dispatchProvenance(makeGraph('root', false));
    now.mockReturnValueOnce(1100);
    dispatchProvenance(makeGraph('child'));
    now.mockReturnValueOnce(1200);
    dispatchProvenance(makeGraph('root'));
    now.mockReturnValueOnce(1300);
    dispatchProvenance(makeGraph('child'));
    now.mockReturnValueOnce(1400);
    dispatchProvenance(makeGraph('child'));
    now.mockReturnValueOnce(1500);
    dispatchProvenance(makeGraph('root'));
    const branchNode = {
      id: 'branch', parent: 'root', createdOn: 1600, children: [],
    } as unknown as TrrackedProvenance['nodes'][string];
    now.mockReturnValueOnce(1550);
    dispatchProvenance({
      root: 'root',
      current: 'branch',
      nodes: {
        root: { ...rootNode, children: ['child', 'branch'] },
        child: childNode,
        branch: branchNode,
      },
    } as TrrackedProvenance);

    now.mockRestore();

    expect(store.getState().trialValidation.intro_0.provenanceGraph.stimulus?.traversalEvents).toEqual([
      { nodeId: 'root', createdOn: 100 },
      { nodeId: 'child', createdOn: 200 },
      { nodeId: 'root', createdOn: 1200 },
      { nodeId: 'child', createdOn: 1300 },
      { nodeId: 'root', createdOn: 1500 },
      { nodeId: 'branch', createdOn: 1600 },
    ]);
  });

  test('updateProvenance preserves source traversal timestamps independently of validation', async () => {
    const { store, actions } = await studyStoreCreator('test', minimalConfig, minimalSequence, metadata, emptyAnswers, modes, 'p1', false, false);
    const provenanceGraph = {
      root: 'root',
      current: 'root',
      nodes: {
        root: { id: 'root', createdOn: 100, children: ['child'] },
        child: {
          id: 'child', parent: 'root', createdOn: 200, children: [],
        },
      },
      traversalEvents: [
        { nodeId: 'root', createdOn: 100 },
        { nodeId: 'child', createdOn: 200 },
        { nodeId: 'root', createdOn: 300 },
      ],
    } as unknown as TrrackedProvenance;
    const previousValidation = store.getState().trialValidation.intro_0.stimulus;

    store.dispatch(actions.updateProvenance({
      location: 'stimulus',
      identifier: 'intro_0',
      provenanceGraph,
    }));

    expect(store.getState().trialValidation.intro_0.provenanceGraph.stimulus?.traversalEvents).toEqual(
      provenanceGraph.traversalEvents,
    );
    expect(store.getState().trialValidation.intro_0.stimulus).toEqual(previousValidation);
  });

  test('saveTrialAnswer updates answers state', async () => {
    const { store, actions } = await studyStoreCreator('test', minimalConfig, minimalSequence, metadata, emptyAnswers, modes, 'p1', false, false);
    store.dispatch(actions.saveTrialAnswer(makeStoredAnswer({
      identifier: 'intro_0',
      componentName: 'intro',
      answer: { q1: 'yes' },
      startTime: 0,
      endTime: 100,
      trialOrder: '0',
    })));
    expect(store.getState().answers.intro_0?.answer).toEqual({ q1: 'yes' });
  });

  test('incrementHelpCounter increments helpButtonClickedCount', async () => {
    const { store, actions } = await studyStoreCreator('test', minimalConfig, minimalSequence, metadata, emptyAnswers, modes, 'p1', false, false);
    store.dispatch(actions.incrementHelpCounter({ identifier: 'intro_0' }));
    expect(store.getState().answers.intro_0?.helpButtonClickedCount).toBe(1);
  });

  test('saveIncorrectAnswer adds to incorrectAnswers', async () => {
    const { store, actions } = await studyStoreCreator('test', minimalConfig, minimalSequence, metadata, emptyAnswers, modes, 'p1', false, false);
    store.dispatch(actions.saveIncorrectAnswer({ question: 'intro_0', identifier: 'attempt_1', answer: 'wrong' }));
    expect(store.getState().answers.intro_0?.incorrectAnswers?.attempt_1?.value).toContain('wrong');
    store.dispatch(actions.saveIncorrectAnswer({ question: 'intro_0', identifier: 'attempt_1', answer: 'wrong2' }));
    expect(store.getState().answers.intro_0?.incorrectAnswers?.attempt_1?.value).toContain('wrong2');
  });

  test('deleteDynamicBlockAnswers removes matching answers and funcSequence', async () => {
    const { store, actions } = await studyStoreCreator('test', minimalConfig, minimalSequence, metadata, emptyAnswers, modes, 'p1', false, false);
    store.dispatch(actions.deleteDynamicBlockAnswers({ currentStep: 0, funcIndex: 0, funcName: 'myFunc' }));
    expect(store.getState().funcSequence.myFunc).toBeUndefined();
  });

  test('pushToFuncSequence creates entry and returns early on duplicate funcIndex', async () => {
    const { store, actions } = await studyStoreCreator('test', minimalConfig, minimalSequence, metadata, emptyAnswers, modes, 'p1', false, false);
    store.dispatch(actions.pushToFuncSequence({
      component: 'intro', funcName: 'myFunc', index: 5, funcIndex: 0, parameters: {}, correctAnswer: [],
    }));
    expect(store.getState().funcSequence.myFunc).toEqual(['intro']);
    expect(store.getState().answers.myFunc_5_intro_0).toMatchObject({
      identifier: 'myFunc_5_intro_0',
      componentName: 'intro',
      trialOrder: '5_0',
      optionOrders: {},
      questionOrders: {},
      formOrder: [],
    });
    store.dispatch(actions.pushToFuncSequence({
      component: 'intro', funcName: 'myFunc', index: 5, funcIndex: 0, parameters: {}, correctAnswer: [],
    }));
    expect(store.getState().funcSequence.myFunc).toEqual(['intro']); // unchanged
  });

  test('saveIncorrectAnswer initializes incorrectAnswers when missing', async () => {
    const { store, actions } = await studyStoreCreator('test', minimalConfig, minimalSequence, metadata, emptyAnswers, modes, 'p1', false, false);
    const fullAnswer = makeStoredAnswer({
      identifier: 'intro_0', componentName: 'intro', answer: {}, startTime: 0, endTime: 100, trialOrder: '0',
    });
    // Simulates old config import where incorrectAnswers was not present
    const { incorrectAnswers: _, ...answerWithoutIncorrect } = fullAnswer;
    store.dispatch(actions.saveTrialAnswer(answerWithoutIncorrect as StoredAnswer));
    store.dispatch(actions.saveIncorrectAnswer({ question: 'intro_0', identifier: 'attempt_1', answer: 'wrong' }));
    expect(store.getState().answers.intro_0?.incorrectAnswers?.attempt_1?.value).toContain('wrong');
  });

  test('deleteDynamicBlockAnswers with matching answers and funcSequence cleanup', async () => {
    const { store, actions } = await studyStoreCreator('test', minimalConfig, minimalSequence, metadata, emptyAnswers, modes, 'p1', false, false);
    store.dispatch(actions.pushToFuncSequence({
      component: 'intro', funcName: 'myFunc', index: 5, funcIndex: 0, parameters: {}, correctAnswer: [],
    }));
    expect(store.getState().answers.myFunc_5_intro_0).toBeDefined();
    store.dispatch(actions.deleteDynamicBlockAnswers({ currentStep: 5, funcIndex: 0, funcName: 'myFunc' }));
    expect(store.getState().answers.myFunc_5_intro_0).toBeUndefined();
    expect(store.getState().funcSequence.myFunc).toBeUndefined();
  });

  test('deleteDynamicBlockAnswers only deletes the exact funcIndex, not partial matches', async () => {
    const { store, actions } = await studyStoreCreator('test', minimalConfig, minimalSequence, metadata, emptyAnswers, modes, 'p1', false, false);
    for (let i = 0; i <= 10; i += 1) {
      store.dispatch(actions.pushToFuncSequence({
        component: 'intro', funcName: 'myFunc', index: 5, funcIndex: i, parameters: {}, correctAnswer: [],
      }));
    }
    expect(store.getState().answers.myFunc_5_intro_1).toBeDefined();
    expect(store.getState().answers.myFunc_5_intro_10).toBeDefined();
    store.dispatch(actions.deleteDynamicBlockAnswers({ currentStep: 5, funcIndex: 1, funcName: 'myFunc' }));
    expect(store.getState().answers.myFunc_5_intro_1).toBeUndefined();
    expect(store.getState().answers.myFunc_5_intro_10).toBeDefined();
  });

  test('deleteDynamicBlockAnswers clears checkAnswer state for the deleted steps', async () => {
    const { store, actions } = await studyStoreCreator('test', minimalConfig, minimalSequence, metadata, emptyAnswers, modes, 'p1', false, false);
    store.dispatch(actions.setCheckAnswerResult({
      identifier: 'myFunc_5_intro_0', attemptsUsed: 2, correct: false, responses: { q1: false },
    }));
    store.dispatch(actions.setCheckAnswerResult({
      identifier: 'intro_0', attemptsUsed: 1, correct: true, responses: { q1: true },
    }));
    store.dispatch(actions.deleteDynamicBlockAnswers({ currentStep: 5, funcIndex: 0, funcName: 'myFunc' }));
    expect(store.getState().checkAnswer.myFunc_5_intro_0).toBeUndefined();
    expect(store.getState().checkAnswer.intro_0).toBeDefined();
  });

  test('deleteDynamicBlockAnswers clears button state before regenerating the same trial', async () => {
    const { store, actions } = await studyStoreCreator('test', minimalConfig, minimalSequence, metadata, emptyAnswers, modes, 'p1', false, false);
    for (let funcIndex = 0; funcIndex < 2; funcIndex += 1) {
      store.dispatch(actions.pushToFuncSequence({
        component: 'intro', funcName: 'myFunc', index: 5, funcIndex, parameters: {}, correctAnswer: [],
      }));
      const identifier = `myFunc_5_intro_${funcIndex}`;
      store.dispatch(actions.setButtonSelection({ identifier, responseId: 'choice', selected: true }));
      store.dispatch(actions.setButtonAutoAdvancePending({ identifier, responseId: 'choice', dueAt: 1000 }));
    }

    store.dispatch(actions.deleteDynamicBlockAnswers({ currentStep: 5, funcIndex: 1, funcName: 'myFunc' }));
    expect(store.getState().buttonSelectionIds.myFunc_5_intro_1).toBeUndefined();
    expect(store.getState().buttonAutoAdvancePending.myFunc_5_intro_1).toBeUndefined();
    expect(store.getState().buttonSelectionIds.myFunc_5_intro_0).toEqual(['choice']);
    expect(store.getState().buttonAutoAdvancePending.myFunc_5_intro_0).toEqual({ responseId: 'choice', dueAt: 1000 });

    store.dispatch(actions.pushToFuncSequence({
      component: 'intro', funcName: 'myFunc', index: 5, funcIndex: 1, parameters: {}, correctAnswer: [],
    }));
    expect(store.getState().answers.myFunc_5_intro_1).toBeDefined();
    expect(store.getState().buttonSelectionIds.myFunc_5_intro_1).toBeUndefined();
    expect(store.getState().buttonAutoAdvancePending.myFunc_5_intro_1).toBeUndefined();
  });
});

describe('useStoreActions hook', () => {
  test('returns actions from store context', async () => {
    const studyStore = await studyStoreCreator('test', minimalConfig, minimalSequence, metadata, emptyAnswers, modes, 'p1', false, false);
    function Wrapper({ children }: { children: React.ReactNode }) {
      // eslint-disable-next-line react/no-children-prop
      return createElement(Provider, { store: studyStore.store, children: createElement(StudyStoreContext.Provider, { value: studyStore }, children) });
    }
    const { result } = renderHook(() => useStoreActions(), { wrapper: Wrapper });
    expect(typeof result.current.saveTrialAnswer).toBe('function');
  });
});

describe('useAreResponsesValid', () => {
  async function makeWrapper() {
    const { store } = await studyStoreCreator('test', minimalConfig, minimalSequence, metadata, emptyAnswers, modes, 'p1', false, false);
    function Wrapper({ children }: { children: React.ReactNode }) {
      // eslint-disable-next-line react/no-children-prop
      return createElement(Provider, { store, children });
    }
    return { store, Wrapper };
  }

  test('returns true when id includes "reviewer-"', async () => {
    const { Wrapper } = await makeWrapper();
    const { result } = renderHook(() => useAreResponsesValid('reviewer-1'), { wrapper: Wrapper });
    expect(result.current).toBe(true);
  });

  test('returns true when trialValidation has no entry for id', async () => {
    const { Wrapper } = await makeWrapper();
    const { result } = renderHook(() => useAreResponsesValid('nonexistent_0'), { wrapper: Wrapper });
    expect(result.current).toBe(true);
  });

  test('invokes every callback and returns false when some entries are invalid', async () => {
    const { Wrapper } = await makeWrapper();
    const { result } = renderHook(() => useAreResponsesValid('intro_0'), { wrapper: Wrapper });
    expect(result.current).toBe(false);
  });

  test('every callback hits return true branch when entry has no valid key', async () => {
    const { store, actions } = await studyStoreCreator('test', minimalConfig, minimalSequence, metadata, emptyAnswers, modes, 'p1', false, false);
    function Wrapper({ children }: { children: React.ReactNode }) {
      // eslint-disable-next-line react/no-children-prop
      return createElement(Provider, { store, children });
    }
    (['aboveStimulus', 'belowStimulus', 'sidebar', 'stimulus'] as ResponseBlockLocation[]).forEach((loc) => {
      store.dispatch(actions.updateResponseBlockValidation({
        location: loc, identifier: 'intro_0', status: true, values: {},
      }));
    });
    const { result } = renderHook(() => useAreResponsesValid('intro_0'), { wrapper: Wrapper });
    expect(result.current).toBe(true);
  });
});

describe('useFlatSequence', () => {
  test('returns array from flat sequence', async () => {
    const { store } = await studyStoreCreator('test', minimalConfig, minimalSequence, metadata, emptyAnswers, modes, 'p1', false, false);
    function Wrapper({ children }: { children: React.ReactNode }) {
      // eslint-disable-next-line react/no-children-prop
      return createElement(Provider, { store, children });
    }
    const { result } = renderHook(() => useFlatSequence(), { wrapper: Wrapper });
    expect(Array.isArray(result.current)).toBe(true);
  });
});

test('complete form snapshots replace cleared answers, including an empty snapshot', async () => {
  const { store, actions } = await studyStoreCreator('test', minimalConfig, minimalSequence, metadata, emptyAnswers, modes, 'p1', false, false);
  const identifier = Object.keys(store.getState().trialValidation)[0];
  store.dispatch(actions.updateResponseBlockValidation({
    identifier, location: 'sidebar', status: true, values: { university: 'old' }, replaceValues: true,
  }));
  store.dispatch(actions.updateResponseBlockValidation({
    identifier, location: 'sidebar', status: true, values: {}, replaceValues: true,
  }));
  expect(store.getState().trialValidation[identifier].sidebar.values).toEqual({});
  expect(store.getState().trialValidation[identifier].sidebar.initialized).toBe(true);
});

test('clearing hidden responses removes widget caches without affecting other responses', async () => {
  const { store, actions } = await studyStoreCreator('test', minimalConfig, minimalSequence, metadata, emptyAnswers, modes, 'p1', false, false);
  store.dispatch(actions.setReactiveAnswers({ hidden: 'old', other: 'keep' }));
  store.dispatch(actions.setMatrixAnswersRadio({ responseId: 'hidden', questionKey: 'row', val: 'old' }));
  store.dispatch(actions.setRankingAnswers({ responseId: 'hidden', values: { option: 'old' } }));
  store.dispatch(actions.clearResponseAnswers(['hidden']));
  expect(store.getState().reactiveAnswers).toEqual({ other: 'keep' });
  expect(store.getState().matrixAnswers).toEqual({});
  expect(store.getState().rankingAnswers).toEqual({});
});
