import { expect, test } from 'vitest';
import { makeStoredAnswer, makeStudyConfig } from '../../tests/utils';
import { conditionIsTriggered, getNextTrialOrder, getStoredAnswersForSkipEvaluation } from '../skipConditions';
import { getSequenceFlatMap } from '../getSequenceFlatMap';
import type { Sequence } from '../../store/types';

function makeConfig(path?: string) {
  return makeStudyConfig({
    components: {
      trial: {
        type: 'questionnaire',
        response: [{
          id: 'q', type: 'numerical', prompt: 'Score', ...(path ? { path } : {}),
        }],
        correctAnswer: [{ id: 'q', answer: 10 }],
      },
    },
    sequence: { order: 'fixed', components: ['trial'] },
  });
}

const skipOnIncorrect = {
  name: 'trial', check: 'responses' as const, to: 'end', firstIndex: 0, lastIndex: 0,
};

test('skip decisions preserve the dynamic threshold for saved fractional scores', () => {
  const answer = { q: 8 };
  const stored = makeStoredAnswer({
    identifier: 'trial_0',
    componentName: 'trial',
    answer,
    correctAnswer: [{ id: 'q', answer: 10, correctnessThreshold: 0.7 }],
    checkAnswer: {
      attemptsUsed: 1, correct: true, responses: { q: true }, scores: { q: 0.8 }, answerSnapshot: answer,
    },
  });
  const answers = getStoredAnswersForSkipEvaluation({ trial_0: stored });
  const config = makeConfig('test-response-functions/assets/GameScore.ts');

  expect(conditionIsTriggered(skipOnIncorrect, answers, config)).toBe(false);
  expect(conditionIsTriggered({
    ...skipOnIncorrect, check: 'block', condition: 'numCorrect', value: 1,
  }, answers, config)).toBe(true);
});

test('an explicitly empty dynamic rule list does not restore template grading during skips', () => {
  const answers = getStoredAnswersForSkipEvaluation({
    trial_0: makeStoredAnswer({
      identifier: 'trial_0', componentName: 'trial', answer: { q: 5 }, correctAnswer: [],
    }),
  });
  expect(conditionIsTriggered(skipOnIncorrect, answers, makeConfig())).toBe(false);
});

test('block skip conditions use a dynamic response’s assigned component and step', () => {
  const config = makeStudyConfig({
    components: {
      estimate: {
        type: 'questionnaire',
        response: [{ id: 'amount', type: 'numerical', prompt: 'Estimate' }],
      },
    },
  });
  const identifier = 'adaptive_1_estimate_0';
  const answers = getStoredAnswersForSkipEvaluation({
    [identifier]: makeStoredAnswer({
      identifier,
      componentName: 'estimate',
      trialOrder: '1_0',
      endTime: 1,
      answer: { amount: 20 },
      correctAnswer: [{ id: 'amount', answer: 20 }],
    }),
  });

  expect(conditionIsTriggered({
    check: 'block', condition: 'numCorrect', value: 1, to: 'end', firstIndex: 1, lastIndex: 1,
  }, answers, config)).toBe(true);
});

test.each<Sequence['components']>([
  ['target', 'gate', 'gap', 'target'],
  [
    {
      id: 'target', order: 'fixed', orderPath: 'root-0', components: ['earlier'], skip: [],
    },
    'gate',
    'gap',
    {
      id: 'target', order: 'fixed', orderPath: 'root-3', components: ['later'], skip: [],
    },
  ],
])('skip navigation resolves a repeated target after the current trial', (...components) => {
  const sequence: Sequence = {
    order: 'fixed',
    orderPath: 'root',
    components,
    skip: [{
      check: 'response', name: 'gate', responseId: 'q', comparison: 'equal', value: 20, to: 'target',
    }],
  };
  expect(getNextTrialOrder({
    currentStep: 1,
    funcIndex: null,
    sequence,
    flatSequence: getSequenceFlatMap(sequence),
    studyConfig: makeConfig(),
    answers: { gate_1: { answer: { q: 20 }, timedOut: false } },
    store: {},
  })).toEqual({ step: 3, funcIndex: null });
});
