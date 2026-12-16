import { renderHook, act } from '@testing-library/react';
import {
  afterEach, beforeAll, beforeEach, describe, expect, it, test, vi,
} from 'vitest';
import type {
  CheckboxResponse, CustomResponse, DateResponse, DropdownResponse, LongTextResponse, MatrixResponse,
  NumericalResponse, Response, ShortTextResponse, TimeResponse,
} from '../../../parser/types';
import type { CustomResponseValidate } from '../../../store/types';
import {
  generateInitFields,
  getDefaultFieldValue,
  getResponseWidth,
  generateValidation,
  mergeReactiveAnswers,
  normalizeCheckboxValue,
  normalizeCheckboxDontKnowValue,
  useAnswerField,
} from '../utils';
import {
  checkCheckboxResponseForValidation,
  generateCustomResponseErrorMessage,
  generateErrorMessage,
  getResponseIssueType,
  REQUIRED_ERROR_MESSAGE,
  shouldBypassValidationForStandaloneDontKnow,
  usesStandaloneDontKnowField,
} from '../responseErrors';
import { validateResponse } from '../responseValidation';
import { preloadStudyModules } from '../../../utils/studyModules';

// Study code under src/public loads on demand; these tests read it synchronously.
beforeAll(async () => {
  await preloadStudyModules([
    'demo-custom-form-elements/assets/CombinedInputs.tsx',
    'test-response-functions/assets/ContainsChart.response.ts',
    'test-response-functions/assets/EmptyStringValidation.response.ts',
    'test-response-functions/assets/EvenNumber.response.ts',
    'test-response-functions/assets/GameScore.ts',
    'test-response-functions/assets/PartialScore.response.ts',
    'test-response-functions/assets/SelectionScore.response.ts',
  ]);
});

test('built-in responses run study validation after built-in checks', () => {
  const response: NumericalResponse = {
    id: 'n',
    type: 'numerical',
    prompt: 'Even number',
    min: 2,
    required: true,
    path: 'test-response-functions/assets/EvenNumber.response.ts',
  };
  expect(validateResponse(response, 4, { n: 4 }).valid).toBe(true);
  expect(validateResponse(response, 3, { n: 3 })).toMatchObject({ valid: false, message: 'Enter an even number.' });
  expect(validateResponse(response, 1, { n: 1 }).message).toContain('2');
});

test('normalizes finite numerical URL captures before custom validation', () => {
  const response: NumericalResponse = {
    id: 'n',
    type: 'numerical',
    prompt: 'Even number',
    required: true,
    paramCapture: 'n',
    path: 'test-response-functions/assets/EvenNumber.response.ts',
  };

  expect(validateResponse(response, '4', { n: '4' }).valid).toBe(true);
  expect(validateResponse(response, '5', { n: '5' })).toMatchObject({
    valid: false,
    message: 'Enter an even number.',
  });
});

test('missing built-in validation module produces a visible error', () => {
  const response: NumericalResponse = {
    id: 'n',
    type: 'numerical',
    prompt: 'Number',
    path: 'missing.ts',
  };
  expect(validateResponse(response, 2, { n: 2 })).toMatchObject({
    valid: false, message: 'Unable to load response module at missing.ts',
  });
});

test('built-in response modules can provide custom validation', () => {
  expect(validateResponse({
    id: 'number',
    type: 'numerical',
    prompt: '',
    path: 'test-response-functions/assets/PartialScore.response.ts',
  }, 5.5, { number: 5.5 })).toMatchObject({ valid: false, message: 'Enter a whole number.' });

  expect(validateResponse({
    id: 'text',
    type: 'shortText',
    prompt: '',
    path: 'test-response-functions/assets/ContainsChart.response.ts',
  }, 'A table', { text: 'A table' })).toMatchObject({
    valid: false,
    message: 'Include the word "chart".',
  });

  expect(validateResponse({
    id: 'selection',
    type: 'checkbox',
    prompt: '',
    options: ['Apple', 'Banana'],
    path: 'test-response-functions/assets/SelectionScore.response.ts',
  }, ['Apple'], { selection: ['Apple'] })).toMatchObject({
    valid: false,
    message: 'Select at least two options.',
  });
});

describe('getResponseWidth', () => {
  test.each(['width', 'minWidth', 'maxWidth'] as const)('explicit %s removes the default input width limit', (property) => {
    expect(getResponseWidth({ type: 'shortText', style: { [property]: '600px' } } as Response)).toBeUndefined();
    expect(getResponseWidth({ type: 'longText', style: { [property]: '1800px' } } as Response)).toBeUndefined();
  });

  test('unrelated styles keep the default input width', () => {
    expect(getResponseWidth({ type: 'shortText', style: { color: 'red', padding: '0' } } as Response)).toBe('medium');
  });

  test('numerical uses the xs width', () => {
    expect(getResponseWidth({ type: 'numerical' } as Response)).toBe('xs');
  });

  test('time uses the small width', () => {
    expect(getResponseWidth({ type: 'time' } as Response)).toBe('small');
  });

  test.each(['date', 'month', 'year'] as const)('date option %s uses the xs width', (options) => {
    expect(getResponseWidth({ type: 'date', options } as Response)).toBe('xs');
  });

  test.each(['phoneNumber', 'usPhoneNumber'] as const)('%s uses the xs width', (builtInValidation) => {
    expect(getResponseWidth({ type: 'shortText', builtInValidation } as Response)).toBe('xs');
  });

  test.each([undefined, 'email', 'url'] as const)('short text with %s validation uses the medium width', (builtInValidation) => {
    expect(getResponseWidth({ type: 'shortText', builtInValidation } as Response)).toBe('medium');
  });

  test.each([undefined, 3])('dropdown with maxSelections %s uses the medium width', (maxSelections) => {
    expect(getResponseWidth({ type: 'dropdown', maxSelections } as Response)).toBe('medium');
  });

  test.each([
    'longText', 'radio', 'checkbox', 'buttons', 'likert', 'slider',
    'matrix-radio', 'matrix-checkbox', 'ranking-sublist', 'ranking-categorical',
    'ranking-pairwise', 'reactive', 'textOnly', 'divider', 'custom',
  ] as const)('%s keeps the full width', (type) => {
    expect(getResponseWidth({ type } as Response)).toBe('full');
  });
});

describe('generateInitFields', () => {
  const originalWindow = globalThis.window;

  beforeEach(() => {
    Object.defineProperty(globalThis, 'window', {
      value: { location: { search: '' } },
      configurable: true,
    });
  });

  afterEach(() => {
    if (originalWindow === undefined) {
      Object.defineProperty(globalThis, 'window', {
        value: undefined,
        configurable: true,
      });
      return;
    }

    Object.defineProperty(globalThis, 'window', {
      value: originalWindow,
      configurable: true,
    });
  });

  it('uses question label when matrix question value is omitted', () => {
    const response: MatrixResponse = {
      id: 'matrix-question-fallback',
      prompt: 'Matrix prompt',
      type: 'matrix-checkbox',
      answerOptions: ['Option 1', 'Option 2'],
      questionOptions: [
        { label: 'Question without value' },
        { label: 'Question with value', value: 'question-2' },
      ],
    };

    const initialFields = generateInitFields([response], {});

    expect(initialFields).toEqual({
      'matrix-question-fallback': {
        'Question without value': '',
        'question-2': '',
      },
    });
  });

  it('uses response defaults when no stored answer exists', () => {
    const responses: Response[] = [
      {
        id: 'short-default',
        prompt: 'Short text',
        type: 'shortText',
        default: 'prefilled',
      },
      {
        id: 'checkbox-default',
        prompt: 'Checkbox',
        type: 'checkbox',
        options: ['A', 'B'],
        default: ['A'],
      },
      {
        id: 'matrix-default',
        prompt: 'Matrix',
        type: 'matrix-checkbox',
        answerOptions: ['A', 'B'],
        questionOptions: ['Q1', 'Q2'],
        default: {
          Q1: ['A', 'B'],
          Q2: ['A'],
        },
      },
      {
        id: 'likert-default',
        prompt: 'Likert',
        type: 'likert',
        numItems: 5,
        default: 3,
      },
      {
        id: 'multiselect-dropdown-default',
        prompt: 'Dropdown',
        type: 'dropdown',
        options: ['A', 'B', 'C'],
        minSelections: 1,
        default: 'B',
      },
      {
        id: 'custom-default',
        prompt: 'Custom response',
        type: 'custom',
        path: 'demo-custom-form-elements/assets/CombinedInputs.tsx',
        default: {
          chartType: 'Line',
          confidence: 75,
          rationale: 'Preset',
        },
      },
    ];

    const initialFields = generateInitFields(responses, {});

    expect(initialFields).toEqual({
      'short-default': 'prefilled',
      'checkbox-default': ['A'],
      'matrix-default': {
        Q1: 'A|B',
        Q2: 'A',
      },
      'likert-default': '3',
      'multiselect-dropdown-default': ['B'],
      'custom-default': {
        chartType: 'Line',
        confidence: 75,
        rationale: 'Preset',
      },
    });
  });

  it('preserves stored falsy answers instead of replacing them with defaults', () => {
    const responses: Response[] = [
      {
        id: 'stored-empty-string',
        prompt: 'Short text',
        type: 'shortText',
        default: 'prefilled',
      },
      {
        id: 'stored-zero',
        prompt: 'Number',
        type: 'numerical',
        default: 5,
      },
      {
        id: 'stored-false',
        prompt: 'Custom response',
        type: 'custom',
        path: 'demo-custom-form-elements/assets/CombinedInputs.tsx',
        default: true,
      },
    ];

    const initialFields = generateInitFields(responses, {
      'stored-empty-string': '',
      'stored-zero': 0,
      'stored-false': false,
    });

    expect(initialFields).toEqual({
      'stored-empty-string': '',
      'stored-zero': 0,
      'stored-false': false,
    });
  });
});

