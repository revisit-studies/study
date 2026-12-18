import { describe, expect, test } from 'vitest';
import type { Sequence, StoredAnswer } from '../../store/types';
import { makeStoredAnswer, makeStudyConfig } from '../../tests/utils';
import { compareTrialPositions } from '../parseTrialOrder';
import { getResumePosition } from '../resumePosition';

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
    outro: { type: 'markdown', path: 'outro.md', response: [] },
  },
});

// intro (0), gated block [gate (1)] that skips to target, middle (2), target (3), adaptive (4), outro (5), end (6).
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
    'outro',
  ],
};
const flatSequence = ['intro', 'gate', 'middle', 'target', 'adaptive', 'outro', 'end'];

function submitted(componentName: string, trialOrder: string, answer: StoredAnswer['answer'] = {}, endTime = 1, blockId?: string) {
  const [step, funcIndex] = trialOrder.split('_');
  const identifier = blockId ? `${blockId}_${step}_${componentName}_${funcIndex}` : `${componentName}_${step}`;
  return {
    [identifier]: makeStoredAnswer({
      identifier, componentName, trialOrder, answer, endTime,
    }),
  };
}

function unanswered(identifier: string, trialOrder: string) {
  return { [identifier]: makeStoredAnswer({ identifier, componentName: identifier.split('_')[0], trialOrder }) };
}

const resume = (answers: Record<string, StoredAnswer>) => getResumePosition(answers, sequence, flatSequence, studyConfig);

