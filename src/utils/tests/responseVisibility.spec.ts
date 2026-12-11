import {
  beforeAll, describe, expect, test,
} from 'vitest';
import type { StoredAnswer } from '../../store/types';
import type { Response } from '../../parser/types';
import { resolveResponseVisibility } from '../responseVisibility';
import { preloadStudyModules } from '../studyModules';

// Study code under src/public loads on demand; these tests read it synchronously.
beforeAll(async () => {
  await preloadStudyModules([
    'test-response-functions/assets/ContextAwareScore.response.ts',
    'test-response-functions/assets/CustomPartialScore.tsx',
    'test-response-functions/assets/GameScore.ts',
    'test-response-functions/assets/PartialScore.response.ts',
  ]);
});

const responses: Response[] = [
  {
    id: 'attended', type: 'radio', prompt: '', options: ['yes', 'no'],
  },
  {
    id: 'name', type: 'shortText', prompt: '', visibleIf: { responseId: 'attended', comparison: 'equals', value: 'yes' },
  },
];

describe('conditional response visibility', () => {
  test.each(['matrix-radio', 'matrix-checkbox'] as const)('hiding %s preserves an unrelated -dontKnow answer', (type) => {
    const fields: Response[] = [
      responses[0],
      {
        id: 'matrix',
        type,
        prompt: '',
        withDontKnow: true,
        questionOptions: ['Question'],
        answerOptions: ['Answer'],
        visibleIf: { responseId: 'attended', comparison: 'equals', value: 'yes' },
      },
      { id: 'matrix-dontKnow', type: 'shortText', prompt: '' },
    ];
    const result = resolveResponseVisibility(fields, { attended: 'no', matrix: { Question: 'Answer' }, 'matrix-dontKnow': 'Keep this' });
    expect(result.answers).toEqual({ attended: 'no', 'matrix-dontKnow': 'Keep this' });
  });

  test.each([undefined, null, '', [], 'no'])('hides dependent fields for %j', (attended) => {
    const values: StoredAnswer['answer'] = attended === undefined ? { name: 'Old university' } : { attended, name: 'Old university' };
    const result = resolveResponseVisibility(responses, values);
    expect(result.visibleIds.has('name')).toBe(false);
    expect(result.answers).not.toHaveProperty('name');
    expect(values.name).toBe('Old university');
  });

  test('preserves visible answers and assigned response order', () => {
    const ordered = [...responses].reverse();
    const result = resolveResponseVisibility(ordered, { attended: 'yes', name: 'University' });
    expect(ordered.filter((response) => result.visibleIds.has(response.id)).map((response) => response.id)).toEqual(['name', 'attended']);
    expect(result.answers.name).toBe('University');
  });

  test('notEquals requires an answer and comparisons do not coerce types', () => {
    const fields: Response[] = [responses[0], { ...responses[1], visibleIf: { responseId: 'attended', comparison: 'doesNotEqual', value: 'no' } }];
    expect(resolveResponseVisibility(fields, {}).visibleIds.has('name')).toBe(false);
    expect(resolveResponseVisibility(fields, { attended: 'yes' }).visibleIds.has('name')).toBe(true);
    fields[1].visibleIf = { responseId: 'attended', comparison: 'equals', value: 1 };
    expect(resolveResponseVisibility(fields, { attended: '1' }).visibleIds.has('name')).toBe(false);
    expect(resolveResponseVisibility(fields, { attended: 1 }).visibleIds.has('name')).toBe(true);
  });

  test('compares complete lists without regard to selection order', () => {
    const fields: Response[] = [responses[0], { ...responses[1], visibleIf: { responseId: 'attended', comparison: 'equals', value: ['a', 'b'] } }];
    expect(resolveResponseVisibility(fields, { attended: ['b', 'a'] }).visibleIds.has('name')).toBe(true);
    expect(resolveResponseVisibility(fields, { attended: ['a'] }).visibleIds.has('name')).toBe(false);
  });

  test('clears a dependency chain, defaults, and auxiliary values', () => {
    const fields: Response[] = [
      {
        id: 'leaf', type: 'radio', prompt: '', options: ['other'], withOther: true, withDontKnow: true, visibleIf: { responseId: 'name', comparison: 'equals', value: 'University' },
      },
      ...responses,
    ];
    const defaults = { name: 'University', leaf: 'other' };
    const hidden = resolveResponseVisibility(fields, {
      attended: 'no', name: 'University', leaf: 'other', 'leaf-other': 'old', 'leaf-dontKnow': true,
    }, defaults);
    expect(hidden.answers).toEqual({ attended: 'no' });
    expect(resolveResponseVisibility(fields, { attended: 'yes' }, defaults).answers).toEqual({ attended: 'yes', ...defaults });
    expect(resolveResponseVisibility(fields, { attended: 'yes', name: '' }, defaults).answers).toEqual({ attended: 'yes', name: '' });
  });

  test('textOnly and divider can be conditional; dontKnow does not reveal dependents', () => {
    const fields: Response[] = [{
      id: 'attended', type: 'radio', prompt: '', options: ['yes', 'no'], withDontKnow: true,
    }, {
      id: 'text', type: 'textOnly', prompt: '', visibleIf: { responseId: 'attended', comparison: 'equals', value: 'yes' },
    }, { id: 'divider', type: 'divider', visibleIf: { responseId: 'attended', comparison: 'equals', value: 'yes' } }];
    expect([...resolveResponseVisibility(fields, { attended: 'yes' }).visibleIds]).toEqual(['attended', 'text', 'divider']);
    expect([...resolveResponseVisibility(fields, { attended: 'yes', 'attended-dontKnow': true }).visibleIds]).toEqual(['attended']);
  });

  test('a separate response ending in -dontKnow does not hide dependents', () => {
    const fields: Response[] = [
      responses[0],
      { id: 'attended-dontKnow', type: 'shortText', prompt: '' },
      responses[1],
    ];
    const result = resolveResponseVisibility(fields, {
      attended: 'yes', 'attended-dontKnow': 'A separate answer', name: 'University',
    });
    expect(result.visibleIds.has('name')).toBe(true);
    expect(result.answers.name).toBe('University');
  });
});