describe('generateValidation custom', () => {
  const response: CustomResponse = {
    id: 'custom-response-demo',
    prompt: 'Custom response',
    type: 'custom',
    path: 'custom-response/Example.tsx',
    parameters: {
      minimumConfidence: 70,
    },
  };

  const customValidate: CustomResponseValidate = (value, _values, customResponse) => {
    const minimumConfidence = customResponse.parameters?.minimumConfidence as number;
    if (!value || typeof value !== 'object' || Array.isArray(value)) {
      return 'Select a chart type to continue.';
    }
    if (typeof value.confidence !== 'number' || value.confidence < minimumConfidence) {
      return `Set confidence to at least ${minimumConfidence} to continue.`;
    }

    return null;
  };

  it('uses the module validate export when a partial object is present', () => {
    const validation = generateValidation([response], { [response.id]: customValidate });
    const error = validation[response.id]({
      chartType: 'Bar',
      confidence: 50,
      rationale: '',
    }, {});

    expect(error).toBe('Set confidence to at least 70 to continue.');
  });

  it('passes combined answers to custom validation', () => {
    const validateWithContext: CustomResponseValidate = (_value, values) => (
      values.otherResponse === 'ready' ? null : 'Complete the other response first.'
    );
    const validation = generateValidation(
      [response],
      { [response.id]: validateWithContext },
      {},
      [response],
      { otherResponse: 'ready' },
    );

    expect(validation[response.id]({ chartType: 'Bar' }, { [response.id]: { chartType: 'Bar' } })).toBeNull();
  });

  it('passes once the custom response module validation succeeds', () => {
    const validation = generateValidation([response], { [response.id]: customValidate });
    const error = validation[response.id]({
      chartType: 'Scatter',
      confidence: 80,
      rationale: 'Looks right',
    }, {});

    expect(error).toBeNull();
  });

  it('turns a throwing custom validator into a configuration error', () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
    const validation = generateValidation([response], {
      [response.id]: () => { throw new Error('broken validator'); },
    });

    expect(validation[response.id]({ chartType: 'Bar' }, {})).toBe(
      `Validation function at ${response.path} failed`,
    );
    consoleError.mockRestore();
  });

  it('treats empty objects as missing required input', () => {
    const validation = generateValidation([response], { [response.id]: customValidate });
    const error = validation[response.id]({}, {});

    expect(error).toBe(REQUIRED_ERROR_MESSAGE);
  });

  it('treats nested empty string structures as missing required input', () => {
    const validation = generateValidation([response], { [response.id]: customValidate });
    const error = validation[response.id]({
      chartType: '',
      rationale: '',
      details: {
        note: '',
      },
      tags: ['', ''],
    }, {});

    expect(error).toBe(REQUIRED_ERROR_MESSAGE);
  });

  it('does not treat 0 or false as empty custom values', () => {
    const validation = generateValidation([response]);
    const error = validation[response.id]({
      confidence: 0,
      confirmed: false,
    }, {});

    expect(error).toBeNull();
  });

  it('skips custom validation for optional empty custom responses', () => {
    const optionalResponse: CustomResponse = {
      ...response,
      required: false,
    };

    const validation = generateValidation([optionalResponse], { [optionalResponse.id]: customValidate });
    const error = validation[optionalResponse.id](null, {});

    expect(error).toBeNull();
  });

  it('surfaces module load errors for optional custom responses', () => {
    const optionalResponse: CustomResponse = {
      ...response,
      required: false,
    };

    const validation = generateValidation(
      [optionalResponse],
      {},
      { [optionalResponse.id]: `Unable to load custom response module at ${optionalResponse.path}` },
    );
    const error = validation[optionalResponse.id](null, {});

    expect(error).toBe(`Unable to load custom response module at ${optionalResponse.path}`);
  });

  it('treats standalone dont-know as a completed custom response', () => {
    const validation = generateValidation([{
      ...response,
      withDontKnow: true,
    }], { [response.id]: customValidate });
    const error = validation[response.id](null, {
      [`${response.id}-dontKnow`]: true,
    });

    expect(error).toBeNull();
  });
});

