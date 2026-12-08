import { describe, expect, test } from 'vitest';
import { generateSequenceArray } from '../../utils/handleRandomSequences';
import { getSequenceFlatMap } from '../../utils/getSequenceFlatMap';
import { satisfiesConstraints } from '../../utils/sequenceConstraints';
import { validateFactorBlockConstraints } from '../factorConstraints';
import { compileFactorBlocks } from '../libraryParser';
import { parseStudyConfig } from '../parser';
import {
  FactorBlock, ParserErrorWarning, SequenceConstraint, StudyConfig,
} from '../types';

const stroopFactors: StudyConfig['factors'] = {
  color: ['RED', 'GREEN', 'BLUE'],
  stroop: {
    action: 'remove',
    factor: { action: 'cross', factors: ['color', 'color'], as: ['word', 'inkColor'] },
    items: { action: 'zip', factors: ['color', 'color'] },
  },
};

function constraintConfig(block: Partial<FactorBlock>): StudyConfig {
  return {
    $schema: '',
    studyMetadata: {
      title: '', version: '', authors: [], date: '', description: '', organizations: [],
    },
    uiConfig: {
      logoPath: '', contactEmail: '', withProgressBar: true, withSidebar: true, numSequences: 25,
    },
    baseComponents: {
      trial: {
        type: 'react-component', path: 'study/assets/Trial.tsx', response: [],
      },
      confidence: {
        type: 'markdown', path: 'study/assets/confidence.md', response: [],
      },
    },
    components: {},
    factors: stroopFactors,
    sequence: {
      order: 'fixed',
      components: [{
        type: 'factor', id: 'stroopTrials', factor: 'stroop', components: 'trial', order: 'random', ...block,
      }],
    },
  };
}

function compile(config: StudyConfig) {
  const errors: ParserErrorWarning[] = [];
  const compiled = compileFactorBlocks(config.sequence, config, errors);
  return {
    errors,
    config: { ...config, sequence: compiled.sequence, components: { ...config.components, ...compiled.components } },
  };
}

function trialParameters(config: StudyConfig, componentIds: string[]) {
  return componentIds.map((componentId) => {
    const component = config.components[componentId];
    return 'parameters' in component ? component.parameters : undefined;
  });
}

describe('validateFactorBlockConstraints', () => {
  const conditions = [
    { word: 'RED', inkColor: 'BLUE' },
    { word: 'BLUE', inkColor: 'RED' },
  ];

  test('suggests the closest parameter name for a typo', () => {
    const errors: ParserErrorWarning[] = [];

    expect(validateFactorBlockConstraints('block', [{ type: 'noRepeatWithin', parameter: 'inkcolour', trials: 1 }], conditions, 2, errors)).toBe(false);
    expect(errors[0].message).toContain('Did you mean `inkColor`?');
    expect(errors[0].message).toContain('Available parameters: `word`, `inkColor`');
  });

  test('rejects a maxConsecutive value that the parameter never takes', () => {
    const errors: ParserErrorWarning[] = [];

    validateFactorBlockConstraints('block', [{
      type: 'maxConsecutive', parameter: 'word', value: 'PURPLE', max: 1,
    }], conditions, 2, errors);

    expect(errors[0].message).toContain('refers to value `PURPLE`, which `word` never takes. Available values: `RED`, `BLUE`');
  });

  test.each<SequenceConstraint>([
    {
      type: 'minConsecutive', parameter: 'word', value: 'PURPLE', min: 2,
    },
    {
      type: 'exactConsecutive', parameter: 'word', value: 'PURPLE', count: 2,
    },
    { type: 'startsWith', parameter: 'word', value: 'PURPLE' },
    { type: 'notFirst', parameter: 'word', value: 'PURPLE' },
    {
      type: 'noRepeatWithin', parameter: 'word', value: 'PURPLE', trials: 1,
    },
  ])('rejects a $type value that the parameter never takes', (constraint) => {
    const errors: ParserErrorWarning[] = [];

    expect(validateFactorBlockConstraints('block', [constraint], conditions, 2, errors)).toBe(false);
    expect(errors[0].message).toContain('refers to value `PURPLE`, which `word` never takes.');
  });

  test('names a startsWith constraint that asks for more trials than the value has', () => {
    const errors: ParserErrorWarning[] = [];

    expect(validateFactorBlockConstraints('block', [{
      type: 'startsWith', parameter: 'word', value: 'RED', trials: 2,
    }], conditions, 2, errors)).toBe(false);
    expect(errors.map((error) => error.message)).toEqual([
      'No trial order for factor block `block` satisfies all of its constraints. Relaxing startsWith 2 on `word` = `RED` would make an order possible.',
    ]);
  });

  test('names the constraint to relax when no order is possible', () => {
    const errors: ParserErrorWarning[] = [];
    const constraints: SequenceConstraint[] = [
      { type: 'noRepeatWithin', parameter: 'word', trials: 2 },
      { type: 'maxConsecutive', parameter: 'inkColor', max: 1 },
    ];

    expect(validateFactorBlockConstraints('block', constraints, [
      { word: 'RED', inkColor: 'BLUE' },
      { word: 'RED', inkColor: 'GREEN' },
      { word: 'BLUE', inkColor: 'RED' },
    ], 3, errors)).toBe(false);
    expect(errors[0].message).toBe(
      'No trial order for factor block `block` satisfies all of its constraints. Relaxing noRepeatWithin 2 on `word` would make an order possible.',
    );
  });
});