describe('comparison conditions', () => {
  test.each([
    ['lessThan', 20, true], ['lessThan', 21, false], ['lessThan', 22, false],
    ['lessThanOrEqual', 21, true], ['greaterThan', 21, false],
    ['greaterThan', 22, true], ['greaterThanOrEqual', 21, true],
  ] as const)('%s evaluates the age boundary for %s', (comparison, age, visible) => {
    const fields: Response[] = [
      { id: 'age', type: 'numerical', prompt: '' },
      { ...responses[1], visibleIf: { responseId: 'age', comparison, value: 21 } },
    ];
    expect(resolveResponseVisibility(fields, { age }).visibleIds.has('name')).toBe(visible);
    expect(resolveResponseVisibility(fields, {}).visibleIds.has('name')).toBe(false);
    expect(resolveResponseVisibility(fields, { age: String(age) }).visibleIds.has('name')).toBe(visible);
    expect(resolveResponseVisibility(fields, { age: 'invalid' }).visibleIds.has('name')).toBe(false);
  });

  test('compares captured numerical strings with numeric equality values', () => {
    const fields: Response[] = [
      {
        id: 'age', type: 'numerical', prompt: '', paramCapture: 'age',
      },
      { ...responses[1], visibleIf: { responseId: 'age', comparison: 'equals', value: 21 } },
    ];
    expect(resolveResponseVisibility(fields, { age: '21' }).visibleIds.has('name')).toBe(true);
    fields[1].visibleIf = { responseId: 'age', comparison: 'doesNotEqual', value: 21 };
    expect(resolveResponseVisibility(fields, { age: 'invalid' }).visibleIds.has('name')).toBe(false);
  });

  test.each([
    ['contains', 'example', 'example.com', true],
    ['doesNotContain', 'example', 'other.com', true],
    ['matchesRegex', '@example\\.com$', 'a@example.com', true],
    ['matchesRegex', '@example\\.com$', 'a@other.com', false],
    ['matchesRegex', '[', 'anything', false],
    ['equals', '01', '1', false],
  ] as const)('%s evaluates string conditions', (comparison, expected, answer, visible) => {
    const fields: Response[] = [responses[0], {
      ...responses[1], visibleIf: { responseId: 'attended', comparison, value: expected },
    }];
    expect(resolveResponseVisibility(fields, { attended: answer }).visibleIds.has('name')).toBe(visible);
    expect(resolveResponseVisibility(fields, { attended: '' }).visibleIds.has('name')).toBe(false);
  });

  test.each([true, false])('isCorrect=%s uses configured correctness and excludes unanswered responses', (expected) => {
    const fields: Response[] = [responses[0], {
      ...responses[1], visibleIf: { responseId: 'attended', comparison: 'isCorrect', value: expected },
    }];
    const correctAnswers = [{
      id: 'attended', answer: 21, lowestCorrect: 20, highestCorrect: 22,
    }];
    expect(resolveResponseVisibility(fields, { attended: '21' }, {}, correctAnswers).visibleIds.has('name')).toBe(expected);
    expect(resolveResponseVisibility(fields, { attended: 23 }, {}, correctAnswers).visibleIds.has('name')).toBe(!expected);
    expect(resolveResponseVisibility(fields, {}, {}, correctAnswers).visibleIds.has('name')).toBe(false);
    expect(resolveResponseVisibility(fields, { attended: 21 }).visibleIds.has('name')).toBe(false);
  });

  test('isCorrect skip conditions treat an almost-correct numeric response as correct', () => {
    const fields: Response[] = [
      { id: 'attended', type: 'numerical', prompt: '' },
      {
        ...responses[1], visibleIf: { responseId: 'attended', comparison: 'isCorrect', value: true },
      },
    ];
    const correctAnswers = [{
      id: 'attended', answer: 25, acceptableLow: 22, acceptableHigh: 28,
    }];

    expect(resolveResponseVisibility(fields, { attended: 22 }, {}, correctAnswers).visibleIds.has('name')).toBe(true);
    expect(resolveResponseVisibility(fields, { attended: 21 }, {}, correctAnswers).visibleIds.has('name')).toBe(false);
  });

  test('isCorrect applies the configured 80% correctness threshold', () => {
    const fields: Response[] = [{
      id: 'score', type: 'numerical', prompt: '', path: 'test-response-functions/assets/PartialScore.response.ts',
    }, {
      id: 'dependent', type: 'shortText', prompt: '', visibleIf: { responseId: 'score', comparison: 'isCorrect', value: true },
    }];
    const correctAnswers = [{ id: 'score', answer: 10, correctnessThreshold: 0.8 }];

    expect(resolveResponseVisibility(fields, { score: 5 }, {}, correctAnswers).visibleIds.has('dependent')).toBe(false);
    expect(resolveResponseVisibility(fields, { score: 8 }, {}, correctAnswers).visibleIds.has('dependent')).toBe(true);
    expect(resolveResponseVisibility(fields, { score: 10 }, {}, correctAnswers).visibleIds.has('dependent')).toBe(true);
  });

  test('isCorrect visibility supports a scorer without a configured correct answer', () => {
    const fields: Response[] = [{
      id: 'score', type: 'custom', prompt: '', path: 'test-response-functions/assets/CustomPartialScore.tsx',
    }, {
      ...responses[1], visibleIf: { responseId: 'score', comparison: 'isCorrect', value: true },
    }];
    expect(resolveResponseVisibility(fields, { score: { score: 10 } }).visibleIds.has('name')).toBe(true);
    expect(resolveResponseVisibility(fields, { score: { score: 5 } }).visibleIds.has('name')).toBe(false);
  });

  test('numeric param captures use the shared normalized score for visibility', () => {
    const fields: Response[] = [{
      id: 'score',
      type: 'numerical',
      prompt: '',
      paramCapture: 'score',
      path: 'test-response-functions/assets/GameScore.ts',
    }, {
      id: 'dependent',
      type: 'shortText',
      prompt: '',
      visibleIf: { responseId: 'score', comparison: 'isCorrect', value: true },
    }];

    expect(resolveResponseVisibility(fields, { score: '10' }).visibleIds.has('dependent')).toBe(true);
  });

  test('isCorrect visibility prefers a saved score for the matching answer snapshot', () => {
    const fields: Response[] = [{
      id: 'score', type: 'numerical', prompt: '', path: 'test-response-functions/assets/PartialScore.response.ts',
    }, {
      id: 'dependent', type: 'shortText', prompt: '', visibleIf: { responseId: 'score', comparison: 'isCorrect', value: false },
    }];
    const correctAnswers = [{ id: 'score', answer: 10 }];

    expect(resolveResponseVisibility(fields, { score: 5 }, {}, correctAnswers).visibleIds.has('dependent')).toBe(true);
    expect(resolveResponseVisibility(fields, { score: 5 }, {}, correctAnswers, { score: 1 }).visibleIds.has('dependent')).toBe(false);
  });

  test('isCorrect scoring does not depend on whether a hidden response was visited first', () => {
    const fields: Response[] = [
      {
        id: 'controller',
        type: 'numerical',
        prompt: '',
        path: 'test-response-functions/assets/ContextAwareScore.response.ts',
      },
      {
        id: 'gate', type: 'radio', prompt: '', options: ['yes', 'no'],
      },
      {
        id: 'secret',
        type: 'shortText',
        prompt: '',
        visibleIf: { responseId: 'gate', comparison: 'equals', value: 'yes' },
      },
      {
        id: 'dependent',
        type: 'shortText',
        prompt: '',
        visibleIf: { responseId: 'controller', comparison: 'isCorrect', value: false },
      },
    ];
    const values = { controller: 1, gate: 'no', secret: 'visible' };
    const forward = resolveResponseVisibility(fields, values);
    const reverse = resolveResponseVisibility([...fields].reverse(), values);

    expect(forward.visibleIds.has('dependent')).toBe(true);
    expect(reverse.visibleIds.has('dependent')).toBe(true);
    expect(forward.answers).not.toHaveProperty('secret');
    expect(reverse.answers).not.toHaveProperty('secret');
  });

  test('isCorrect scoring includes visible conditional answers regardless of response order', () => {
    const fields: Response[] = [
      {
        id: 'controller',
        type: 'numerical',
        prompt: '',
        path: 'test-response-functions/assets/ContextAwareScore.response.ts',
      },
      {
        id: 'gate', type: 'radio', prompt: '', options: ['yes', 'no'],
      },
      {
        id: 'secret',
        type: 'shortText',
        prompt: '',
        visibleIf: { responseId: 'gate', comparison: 'equals', value: 'yes' },
      },
      {
        id: 'dependent',
        type: 'shortText',
        prompt: '',
        visibleIf: { responseId: 'controller', comparison: 'isCorrect', value: true },
      },
    ];
    const values = { controller: 1, gate: 'yes', secret: 'visible' };

    expect(resolveResponseVisibility(fields, values).visibleIds.has('dependent')).toBe(true);
    expect(resolveResponseVisibility([...fields].reverse(), values).visibleIds.has('dependent')).toBe(true);
  });

  test('isCorrect cannot reveal a dependent of a hidden controller', () => {
    const fields: Response[] = [...responses, {
      id: 'leaf', type: 'shortText', prompt: '', visibleIf: { responseId: 'name', comparison: 'isCorrect', value: false },
    }];
    const result = resolveResponseVisibility(fields, { attended: 'no', name: 'incorrect', leaf: 'old' }, {}, [{ id: 'name', answer: 'University' }]);
    expect(result.answers).toEqual({ attended: 'no' });
    expect(result.visibleIds.has('leaf')).toBe(false);
  });

  test('isCorrect visibility handles an unresolved response module without throwing', () => {
    const fields: Response[] = [{
      id: 'controller',
      type: 'numerical',
      prompt: '',
      path: 'missing.response.ts',
    }, {
      id: 'dependent',
      type: 'shortText',
      prompt: '',
      visibleIf: {
        responseId: 'controller', comparison: 'isCorrect', value: true,
      },
    }];

    expect(() => resolveResponseVisibility(fields, { controller: 1 }, {}, [{ id: 'controller', answer: 1 }]))
      .not.toThrow();
    expect(resolveResponseVisibility(fields, { controller: 1 }, {}, [{ id: 'controller', answer: 1 }]).visibleIds.has('dependent'))
      .toBe(false);
  });
});

test('isCorrect visibility recognizes alternative answers', () => {
  const fields: Response[] = [responses[0], {
    ...responses[1], visibleIf: { responseId: 'attended', comparison: 'isCorrect', value: true },
  }];
  const correctAnswers = [{ id: 'attended', answer: 'yes', acceptableAnswers: ['no'] }];
  expect(resolveResponseVisibility(fields, { attended: 'no' }, {}, correctAnswers).visibleIds.has('name')).toBe(true);
});