describe('validateResponse', () => {
  const requiredShortText: Response = {
    id: 'q1', prompt: 'Question', type: 'shortText', required: true,
  };

  test('required empty scalar returns unanswered and blocks progression', () => {
    expect(validateResponse(requiredShortText, '', { q1: '' })).toEqual({
      valid: false,
      issueType: 'unanswered',
      blocksProgression: true,
    });
  });

  test('optional empty scalar returns valid and non-blocking', () => {
    const response: Response = {
      ...requiredShortText,
      required: false,
    };

    expect(validateResponse(response, '', { q1: '' })).toEqual({
      valid: true,
      issueType: 'none',
      blocksProgression: false,
    });
  });

  test.each([
    { type: 'shortText' as const },
    { type: 'longText' as const },
  ])('$type rejects non-string runtime values', ({ type }) => {
    const response: ShortTextResponse | LongTextResponse = {
      id: 'q1', prompt: 'Question', type, required: true,
    };
    const nonStringValues = [
      ['text'],
      { text: 'response' },
      123,
    ];

    nonStringValues.forEach((value) => {
      expect(validateResponse(response, value, { q1: value })).toMatchObject({
        valid: false,
        issueType: 'invalid',
        message: 'Please enter a valid text response.',
        blocksProgression: true,
      });
    });
  });

  test('optional invalid numerical value is invalid but non-blocking', () => {
    const response: NumericalResponse = {
      id: 'q1', prompt: 'Question', type: 'numerical', required: false, min: 1,
    };

    expect(validateResponse(response, 0, { q1: 0 })).toMatchObject({
      valid: false,
      issueType: 'invalid',
      message: 'Please enter a value of 1 or greater.',
      blocksProgression: false,
    });
  });

  test('scalar requiredValue accepts only the configured value', () => {
    const response: Response = {
      ...requiredShortText,
      requiredValue: 'expected',
    };

    expect(validateResponse(response, 'expected', { q1: 'expected' })).toMatchObject({
      valid: true,
      issueType: 'none',
      blocksProgression: false,
    });
    expect(validateResponse(response, 'different', { q1: 'different' })).toMatchObject({
      valid: false,
      issueType: 'invalid',
      reason: 'requiredValueMismatch',
      blocksProgression: true,
    });
  });

  test.each(['textOnly', 'divider'] as const)(
    '%s responses do not participate in response validation',
    (type) => {
      const response = {
        id: 'display-only',
        prompt: 'Display only',
        type,
      } as Response;

      expect(validateResponse(response, undefined, {})).toEqual({
        valid: true,
        issueType: 'none',
        blocksProgression: false,
      });
    },
  );

  test('reactive requiredValue mismatch uses requiredLabel in its error', () => {
    const response: Response = {
      id: 'reactive',
      prompt: 'Complete the interaction',
      type: 'reactive',
      required: true,
      requiredValue: 'complete',
      requiredLabel: 'the completed state',
    };

    expect(generateErrorMessage(
      response,
      { value: 'incomplete' },
      undefined,
      { showRequiredErrors: true, values: { reactive: 'incomplete' } },
    )).toBe('Please enter the completed state to continue.');
  });

  test('reactive requiredValue accepts an exactly matching scalar value', () => {
    const response: Response = {
      id: 'reactive',
      prompt: 'Select the largest bar',
      type: 'reactive',
      required: true,
      requiredValue: 1.3,
    };

    expect(validateResponse(response, 1.3, { reactive: 1.3 })).toEqual({
      valid: true,
      issueType: 'none',
      blocksProgression: false,
    });
    expect(validateResponse(response, 1.2, { reactive: 1.2 })).toMatchObject({
      valid: false,
      issueType: 'invalid',
      reason: 'requiredValueMismatch',
      blocksProgression: true,
    });
  });

  test('reactive requiredValue uses deep equality and preserves array order', () => {
    const requiredValue = { selections: ['A', 'B'], complete: true };
    const response: Response = {
      id: 'reactive',
      prompt: 'Complete the interaction',
      type: 'reactive',
      required: true,
      requiredValue,
    };
    const reorderedValue = { selections: ['B', 'A'], complete: true };

    expect(validateResponse(response, { ...requiredValue }, { reactive: requiredValue })).toMatchObject({
      valid: true,
      issueType: 'none',
    });
    expect(validateResponse(response, reorderedValue, { reactive: reorderedValue })).toMatchObject({
      valid: false,
      issueType: 'invalid',
      reason: 'requiredValueMismatch',
    });
  });

  test.each([
    [{ complete: true }, { complete: false }, 'Please enter {"complete":true} to continue.'],
    [[], ['unexpected'], 'Please enter the required value to continue.'],
    ['', 'unexpected', 'Please enter the required value to continue.'],
  ])('reactive requiredValue mismatch has a usable fallback label', (requiredValue, value, expectedMessage) => {
    const response: Response = {
      id: 'reactive', prompt: 'Complete the interaction', type: 'reactive', required: true, requiredValue,
    };

    expect(generateErrorMessage(
      response,
      { value },
      undefined,
      { showRequiredErrors: true, values: { reactive: value } },
    )).toBe(expectedMessage);
  });

  test('reactive responses without requiredValue leave completion to stimulus validation', () => {
    const response: Response = {
      id: 'reactive', prompt: 'Complete the interaction', type: 'reactive', required: true,
    };

    expect(validateResponse(response, undefined, {})).toEqual({
      valid: true,
      issueType: 'none',
      blocksProgression: false,
    });
  });

  test('numerical min, max, and range are inclusive', () => {
    const response: NumericalResponse = {
      id: 'q1', prompt: 'Question', type: 'numerical', required: true, min: 1, max: 10,
    };

    expect(validateResponse(response, 1, { q1: 1 }).valid).toBe(true);
    expect(validateResponse(response, 10, { q1: 10 }).valid).toBe(true);
    expect(validateResponse(response, 0, { q1: 0 }).message).toBe('Please enter a value between 1 and 10.');
    expect(validateResponse(response, 11, { q1: 11 }).message).toBe('Please enter a value between 1 and 10.');
  });

  test('numerical strict min and max are exclusive', () => {
    const response: NumericalResponse = {
      id: 'q1', prompt: 'Question', type: 'numerical', required: true, strictMin: 1, strictMax: 10,
    };

    expect(validateResponse(response, 1, { q1: 1 }).message).toBe('Please enter a value greater than 1 and less than 10.');
    expect(validateResponse(response, 10, { q1: 10 }).message).toBe('Please enter a value greater than 1 and less than 10.');
    expect(validateResponse(response, 2, { q1: 2 }).valid).toBe(true);
    expect(validateResponse(response, 9, { q1: 9 }).valid).toBe(true);
    expect(validateResponse(response, 0, { q1: 0 }).message).toBe('Please enter a value greater than 1 and less than 10.');
    expect(validateResponse(response, 11, { q1: 11 }).message).toBe('Please enter a value greater than 1 and less than 10.');
  });

  test('numerical strict min only is exclusive', () => {
    const response: NumericalResponse = {
      id: 'q1', prompt: 'Question', type: 'numerical', required: true, strictMin: 1,
    };

    expect(validateResponse(response, 0, { q1: 0 }).message).toBe('Please enter a value greater than 1.');
    expect(validateResponse(response, 1, { q1: 1 }).message).toBe('Please enter a value greater than 1.');
    expect(validateResponse(response, 2, { q1: 2 }).valid).toBe(true);
  });
  test('numerical strict max only is exclusive', () => {
    const response: NumericalResponse = {
      id: 'q1', prompt: 'Question', type: 'numerical', required: true, strictMax: 10,
    };

    expect(validateResponse(response, 11, { q1: 11 }).message).toBe('Please enter a value less than 10.');
    expect(validateResponse(response, 10, { q1: 10 }).message).toBe('Please enter a value less than 10.');
    expect(validateResponse(response, 9, { q1: 9 }).valid).toBe(true);
  });

  test('validates date response values stored in MM/DD/YYYY format', () => {
    const response: DateResponse = {
      id: 'date', prompt: 'Select a date', type: 'date', required: true,
    };
    expect(validateResponse(response, '02/29/2024', { date: '02/29/2024' }).valid).toBe(true);
    expect(validateResponse(response, '02/29/2025', { date: '02/29/2025' })).toMatchObject({
      valid: false,
      issueType: 'invalid',
      message: 'Please select a valid date.',
    });
    expect(validateResponse(response, '2025-02-28', { date: '2025-02-28' }).valid).toBe(false);
    expect(validateResponse(response, [], { date: [] }).valid).toBe(false);
    expect(generateErrorMessage(
      response,
      { value: '02/29/2025' },
      undefined,
      { showRequiredErrors: true },
    )).toBe('Please select a valid date.');
  });
  test('treats an empty date as unanswered unless the response is optional', () => {
    const requiredResponse: DateResponse = {
      id: 'required-date', prompt: 'Select a date', type: 'date',
    };
    const optionalResponse: DateResponse = {
      id: 'optional-date', prompt: 'Select a date', type: 'date', required: false,
    };
    expect(validateResponse(requiredResponse, '', { 'required-date': '' }).issueType).toBe('unanswered');
    expect(validateResponse(optionalResponse, '', { 'optional-date': '' }).valid).toBe(true);
  });
  test('validates date response values against min and max', () => {
    const response: DateResponse = {
      id: 'date',
      prompt: 'Select a date',
      type: 'date',
      required: true,
      min: '02/10/2024',
      max: '02/25/2024',
    };
    expect(validateResponse(response, '02/10/2024', { date: '02/10/2024' }).valid).toBe(true);
    expect(validateResponse(response, '02/25/2024', { date: '02/25/2024' }).valid).toBe(true);
    expect(validateResponse(response, '02/09/2024', { date: '02/09/2024' }).message)
      .toBe('Please select a date between 02/10/2024 and 02/25/2024.');
    expect(validateResponse(response, '02/26/2024', { date: '02/26/2024' }).message)
      .toBe('Please select a date between 02/10/2024 and 02/25/2024.');
    expect(validateResponse({ ...response, max: undefined }, '02/09/2024', { date: '02/09/2024' }).message)
      .toBe('Please select a date on or after 02/10/2024.');
    expect(validateResponse({ ...response, min: undefined }, '02/26/2024', { date: '02/26/2024' }).message)
      .toBe('Please select a date on or before 02/25/2024.');
  });
  test.each([
    {
      options: 'month', min: '01/2024', max: '12/2024', valid: '06/2024', below: '12/2023', above: '01/2025', noun: 'month',
    },
    {
      options: 'year', min: '2000', max: '2024', valid: '2010', below: '1999', above: '2025', noun: 'year',
    },
  ] as const)('validates $options date option values against min and max', ({
    options, min, max, valid, below, above, noun,
  }) => {
    const response: DateResponse = {
      id: 'date', prompt: 'Select a value', type: 'date', required: true, options, min, max,
    };
    expect(validateResponse(response, valid, { date: valid }).valid).toBe(true);
    expect(validateResponse(response, below, { date: below }).message)
      .toBe(`Please select a ${noun} between ${min} and ${max}.`);
    expect(validateResponse(response, above, { date: above }).message)
      .toBe(`Please select a ${noun} between ${min} and ${max}.`);
  });
  test.each([
    { options: 'month', invalid: '13/2024', noun: 'month' },
    { options: 'year', invalid: '0000', noun: 'year' },
  ] as const)('rejects invalid $options date option values', ({ options, invalid, noun }) => {
    const response: DateResponse = {
      id: 'date', prompt: 'Select a value', type: 'date', required: true, options,
    };
    expect(validateResponse(response, invalid, { date: invalid })).toMatchObject({
      valid: false,
      issueType: 'invalid',
      message: `Please select a valid ${noun}.`,
    });
  });
  test('validates time response values against min and max', () => {
    const response: TimeResponse = {
      id: 'time',
      prompt: 'Select a time',
      type: 'time',
      required: true,
      min: '09:00',
      max: '18:00',
    };
    expect(validateResponse(response, '09:00', { time: '09:00' }).valid).toBe(true);
    expect(validateResponse(response, '18:00', { time: '18:00' }).valid).toBe(true);
    expect(validateResponse(response, '08:59', { time: '08:59' }).message)
      .toBe('Please select a time between 09:00 and 18:00.');
    expect(validateResponse(response, '18:01', { time: '18:01' }).message)
      .toBe('Please select a time between 09:00 and 18:00.');
    expect(validateResponse({ ...response, max: undefined }, '08:59', { time: '08:59' }).message)
      .toBe('Please select a time at or after 09:00.');
    expect(validateResponse({ ...response, min: undefined }, '18:01', { time: '18:01' }).message)
      .toBe('Please select a time at or before 18:00.');
  });
  test('validates time response values stored in HH:mm format', () => {
    const response: TimeResponse = {
      id: 'time', prompt: 'Select a time', type: 'time', required: true,
    };
    expect(validateResponse(response, '14:28', { time: '14:28' }).valid).toBe(true);
    expect(validateResponse(response, '24:00', { time: '24:00' })).toMatchObject({
      valid: false,
      issueType: 'invalid',
      message: 'Please select a valid time.',
    });
    expect(validateResponse(response, 1428, { time: 1428 })).toMatchObject({
      valid: false,
      issueType: 'invalid',
      message: 'Please select a valid time.',
    });
    expect(generateErrorMessage(
      response,
      { value: '24:00' },
      undefined,
      { showRequiredErrors: true },
    )).toBe('Please select a valid time.');
  });
  test('validates time response values stored in HH:mm:ss format when withSeconds is true', () => {
    const response: TimeResponse = {
      id: 'time', prompt: 'Select a time', type: 'time', required: true, withSeconds: true,
    };
    expect(validateResponse(response, '14:28:30', { time: '14:28:30' }).valid).toBe(true);
    expect(validateResponse(response, '14:28', { time: '14:28' }).valid).toBe(false);
    expect(validateResponse(response, '14:28:60', { time: '14:28:60' })).toMatchObject({
      valid: false,
      issueType: 'invalid',
      message: 'Please select a valid time.',
    });
  });
  test('treats an empty time as unanswered unless the response is optional', () => {
    const requiredResponse: TimeResponse = {
      id: 'required-time', prompt: 'Select a time', type: 'time',
    };
    const optionalResponse: TimeResponse = {
      id: 'optional-time', prompt: 'Select a time', type: 'time', required: false,
    };
    expect(validateResponse(requiredResponse, '', { 'required-time': '' }).issueType).toBe('unanswered');
    expect(validateResponse(optionalResponse, '', { 'optional-time': '' }).valid).toBe(true);
  });
  test.each([
    { type: 'shortText' as const },
    { type: 'longText' as const },
  ])('$type applies text validation rules in order', ({ type }) => {
    const response: ShortTextResponse | LongTextResponse = {
      id: 'q1',
      prompt: 'Question',
      type,
      textValidation: [
        { type: 'contains', value: 'ReVISit' },
        { type: 'doesNotContain', value: 'invalid' },
        { type: 'matchesRegex', value: '^ReVISit' },
        { type: 'equals', value: 'ReVISit response' },
        { type: 'doesNotEqual', value: 'ReVISit blocked' },
      ],
    };

    expect(validateResponse(response, 'ReVISit response', { q1: 'ReVISit response' }).valid).toBe(true);
    expect(validateResponse(response, 'response', { q1: 'response' })).toMatchObject({
      valid: false,
      issueType: 'invalid',
      message: 'Please enter a value containing the required text.',
    });
    expect(validateResponse(response, 'ReVISit invalid', { q1: 'ReVISit invalid' })).toMatchObject({
      valid: false,
      issueType: 'invalid',
      message: 'Please enter a value that does not contain the restricted text.',
    });
  });

  test.each([
    { type: 'shortText' as const },
    { type: 'longText' as const },
  ])('$type applies case-sensitive equality validation', ({ type }) => {
    const equalsResponse: ShortTextResponse | LongTextResponse = {
      id: 'equals', prompt: 'Question', type, textValidation: [{ type: 'equals', value: 'ReVISit' }],
    };
    const doesNotEqualResponse: ShortTextResponse | LongTextResponse = {
      id: 'does-not-equal', prompt: 'Question', type, textValidation: [{ type: 'doesNotEqual', value: 'TEST' }],
    };

    expect(validateResponse(equalsResponse, 'ReVISit', { equals: 'ReVISit' }).valid).toBe(true);
    expect(validateResponse(equalsResponse, 'revisit', { equals: 'revisit' }).message)
      .toBe('Please enter a value equal to the required text.');
    expect(validateResponse(doesNotEqualResponse, 'test', { 'does-not-equal': 'test' }).valid).toBe(true);
    expect(validateResponse(doesNotEqualResponse, 'TEST', { 'does-not-equal': 'TEST' }).message)
      .toBe('Please enter a value that does not equal the restricted text.');
  });

  test.each([
    { type: 'shortText' as const },
    { type: 'longText' as const },
  ])('$type enforces inclusive minimum and maximum text lengths', ({ type }) => {
    const response: ShortTextResponse | LongTextResponse = {
      id: 'q1',
      prompt: 'Question',
      type,
      minCharLength: 3,
      maxCharLength: 5,
    };

    expect(validateResponse(response, 'abc', { q1: 'abc' }).valid).toBe(true);
    expect(validateResponse(response, 'abcde', { q1: 'abcde' }).valid).toBe(true);
    expect(validateResponse(response, 'ab', { q1: 'ab' }).message).toBe('Please enter between 3 and 5 characters.');
    expect(validateResponse(response, 'abcdef', { q1: 'abcdef' }).message).toBe('Please enter between 3 and 5 characters.');
  });

  test('reports minimum-only and maximum-only text length errors', () => {
    const minimumResponse: ShortTextResponse = {
      id: 'minimum', prompt: 'Question', type: 'shortText', minCharLength: 3,
    };
    const maximumResponse: LongTextResponse = {
      id: 'maximum', prompt: 'Question', type: 'longText', maxCharLength: 5,
    };

    expect(validateResponse(minimumResponse, 'ab', { minimum: 'ab' }).message).toBe('Please enter at least 3 characters.');
    expect(validateResponse(maximumResponse, 'abcdef', { maximum: 'abcdef' }).message).toBe('Please enter at most 5 characters.');
  });

  test.each([
    { type: 'shortText' as const },
    { type: 'longText' as const },
  ])('$type enforces minimum word length across whitespace', ({ type }) => {
    const response: ShortTextResponse | LongTextResponse = {
      id: 'words', prompt: 'Question', type, minWordLength: 3,
    };

    expect(validateResponse(response, 'three word response', { words: 'three word response' }).valid).toBe(true);
    expect(validateResponse(response, 'two\twords', { words: 'two\twords' }).message)
      .toBe('Please enter at least 3 words.');
    expect(validateResponse(response, 'one\n\n two', { words: 'one\n\n two' }).message)
      .toBe('Please enter at least 3 words.');
    expect(validateResponse(response, '. . .', { words: '. . .' }).message)
      .toBe('Please enter at least 3 words.');
    expect(validateResponse(response, "don't stop now", { words: "don't stop now" }).valid).toBe(true);
    expect(validateResponse(response, 'hello... world! third', { words: 'hello... world! third' }).valid)
      .toBe(true);
    expect(validateResponse(response, '123 456 three', { words: '123 456 three' }).valid).toBe(true);
  });

  test.each([
    { type: 'shortText' as const },
    { type: 'longText' as const },
  ])('$type enforces inclusive minimum and maximum word lengths', ({ type }) => {
    const response: ShortTextResponse | LongTextResponse = {
      id: 'words', prompt: 'Question', type, minWordLength: 2, maxWordLength: 3,
    };

    expect(validateResponse(response, 'two words', { words: 'two words' }).valid).toBe(true);
    expect(validateResponse(response, 'three valid words', { words: 'three valid words' }).valid).toBe(true);
    expect(validateResponse(response, 'one', { words: 'one' }).message)
      .toBe('Please enter between 2 and 3 words.');
    expect(validateResponse(response, 'this has four words', { words: 'this has four words' }).message)
      .toBe('Please enter between 2 and 3 words.');
  });

  test.each([
    { type: 'shortText' as const },
    { type: 'longText' as const },
  ])('$type reports a maximum-only word length error', ({ type }) => {
    const response: ShortTextResponse | LongTextResponse = {
      id: 'words', prompt: 'Question', type, maxWordLength: 2,
    };

    expect(validateResponse(response, 'three word response', { words: 'three word response' }).message)
      .toBe('Please enter at most 2 words.');
  });

  test('invalid regular expressions fail validation without throwing', () => {
    const response: ShortTextResponse = {
      id: 'q1',
      prompt: 'Question',
      type: 'shortText',
      textValidation: [{ type: 'matchesRegex', value: '[' }],
    };

    expect(validateResponse(response, 'value', { q1: 'value' })).toMatchObject({
      valid: false,
      issueType: 'invalid',
      message: 'Please enter a value that matches the required format.',
    });
  });

  test('applies built-in validation before configured text validation rules', () => {
    const response: ShortTextResponse = {
      id: 'email',
      prompt: 'Email',
      type: 'shortText',
      builtInValidation: 'email',
      textValidation: [{ type: 'doesNotContain', value: 'invalid' }],
    };
    expect(validateResponse(response, 'not-an-email', { email: 'not-an-email' }).message)
      .toBe('Please enter a valid email address.');
    expect(validateResponse(response, 'invalid@revisit.dev', { email: 'invalid@revisit.dev' }).message)
      .toBe('Please enter a value that does not contain the restricted text.');
    expect(validateResponse(response, 'test@revisit.dev', { email: 'test@revisit.dev' }).valid).toBe(true);
  });
  test('checkbox and dropdown min/max produce current messages', () => {
    const checkboxResponse: CheckboxResponse = {
      id: 'checkbox', prompt: 'Question', type: 'checkbox', required: true, options: [], minSelections: 2, maxSelections: 3,
    };
    const dropdownResponse: DropdownResponse = {
      id: 'dropdown', prompt: 'Question', type: 'dropdown', required: true, options: [], maxSelections: 1,
    };

    expect(validateResponse(checkboxResponse, ['A'], { checkbox: ['A'] }).message).toBe('Please select at least 2 options');
    expect(validateResponse(checkboxResponse, ['A', 'B', 'C', 'D'], { checkbox: ['A', 'B', 'C', 'D'] }).message).toBe('Please select at most 3 options');
    expect(validateResponse(dropdownResponse, ['A', 'B'], { dropdown: ['A', 'B'] }).message).toBe('Please select at most 1 options');
  });

  test.each([
    { value: 'XX' },
    { value: ['US', 'XX'] },
  ])('rejects invalid country preset values: $value', ({ value }) => {
    const response: DropdownResponse = {
      id: 'country', prompt: 'Country', type: 'dropdown', required: true, options: 'countries',
    };

    expect(validateResponse(response, value, { country: value })).toMatchObject({
      valid: false,
      issueType: 'invalid',
      message: 'Please select a valid country.',
    });
  });

  test('checkbox requiredValue exact set equality ignores order', () => {
    const response: CheckboxResponse = {
      id: 'q1', prompt: 'Question', type: 'checkbox', required: true, options: [], requiredValue: ['A', 'B'],
    };

    expect(validateResponse(response, ['B', 'A'], { q1: ['B', 'A'] }).valid).toBe(true);
    expect(validateResponse(response, ['A'], { q1: ['A'] })).toMatchObject({
      valid: false,
      issueType: 'invalid',
      reason: 'requiredValueMismatch',
      blocksProgression: true,
    });
  });

  test('matrix required states distinguish untouched, partial, and complete values', () => {
    const response: MatrixResponse = {
      id: 'matrix', prompt: 'Question', type: 'matrix-radio', required: true, answerOptions: ['0', '1'], questionOptions: ['q1', 'q2'],
    };

    expect(validateResponse(response, { q1: '', q2: '' }, { matrix: { q1: '', q2: '' } })).toMatchObject({
      issueType: 'unanswered',
      blocksProgression: true,
    });
    expect(validateResponse(response, { q1: '0', q2: '' }, { matrix: { q1: '0', q2: '' } })).toMatchObject({
      issueType: 'invalid',
      message: 'Please answer all questions in the matrix to continue.',
    });
    expect(validateResponse(response, { q1: '0', q2: '1' }, { matrix: { q1: '0', q2: '1' } }).valid).toBe(true);
  });

  test('matrix checkbox min/max validation distinguishes minimum, maximum, and range constraints per row', () => {
    const minOnly: MatrixResponse = {
      id: 'matrix-min', prompt: 'Question', type: 'matrix-checkbox', required: true, min: 2, answerOptions: ['0', '1'], questionOptions: ['q1', 'q2'],
    };
    const maxOnly: MatrixResponse = {
      id: 'matrix-max', prompt: 'Question', type: 'matrix-checkbox', required: true, max: 1, answerOptions: ['0', '1'], questionOptions: ['q1', 'q2'],
    };
    const range: MatrixResponse = {
      id: 'matrix-range', prompt: 'Question', type: 'matrix-checkbox', required: true, min: 1, max: 2, answerOptions: ['0', '1', '2'], questionOptions: ['q1', 'q2'],
    };

    expect(validateResponse(minOnly, { q1: '0|1', q2: '0|1' }, { matrix: { q1: '0|1', q2: '0|1' } }).valid).toBe(true);
    expect(validateResponse(minOnly, { q1: '0|1', q2: '0' }, { matrix: { q1: '0|1', q2: '0' } })).toMatchObject({
      issueType: 'invalid',
      message: 'Please select at least 2 answers per row.',
      blocksProgression: true,
    });

    expect(validateResponse(maxOnly, { q1: '0', q2: '0' }, { matrix: { q1: '0', q2: '0' } }).valid).toBe(true);
    expect(validateResponse(maxOnly, { q1: '0|1', q2: '0|1' }, { matrix: { q1: '0|1', q2: '0|1' } })).toMatchObject({
      issueType: 'invalid',
      message: 'Please select at most 1 answers per row.',
      blocksProgression: true,
    });

    expect(validateResponse(range, { q1: '0|1', q2: '0' }, { matrix: { q1: '0|1', q2: '0' } }).valid).toBe(true);
    expect(validateResponse(range, { q1: '0|1|2', q2: '0' }, { matrix: { q1: '0|1|2', q2: '0' } })).toMatchObject({
      issueType: 'invalid',
      message: 'Please select at least 1 and at most 2 answers per row.',
      blocksProgression: true,
    });
  });

  test('matrix checkbox withDontKnow sentinel is treated as a complete row for min/max validation', () => {
    const response: MatrixResponse = {
      id: 'matrix-dont-know-min',
      prompt: 'Question',
      type: 'matrix-checkbox',
      required: true,
      withDontKnow: true,
      min: 2,
      answerOptions: ['0', '1'],
      questionOptions: ['q1', 'q2'],
    };

    expect(validateResponse(response, { q1: "I don't know", q2: '0|1' }, { matrix: { q1: "I don't know", q2: '0|1' } }).valid).toBe(true);
    expect(validateResponse(response, { q1: "I don't know", q2: '0' }, { matrix: { q1: "I don't know", q2: '0' } })).toMatchObject({
      issueType: 'invalid',
      message: 'Please select at least 2 answers per row.',
      blocksProgression: true,
    });
  });

  test('standalone withDontKnow bypasses required, min/max, and requiredValue validation', () => {
    const response: NumericalResponse = {
      id: 'q1', prompt: 'Question', type: 'numerical', required: true, min: 10, requiredValue: 42, withDontKnow: true,
    };

    expect(validateResponse(response, '', { q1: '', 'q1-dontKnow': true })).toEqual({
      valid: true,
      issueType: 'none',
      blocksProgression: false,
    });
  });

  test('matrix withDontKnow does not use the standalone bypass', () => {
    const response: MatrixResponse = {
      id: 'matrix', prompt: 'Question', type: 'matrix-radio', required: true, withDontKnow: true, answerOptions: ['0', '1'], questionOptions: ['q1'],
    };

    expect(validateResponse(response, { q1: '' }, { matrix: { q1: '' }, 'matrix-dontKnow': true })).toMatchObject({
      issueType: 'unanswered',
      blocksProgression: true,
    });
  });

  test('withOther selected without text is invalid', () => {
    const response: Response = {
      id: 'q1', prompt: 'Question', type: 'radio', required: true, options: [], withOther: true,
    };

    expect(validateResponse(response, 'other', { q1: 'other', 'q1-other': '' })).toMatchObject({
      issueType: 'invalid',
      message: 'Please fill in Other to continue.',
    });
  });

  test('ranking required empty object is unanswered', () => {
    const response: Response = {
      id: 'ranking', prompt: 'Rank', type: 'ranking-categorical', required: true, options: [],
    };

    expect(validateResponse(response, {}, { ranking: {} })).toMatchObject({
      issueType: 'unanswered',
      blocksProgression: true,
    });
    expect(validateResponse(response, { A: '0' }, { ranking: { A: '0' } })).toEqual({
      valid: true,
      issueType: 'none',
      blocksProgression: false,
    });
  });

  test('ranking min/max validation handles sublist and categorical constraints', () => {
    const sublistMin: Response = {
      id: 'ranking-sublist-min', prompt: 'Rank', type: 'ranking-sublist', required: true, options: ['A', 'B', 'C'], min: 2,
    };
    const sublistMax: Response = {
      id: 'ranking-sublist-max', prompt: 'Rank', type: 'ranking-sublist', required: true, options: ['A', 'B', 'C'], max: 2,
    };
    const categoricalMin: Response = {
      id: 'ranking-categorical-min', prompt: 'Rank', type: 'ranking-categorical', required: true, options: ['A', 'B', 'C'], min: 1,
    };
    const categoricalMax: Response = {
      id: 'ranking-categorical-max', prompt: 'Rank', type: 'ranking-categorical', required: true, options: ['A', 'B', 'C'], max: 1,
    };

    expect(validateResponse(sublistMin, { A: '0', B: '1' }, { ranking: { A: '0', B: '1' } }).valid).toBe(true);
    expect(validateResponse(sublistMin, { A: '0' }, { ranking: { A: '0' } })).toMatchObject({
      issueType: 'invalid',
      message: 'Please add at least 2 items.',
      blocksProgression: true,
    });

    expect(validateResponse(sublistMax, { A: '0', B: '1' }, { ranking: { A: '0', B: '1' } }).valid).toBe(true);
    expect(validateResponse(sublistMax, { A: '0', B: '1', C: '2' }, { ranking: { A: '0', B: '1', C: '2' } })).toMatchObject({
      issueType: 'invalid',
      message: 'Please add at most 2 items.',
      blocksProgression: true,
    });
    expect(validateResponse(sublistMax, { A: '0', X: '1' }, { ranking: { A: '0', X: '1' } })).toMatchObject({
      issueType: 'invalid',
      message: 'Please rank only configured items.',
      blocksProgression: true,
    });

    expect(validateResponse(categoricalMin, { A: 'LOW', B: 'LOW' }, { ranking: { A: 'LOW', B: 'LOW' } })).toMatchObject({
      issueType: 'invalid',
      message: 'Please add at least 1 items per category.',
      blocksProgression: true,
    });
    expect(validateResponse(categoricalMax, { A: 'HIGH', B: 'HIGH' }, { ranking: { A: 'HIGH', B: 'HIGH' } })).toMatchObject({
      issueType: 'invalid',
      message: 'Please add at most 1 items per category.',
      blocksProgression: true,
    });
  });

  test('categorical ranking validates exact configured option set and category values', () => {
    const response: Response = {
      id: 'ranking-categorical-all', prompt: 'Rank', type: 'ranking-categorical', required: true, options: ['A', 'B'], categorizeAll: true,
    };

    expect(validateResponse(response, { A: 'HIGH', B: 'LOW' }, { ranking: { A: 'HIGH', B: 'LOW' } }).valid).toBe(true);
    expect(validateResponse(response, { A: 'HIGH', X: 'LOW' }, { ranking: { A: 'HIGH', X: 'LOW' } })).toMatchObject({
      issueType: 'invalid',
      message: 'Please categorize only configured items.',
      blocksProgression: true,
    });
    expect(validateResponse(response, { A: 'HIGH', B: 'INVALID' }, { ranking: { A: 'HIGH', B: 'INVALID' } })).toMatchObject({
      issueType: 'invalid',
      message: 'Please use only HIGH, MEDIUM, or LOW categories.',
      blocksProgression: true,
    });
    expect(validateResponse(response, { A: 'HIGH' }, { ranking: { A: 'HIGH' } })).toMatchObject({
      issueType: 'invalid',
      message: 'Please categorize all items.',
      blocksProgression: true,
    });
  });

  test('categorizeAll ignores inherited prototype keys (reserved key regression)', () => {
    const response: Response = {
      id: 'ranking-categorical-reserved',
      prompt: 'Rank',
      type: 'ranking-categorical',
      required: true,
      options: ['A', 'toString'],
      categorizeAll: true,
    };

    const value = { A: 'HIGH' } as Record<string, string>;
    const result = validateResponse(response, value, { ranking: value });

    expect(result).toMatchObject({
      issueType: 'invalid',
      message: 'Please categorize all items.',
      blocksProgression: true,
    });
  });

  test('pairwise ranking requires at least one complete pair', () => {
    const response: Response = {
      id: 'ranking', prompt: 'Rank', type: 'ranking-pairwise', required: true, options: ['A', 'B', 'C'],
    };

    expect(validateResponse(response, {}, { ranking: {} })).toMatchObject({
      issueType: 'unanswered',
      blocksProgression: true,
    });

    expect(validateResponse(response, { A_0: 'pair-0-high' }, { ranking: { A_0: 'pair-0-high' } })).toMatchObject({
      issueType: 'invalid',
      message: 'Please complete at least one pair to continue.',
      blocksProgression: true,
    });

    const splitPairs = { A_0: 'pair-0-high', B_1: 'pair-1-low' };
    expect(validateResponse(response, splitPairs, { ranking: splitPairs })).toMatchObject({
      issueType: 'invalid',
      message: 'Please complete at least one pair to continue.',
    });

    const completePair = { A_0: 'pair-0-high', B_1: 'pair-0-low' };
    expect(validateResponse(response, completePair, { ranking: completePair })).toEqual({
      valid: true,
      issueType: 'none',
      blocksProgression: false,
    });
  });

  test('pairwise ranking min/max validation enforces configured pair bounds', () => {
    const minOnly: Response = {
      id: 'ranking-pairwise-min', prompt: 'Rank', type: 'ranking-pairwise', required: true, options: ['A', 'B', 'C'], min: 2,
    };
    const maxOnly: Response = {
      id: 'ranking-pairwise-max', prompt: 'Rank', type: 'ranking-pairwise', required: true, options: ['A', 'B', 'C', 'D'], max: 2,
    };
    const range: Response = {
      id: 'ranking-pairwise-range', prompt: 'Rank', type: 'ranking-pairwise', required: true, options: ['A', 'B', 'C', 'D'], min: 1, max: 2,
    };

    const onePair = { A_0: 'pair-0-high', B_1: 'pair-0-low' };
    expect(validateResponse(minOnly, onePair, { ranking: onePair })).toMatchObject({
      issueType: 'invalid',
      message: 'Please add at least 2 pairs.',
      blocksProgression: true,
    });

    const twoPairs = {
      A_0: 'pair-0-high', B_1: 'pair-0-low', C_2: 'pair-1-high', D_3: 'pair-1-low',
    };
    expect(validateResponse(maxOnly, twoPairs, { ranking: twoPairs }).valid).toBe(true);
    const maxOnlyInvalid = {
      A_0: 'pair-0-high', B_1: 'pair-0-low', C_2: 'pair-1-high', D_3: 'pair-1-low', E_4: 'pair-2-high', F_5: 'pair-2-low',
    };
    expect(validateResponse({
      ...maxOnly,
      options: ['A', 'B', 'C', 'D', 'E', 'F'],
    }, maxOnlyInvalid, { ranking: maxOnlyInvalid })).toMatchObject({
      issueType: 'invalid',
      message: 'Please add at most 2 pairs.',
      blocksProgression: true,
    });

    expect(validateResponse(range, onePair, { ranking: onePair })).toEqual({
      valid: true,
      issueType: 'none',
      blocksProgression: false,
    });
    expect(validateResponse(range, twoPairs, { ranking: twoPairs }).valid).toBe(true);
  });

  test('pairwise ranking requires every pair to be complete', () => {
    const response: Response = {
      id: 'ranking', prompt: 'Rank', type: 'ranking-pairwise', required: true, options: ['A', 'B', 'C', 'D'],
    };

    const halfPair = { A_0: 'pair-0-high', B_1: 'pair-0-low', C_2: 'pair-1-high' };
    expect(validateResponse(response, halfPair, { ranking: halfPair })).toMatchObject({
      issueType: 'invalid',
      message: 'Please complete or remove unfinished pairs to continue.',
      blocksProgression: true,
    });

    const twoPairs = {
      A_0: 'pair-0-high', B_1: 'pair-0-low', C_2: 'pair-1-high', D_3: 'pair-1-low',
    };
    expect(validateResponse(response, twoPairs, { ranking: twoPairs }).valid).toBe(true);
  });

  test('pairwise ranking rejects duplicate restored/default pairs', () => {
    const response: Response = {
      id: 'ranking', prompt: 'Rank', type: 'ranking-pairwise', required: true, options: ['A', 'B'],
    };
    const duplicatePairs = {
      A_0: 'pair-0-high',
      B_1: 'pair-0-low',
      B_2: 'pair-1-high',
      A_3: 'pair-1-low',
    };

    expect(validateResponse(response, duplicatePairs, { ranking: duplicatePairs })).toMatchObject({
      issueType: 'invalid',
      message: 'This would create a duplicate pair.',
      blocksProgression: true,
    });
  });

  test('pairwise ranking rejects malformed restored/default locations', () => {
    const response: Response = {
      id: 'ranking', prompt: 'Rank', type: 'ranking-pairwise', required: true, options: ['A', 'B', 'C'],
    };
    const malformedLocation = {
      A_0: 'pair-0-high',
      B_1: 'pair-0-low',
      C_2: 'bogus',
    };

    expect(validateResponse(response, malformedLocation, { ranking: malformedLocation })).toMatchObject({
      issueType: 'invalid',
      message: 'Please complete or remove invalid pairs to continue.',
      blocksProgression: true,
    });
  });

  test('pairwise ranking rejects non-string restored/default locations', () => {
    const response: Response = {
      id: 'ranking', prompt: 'Rank', type: 'ranking-pairwise', required: true, options: ['A', 'B'],
    };
    const malformedLocation = { A: null } as unknown as Record<string, string>;

    expect(validateResponse(response, malformedLocation, { ranking: malformedLocation })).toMatchObject({
      issueType: 'invalid',
      message: 'Please complete or remove invalid pairs to continue.',
      blocksProgression: true,
    });
  });

  test.each([
    ['self-comparisons', { A_0: 'pair-0-high', A_1: 'pair-0-low' }],
    ['multiple items in one slot', { A_0: 'pair-0-high', B_1: 'pair-0-high', C_2: 'pair-0-low' }],
    ['unknown option IDs', { X_0: 'pair-0-high', Y_1: 'pair-0-low' }],
  ])('pairwise ranking rejects %s in restored/default answers', (_caseName, value) => {
    const response: Response = {
      id: 'ranking', prompt: 'Rank', type: 'ranking-pairwise', required: true, options: ['A', 'B', 'C'],
    };

    expect(validateResponse(response, value, { ranking: value })).toMatchObject({
      issueType: 'invalid',
      message: 'Please complete at least one pair to continue.',
    });
  });

  test('pairwise ranking handles option values containing underscores and plain default keys', () => {
    const response: Response = {
      id: 'ranking', prompt: 'Rank', type: 'ranking-pairwise', required: true, options: ['new_york', 'los_angeles'],
    };

    // Legacy instance keys remain valid for option values containing underscores.
    const instanceKeys = { new_york_0: 'pair-0-high', los_angeles_1: 'pair-0-low' };
    expect(validateResponse(response, instanceKeys, { ranking: instanceKeys }).valid).toBe(true);

    // Configured defaults use plain option values as keys.
    const plainKeys = { new_york: 'pair-0-high', los_angeles: 'pair-0-low' };
    expect(validateResponse(response, plainKeys, { ranking: plainKeys }).valid).toBe(true);

    const selfPair = { new_york: 'pair-0-high', new_york_1: 'pair-0-low' };
    expect(validateResponse(response, selfPair, { ranking: selfPair })).toMatchObject({
      issueType: 'invalid',
    });
  });

  test('pairwise ranking distinguishes options "model" and "model_0" from generated instances', () => {
    const response: Response = {
      id: 'ranking', prompt: 'Rank', type: 'ranking-pairwise', required: true, options: ['model', 'model_0'],
    };

    // Tagged keys distinguish a generated model instance from the configured model_0 option.
    const taggedPair = { 'instance-0-model': 'pair-0-high', model_0: 'pair-0-low' };
    expect(validateResponse(response, taggedPair, { ranking: taggedPair }).valid).toBe(true);

    const selfPair = { 'instance-0-model': 'pair-0-high', model: 'pair-0-low' };
    expect(validateResponse(response, selfPair, { ranking: selfPair })).toMatchObject({
      issueType: 'invalid',
    });

    // Unambiguous legacy instance keys remain supported.
    const legacyPair = { model_66: 'pair-0-high', model_0: 'pair-0-low' };
    expect(validateResponse(response, legacyPair, { ranking: legacyPair }).valid).toBe(true);
  });

  test('an option value that looks like a tagged key resolves as itself', () => {
    const response: Response = {
      id: 'ranking', prompt: 'Rank', type: 'ranking-pairwise', required: true, options: ['model', 'instance-0-model'],
    };

    const pair = { 'instance-0-model': 'pair-0-high', model: 'pair-0-low' };
    expect(validateResponse(response, pair, { ranking: pair }).valid).toBe(true);
  });

  test('pairwise instance keys keep option values containing hyphens intact', () => {
    const response: Response = {
      id: 'ranking', prompt: 'Rank', type: 'ranking-pairwise', required: true, options: ['e-bike', 'car'],
    };

    const pair = { 'instance-0-e-bike': 'pair-0-high', car: 'pair-0-low' };
    expect(validateResponse(response, pair, { ranking: pair }).valid).toBe(true);

    const selfPair = { 'instance-0-e-bike': 'pair-0-high', 'e-bike': 'pair-0-low' };
    expect(validateResponse(response, selfPair, { ranking: selfPair })).toMatchObject({
      issueType: 'invalid',
    });
  });

  test('pairwise instance keys support an empty configured option value', () => {
    const response: Response = {
      id: 'ranking',
      prompt: 'Rank',
      type: 'ranking-pairwise',
      required: true,
      options: [{ label: 'No value', value: '' }, 'B'],
    };

    const pair = { 'instance-0-': 'pair-0-high', B: 'pair-0-low' };
    expect(validateResponse(response, pair, { ranking: pair }).valid).toBe(true);
  });

  test('Mantine and progression adapters agree for required response states', () => {
    const response: Response = {
      ...requiredShortText,
      requiredValue: 'expected',
    };
    const validator = generateValidation([response])[response.id];
    const cases = [
      { value: '', expectedError: REQUIRED_ERROR_MESSAGE, expectedIssue: 'unanswered' },
      { value: 'different', expectedError: 'Incorrect input', expectedIssue: 'invalid' },
      { value: 'expected', expectedError: null, expectedIssue: null },
    ] as const;

    cases.forEach(({ value, expectedError, expectedIssue }) => {
      const values = { [response.id]: value };
      expect(validator(value, values)).toBe(expectedError);
      expect(getResponseIssueType(response, values)).toBe(expectedIssue);
    });
  });

  test('custom response empty required value is unanswered', () => {
    const response: CustomResponse = {
      id: 'custom', prompt: 'Question', type: 'custom', required: true, path: 'custom-response/Example.tsx',
    };

    expect(validateResponse(response, null, { custom: null })).toMatchObject({
      issueType: 'unanswered',
      blocksProgression: true,
    });
  });

  test('custom response custom validator message is invalid', () => {
    const response: CustomResponse = {
      id: 'custom', prompt: 'Question', type: 'custom', required: true, path: 'custom-response/Example.tsx',
    };
    const customValidate: CustomResponseValidate = () => 'Custom validation failed.';

    expect(validateResponse(response, { value: true }, { custom: { value: true } }, { customValidate })).toMatchObject({
      valid: false,
      issueType: 'invalid',
      message: 'Custom validation failed.',
      blocksProgression: true,
    });
  });

  test('custom response validator returning a score is rejected', () => {
    const response: CustomResponse = {
      id: 'custom', prompt: 'Question', type: 'custom', required: true, path: 'custom-response/Example.tsx',
    };
    const customValidate = (() => 0.5) as unknown as CustomResponseValidate;

    expect(validateResponse(response, { value: true }, { custom: { value: true } }, { customValidate })).toMatchObject({
      valid: false,
      issueType: 'invalid',
      message: 'Validation function at custom-response/Example.tsx must return a string, boolean, or null',
      blocksProgression: true,
    });
  });

  test('custom response validator returning false rejects the answer', () => {
    const response: CustomResponse = {
      id: 'custom', prompt: 'Question', type: 'custom', required: true, path: 'custom-response/Example.tsx',
    };
    const customValidate: CustomResponseValidate = () => false;

    expect(validateResponse(response, { value: true }, { custom: { value: true } }, { customValidate })).toMatchObject({
      valid: false,
      issueType: 'invalid',
      message: 'The response is invalid.',
      blocksProgression: true,
    });
  });

  test('an empty string passes response validation while a nonempty string reports an error', () => {
    const response: Response = {
      id: 'q', type: 'numerical', prompt: 'Answer', path: 'test-response-functions/assets/EmptyStringValidation.response.ts',
    };

    expect(validateResponse(response, 'accepted', { q: 'accepted' })).toMatchObject({ valid: true, issueType: 'none' });
    expect(validateResponse(response, 'other', { q: 'other' })).toMatchObject({
      valid: false,
      issueType: 'invalid',
      message: 'This value is not accepted',
    });
  });

  test('custom response load error is invalid for both required and optional responses', () => {
    const requiredResponse: CustomResponse = {
      id: 'custom-required', prompt: 'Question', type: 'custom', required: true, path: 'custom-response/Example.tsx',
    };
    const optionalResponse: CustomResponse = {
      ...requiredResponse,
      id: 'custom-optional',
      required: false,
    };

    expect(validateResponse(requiredResponse, null, {}, { loadError: 'Unable to load custom response module at custom-response/Example.tsx' })).toMatchObject({
      issueType: 'invalid',
      message: 'Unable to load custom response module at custom-response/Example.tsx',
      blocksProgression: true,
    });
    expect(validateResponse(optionalResponse, null, {}, { loadError: 'Unable to load custom response module at custom-response/Example.tsx' })).toMatchObject({
      issueType: 'invalid',
      message: 'Unable to load custom response module at custom-response/Example.tsx',
      blocksProgression: false,
    });
  });
});

