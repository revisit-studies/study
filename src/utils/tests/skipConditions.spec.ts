import { expect, test } from 'vitest';
import type { Sequence } from '../../store/types';
import { makeStoredAnswer, makeStudyConfig } from '../../tests/utils';
import { conditionIsTriggered, getSkipTargetStep, getStoredAnswersForSkipEvaluation } from '../skipConditions';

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
    componentName: 'trial',
    endTime: 1,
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
      componentName: 'trial', endTime: 1, answer: { q: 5 }, correctAnswer: [],
    }),
  });
  expect(conditionIsTriggered(skipOnIncorrect, answers, makeConfig())).toBe(false);
});

test('skips to the next occurrence of a repeated component after the triggering step', () => {
  const sequence: Sequence = {
    orderPath: 'root',
    order: 'fixed',
    skip: [],
    components: ['intro', {
      orderPath: 'root-1',
      order: 'fixed',
      components: ['gate'],
      skip: [{
        name: 'gate', check: 'response', responseId: 'q', value: 'no', comparison: 'equal', to: 'intro',
      }],
    }, 'middle', 'intro'],
  };
  const answers = getStoredAnswersForSkipEvaluation({
    gate_1: makeStoredAnswer({
      componentName: 'gate', endTime: 1, trialOrder: '1', answer: { q: 'no' },
    }),
  });

  expect(getSkipTargetStep(1, sequence, ['intro', 'gate', 'middle', 'intro', 'end'], answers, makeConfig())).toBe(3);
});

test('ignores a skip to a block assigned before the triggering step', () => {
  const sequence: Sequence = {
    orderPath: 'root',
    order: 'random',
    skip: [],
    components: [{
      id: 'target', orderPath: 'root-1', order: 'fixed', components: ['intro'], skip: [],
    }, {
      orderPath: 'root-0',
      order: 'fixed',
      components: ['gate'],
      skip: [{
        name: 'gate', check: 'response', responseId: 'q', value: 'no', comparison: 'equal', to: 'target',
      }],
    }, 'middle'],
  };
  const answers = getStoredAnswersForSkipEvaluation({
    gate_1: makeStoredAnswer({
      componentName: 'gate', endTime: 1, trialOrder: '1', answer: { q: 'no' },
    }),
  });

  expect(getSkipTargetStep(1, sequence, ['intro', 'gate', 'middle', 'end'], answers, makeConfig())).toBeNull();
});

test('skips to the next occurrence of a repeated block after the triggering step', () => {
  const target = (orderPath: string) => ({
    id: 'target', orderPath, order: 'fixed' as const, components: ['intro'], skip: [],
  });
  const sequence: Sequence = {
    orderPath: 'root',
    order: 'fixed',
    skip: [],
    components: [target('root-0'), {
      orderPath: 'root-1',
      order: 'fixed',
      components: ['gate'],
      skip: [{
        name: 'gate', check: 'response', responseId: 'q', value: 'no', comparison: 'equal', to: 'target',
      }],
    }, 'middle', target('root-3')],
  };
  const answers = getStoredAnswersForSkipEvaluation({
    gate_1: makeStoredAnswer({
      componentName: 'gate', endTime: 1, trialOrder: '1', answer: { q: 'no' },
    }),
  });

  expect(getSkipTargetStep(1, sequence, ['intro', 'gate', 'middle', 'intro', 'end'], answers, makeConfig())).toBe(3);
});

test('counts incorrect dynamic answers in an ancestor block skip', () => {
  const sequence: Sequence = {
    orderPath: 'root',
    order: 'fixed',
    skip: [{
      check: 'block', condition: 'numIncorrect', value: 2, to: 'end',
    }],
    components: ['trial', {
      id: 'adaptive', orderPath: 'root-1', order: 'dynamic', components: [], skip: [],
    }, 'trial'],
  };
  const incorrectAnswer = {
    componentName: 'trial',
    answer: { q: 5 },
    correctAnswer: [{ id: 'q', answer: 10 }],
    endTime: 1,
  };
  const firstIteration = {
    adaptive_1_trial_0: makeStoredAnswer({ ...incorrectAnswer, trialOrder: '1_0' }),
  };
  const bothIterations = {
    ...firstIteration,
    adaptive_1_trial_1: makeStoredAnswer({ ...incorrectAnswer, trialOrder: '1_1' }),
  };
  const mixedAnswers = {
    ...bothIterations,
    trial_0: makeStoredAnswer({ ...incorrectAnswer, trialOrder: '0', endTime: -1 }),
    adaptive_1_trial_2: makeStoredAnswer({ ...incorrectAnswer, trialOrder: '1_2', timedOut: true }),
  };
  const flatSequence = ['trial', 'adaptive', 'trial', 'end'];
  const config = makeConfig();

  const atFirstIteration = getStoredAnswersForSkipEvaluation(mixedAnswers, { step: 1, funcIndex: 0 });
  const atThirdIteration = getStoredAnswersForSkipEvaluation(mixedAnswers, { step: 1, funcIndex: 2 });
  expect(Object.keys(atFirstIteration)).toEqual(['adaptive_1_trial_0']);
  expect(Object.keys(atThirdIteration)).toEqual(Object.keys(bothIterations));
  expect(getSkipTargetStep(1, sequence, flatSequence, atFirstIteration, config)).toBeNull();
  expect(getSkipTargetStep(1, sequence, flatSequence, atThirdIteration, config)).toBe(3);
});