describe('validateFactorBlockConstraints rule constraints', () => {
  const conditions = [
    { word: 'RED', inkColor: 'BLUE' },
    { word: 'BLUE', inkColor: 'RED' },
    { word: 'GREEN', inkColor: 'RED' },
  ];

  function ruleErrors(rule: string | string[]) {
    const errors: ParserErrorWarning[] = [];
    validateFactorBlockConstraints('block', [{ type: 'rule', rule }], conditions, 3, errors);
    return errors.map((error) => error.message);
  }

  test('accepts a valid rule', () => {
    expect(ruleErrors('violation :- val(P, word, V), val(P - 1, inkColor, V).')).toEqual([]);
  });

  test('reports syntax errors with the constraint number', () => {
    expect(ruleErrors('violation :- val(P, word, V)')).toEqual([
      'Constraint 1 (rule) on factor block `block` has an invalid rule: Unexpected end of rule; rules end with `.`',
    ]);
  });

  test('suggests the closest parameter name used in a rule', () => {
    expect(ruleErrors('violation :- val(P, inkcolour, V), val(P - 1, word, V).')[0]).toContain(
      'uses parameter `inkcolour`, which this block\'s conditions do not have. Did you mean `inkColor`?',
    );
  });

  test('rejects values a parameter never takes', () => {
    expect(ruleErrors('violation :- val(1, word, "PURPLE").')[0]).toContain(
      'refers to value `PURPLE`, which `word` never takes. Available values: `RED`, `BLUE`, `GREEN`',
    );
  });

  test('checks parameters and values inside counts and not', () => {
    expect(ruleErrors('violation :- #count { P : val(P, word, "PURPLE") } > 1.')[0]).toContain('refers to value `PURPLE`, which `word` never takes');
    expect(ruleErrors('violation :- val(P, word, "RED"), not val(P - 1, inkcolour, "BLUE").')[0]).toContain('Did you mean `inkColor`?');
  });

  test('names a rule that makes the design impossible', () => {
    expect(ruleErrors('violation :- val(P, word, V), P > 2.')).toEqual([
      'No trial order for factor block `block` satisfies all of its constraints. Relaxing the rule `violation :- val(P, word, V), P > 2.` would make an order possible.',
    ]);
  });
});

describe('validateFactorBlockConstraints test orders', () => {
  const words = ['RED', 'RED', 'BLUE', 'BLUE', 'GREEN', 'GREEN'].map((word) => ({ word }));
  const noBackToBack: SequenceConstraint[] = [{ type: 'noRepeatWithin', parameter: 'word', trials: 1 }];

  test('rejects constraints when the search gives up on a test order', () => {
    const errors: ParserErrorWarning[] = [];

    expect(validateFactorBlockConstraints('block', noBackToBack, words, words.length, errors, [], {
      rejectionAttempts: 0,
      maxBacktrackingSteps: 1,
    })).toBe(false);
    expect(errors.map((error) => error.message)).toEqual([
      'The constraints on factor block `block` are too strict to generate participant orders reliably: the search gave up on a test order. Relaxing noRepeatWithin 1 on `word` would make generation reliable.',
    ]);
  });

  test('warns when most test orders need backtracking', () => {
    const errors: ParserErrorWarning[] = [];
    const warnings: ParserErrorWarning[] = [];

    expect(validateFactorBlockConstraints('block', noBackToBack, words, words.length, errors, warnings, { rejectionAttempts: 0 })).toBe(true);
    expect(errors).toEqual([]);
    expect(warnings.map((warning) => warning.message)).toEqual([
      "Most test orders for factor block `block` (50 of 50) were found by backtracking, so participants' orders will not be sampled uniformly from all valid orders",
    ]);
  });

  test('does not warn when shuffle-and-test finds the orders', () => {
    const warnings: ParserErrorWarning[] = [];

    validateFactorBlockConstraints('block', [{ type: 'maxConsecutive', parameter: 'word', max: 2 }], words, words.length, [], warnings);

    expect(warnings).toEqual([]);
  });
});