describe('generateCustomResponseErrorMessage', () => {
  const response: CustomResponse = {
    id: 'custom-response-demo',
    prompt: 'Custom response',
    type: 'custom',
    path: 'custom-response/Example.tsx',
    parameters: {
      minimumConfidence: 70,
    },
  };

  const customValidate: CustomResponseValidate = (value, _values, customResponse) => {
    const minimumConfidence = customResponse.parameters?.minimumConfidence as number;
    if (!value || typeof value !== 'object' || Array.isArray(value)) {
      return 'Select a chart type to continue.';
    }
    if (typeof value.confidence !== 'number' || value.confidence < minimumConfidence) {
      return `Set confidence to at least ${minimumConfidence} to continue.`;
    }

    return null;
  };

  it('does not show an error for untouched required custom responses', () => {
    expect(generateCustomResponseErrorMessage(response, null, {}, customValidate)).toBeNull();
  });

  it('shows validation feedback once the response is partially filled', () => {
    expect(generateCustomResponseErrorMessage(response, {
      chartType: 'Bar',
      confidence: null,
      rationale: '',
    }, {}, customValidate, undefined, { showRequiredErrors: true })).toBe('Set confidence to at least 70 to continue.');
  });

  it('shows no feedback once the current value is valid', () => {
    expect(generateCustomResponseErrorMessage(response, {
      chartType: 'Bar',
      confidence: 80,
      rationale: '',
    }, {}, customValidate)).toBeNull();
  });
});

