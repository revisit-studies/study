import { describe, expect, test } from 'vitest';
import type { Sequence, StoredAnswer } from '../../store/types';
import { makeStoredAnswer, makeStudyConfig } from '../../tests/utils';
import { compareTrialPositions, getResumePosition } from '../resumePosition';

const studyConfig = makeStudyConfig({
  components: {
    intro: { type: 'markdown', path: 'intro.md', response: [] },
    gate: {
      type: 'questionnaire',
      response: [{
        id: 'q', type: 'radio', prompt: 'Continue?', location: 'belowStimulus', options: ['yes', 'no'],
      }],
    },
    middle: { type: 'markdown', path: 'middle.md', response: [] },
    target: { type: 'markdown', path: 'target.md', response: [] },
  },
});

// intro (0), gated block [gate (1)] that skips to target, middle (2), target (3), adaptive (4), end (5).
const sequence: Sequence = {
  orderPath: 'root',
  order: 'fixed',
  skip: [],
  components: [
    'intro',
    {
      orderPath: 'root-1',
      order: 'fixed',
      components: ['gate'],
      skip: [{
        name: 'gate', check: 'response', responseId: 'q', value: 'no', comparison: 'equal', to: 'target',
      }],
    },
    'middle',
    'target',
    {
      id: 'adaptive', orderPath: 'root-4', order: 'dynamic', components: [], skip: [],
    },
  ],
};
const flatSequence = ['intro', 'gate', 'middle', 'target', 'adaptive', 'end'];

function submitted(identifier: string, trialOrder: string, answer: StoredAnswer['answer'] = {}) {
  return {
    [identifier]: makeStoredAnswer({
      identifier, componentName: identifier.split('_')[0], trialOrder, answer, endTime: 1,
    }),
  };
}

function unanswered(identifier: string, trialOrder: string) {
  return { [identifier]: makeStoredAnswer({ identifier, componentName: identifier.split('_')[0], trialOrder }) };
}

const resume = (answers: Record<string, StoredAnswer>) => getResumePosition(answers, sequence, flatSequence, studyConfig);

describe('getResumePosition', () => {
  test('does not resume before anything is submitted', () => {
    expect(resume({ ...unanswered('intro_0', '0'), ...unanswered('gate_1', '1') })).toBeNull();
  });

  test('resumes after the furthest submitted trial regardless of answer order', () => {
    expect(resume({
      ...submitted('middle_2', '2'),
      ...submitted('intro_0', '0'),
      ...unanswered('target_3', '3'),
      ...submitted('gate_1', '1', { q: 'yes' }),
    })).toEqual({ step: 3 });
  });

  test('follows the skip rule of the furthest submitted trial', () => {
    expect(resume({
      ...submitted('intro_0', '0'),
      ...submitted('gate_1', '1', { q: 'no' }),
      ...unanswered('middle_2', '2'),
      ...unanswered('target_3', '3'),
    })).toEqual({ step: 3 });
  });

  test('does not return a skipped trial behind the furthest submitted trial', () => {
    expect(resume({
      ...submitted('intro_0', '0'),
      ...submitted('gate_1', '1', { q: 'no' }),
      ...unanswered('middle_2', '2'),
      ...submitted('target_3', '3'),
    })).toEqual({ step: 4 });
  });

  test('resumes a dynamic block at the iteration after its furthest submitted iteration', () => {
    expect(resume({
      ...submitted('target_3', '3'),
      ...submitted('adaptive_4_intro_0', '4_0'),
      ...submitted('adaptive_4_middle_1', '4_1'),
      ...unanswered('adaptive_4_intro_2', '4_2'),
    })).toEqual({ step: 4, funcIndex: 2 });
  });

  test('ignores answers without a trial order', () => {
    expect(resume({ ...submitted('intro_0', '0'), ...submitted('unknown', '') })).toEqual({ step: 1 });
  });
});

test('orders a dynamic block step before its first iteration', () => {
  expect(compareTrialPositions({ step: 4 }, { step: 4, funcIndex: 0 })).toBeLessThan(0);
  expect(compareTrialPositions({ step: 4, funcIndex: 1 }, { step: 4, funcIndex: 1 })).toBe(0);
  expect(compareTrialPositions({ step: 5 }, { step: 4, funcIndex: 9 })).toBeGreaterThan(0);
});