describe('getResumePosition', () => {
  test('starts at the first trial before anything is submitted', () => {
    expect(resume({ ...unanswered('intro_0', '0'), ...unanswered('gate_1', '1') })).toEqual({ step: 0 });
  });

  test('resumes at the first unanswered trial regardless of answer order', () => {
    expect(resume({
      ...submitted('middle', '2'),
      ...submitted('intro', '0'),
      ...unanswered('target_3', '3'),
      ...submitted('gate', '1', { q: 'yes' }),
    })).toEqual({ step: 3 });
  });

  test('follows skip rules past skipped trials', () => {
    const answers = {
      ...submitted('intro', '0'),
      ...submitted('gate', '1', { q: 'no' }),
      ...unanswered('middle_2', '2'),
      ...unanswered('target_3', '3'),
    };
    expect(resume(answers)).toEqual({ step: 3 });
    expect(resume({ ...answers, ...submitted('target', '3') })).toEqual({ step: 4, funcIndex: 0 });
  });

  test('does not count a graded placeholder skipped by an inner block when resuming', () => {
    const graded = { type: 'questionnaire' as const, response: [{ id: 'q', type: 'numerical' as const, prompt: 'Score' }], correctAnswer: [{ id: 'q', answer: 10 }] };
    const config = { ...studyConfig, components: { ...studyConfig.components, middle: graded } };
    const nestedSequence: Sequence = {
      ...sequence,
      skip: [{
        check: 'block', condition: 'numIncorrect', value: 1, to: 'end',
      }],
    };
    const answers = {
      ...submitted('intro', '0'),
      ...submitted('gate', '1', { q: 'no' }),
      middle_2: makeStoredAnswer({
        identifier: 'middle_2', trialOrder: '2', componentName: 'middle', correctAnswer: graded.correctAnswer,
      }),
      ...submitted('target', '3'),
    };

    expect(getResumePosition(answers, nestedSequence, flatSequence, config)).toEqual({ step: 4, funcIndex: 0 });
  });

  test('returns a trial that became reachable after an earlier answer changed', () => {
    // The participant skipped middle, submitted target, then used Previous to change gate so middle is required.
    expect(resume({
      ...submitted('intro', '0'),
      ...submitted('gate', '1', { q: 'yes' }),
      ...unanswered('middle_2', '2'),
      ...submitted('target', '3'),
    })).toEqual({ step: 2 });
  });

  test('evaluates global variable skip rules with the store after each submission', () => {
    const globalConfig = { ...studyConfig, globalVariables: { skipMiddle: false } };
    const globalSequence: Sequence = {
      ...sequence,
      components: sequence.components.map((component) => (typeof component === 'string' || component.order === 'dynamic' ? component : {
        ...component,
        skip: [{
          check: 'globalVariable', variable: 'skipMiddle', comparison: 'equals', value: true, to: 'target',
        }],
      })),
    };
    const answers = { ...submitted('intro', '0'), ...submitted('gate', '1') };

    expect(getResumePosition(answers, globalSequence, flatSequence, globalConfig, { gate_1: { skipMiddle: true } })).toEqual({ step: 3 });
    expect(getResumePosition(answers, globalSequence, flatSequence, globalConfig, { gate_1: { skipMiddle: false } })).toEqual({ step: 2 });
  });

  describe('with a dynamic block', () => {
    const throughBlock = {
      ...submitted('intro', '0'),
      ...submitted('gate', '1', { q: 'yes' }),
      ...submitted('middle', '2'),
      ...submitted('target', '3'),
      ...submitted('intro', '4_0', {}, 1, 'adaptive'),
      ...submitted('middle', '4_1', {}, 1, 'adaptive'),
    };

    test('resumes at the next iteration while nothing later is submitted', () => {
      expect(resume({ ...throughBlock, ...unanswered('outro_5', '5') })).toEqual({ step: 4, funcIndex: 2 });
    });

    test('starts a newly reachable dynamic block even when a later trial was submitted', () => {
      const gatedSequence: Sequence = {
        ...sequence,
        components: [{
          orderPath: 'root-0',
          order: 'fixed',
          components: ['gate'],
          skip: [{
            name: 'gate', check: 'response', responseId: 'q', value: 'no', comparison: 'equal', to: 'outro',
          }],
        }, {
          id: 'adaptive', orderPath: 'root-1', order: 'dynamic', components: [], skip: [],
        }, 'outro'],
      };
      const assignedSequence = ['gate', 'adaptive', 'outro', 'end'];
      const answers = {
        ...submitted('gate', '0', { q: 'no' }),
        ...submitted('outro', '2', {}, 2),
      };
      expect(getResumePosition(answers, gatedSequence, assignedSequence, studyConfig)).toEqual({ step: 3 });

      const edited = { ...answers, ...submitted('gate', '0', { q: 'yes' }, 3) };
      expect(getResumePosition(edited, gatedSequence, assignedSequence, studyConfig)).toEqual({ step: 1, funcIndex: 0 });
    });

    test('moves past the block once a later trial is submitted, ending the study when nothing is left', () => {
      expect(resume({ ...throughBlock, ...submitted('outro', '5', {}, 2) })).toEqual({ step: 6 });
    });

    test('reopens the block when Previous removed an iteration after a later trial was submitted', () => {
      const { adaptive_4_middle_1: _removed, ...answers } = throughBlock;
      expect(resume({
        ...answers,
        ...submitted('outro', '5', {}, 2),
        ...submitted('intro', '4_0', {}, 3, 'adaptive'),
      })).toEqual({ step: 4, funcIndex: 1 });
    });

    test('continues after the block from a given step', () => {
      // The block reopened through Previous, then its function ended it, so resume continues after it.
      const reopened = { ...throughBlock, ...submitted('outro', '5', {}, 2), ...submitted('middle', '4_1', {}, 3, 'adaptive') };
      expect(resume(reopened)).toEqual({ step: 4, funcIndex: 2 });
      expect(getResumePosition(reopened, sequence, flatSequence, studyConfig, {}, 5)).toEqual({ step: 6 });
    });

    test('evaluates each iteration with only the answers saved up to it', () => {
      // A skip rule must not see a later iteration's answer, which did not exist when Next evaluated the earlier one.
      const dynamicSequence: Sequence = {
        orderPath: 'root',
        order: 'fixed',
        skip: [],
        components: ['intro', {
          id: 'adaptive',
          orderPath: 'root-1',
          order: 'dynamic',
          components: [],
          skip: [
            {
              check: 'globalVariable', variable: 'done', comparison: 'equals', value: true, to: 'end',
            },
            {
              name: 'gate', check: 'response', responseId: 'q', value: 'no', comparison: 'equal', to: 'outro',
            },
          ],
        }, 'outro'],
      };
      const answers = {
        ...submitted('intro', '0'),
        ...submitted('intro', '1_0', {}, 1, 'adaptive'),
        ...submitted('gate', '1_1', { q: 'no' }, 1, 'adaptive'),
      };

      expect(getResumePosition(answers, dynamicSequence, ['intro', 'adaptive', 'outro', 'end'], studyConfig, {
        adaptive_1_intro_0: { done: false },
        adaptive_1_gate_1: { done: true },
      })).toEqual({ step: 3 });
    });
  });

  test('follows a skip to the next occurrence of a repeated component', () => {
    const repeatedSequence: Sequence = {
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
      }, 'intro'],
    };
    const answers = { ...submitted('intro', '0'), ...submitted('gate', '1', { q: 'no' }) };

    expect(getResumePosition(answers, repeatedSequence, ['intro', 'gate', 'intro', 'end'], studyConfig)).toEqual({ step: 2 });
  });

  test('ignores answers without a trial order', () => {
    expect(resume({ ...submitted('intro', '0'), ...submitted('unknown', '') })).toEqual({ step: 1 });
  });
});

test('orders a dynamic block step before its first iteration', () => {
  expect(compareTrialPositions({ step: 4 }, { step: 4, funcIndex: 0 })).toBeLessThan(0);
  expect(compareTrialPositions({ step: 4, funcIndex: 1 }, { step: 4, funcIndex: 1 })).toBe(0);
  expect(compareTrialPositions({ step: 5 }, { step: 4, funcIndex: 9 })).toBeGreaterThan(0);
});