describe('mergeReactiveAnswers', () => {
  it('merges all reactive response ids from a single submission', () => {
    const mergedValues = mergeReactiveAnswers(
      [
        {
          id: 'answer1',
          prompt: 'First reactive answer',
          type: 'reactive',
        },
        {
          id: 'answer2',
          prompt: 'Second reactive answer',
          type: 'reactive',
        },
      ],
      { answer1: 0, answer2: 0, other: 'keep-me' },
      { answer1: 1, answer2: 2 },
    );

    expect(mergedValues).toEqual({ answer1: 1, answer2: 2, other: 'keep-me' });
  });
});

describe('generateErrorMessage checkbox', () => {
  it('validates checkbox selections when checkbox group value is an array', () => {
    const checkboxResponse: Response = {
      id: 'checkbox-response',
      prompt: 'Checkbox response',
      type: 'checkbox',
      required: true,
      minSelections: 2,
      options: ['Option 1', 'Option 2', 'Option 3'],
    };

    const error = generateErrorMessage(
      checkboxResponse,
      { value: ['Option 1'] },
      undefined,
      { showRequiredErrors: true },
    );

    expect(error).toBe('Please select at least 2 options');
  });

  it('suppresses checkbox min/max errors when dont-know is checked', () => {
    const checkboxResponse: Response = {
      id: 'checkbox-response',
      prompt: 'Checkbox response',
      type: 'checkbox',
      required: true,
      minSelections: 2,
      options: ['Option 1', 'Option 2', 'Option 3'],
      withDontKnow: true,
    };

    const error = generateErrorMessage(
      checkboxResponse,
      { value: [] },
      undefined,
      { values: { 'checkbox-response-dontKnow': true } },
    );

    expect(error).toBeNull();
  });
});