describe('validateFactorBlockConstraints search budget', () => {
  const words = ['RED', 'RED', 'BLUE', 'BLUE', 'GREEN', 'GREEN'].map((word) => ({ word }));
  // Never violated, so backtracking places each of the 6 trials in one step: every order costs 6 steps.
  const alwaysHolds: SequenceConstraint[] = [{ type: 'maxConsecutive', parameter: 'word', max: 6 }];
  const countRule: SequenceConstraint[] = [{ type: 'rule', rule: 'violation :- #count { P : val(P, word, "RED") } > 2.' }];
  const backtrackingOnly = { rejectionAttempts: 0, parseStepBudget: 20 };

  test('warns when only some test orders fit in the step budget', () => {
    const errors: ParserErrorWarning[] = [];
    const warnings: ParserErrorWarning[] = [];

    expect(validateFactorBlockConstraints('block', alwaysHolds, words, words.length, errors, warnings, backtrackingOnly)).toBe(true);
    expect(errors).toEqual([]);
    expect(warnings[0].message).toBe(
      'Generating trial orders for factor block `block` is slow: only 3 of 50 test orders were built within the search budget, so building every participant\'s order may take a long time or fail.',
    );
  });

  test('points to count rules when generation is slow', () => {
    const warnings: ParserErrorWarning[] = [];

    expect(validateFactorBlockConstraints('block', countRule, words, words.length, [], warnings, backtrackingOnly)).toBe(true);
    expect(warnings[0].message).toContain('Rules with `#count` constrain the whole order, which is hard to search over 6 trials.');
  });

  test('points to count rules when the search gives up', () => {
    const errors: ParserErrorWarning[] = [];

    expect(validateFactorBlockConstraints('block', countRule, words, words.length, errors, [], {
      rejectionAttempts: 0,
      maxBacktrackingSteps: 1,
    })).toBe(false);
    expect(errors).toHaveLength(1);
    expect(errors[0].message).toContain('the search gave up on a test order.');
    expect(errors[0].message).toContain('Rules with `#count` constrain the whole order');
  });
});

describe('validateFactorBlockConstraints determinism', () => {
  // About half of these orders need backtracking, so unseeded test orders would report a different count each time.
  const lengths = [10, 20, 30, 40, 50, 60, 70, 80].map((length) => ({ length }));
  const constraints: SequenceConstraint[] = [
    {
      type: 'startsWith', parameter: 'length', value: 40,
    },
    { type: 'rule', rule: 'violation :- val(P, length, A), val(P - 1, length, B), A - B < 20, B - A < 20.' },
  ];

  test('reports identical errors and warnings every time, because the config hash includes them', () => {
    const runs = Array.from({ length: 5 }, () => {
      const errors: ParserErrorWarning[] = [];
      const warnings: ParserErrorWarning[] = [];
      validateFactorBlockConstraints('lengthTrials', constraints, lengths, lengths.length, errors, warnings);
      return JSON.stringify({ errors, warnings });
    });

    expect(new Set(runs).size).toBe(1);
  });
});

describe('constraint schema', () => {
  test('accepts every built-in constraint type in a study config', async () => {
    const constraints: SequenceConstraint[] = [
      { type: 'maxConsecutive', parameter: 'inkColor', max: 2 },
      { type: 'minConsecutive', parameter: 'word', min: 1 },
      { type: 'exactConsecutive', parameter: 'word', count: 1 },
      { type: 'noRepeatWithin', parameter: 'word', trials: 1 },
      {
        type: 'noRepeatWithin', parameter: 'inkColor', value: 'GREEN', trials: 1,
      },
      { type: 'startsWith', parameter: 'word', value: 'RED' },
      {
        type: 'notFirst', parameter: 'inkColor', value: 'RED', trials: 1,
      },
      { type: 'rule', rule: 'violation :- val(P, word, V), val(P - 1, inkColor, V).' },
    ];

    const result = await parseStudyConfig(JSON.stringify(constraintConfig({ constraints })));

    // The test config's component paths do not exist, so only schema and constraint errors are checked.
    expect(result.errors.filter((error) => error.message !== 'Unresolved path')).toEqual([]);
  });

  test('rejects a constraint with a missing field', async () => {
    const result = await parseStudyConfig(JSON.stringify(constraintConfig({
      constraints: [{ type: 'minConsecutive', parameter: 'word' } as unknown as SequenceConstraint],
    })));

    expect(result.errors).toContainEqual(expect.objectContaining({
      category: 'invalid-config',
      params: expect.objectContaining({ missingProperty: 'min' }),
    }));
  });
});

