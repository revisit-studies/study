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
    trial_0: makeStoredAnswer({ answer: { q: 5 }, correctAnswer: [] }),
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
  const answers = getStoredAnswersForSkipEvaluation({ gate_1: makeStoredAnswer({ answer: { q: 'no' } }) });

  expect(getSkipTargetStep(1, sequence, ['intro', 'gate', 'middle', 'intro', 'end'], answers, makeConfig())).toBe(3);
});