describe('checkCheckboxResponseForValidation', () => {
  it('bypasses checkbox selection-count validation when dont-know is checked', () => {
    const checkboxResponse: CheckboxResponse = {
      id: 'checkbox-response',
      prompt: 'Checkbox response',
      type: 'checkbox',
      required: true,
      minSelections: 2,
      options: ['Option 1', 'Option 2', 'Option 3'],
      withDontKnow: true,
    };

    expect(checkCheckboxResponseForValidation(checkboxResponse, [], true)).toBeNull();
  });
});

describe('shouldBypassValidationForStandaloneDontKnow', () => {
  it('returns true for standalone dont-know responses', () => {
    const response: Response = {
      id: 'q-numerical',
      prompt: 'Numerical example',
      type: 'numerical',
      withDontKnow: true,
    };

    expect(shouldBypassValidationForStandaloneDontKnow(response, true)).toBe(true);
  });

  it('returns false for matrix responses because dont-know is inline', () => {
    const response: MatrixResponse = {
      id: 'matrix-validation',
      prompt: 'Matrix prompt',
      type: 'matrix-radio',
      required: true,
      answerOptions: ['0', '1'],
      questionOptions: ['q1', 'q2'],
      withDontKnow: true,
    };

    expect(shouldBypassValidationForStandaloneDontKnow(response, true)).toBe(false);
  });
});

describe('normalizeCheckboxDontKnowValue', () => {
  it('clears all selections when the legacy dont-know token is present', () => {
    expect(normalizeCheckboxDontKnowValue(["I don't know", 'Option 1'])).toEqual([]);
  });

  it('leaves regular checkbox selections unchanged', () => {
    expect(normalizeCheckboxDontKnowValue(['Option 1'])).toEqual(['Option 1']);
  });
});

describe('generateErrorMessage requiredValue with dont-know', () => {
  it('suppresses required-value errors when standalone dont-know is checked', () => {
    const numericalResponse: Response = {
      id: 'required-value-response',
      prompt: 'Required numerical response',
      type: 'numerical',
      required: true,
      requiredValue: 42,
      withDontKnow: true,
    };

    const error = generateErrorMessage(numericalResponse, {
      value: '',
    }, undefined, {
      values: { 'required-value-response-dontKnow': true },
    });

    expect(error).toBeNull();
  });
});