describe('factor block constraints', () => {
  const constraints: SequenceConstraint[] = [
    { type: 'noRepeatWithin', parameter: 'word', trials: 1 },
    { type: 'maxConsecutive', parameter: 'inkColor', max: 1 },
  ];

  test('every generated participant order satisfies the constraints', () => {
    const { errors, config } = compile(constraintConfig({ constraints }));
    expect(errors).toEqual([]);

    const sequences = generateSequenceArray(config);
    sequences.forEach((sequence) => {
      const componentIds = getSequenceFlatMap(sequence).filter((componentId) => componentId !== 'end');
      expect(componentIds).toHaveLength(6);
      expect(satisfiesConstraints(trialParameters(config, componentIds), constraints)).toBe(true);
      const block = sequence.components[0];
      expect(typeof block !== 'string' && block.constraintSampling).toMatch(/^(uniform|backtracking)$/);
    });
  });

  test('keeps each condition together when it renders several components', () => {
    const { errors, config } = compile(constraintConfig({ constraints, components: ['trial', 'confidence'] }));
    expect(errors).toEqual([]);

    generateSequenceArray(config).forEach((sequence) => {
      const componentIds = getSequenceFlatMap(sequence).filter((componentId) => componentId !== 'end');
      const parameters = trialParameters(config, componentIds);
      const conditionTrials = parameters.filter((_, index) => index % 2 === 0);

      expect(componentIds).toHaveLength(12);
      parameters.forEach((trial, index) => {
        if (index % 2 === 1) {
          expect(trial).toEqual(parameters[index - 1]);
        }
      });
      expect(satisfiesConstraints(conditionTrials, constraints)).toBe(true);
    });
  });

  test('applies constraints to sampled conditions', () => {
    const config = constraintConfig({
      constraints,
      order: undefined,
      factor: {
        action: 'sample', factors: ['stroop'], samplingStrategy: 'withoutReplacement', numSamples: 4,
      },
    });
    const compiled = compile(config);
    expect(compiled.errors).toEqual([]);

    generateSequenceArray(compiled.config).forEach((sequence) => {
      const componentIds = getSequenceFlatMap(sequence).filter((componentId) => componentId !== 'end');
      expect(componentIds).toHaveLength(4);
      expect(satisfiesConstraints(trialParameters(compiled.config, componentIds), constraints)).toBe(true);
    });
  });

  test('requires random order', () => {
    const { errors } = compile(constraintConfig({ constraints, order: 'latinSquare' }));

    expect(errors.map((error) => error.message)).toContain(
      'Factor block `stroopTrials` has constraints but its order is `latinSquare`; constraints require `"order": "random"`',
    );
  });

  test('rejects constraints on factors ordered for each participant', () => {
    const config = constraintConfig({ constraints, factor: 'shuffledColors' });
    config.factors = { ...stroopFactors, shuffledColors: { values: ['RED', 'GREEN'], order: 'random' } };

    const { errors } = compile(config);

    expect(errors.map((error) => error.message)).toContain(
      'Factor block `stroopTrials` cannot use constraints because its factor is ordered or sampled separately for each participant',
    );
  });

  test('generates participant orders that satisfy a rule constraint', () => {
    const ruleConstraints: SequenceConstraint[] = [
      { type: 'noRepeatWithin', parameter: 'word', trials: 1 },
      { type: 'rule', rule: 'violation :- val(P, word, V), val(P - 1, inkColor, V).' },
    ];
    const { errors, config } = compile(constraintConfig({ constraints: ruleConstraints }));
    expect(errors).toEqual([]);

    generateSequenceArray(config).forEach((sequence) => {
      const componentIds = getSequenceFlatMap(sequence).filter((componentId) => componentId !== 'end');
      expect(satisfiesConstraints(trialParameters(config, componentIds), ruleConstraints)).toBe(true);
    });
  });

  test('reports impossible constraints at parse time', () => {
    const { errors } = compile(constraintConfig({
      constraints: [{ type: 'noRepeatWithin', parameter: 'word', trials: 3 }],
    }));

    expect(errors.map((error) => error.message)).toContain(
      'No trial order for factor block `stroopTrials` satisfies all of its constraints. Relaxing noRepeatWithin 3 on `word` would make an order possible.',
    );
  });
});