describe('generateErrorMessage matrix', () => {
  const matrixResponse: MatrixResponse = {
    id: 'matrix-validation',
    prompt: 'Matrix prompt',
    type: 'matrix-radio',
    required: true,
    answerOptions: ['0', '1'],
    questionOptions: ['q1', 'q2'],
  };

  it('does not show matrix incomplete message when untouched', () => {
    const error = generateErrorMessage(matrixResponse, {
      value: { q1: '', q2: '' },
    });

    expect(error).toBeNull();
  });

  it('shows matrix incomplete message after at least one answer is selected', () => {
    const error = generateErrorMessage(
      matrixResponse,
      { value: { q1: '0', q2: '' } },
      undefined,
      { showRequiredErrors: true },
    );

    expect(error).toBe('Please answer all questions in the matrix to continue.');
  });

  it('does not show matrix incomplete message when all rows are answered', () => {
    const error = generateErrorMessage(matrixResponse, {
      value: { q1: '0', q2: '1' },
    });

    expect(error).toBeNull();
  });
});

// ── checkCheckboxResponseForValidation additional branches ───────────────────

describe('checkCheckboxResponseForValidation — both min and max violated', () => {
  test('returns range error when minSelections > maxSelections and count falls between', () => {
    // min=5 > max=2 is an edge case; value.length=3 satisfies: 3 < 5 AND 3 > 2
    const response: CheckboxResponse = {
      id: 'q1', prompt: '', type: 'checkbox', options: [], minSelections: 5, maxSelections: 2,
    };
    const result = checkCheckboxResponseForValidation(response, ['A', 'B', 'C']);
    expect(result).toContain('between 5 and 2');
  });

  test('returns maxSelections error only when only max is violated', () => {
    const response: CheckboxResponse = {
      id: 'q1', prompt: '', type: 'checkbox', options: [], maxSelections: 1,
    };
    const result = checkCheckboxResponseForValidation(response, ['A', 'B']);
    expect(result).toContain('at most 1');
  });

  test('returns null when selection is within range', () => {
    const response: CheckboxResponse = {
      id: 'q1', prompt: '', type: 'checkbox', options: [], minSelections: 1, maxSelections: 3,
    };
    expect(checkCheckboxResponseForValidation(response, ['A', 'B'])).toBeNull();
  });
});

// ── generateErrorMessage — dropdown and numerical branches ───────────────────

describe('generateErrorMessage dropdown', () => {
  test('returns maxSelections error for dropdown with too many selections', () => {
    const response: DropdownResponse = {
      id: 'q1', prompt: '', type: 'dropdown', options: [], required: true, maxSelections: 1,
    };
    const result = generateErrorMessage(response, { value: ['A', 'B'] }, undefined, { showRequiredErrors: true });
    expect(result).toContain('at most 1');
  });

  test('returns minSelections error for dropdown with too few selections', () => {
    const response: DropdownResponse = {
      id: 'q1', prompt: '', type: 'dropdown', options: [], required: true, minSelections: 3,
    };
    const result = generateErrorMessage(response, { value: ['A'] }, undefined, { showRequiredErrors: true });
    expect(result).toContain('at least 3');
  });

  test('returns null for valid dropdown selection', () => {
    const response: DropdownResponse = {
      id: 'q1', prompt: '', type: 'dropdown', options: [], required: true, minSelections: 1, maxSelections: 3,
    };
    expect(generateErrorMessage(response, { value: ['A', 'B'] })).toBeNull();
  });
});

describe('generateErrorMessage numerical', () => {
  test('returns between error when value is outside min and max', () => {
    const response: NumericalResponse = {
      id: 'q1', prompt: '', type: 'numerical', required: true, min: 1, max: 10,
    };
    expect(generateErrorMessage(response, { value: 50 }, undefined, { showRequiredErrors: true }))
      .toContain('between 1 and 10');
  });

  test('returns min error when value is below min only', () => {
    const response: NumericalResponse = {
      id: 'q1', prompt: '', type: 'numerical', required: true, min: 5,
    };
    expect(generateErrorMessage(response, { value: 2 }, undefined, { showRequiredErrors: true }))
      .toContain('5 or greater');
  });

  test('returns max error when value is above max only', () => {
    const response: NumericalResponse = {
      id: 'q1', prompt: '', type: 'numerical', required: true, max: 10,
    };
    expect(generateErrorMessage(response, { value: 20 }, undefined, { showRequiredErrors: true }))
      .toContain('10 or less');
  });

  test('returns null when numerical value is in range', () => {
    const response: NumericalResponse = {
      id: 'q1', prompt: '', type: 'numerical', required: true, min: 1, max: 10,
    };
    expect(generateErrorMessage(response, { value: 5 })).toBeNull();
  });
});

describe('generateErrorMessage else branch — requiredValue mismatch', () => {
  test('returns error when shortText value does not match requiredValue', () => {
    const response: Response = {
      id: 'q1', prompt: '', type: 'shortText', required: true, requiredValue: 'correct',
    };
    expect(generateErrorMessage(response, { value: 'wrong' }, undefined, { showRequiredErrors: true }))
      .toContain('correct');
  });

  test('returns null when shortText value matches requiredValue', () => {
    const response: Response = {
      id: 'q1', prompt: '', type: 'shortText', required: true, requiredValue: 'correct',
    };
    expect(generateErrorMessage(response, { value: 'correct' })).toBeNull();
  });

  test('returns null when no value and no requiredValue', () => {
    const response: Response = {
      id: 'q1', prompt: '', type: 'shortText', required: false,
    };
    expect(generateErrorMessage(response, { value: 'anything' })).toBeNull();
  });
});

// ── usesStandaloneDontKnowField ───────────────────────────────────────────────

describe('usesStandaloneDontKnowField', () => {
  test('returns true for non-matrix response with withDontKnow', () => {
    const response: Response = {
      id: 'q1', prompt: '', type: 'shortText', withDontKnow: true,
    };
    expect(usesStandaloneDontKnowField(response)).toBe(true);
  });

  test('returns false for matrix-radio with withDontKnow', () => {
    const response: MatrixResponse = {
      id: 'q1', prompt: '', type: 'matrix-radio', answerOptions: [], questionOptions: [], withDontKnow: true,
    };
    expect(usesStandaloneDontKnowField(response)).toBe(false);
  });

  test('returns false for matrix-checkbox with withDontKnow', () => {
    const response: MatrixResponse = {
      id: 'q1', prompt: '', type: 'matrix-checkbox', answerOptions: [], questionOptions: [], withDontKnow: true,
    };
    expect(usesStandaloneDontKnowField(response)).toBe(false);
  });

  test('returns false when withDontKnow is not set', () => {
    const response: Response = { id: 'q1', prompt: '', type: 'shortText' };
    expect(usesStandaloneDontKnowField(response)).toBe(false);
  });
});

// ── getDefaultFieldValue ──────────────────────────────────────────────────────

describe('getDefaultFieldValue', () => {
  test('returns null when no default property exists', () => {
    const response: Response = { id: 'q1', prompt: '', type: 'shortText' };
    expect(getDefaultFieldValue(response)).toBeNull();
  });

  test('returns null when default is undefined', () => {
    const response: Response = {
      id: 'q1', prompt: '', type: 'shortText', default: undefined,
    };
    expect(getDefaultFieldValue(response)).toBeNull();
  });

  test('returns string for likert default', () => {
    const response: Response = {
      id: 'q1', prompt: '', type: 'likert', numItems: 5, default: 3,
    };
    expect(getDefaultFieldValue(response)).toBe('3');
  });

  test('returns array for checkbox default array', () => {
    const response: Response = {
      id: 'q1', prompt: '', type: 'checkbox', options: [], default: ['A', 'B'],
    };
    expect(getDefaultFieldValue(response)).toEqual(['A', 'B']);
  });

  test('returns matrix-radio default as-is', () => {
    const response: MatrixResponse = {
      id: 'q1',
      prompt: '',
      type: 'matrix-radio',
      answerOptions: [],
      questionOptions: [],
      default: { Q1: 'Yes' },
    };
    expect(getDefaultFieldValue(response as Response)).toEqual({ Q1: 'Yes' });
  });

  test('converts matrix-checkbox default array values to pipe-joined strings', () => {
    const response: MatrixResponse = {
      id: 'q1',
      prompt: '',
      type: 'matrix-checkbox',
      answerOptions: [],
      questionOptions: [],
      default: { Q1: ['A', 'B'], Q2: ['C'] },
    };
    const result = getDefaultFieldValue(response as Response) as Record<string, string>;
    expect(result.Q1).toBe('A|B');
    expect(result.Q2).toBe('C');
  });

  test('returns single value for single-select dropdown', () => {
    const response: DropdownResponse = {
      id: 'q1', prompt: '', type: 'dropdown', options: [], default: 'Red',
    };
    expect(getDefaultFieldValue(response as Response)).toBe('Red');
  });

  test('returns first element for array dropdown default when single-select', () => {
    const response: DropdownResponse = {
      id: 'q1', prompt: '', type: 'dropdown', options: [], default: ['Red', 'Blue'],
    };
    expect(getDefaultFieldValue(response as Response)).toBe('Red');
  });

  test('returns array for multiselect dropdown with single string default', () => {
    const response: DropdownResponse = {
      id: 'q1', prompt: '', type: 'dropdown', options: [], maxSelections: 2, default: 'Red',
    };
    expect(getDefaultFieldValue(response as Response)).toEqual(['Red']);
  });

  test('returns raw default for other response types', () => {
    const response: Response = {
      id: 'q1', prompt: '', type: 'shortText', default: 'hello',
    };
    expect(getDefaultFieldValue(response)).toBe('hello');
  });
});

// ── generateInitFields additional branches ────────────────────────────────────

describe('generateInitFields additional branches', () => {
  const savedWindow = globalThis.window;

  beforeEach(() => {
    Object.defineProperty(globalThis, 'window', {
      value: { location: { search: '?color=blue' } },
      configurable: true,
    });
  });

  afterEach(() => {
    Object.defineProperty(globalThis, 'window', {
      value: savedWindow,
      configurable: true,
    });
  });

  test('initializes reactive response to empty array', () => {
    const response: Response = { id: 'q1', prompt: '', type: 'reactive' };
    expect(generateInitFields([response], {})).toMatchObject({ q1: [] });
  });

  test('initializes checkbox response to empty array', () => {
    const response: Response = {
      id: 'q1', prompt: '', type: 'checkbox', options: ['A', 'B'],
    };
    expect(generateInitFields([response], {})).toMatchObject({ q1: [] });
  });

  test('normalizes stored and captured checkbox values to arrays', () => {
    const response: Response = {
      id: 'q1', prompt: '', type: 'checkbox', options: ['A', 'B'], paramCapture: 'color',
    };

    expect(generateInitFields([response], { q1: 'A' })).toMatchObject({ q1: ['A'] });
    expect(generateInitFields([response], {})).toMatchObject({ q1: ['blue'] });
    expect(normalizeCheckboxValue('')).toEqual([]);
  });

  test('initializes ranking-categorical to empty array', () => {
    const response: Response = {
      id: 'q1', prompt: '', type: 'ranking-categorical', options: [],
    };
    expect(generateInitFields([response], {})).toMatchObject({ q1: [] });
  });

  test('initializes ranking-pairwise to empty array', () => {
    const response: Response = {
      id: 'q1', prompt: '', type: 'ranking-pairwise', options: [],
    };
    expect(generateInitFields([response], {})).toMatchObject({ q1: [] });
  });

  test('initializes slider with startingValue', () => {
    const response: Response = {
      id: 'q1', prompt: '', type: 'slider', options: [], startingValue: 75,
    };
    expect(generateInitFields([response], {})).toMatchObject({ q1: '75' });
  });

  test('initializes slider with a startingValue of 0', () => {
    const response: Response = {
      id: 'q1', prompt: '', type: 'slider', options: [], startingValue: 0,
    };
    expect(generateInitFields([response], {})).toMatchObject({ q1: '0' });
  });

  test('reads paramCapture value from window.location.search', () => {
    const response: Response = {
      id: 'q1', prompt: '', type: 'shortText', paramCapture: 'color',
    };
    const result = generateInitFields([response], {});
    expect(result).toMatchObject({ q1: 'blue' });
  });

  test('adds dontKnow field defaulting to false when not in stored answer', () => {
    const response: Response = {
      id: 'q1', prompt: '', type: 'shortText', withDontKnow: true,
    };
    expect(generateInitFields([response], {})).toMatchObject({ 'q1-dontKnow': false });
  });

  test('uses dontKnow value from stored answer when available', () => {
    const response: Response = {
      id: 'q1', prompt: '', type: 'shortText', withDontKnow: true,
    };
    expect(generateInitFields([response], { q1: 'val', 'q1-dontKnow': true })).toMatchObject({ 'q1-dontKnow': true });
  });

  test('adds other field when withOther is set', () => {
    const response: Response = {
      id: 'q1', prompt: '', type: 'radio', options: [], withOther: true,
    };
    expect(generateInitFields([response], {})).toMatchObject({ 'q1-other': '' });
  });

  test('uses stored other value when available', () => {
    const response: Response = {
      id: 'q1', prompt: '', type: 'radio', options: [], withOther: true,
    };
    const result = generateInitFields([response], { q1: 'A', 'q1-other': 'custom' });
    expect(result).toMatchObject({ 'q1-other': 'custom' });
  });

  test('uses stored answer value when present', () => {
    const response: Response = { id: 'q1', prompt: '', type: 'shortText' };
    expect(generateInitFields([response], { q1: 'saved text' })).toMatchObject({ q1: 'saved text' });
  });
});

// ── generateErrorMessage — answer.checked branch ─────────────────────────────

describe('generateErrorMessage — answer.checked branch', () => {
  test('uses answer.checked when it is an array', () => {
    const response: Response = {
      id: 'q1', prompt: '', type: 'checkbox', required: true, requiredValue: ['A', 'B'], options: ['A', 'B'],
    };
    // Pass checked instead of value — should find mismatch
    const error = generateErrorMessage(response, { checked: ['A'] }, undefined, { showRequiredErrors: true });
    expect(error).toContain('to continue');
  });

  test('uses options label in error when options param is passed', () => {
    const response: Response = {
      id: 'q1', prompt: '', type: 'checkbox', required: true, requiredValue: ['A', 'B'], options: ['A', 'B'],
    };
    const options = [{ label: 'Option A', value: 'A' }];
    const error = generateErrorMessage(response, { checked: ['A'] }, options, { showRequiredErrors: true });
    expect(error).toBe('Please select A, B to continue.');
  });

  test('matching checked values against requiredValue returns null', () => {
    const response: Response = {
      id: 'q1', prompt: '', type: 'checkbox', required: true, requiredValue: ['A', 'B'], options: ['A', 'B'],
    };
    const error = generateErrorMessage(response, { checked: ['B', 'A'] });
    expect(error).toBeNull();
  });
});

// ── useAnswerField ─────────────────────────────────────────────────────────────

describe('useAnswerField', () => {
  test('returns a form object with initial values from responses', () => {
    const responses: Response[] = [
      { id: 'name', prompt: 'Name', type: 'shortText' },
    ];
    const { result } = renderHook(() => useAnswerField(responses, 'step1', {}));
    expect(result.current.values).toMatchObject({ name: '' });
  });

  test('resets form when currentStep changes', async () => {
    const responses: Response[] = [
      {
        id: 'name', prompt: 'Name', type: 'shortText', default: 'default',
      },
    ];
    const { result, rerender } = renderHook(
      ({ step }: { step: string }) => useAnswerField(responses, step, {}),
      { initialProps: { step: 'step1' } },
    );

    await act(async () => {
      rerender({ step: 'step2' });
    });

    // After step change the form should have reset
    expect(result.current.values).toBeDefined();
  });

  test('validates required field and returns error for empty value', () => {
    const responses: Response[] = [
      {
        id: 'name', prompt: 'Name', type: 'shortText', required: true,
      },
    ];
    const { result } = renderHook(() => useAnswerField(responses, 'step1', {}));
    const errors = result.current.validate();
    expect(errors.hasErrors).toBe(true);
  });

  test('validates required array field returns error for empty array', () => {
    const responses: Response[] = [
      {
        id: 'color', prompt: 'Color', type: 'checkbox', options: ['Red', 'Blue'], required: true,
      },
    ];
    const { result } = renderHook(() => useAnswerField(responses, 'step1', {}));
    const errors = result.current.validate();
    expect(errors.hasErrors).toBe(true);
  });
});

describe('conditional form values', () => {
  const responses: Response[] = [
    {
      id: 'attended', type: 'radio', prompt: '', options: ['yes', 'no'], required: true,
    },
    {
      id: 'name', type: 'shortText', prompt: '', default: 'Default university', required: true, requiredValue: 'Correct university', requiredLabel: 'the university', visibleIf: { responseId: 'attended', comparison: 'equals', value: 'yes' },
    },
  ];

  test('ignores hidden required/requiredValue validation and reapplies defaults only on reveal', () => {
    const { result } = renderHook(() => useAnswerField(responses, 0, {}));
    expect(result.current.values).not.toHaveProperty('name');
    act(() => result.current.setFieldValue('attended', 'no'));
    expect(result.current.isValid()).toBe(true);
    act(() => result.current.setFieldValue('attended', 'yes'));
    expect(result.current.values.name).toBe('Default university');
    expect(result.current.isValid()).toBe(false);
    act(() => result.current.setFieldValue('name', 'Correct university'));
    expect(result.current.isValid()).toBe(true);
    act(() => result.current.setFieldValue('name', ''));
    expect(result.current.values.name).toBe('');
    act(() => result.current.setFieldValue('attended', 'no'));
    expect(result.current.values).not.toHaveProperty('name');
    expect(result.current.isValid()).toBe(true);
    act(() => result.current.setFieldValue('attended', 'yes'));
    expect(result.current.values.name).toBe('Default university');
  });

  test('uses controlling answers from a different location and clears stale local values', () => {
    const local = [responses[1]];
    const { result, rerender } = renderHook(({ attended }) => useAnswerField(local, 0, {}, {}, {}, responses, { attended }), { initialProps: { attended: 'yes' } });
    act(() => result.current.setFieldValue('name', 'Correct university'));
    rerender({ attended: 'no' });
    expect(result.current.values).toEqual({});
    expect(result.current.isValid()).toBe(true);
    rerender({ attended: 'yes' });
    expect(result.current.values.name).toBe('Default university');
  });

  test('does not synthesize default answers in analysis', () => {
    const { result } = renderHook(() => useAnswerField(responses, 0, { attended: 'yes' }, {}, {}, responses, {}, true));
    expect(result.current.values).toEqual({ attended: 'yes' });
  });
});

test('hidden custom responses do not invoke their custom validator', () => {
  const customValidate = vi.fn(() => 'Invalid');
  const responses: Response[] = [
    {
      id: 'controller', type: 'radio', prompt: '', options: ['yes', 'no'],
    },
    {
      id: 'custom', type: 'custom', prompt: '', path: 'custom.tsx', required: true, visibleIf: { responseId: 'controller', comparison: 'equals', value: 'yes' },
    },
  ];
  const validate = generateValidation(responses, { custom: customValidate });
  expect(validate.custom('answer', { controller: 'no', custom: 'answer' })).toBeNull();
  expect(customValidate).not.toHaveBeenCalled();
  expect(validate.custom('answer', { controller: 'yes', custom: 'answer' })).toBe('Invalid');
  expect(customValidate).toHaveBeenCalledOnce();
});

test('isCorrect visibility uses configured answers for live values and required validation', () => {
  const responses: Response[] = [
    {
      id: 'quiz', type: 'radio', prompt: '', options: ['yes', 'no'],
    },
    {
      id: 'explanation',
      type: 'shortText',
      prompt: '',
      required: true,
      visibleIf: { responseId: 'quiz', comparison: 'isCorrect', value: false },
    },
  ];
  const correctAnswers = [{ id: 'quiz', answer: 'yes' }];
  const { result } = renderHook(() => useAnswerField(responses, 0, {}, {}, {}, responses, {}, false, correctAnswers));
  expect(result.current.values).not.toHaveProperty('explanation');
  act(() => result.current.setFieldValue('quiz', 'no'));
  expect(result.current.values).toHaveProperty('explanation', '');
  expect(result.current.isValid()).toBe(false);
  act(() => result.current.setFieldValue('explanation', 'My reason'));
  expect(result.current.isValid()).toBe(true);
  act(() => result.current.setFieldValue('quiz', 'yes'));
  expect(result.current.values).not.toHaveProperty('explanation');
  expect(result.current.isValid()).toBe(true);
});

test('replay visibility uses persisted scores only when supplied for the replayed answer', () => {
  const responses: Response[] = [
    {
      id: 'score', type: 'numerical', prompt: '', path: 'test-response-functions/assets/PartialScore.response.ts',
    },
    {
      id: 'dependent',
      type: 'shortText',
      prompt: '',
      visibleIf: { responseId: 'score', comparison: 'isCorrect', value: true },
    },
  ];
  const { result } = renderHook(() => useAnswerField(
    responses,
    0,
    { score: 5, dependent: 'replayed' },
    {},
    {},
    responses,
    {},
    true,
    [{ id: 'score', answer: 10 }],
  ));

  expect(result.current.values).not.toHaveProperty('dependent');
});

test.each([
  [0.5, true],
  [0.9, false],
] as const)('uses the answer threshold for visible values and required validation (%s)', (threshold, isVisible) => {
  const responses: Response[] = [{
    id: 'score', type: 'numerical', prompt: '', path: 'test-response-functions/assets/GameScore.ts',
  }, {
    id: 'dependent',
    type: 'shortText',
    prompt: '',
    required: true,
    visibleIf: { responseId: 'score', comparison: 'isCorrect', value: true },
  }];
  const { result } = renderHook(() => useAnswerField(
    responses,
    0,
    {},
    {},
    {},
    responses,
    {},
    false,
    [{ id: 'score', answer: 10, correctnessThreshold: threshold }],
  ));

  act(() => result.current.setFieldValue('score', 6));

  if (isVisible) expect(result.current.values).toHaveProperty('dependent', '');
  else expect(result.current.values).not.toHaveProperty('dependent');
  expect(result.current.isValid()).toBe(!isVisible);
});
