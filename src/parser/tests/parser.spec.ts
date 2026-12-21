import {
  afterEach, beforeEach, describe, expect, test, vi,
} from 'vitest';
import { readFileSync } from 'node:fs';
import {
  ButtonsResponse, ComponentBlock, Factor, IndividualComponent, StudyConfig,
} from '../types';
import { parseGlobalConfig, parseStudyConfig } from '../parser';
import { unresolvedNumericalAnswers } from '../factorCorrectAnswers';
import { materializeParticipantConfig } from '../libraryParser';
import { isDynamicBlock, isFactorBlock } from '../utils';
import { generateSequenceArray } from '../../utils/handleRandomSequences';
import { resolveResponseVisibility } from '../../utils/responseVisibility';
import { getSequenceFlatMap } from '../../utils/getSequenceFlatMap';
import { getStudyModuleStatus } from '../../utils/studyModules';
import { DeferredModuleLoadError } from '../../utils/deferredModules';
import type * as DeferredModules from '../../utils/deferredModules';
import { makeStudyConfig as makeTestStudyConfig } from '../../tests/utils';

import { scoreResponseAnswer } from '../../utils/correctAnswer';
import { studyComponentToIndividualComponent } from '../../utils/handleComponentInheritance';
import { studyStoreCreator } from '../../store/store';

const yamlLoader = vi.hoisted(() => ({ calls: 0, failure: null as unknown }));

vi.mock('../../utils/deferredModules', async (importOriginal) => {
  const actual = await importOriginal<typeof DeferredModules>();
  return {
    ...actual,
    loadYaml: () => {
      yamlLoader.calls += 1;
      return yamlLoader.failure ? Promise.reject(yamlLoader.failure) : actual.loadYaml();
    },
  };
});

global.fetch = vi.fn();

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

function mockFetchText(body: string) {
  return { text: () => Promise.resolve(body) } as Response;
}

function isComponentBlock(value: unknown): value is ComponentBlock {
  return typeof value === 'object'
    && value !== null
    && 'components' in value
    && !isDynamicBlock(value as StudyConfig['sequence'])
    && !isFactorBlock(value as StudyConfig['sequence']);
}

describe('Global config tabs', () => {
  function makeGlobalConfig(tabs?: unknown, tab?: unknown) {
    return {
      $schema: '',
      tabs,
      configs: { demo: { path: 'demo/config.json', tab } },
      configsList: ['demo'],
    };
  }

  function expectConfigError(config: unknown, message: string) {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      expect(() => parseGlobalConfig(JSON.stringify(config))).toThrow(message);
      expect(consoleError).toHaveBeenCalledWith('Global config parsing errors', expect.any(Array));
    } finally {
      consoleError.mockRestore();
    }
  }

  test('preserves configured tab labels, descriptions, order, and study assignments', () => {
    const config = makeGlobalConfig([
      { label: 'Examples', description: 'Example studies.' },
      { label: 'Demo Studies', description: '' },
      { label: 'Tutorials' },
    ], 'Demo Studies');

    expect(parseGlobalConfig(JSON.stringify(config))).toEqual(config);
  });

  test('accepts a landing page introduction path', () => {
    const config = { ...makeGlobalConfig(), introductionPath: 'revisitAssets/introduction.md' };

    expect(parseGlobalConfig(JSON.stringify(config))).toEqual(config);
  });

  test('rejects a non-string landing page introduction path', () => {
    expectConfigError({ ...makeGlobalConfig(), introductionPath: 5 }, '/introductionPath: must be string');
  });

  test('accepts groups within a tab and studies assigned to them', () => {
    const config = {
      ...makeGlobalConfig([{ label: 'Demos', groups: [{ label: 'Stimuli', description: 'Shown things.' }, { label: 'Responses' }] }], 'Demos'),
      configs: { demo: { path: 'demo/config.json', tab: 'Demos', group: 'Stimuli' } },
    };

    expect(parseGlobalConfig(JSON.stringify(config))).toEqual(config);
  });

  test('rejects a study group that its tab does not define', () => {
    const config = {
      ...makeGlobalConfig([{ label: 'Demos', groups: [{ label: 'Stimuli' }] }, { label: 'Other tab', groups: [{ label: 'Responses' }] }], 'Demos'),
      configs: { demo: { path: 'demo/config.json', tab: 'Demos', group: 'Responses' } },
    };

    expectConfigError(config, '/configs/demo/group: Config "demo" references undefined group "Responses" in tab "Demos"');
  });

  test('rejects groups on studies in the default tab when it defines none', () => {
    const config = { ...makeGlobalConfig(), configs: { demo: { path: 'demo/config.json', group: 'Stimuli' } } };

    expectConfigError(config, 'references undefined group "Stimuli" in tab "Studies"');
  });

  test.each([
    [[{ label: ' ' }], '/tabs/0/groups/0/label: Group label must not be blank'],
    [[{ label: 'Stimuli' }, { label: 'Stimuli' }], '/tabs/0/groups/1/label: Group label "Stimuli" is duplicated in tab "Demos"'],
  ])('rejects invalid group labels %j', (groups, message) => {
    expectConfigError(makeGlobalConfig([{ label: 'Demos', groups }]), message);
  });

  test.each([undefined, []])('accepts unassigned studies when tabs are %j', (tabs) => {
    const config = makeGlobalConfig(tabs);
    expect(parseGlobalConfig(JSON.stringify(config))).toEqual(config);
  });

  test('accepts unassigned studies alongside configured tabs and an empty study list', () => {
    const config = { ...makeGlobalConfig([{ label: 'Examples' }]), configsList: [] };
    expect(parseGlobalConfig(JSON.stringify(config))).toEqual(config);
  });

  test.each(['__proto__', 'constructor', 'Studies'])('accepts the label %s without reserving names', (label) => {
    const config = makeGlobalConfig([{ label }], label);
    expect(parseGlobalConfig(JSON.stringify(config))).toEqual(config);
  });

  test.each(['Demo Studies', '__proto__'])('rejects duplicate labels: %s', (label) => {
    expectConfigError(makeGlobalConfig([{ label }, { label }]), `/tabs/1/label: Tab label "${label}" is duplicated`);
  });

  test.each(['', ' \t\n '])('rejects blank labels: %j', (label) => {
    expectConfigError(makeGlobalConfig([{ label }]), '/tabs/0/label: Tab label must not be blank');
  });

  test.each(['Missing', '', 'demo studies'])('rejects undefined tab references: %j', (tab) => {
    expectConfigError(makeGlobalConfig([{ label: 'Demo Studies' }], tab), `/configs/demo/tab: Config "demo" references undefined tab "${tab}"`);
  });

  test.each([undefined, []])('rejects a tab assignment when tabs are %j', (tabs) => {
    expectConfigError(makeGlobalConfig(tabs, 'Studies'), 'references undefined tab "Studies"');
  });

  test.each([
    { tabs: null },
    { tabs: {} },
    { tabs: [null] },
    { tabs: [{}] },
    { tabs: [{ label: 12 }] },
    { tabs: [{ label: 'Demos', description: true }] },
    { configs: { demo: { path: 'demo/config.json', tab: [] } } },
    { configs: null },
    { configsList: null },
  ])('reports schema errors without running semantic checks for %j', (invalidFields) => {
    expectConfigError({ ...makeGlobalConfig(), ...invalidFields }, 'There was an issue validating your file global.json');
  });

  test('still rejects configsList entries without a corresponding config', () => {
    expectConfigError({ ...makeGlobalConfig(), configsList: ['missing'] }, '/configsList/0: Config `missing` is not defined in configs object');
  });
});

describe('Study and iframe color mode config parsing', () => {
  function makeStudyConfig(colorMode?: unknown) {
    return {
      $schema: '',
      studyMetadata: {
        title: 'Color Mode Test',
        version: '1.0',
        authors: ['Test'],
        date: '2026-09-16',
        description: 'Validates study color mode options.',
        organizations: ['Test Org'],
      },
      uiConfig: {
        contactEmail: '',
        logoPath: '',
        withProgressBar: true,
        withSidebar: false,
        colorMode,
      },
      components: {
        question: { type: 'questionnaire', response: [] },
      },
      sequence: { order: 'fixed', components: ['question'] },
    };
  }

  test.each(['light', 'dark', 'userPreference'] as const)('accepts and preserves %s', async (colorMode) => {
    const result = await parseStudyConfig(JSON.stringify(makeStudyConfig(colorMode)));

    expect(result.errors).toEqual([]);
    expect(result.uiConfig.colorMode).toBe(colorMode);
  });

  test('accepts existing configs without a color mode', async () => {
    const result = await parseStudyConfig(JSON.stringify(makeStudyConfig()));

    expect(result.errors).toEqual([]);
    expect(result.uiConfig).not.toHaveProperty('colorMode');
  });

  test('accepts requireEntireScreen when screen recording is enabled', async () => {
    const config = makeStudyConfig() as StudyConfig;
    config.uiConfig = { ...config.uiConfig, recordScreen: true, requireEntireScreen: true };
    const result = await parseStudyConfig(JSON.stringify(config));
    expect(result.errors).toEqual([]);
    expect(result.uiConfig.requireEntireScreen).toBe(true);
  });

  test('rejects requireEntireScreen without screen recording', async () => {
    const config = makeStudyConfig() as StudyConfig;
    config.uiConfig = { ...config.uiConfig, requireEntireScreen: true };
    const result = await parseStudyConfig(JSON.stringify(config));
    expect(result.errors).toContainEqual(expect.objectContaining({
      instancePath: '/uiConfig/requireEntireScreen',
      message: 'requireEntireScreen requires uiConfig.recordScreen to be true',
    }));
  });

  test('warns only when button auto-advance is enabled with multiple answerable questions', async () => {
    const config = JSON.parse(JSON.stringify(makeStudyConfig())) as StudyConfig;
    config.components.question.response = [
      {
        id: 'choice', prompt: 'Choose', type: 'buttons', options: ['A', 'B'], autoAdvanceToNextStep: true,
      },
      { id: 'text', prompt: 'Explain', type: 'shortText' },
    ];

    const result = await parseStudyConfig(JSON.stringify(config));
    expect(result.warnings).toContainEqual(expect.objectContaining({
      category: 'response-validation',
      instancePath: '/components/question/response',
      message: expect.stringContaining('multiple answerable questions'),
    }));

    config.components.question.response = config.components.question.response.slice(0, 1);
    const singleResponseResult = await parseStudyConfig(JSON.stringify(config));
    expect(singleResponseResult.warnings.some((warning) => warning.category === 'response-validation')).toBe(false);
  });

  test('does not warn when the only auto-advancing button is hidden', async () => {
    const config = JSON.parse(JSON.stringify(makeStudyConfig())) as StudyConfig;
    config.components.question.response = [
      {
        id: 'hidden-choice', prompt: 'Hidden choice', type: 'buttons', options: ['A', 'B'], hidden: true, autoAdvanceToNextStep: true,
      },
      { id: 'text-one', prompt: 'First question', type: 'shortText' },
      { id: 'text-two', prompt: 'Second question', type: 'shortText' },
    ];

    const result = await parseStudyConfig(JSON.stringify(config));
    expect(result.warnings.some((warning) => warning.category === 'response-validation'
      && warning.instancePath === '/components/question/response')).toBe(false);
  });

  test('accepts locked training and conditional button auto-advance with hidden navigation', async () => {
    const config = makeStudyConfig() as StudyConfig;
    config.globalVariables = { eligible: false };
    const choice: ButtonsResponse = {
      id: 'choice', prompt: 'Choose', type: 'buttons', options: ['A', 'B'], autoAdvanceToNextStep: true,
    };
    const question: IndividualComponent = {
      type: 'questionnaire',
      hideNextButton: true,
      nextOnEnter: false,
      response: [choice],
    };
    config.components = {
      question: {
        ...question,
        hideCheckAnswerButton: true,
        provideFeedback: true,
        trainingAttempts: -1,
        response: [{ ...choice, allowResponseChange: false }],
        correctAnswer: [{ id: 'choice', answer: 'A' }],
      },
      conditional: {
        ...question,
        response: [{
          ...choice, visibleIf: { globalVariable: 'eligible', comparison: 'equals', value: true },
        }],
      },
    };
    config.sequence = { order: 'fixed', components: ['question', 'conditional'] };

    const result = await parseStudyConfig(JSON.stringify(config));
    expect(result.errors).toEqual([]);
    expect(result.warnings).toEqual([]);
  });

  test('test-keymapping includes a one-attempt auto-advancing math quiz', async () => {
    const config = readFileSync('public/test-keymapping/config.json', 'utf8');
    const result = await parseStudyConfig(config);

    expect(result.errors).toEqual([]);
    expect(result.warnings).toContainEqual(expect.objectContaining({
      category: 'response-validation',
      instancePath: '/components/auto-advance-required-validation/response',
    }));
    expect(result.components['auto-advance-math-quiz'] as IndividualComponent).toMatchObject({
      trainingAttempts: 1,
      allowFailedTraining: true,
      provideFeedback: true,
      response: [{
        type: 'buttons',
        autoAdvanceToNextStep: true,
        autoAdvanceDelay: 300,
        allowResponseChange: false,
      }],
      correctAnswer: [{
        id: 'math-response',
        answer: '56',
        feedback: { incorrectText: 'you should have learned that in school' },
      }],
    });
  });

  test.each(['user', 'auto', 'userPreference ', null, true])('rejects invalid color mode %s', async (colorMode) => {
    const result = await parseStudyConfig(JSON.stringify(makeStudyConfig(colorMode)));

    expect(result.errors).toContainEqual(expect.objectContaining({
      instancePath: '/uiConfig/colorMode',
    }));
  });

  function makeWebsiteConfig(colorMode?: unknown) {
    return {
      ...makeStudyConfig(),
      components: {
        website: {
          type: 'website', path: 'demo-html/assets/bar-chart.html', colorMode, response: [],
        },
      },
      sequence: { order: 'fixed', components: ['website'] },
    };
  }

  test.each([
    ['https://example.com/chart.html', 'external websites'],
    ['demo-html/assets/chart.svg', 'not an HTML file'],
  ])('warns when templated inherits the unsupported path %s', async (path, message) => {
    const config = {
      ...makeStudyConfig(),
      baseComponents: { web: { type: 'website', path, response: [] } },
      components: { website: { baseComponent: 'web', templated: true } },
      sequence: { order: 'fixed', components: ['website'] },
    };
    const result = await parseStudyConfig(JSON.stringify(config));

    expect(result.errors).toEqual([]);
    expect(result.warnings).toContainEqual(expect.objectContaining({
      instancePath: '/components/website/path',
      message: expect.stringContaining(message),
    }));
  });

  test.each(['light', 'dark', undefined] as const)('accepts iframe color mode %s', async (colorMode) => {
    const result = await parseStudyConfig(JSON.stringify(makeWebsiteConfig(colorMode)));
    expect(result.errors).toEqual([]);
    expect(result.components.website).toEqual(expect.objectContaining({ type: 'website' }));
    if (colorMode === undefined) {
      expect(result.components.website).not.toHaveProperty('colorMode');
    } else {
      expect(result.components.website).toHaveProperty('colorMode', colorMode);
    }
  });

  test.each(['inherit', 'userPreference', 'auto', null])('rejects invalid iframe color mode %s', async (colorMode) => {
    const result = await parseStudyConfig(JSON.stringify(makeWebsiteConfig(colorMode)));
    expect(result.errors).toContainEqual(expect.objectContaining({ instancePath: '/components/website/colorMode' }));
  });
});

describe('Text response validation config parsing', () => {
  function makeStudyConfig(validationType: string) {
    return {
      $schema: '',
      studyMetadata: {
        title: 'Text Validation Test',
        version: '1.0',
        authors: ['Test'],
        date: '2026-08-20',
        description: 'Ensures text validation rules are accepted.',
        organizations: ['Test Org'],
      },
      uiConfig: {
        contactEmail: '',
        logoPath: '',
        withProgressBar: true,
        withSidebar: false,
      },
      components: {
        question1: {
          type: 'questionnaire',
          response: [
            {
              id: 'short',
              prompt: 'Short response',
              type: 'shortText',
              textValidation: [{ type: validationType, value: 'ReVISit' }],
            },
            {
              id: 'long',
              prompt: 'Long response',
              type: 'longText',
              textValidation: [{ type: validationType, value: 'ReVISit' }],
            },
          ],
        },
      },
      sequence: {
        order: 'fixed',
        components: ['question1'],
      },
    };
  }

  test.each(['matchesRegex', 'contains', 'doesNotContain', 'equals', 'doesNotEqual'])(
    'accepts the %s validation type for short and long text responses',
    async (validationType) => {
      const result = await parseStudyConfig(JSON.stringify(makeStudyConfig(validationType)));

      expect(result.errors).toEqual([]);
    },
  );

  test.each(['', '   ', '14', 'RightKeyboardArrow', 'Shift+14', 'Shift+foo', 'Shift+'])('rejects invalid key mapping %p', async (key) => {
    const studyConfig = {
      $schema: '',
      studyMetadata: {
        title: 'Key Validation Test',
        version: '1.0',
        authors: ['Test'],
        date: '2026-08-20',
        description: 'Ensures key mappings are validated.',
        organizations: ['Test Org'],
      },
      uiConfig: {
        contactEmail: '',
        logoPath: '',
        withProgressBar: true,
        withSidebar: false,
      },
      components: {
        question1: {
          type: 'questionnaire',
          response: [{
            id: 'buttons',
            prompt: 'Choose a response',
            type: 'buttons',
            options: [{ label: 'A', value: 'a', key }],
          }],
        },
      },
      sequence: { order: 'fixed', components: ['question1'] },
    } as const;

    const result = await parseStudyConfig(JSON.stringify(studyConfig));

    expect(result.errors.some((error) => error.instancePath.includes('/key'))).toBe(true);
  });

  test.each(['Tab', 'Shift+Tab'])('rejects %s because Tab is needed for focus navigation', async (key) => {
    const studyConfig = makeStudyConfig('contains');
    Object.assign(studyConfig.components.question1, {
      response: [{
        id: 'buttons', prompt: 'Choose', type: 'buttons', options: [{ label: 'A', key }],
      }],
    });

    const result = await parseStudyConfig(JSON.stringify(studyConfig));
    expect(result.errors).toContainEqual(expect.objectContaining({
      instancePath: '/components/question1/response/0/options/0/key',
      message: expect.stringContaining('Tab cannot be mapped'),
    }));
  });

  test('rejects Enter on a button when nextOnEnter is enabled', async () => {
    const studyConfig = makeStudyConfig('contains');
    Object.assign(studyConfig.components.question1, {
      nextOnEnter: true,
      response: [{
        id: 'buttons', prompt: 'Choose', type: 'buttons', options: [{ label: 'A', key: 'Enter' }],
      }],
    });

    const result = await parseStudyConfig(JSON.stringify(studyConfig));
    expect(result.errors).toContainEqual(expect.objectContaining({
      instancePath: '/components/question1/response/0/options/0/key',
      message: expect.stringContaining('nextOnEnter'),
    }));
  });

  test('rejects Enter when nextOnEnter is inherited from uiConfig', async () => {
    const studyConfig = makeStudyConfig('contains');
    Object.assign(studyConfig.uiConfig, { nextOnEnter: true });
    Object.assign(studyConfig.components.question1, {
      response: [{
        id: 'buttons', prompt: 'Choose', type: 'buttons', options: [{ label: 'A', key: 'Enter' }],
      }],
    });

    const result = await parseStudyConfig(JSON.stringify(studyConfig));
    expect(result.errors.some((error) => error.message.includes('Enter cannot be mapped'))).toBe(true);
  });

  test('allows Enter on a button when nextOnEnter is disabled', async () => {
    const studyConfig = makeStudyConfig('contains');
    Object.assign(studyConfig.components.question1, {
      response: [{
        id: 'buttons', prompt: 'Choose', type: 'buttons', options: [{ label: 'A', key: 'Enter' }],
      }],
    });

    const result = await parseStudyConfig(JSON.stringify(studyConfig));
    expect(result.errors).toEqual([]);
  });

  test('rejects key mappings on non-button response options', async () => {
    const studyConfig = makeStudyConfig('contains');
    Object.assign(studyConfig.components.question1, {
      response: [{
        id: 'radio', prompt: 'Choose', type: 'radio', options: [{ label: 'A', key: 'a' }],
      }],
    });

    const result = await parseStudyConfig(JSON.stringify(studyConfig));
    expect(result.errors).toContainEqual(expect.objectContaining({
      instancePath: '/components/question1/response/0/options/0',
      params: expect.objectContaining({ additionalProperty: 'key' }),
    }));
  });

  test.each(['Ctrl+X', 'Meta+X', 'Shift+1'])('warns for unsupported shortcut %s without rejecting the config', async (key) => {
    const studyConfig = makeStudyConfig('contains');
    Object.assign(studyConfig.components.question1, {
      response: [{
        id: 'buttons', prompt: 'Choose', type: 'buttons', options: [{ label: 'A', key }],
      }],
    });

    const result = await parseStudyConfig(JSON.stringify(studyConfig));
    expect(result.errors).toEqual([]);
    expect(result.warnings).toContainEqual(expect.objectContaining({
      instancePath: '/components/question1/response/0/options/0/key',
      message: expect.stringContaining('may not work'),
    }));
  });

  test('does not warn for a supported named or Shift+letter shortcut', async () => {
    const studyConfig = makeStudyConfig('contains');
    Object.assign(studyConfig.components.question1, {
      response: [{
        id: 'buttons',
        prompt: 'Choose',
        type: 'buttons',
        options: [
          { label: 'A', key: 'ArrowLeft' }, { label: 'B', key: 'Shift+X' },
        ],
      }],
    });

    const result = await parseStudyConfig(JSON.stringify(studyConfig));
    expect(result.errors).toEqual([]);
    expect(result.warnings.filter((warning) => warning.instancePath.includes('/key'))).toEqual([]);
  });

  test('rejects duplicate key mappings within a component', async () => {
    const studyConfig = {
      $schema: '',
      studyMetadata: {
        title: 'Duplicate Key Validation Test',
        version: '1.0',
        authors: ['Test'],
        date: '2026-08-20',
        description: 'Ensures duplicate key mappings are rejected.',
        organizations: ['Test Org'],
      },
      uiConfig: {
        contactEmail: '',
        logoPath: '',
        withProgressBar: true,
        withSidebar: false,
      },
      components: {
        question1: {
          type: 'questionnaire',
          response: [{
            id: 'buttons',
            prompt: 'Choose a response',
            type: 'buttons',
            options: [
              { label: 'A', value: 'a', key: 'Shift+X' },
              { label: 'B', value: 'b', key: 'shift+x' },
            ],
          }],
        },
      },
      sequence: { order: 'fixed', components: ['question1'] },
    };

    const result = await parseStudyConfig(JSON.stringify(studyConfig));

    expect(result.errors.some((error) => error.message.includes('Duplicate key mapping'))).toBe(true);
  });

  test.each(['email', 'phoneNumber', 'usPhoneNumber', 'url'])('accepts the %s built-in validation for short text responses', async (builtInValidation) => {
    const studyConfig = makeStudyConfig('contains');
    Object.assign(studyConfig.components.question1.response[0], { builtInValidation });
    const result = await parseStudyConfig(JSON.stringify(studyConfig));
    expect(result.errors).toEqual([]);
  });
  test.each([
    {
      fixedValue: { requiredValue: 'not-an-email' },
      instancePath: '/components/question1/response/0/requiredValue',
      label: 'requiredValue',
    },
    {
      fixedValue: { textValidation: [{ type: 'equals', value: 'not-an-email' }] },
      instancePath: '/components/question1/response/0/textValidation/0/value',
      label: 'equals',
    },
  ])('rejects an invalid built-in validation $label value', async ({
    fixedValue, instancePath, label,
  }) => {
    const studyConfig = makeStudyConfig('contains');
    Object.assign(studyConfig.components.question1.response[0], {
      builtInValidation: 'email',
      ...fixedValue,
    });

    const result = await parseStudyConfig(JSON.stringify(studyConfig));

    expect(result.errors).toContainEqual(expect.objectContaining({
      message: `${label} value \`not-an-email\` does not satisfy email built-in validation`,
      instancePath,
    }));
  });
  test('validates inherited fixed values against built-in validation', async () => {
    const studyConfig = makeStudyConfig('contains');
    Object.assign(studyConfig, {
      baseComponents: {
        sharedQuestion: {
          type: 'questionnaire',
          response: [{
            id: 'email',
            prompt: 'Email',
            type: 'shortText',
            builtInValidation: 'email',
          }],
        },
      },
      components: {
        inheritedQuestion: {
          baseComponent: 'sharedQuestion',
          response: [{
            id: 'email',
            prompt: 'Email',
            type: 'shortText',
            requiredValue: 'not-an-email',
          }],
        },
      },
      sequence: {
        order: 'fixed',
        components: ['inheritedQuestion'],
      },
    });

    const result = await parseStudyConfig(JSON.stringify(studyConfig));

    expect(result.errors).toContainEqual(expect.objectContaining({
      message: 'requiredValue value `not-an-email` does not satisfy email built-in validation',
      instancePath: '/components/inheritedQuestion/response/0/requiredValue',
    }));
  });
  test('rejects different requiredValue and equals values with built-in validation', async () => {
    const studyConfig = makeStudyConfig('contains');
    Object.assign(studyConfig.components.question1.response[0], {
      builtInValidation: 'email',
      requiredValue: 'first@example.com',
      textValidation: [{ type: 'equals', value: 'second@example.com' }],
    });

    const result = await parseStudyConfig(JSON.stringify(studyConfig));

    expect(result.errors).toContainEqual(expect.objectContaining({
      message: 'requiredValue value `first@example.com` conflicts with equals value `second@example.com`',
      instancePath: '/components/question1/response/0/textValidation/0/value',
    }));
  });
  test.each(['currency', 'date', 'time'])('rejects the unsupported %s built-in validation', async (builtInValidation) => {
    const studyConfig = makeStudyConfig('contains');
    Object.assign(studyConfig.components.question1.response[0], { builtInValidation });
    const result = await parseStudyConfig(JSON.stringify(studyConfig));
    expect(result.errors.some((error) => error.instancePath.includes('builtInValidation'))).toBe(true);
  });
  test('accepts a date response with MM/DD/YYYY default and required values', async () => {
    const studyConfig = makeStudyConfig('contains');
    Object.assign(studyConfig.components.question1.response[0], {
      type: 'date',
      default: '08/21/2026',
      requiredValue: '08/22/2026',
      min: '08/01/2026',
      max: '08/31/2026',
      placeholder: 'MM/DD/YYYY',
    });
    Reflect.deleteProperty(studyConfig.components.question1.response[0], 'textValidation');
    const result = await parseStudyConfig(JSON.stringify(studyConfig));
    expect(result.errors).toEqual([]);
  });
  test.each([
    {
      options: 'month', defaultValue: '06/2009', requiredValue: '07/2009', min: '01/2009', max: '12/2009',
    },
    {
      options: 'year', defaultValue: '2009', requiredValue: '2010', min: '2000', max: '2020',
    },
  ])('accepts a date response with $options values', async ({
    options, defaultValue, requiredValue, min, max,
  }) => {
    const studyConfig = makeStudyConfig('contains');
    Object.assign(studyConfig.components.question1.response[0], {
      type: 'date', options, default: defaultValue, requiredValue, min, max,
    });
    Reflect.deleteProperty(studyConfig.components.question1.response[0], 'textValidation');
    const result = await parseStudyConfig(JSON.stringify(studyConfig));
    expect(result.errors).toEqual([]);
  });
  test('accepts a time response with HH:mm default and required values', async () => {
    const studyConfig = makeStudyConfig('contains');
    Object.assign(studyConfig.components.question1.response[0], {
      type: 'time',
      default: '14:28',
      requiredValue: '23:59',
      min: '08:00',
      max: '23:59',
    });
    Reflect.deleteProperty(studyConfig.components.question1.response[0], 'textValidation');
    const result = await parseStudyConfig(JSON.stringify(studyConfig));
    expect(result.errors).toEqual([]);
  });
  test('accepts a time response with HH:mm:ss values when withSeconds is true', async () => {
    const studyConfig = makeStudyConfig('contains');
    Object.assign(studyConfig.components.question1.response[0], {
      type: 'time',
      default: '14:28:30',
      requiredValue: '23:59:59',
      withSeconds: true,
    });
    Reflect.deleteProperty(studyConfig.components.question1.response[0], 'textValidation');
    const result = await parseStudyConfig(JSON.stringify(studyConfig));
    expect(result.errors).toEqual([]);
  });
  test.each(['12h', '24h'])('accepts the %s time display format', async (format) => {
    const studyConfig = makeStudyConfig('contains');
    Object.assign(studyConfig.components.question1.response[0], {
      type: 'time',
      default: '14:28',
      format,
    });
    Reflect.deleteProperty(studyConfig.components.question1.response[0], 'textValidation');
    const result = await parseStudyConfig(JSON.stringify(studyConfig));
    expect(result.errors).toEqual([]);
  });
  test('rejects an unsupported time display format', async () => {
    const studyConfig = makeStudyConfig('contains');
    Object.assign(studyConfig.components.question1.response[0], {
      type: 'time',
      format: 'military',
    });
    Reflect.deleteProperty(studyConfig.components.question1.response[0], 'textValidation');
    const result = await parseStudyConfig(JSON.stringify(studyConfig));
    expect(result.errors.some((error) => error.instancePath.includes('/format'))).toBe(true);
  });
  test.each([
    {
      type: 'date', field: 'default', value: '02/29/2025', format: 'MM/DD/YYYY',
    },
    {
      type: 'date', field: 'requiredValue', value: '2025-02-28', format: 'MM/DD/YYYY',
    },
    {
      type: 'date', field: 'min', value: '2025-02-28', format: 'MM/DD/YYYY',
    },
    {
      type: 'date', field: 'max', value: '02/29/2025', format: 'MM/DD/YYYY',
    },
    {
      type: 'date', field: 'default', value: '06/24/0099', format: 'MM/DD/YYYY',
    },
    {
      type: 'date', field: 'default', value: '13/2025', format: 'MM/YYYY', options: 'month',
    },
    {
      type: 'date', field: 'requiredValue', value: '06/24/2025', format: 'MM/YYYY', options: 'month',
    },
    {
      type: 'date', field: 'default', value: '06/0099', format: 'MM/YYYY', options: 'month',
    },
    {
      type: 'date', field: 'min', value: '0000', format: 'YYYY', options: 'year',
    },
    {
      type: 'date', field: 'max', value: '06/2025', format: 'YYYY', options: 'year',
    },
    {
      type: 'date', field: 'default', value: '0099', format: 'YYYY', options: 'year',
    },
    {
      type: 'time', field: 'default', value: '24:00', format: 'HH:mm',
    },
    {
      type: 'time', field: 'requiredValue', value: '2:30 PM', format: 'HH:mm',
    },
    {
      type: 'time', field: 'default', value: '14:28:30', format: 'HH:mm',
    },
    {
      type: 'time', field: 'requiredValue', value: '14:28', format: 'HH:mm:ss', withSeconds: true,
    },
    {
      type: 'time', field: 'min', value: '2:30', format: 'HH:mm',
    },
    {
      type: 'time', field: 'max', value: '24:00', format: 'HH:mm',
    },
  ])('rejects invalid $type $field values', async ({
    type, field, value, format, withSeconds, options,
  }) => {
    const studyConfig = makeStudyConfig('contains');
    Object.assign(studyConfig.components.question1.response[0], {
      type,
      [field]: value,
      ...(withSeconds === undefined ? {} : { withSeconds }),
      ...(options === undefined ? {} : { options }),
    });
    Reflect.deleteProperty(studyConfig.components.question1.response[0], 'textValidation');
    const result = await parseStudyConfig(JSON.stringify(studyConfig));
    expect(result.errors).toContainEqual(expect.objectContaining({
      message: `${type} ${field} must be a valid ${format} value`,
      instancePath: `/components/question1/response/0/${field}`,
    }));
  });
  test('rejects a date range where min is after max', async () => {
    const studyConfig = makeStudyConfig('contains');
    Object.assign(studyConfig.components.question1.response[0], {
      type: 'date',
      min: '08/31/2026',
      max: '08/01/2026',
    });
    Reflect.deleteProperty(studyConfig.components.question1.response[0], 'textValidation');
    const result = await parseStudyConfig(JSON.stringify(studyConfig));
    expect(result.errors).toContainEqual(expect.objectContaining({
      message: 'date min must be less than or equal to max',
      instancePath: '/components/question1/response/0',
    }));
  });
  test.each([
    { options: 'month', min: '12/2026', max: '01/2026' },
    { options: 'year', min: '2026', max: '2009' },
  ])('rejects a reversed $options date option range', async ({ options, min, max }) => {
    const studyConfig = makeStudyConfig('contains');
    Object.assign(studyConfig.components.question1.response[0], {
      type: 'date', options, min, max,
    });
    Reflect.deleteProperty(studyConfig.components.question1.response[0], 'textValidation');
    const result = await parseStudyConfig(JSON.stringify(studyConfig));
    expect(result.errors).toContainEqual(expect.objectContaining({
      message: 'date min must be less than or equal to max',
      instancePath: '/components/question1/response/0',
    }));
  });
  test.each([
    { field: 'default', value: '07/31/2026', bound: 'min' },
    { field: 'requiredValue', value: '09/01/2026', bound: 'max' },
  ])('rejects a date $field outside $bound', async ({ field, value, bound }) => {
    const studyConfig = makeStudyConfig('contains');
    Object.assign(studyConfig.components.question1.response[0], {
      type: 'date',
      [field]: value,
      min: '08/01/2026',
      max: '08/31/2026',
    });
    Reflect.deleteProperty(studyConfig.components.question1.response[0], 'textValidation');
    const result = await parseStudyConfig(JSON.stringify(studyConfig));
    expect(result.errors).toContainEqual(expect.objectContaining({
      message: `date ${field} must be on ${bound === 'min' ? 'or after' : 'or before'} ${bound}`,
      instancePath: `/components/question1/response/0/${field}`,
    }));
  });
  test('rejects a time range where min is after max', async () => {
    const studyConfig = makeStudyConfig('contains');
    Object.assign(studyConfig.components.question1.response[0], {
      type: 'time',
      min: '18:00',
      max: '09:00',
    });
    Reflect.deleteProperty(studyConfig.components.question1.response[0], 'textValidation');
    const result = await parseStudyConfig(JSON.stringify(studyConfig));
    expect(result.errors).toContainEqual(expect.objectContaining({
      message: 'time min must be less than or equal to max',
      instancePath: '/components/question1/response/0',
    }));
  });
  test('rejects a time requiredValue outside the configured range', async () => {
    const studyConfig = makeStudyConfig('contains');
    Object.assign(studyConfig.components.question1.response[0], {
      type: 'time',
      requiredValue: '18:01',
      min: '09:00',
      max: '18:00',
    });
    Reflect.deleteProperty(studyConfig.components.question1.response[0], 'textValidation');
    const result = await parseStudyConfig(JSON.stringify(studyConfig));
    expect(result.errors).toContainEqual(expect.objectContaining({
      message: 'time requiredValue must be at or before max',
      instancePath: '/components/question1/response/0/requiredValue',
    }));
  });
  test('validates date and time constraints defined in base components', async () => {
    const studyConfig = makeStudyConfig('contains');
    Object.assign(studyConfig, {
      baseComponents: {
        sharedQuestion: {
          type: 'questionnaire',
          response: [
            {
              id: 'base-date', prompt: 'Date', type: 'date', default: '04/31/2025',
            },
            {
              id: 'base-time', prompt: 'Time', type: 'time', requiredValue: '14:60',
            },
          ],
        },
      },
    });
    const result = await parseStudyConfig(JSON.stringify(studyConfig));
    expect(result.errors).toContainEqual(expect.objectContaining({
      message: 'date default must be a valid MM/DD/YYYY value',
      instancePath: '/baseComponents/sharedQuestion/response/0/default',
    }));
    expect(result.errors).toContainEqual(expect.objectContaining({
      message: 'time requiredValue must be a valid HH:mm value',
      instancePath: '/baseComponents/sharedQuestion/response/1/requiredValue',
    }));
  });
  test.each(['date', 'time'])('rejects a non-string requiredValue for a %s response', async (type) => {
    const studyConfig = makeStudyConfig('contains');
    Object.assign(studyConfig.components.question1.response[0], {
      type,
      requiredValue: 1234,
    });
    Reflect.deleteProperty(studyConfig.components.question1.response[0], 'textValidation');
    const result = await parseStudyConfig(JSON.stringify(studyConfig));
    expect(result.errors).toContainEqual(expect.objectContaining({
      instancePath: '/components/question1/response/0/requiredValue',
    }));
  });
  test('accepts a country dropdown preset as its options', async () => {
    const studyConfig = makeStudyConfig('contains');
    Object.assign(studyConfig.components.question1.response[0], {
      type: 'dropdown',
      options: 'countries',
    });
    Reflect.deleteProperty(studyConfig.components.question1.response[0], 'textValidation');
    const result = await parseStudyConfig(JSON.stringify(studyConfig));
    expect(result.errors).toEqual([]);
  });
  test.each([
    { field: 'default', value: 'XX', valuePath: '/components/question1/response/0/default' },
    { field: 'requiredValue', value: 'United States', valuePath: '/components/question1/response/0/requiredValue' },
    { field: 'default', value: ['US', 'XX'], valuePath: '/components/question1/response/0/default/1' },
  ])('rejects an invalid country preset $field value', async ({ field, value, valuePath }) => {
    const studyConfig = makeStudyConfig('contains');
    Object.assign(studyConfig.components.question1.response[0], {
      type: 'dropdown',
      options: 'countries',
      [field]: value,
    });
    Reflect.deleteProperty(studyConfig.components.question1.response[0], 'textValidation');

    const result = await parseStudyConfig(JSON.stringify(studyConfig));

    expect(result.errors).toContainEqual(expect.objectContaining({
      message: `dropdown ${field} value \`${Array.isArray(value) ? 'XX' : value}\` is not a valid country code`,
      instancePath: valuePath,
    }));
  });
  test.each([0, 1])('rejects a malformed regular expression for response %s', async (responseIndex) => {
    const studyConfig = makeStudyConfig('matchesRegex');
    studyConfig.components.question1.response[responseIndex].textValidation[0].value = '[';

    const result = await parseStudyConfig(JSON.stringify(studyConfig));

    expect(result.errors).toContainEqual(expect.objectContaining({
      message: 'matchesRegex value must be a valid regular expression',
      instancePath: `/components/question1/response/${responseIndex}/textValidation/0/value`,
    }));
  });

  test('accepts character and word length constraints for short and long text responses', async () => {
    const studyConfig = makeStudyConfig('contains');
    studyConfig.components.question1.response.forEach((response) => {
      Object.assign(response, {
        minCharLength: 3, maxCharLength: 100, minWordLength: 2, maxWordLength: 20,
      });
    });

    const result = await parseStudyConfig(JSON.stringify(studyConfig));

    expect(result.errors).toEqual([]);
  });

  test.each([
    { name: 'minCharLength', value: -1 },
    { name: 'minCharLength', value: 1.5 },
    { name: 'maxCharLength', value: -1 },
    { name: 'maxCharLength', value: 1.5 },
    { name: 'minWordLength', value: -1 },
    { name: 'minWordLength', value: 1.5 },
    { name: 'maxWordLength', value: -1 },
    { name: 'maxWordLength', value: 1.5 },
  ])('rejects invalid $name constraint value $value for short and long text', async ({ name, value }) => {
    const studyConfig = makeStudyConfig('contains');
    studyConfig.components.question1.response.forEach((response) => {
      Object.assign(response, { [name]: value });
    });

    const result = await parseStudyConfig(JSON.stringify(studyConfig));

    [0, 1].forEach((responseIndex) => {
      expect(result.errors).toContainEqual(expect.objectContaining({
        message: `${name} must be a non-negative integer`,
        instancePath: `/components/question1/response/${responseIndex}/${name}`,
      }));
    });
  });

  test('accepts zero minimum length constraints', async () => {
    const studyConfig = makeStudyConfig('contains');
    studyConfig.components.question1.response.forEach((response) => {
      Object.assign(response, {
        minCharLength: 0, maxCharLength: 1, minWordLength: 0, maxWordLength: 1,
      });
    });

    const result = await parseStudyConfig(JSON.stringify(studyConfig));

    expect(result.errors).toEqual([]);
  });

  test('rejects zero maximum length constraints for required text responses', async () => {
    const studyConfig = makeStudyConfig('contains');
    studyConfig.components.question1.response.forEach((response) => {
      Object.assign(response, { maxCharLength: 0, maxWordLength: 0 });
    });

    const result = await parseStudyConfig(JSON.stringify(studyConfig));

    [0, 1].forEach((responseIndex) => {
      expect(result.errors).toContainEqual(expect.objectContaining({
        message: 'maxCharLength must be greater than zero for a required text response',
        instancePath: `/components/question1/response/${responseIndex}/maxCharLength`,
      }));
      expect(result.errors).toContainEqual(expect.objectContaining({
        message: 'maxWordLength must be greater than zero for a required text response',
        instancePath: `/components/question1/response/${responseIndex}/maxWordLength`,
      }));
    });
  });

  test('accepts zero maximum length constraints for optional text responses', async () => {
    const studyConfig = makeStudyConfig('contains');
    studyConfig.components.question1.response.forEach((response) => {
      Object.assign(response, { required: false, maxCharLength: 0, maxWordLength: 0 });
    });

    const result = await parseStudyConfig(JSON.stringify(studyConfig));

    expect(result.errors).toEqual([]);
  });

  test.each([0, 1])('rejects minCharLength greater than maxCharLength for response %s', async (responseIndex) => {
    const studyConfig = makeStudyConfig('contains');
    Object.assign(studyConfig.components.question1.response[responseIndex], {
      minCharLength: 10,
      maxCharLength: 5,
    });

    const result = await parseStudyConfig(JSON.stringify(studyConfig));

    expect(result.errors).toContainEqual(expect.objectContaining({
      message: 'minCharLength must be less than or equal to maxCharLength',
      instancePath: `/components/question1/response/${responseIndex}`,
    }));
  });

  test.each([0, 1])('rejects minWordLength greater than maxWordLength for response %s', async (responseIndex) => {
    const studyConfig = makeStudyConfig('contains');
    Object.assign(studyConfig.components.question1.response[responseIndex], {
      minWordLength: 10,
      maxWordLength: 5,
    });

    const result = await parseStudyConfig(JSON.stringify(studyConfig));

    expect(result.errors).toContainEqual(expect.objectContaining({
      message: 'minWordLength must be less than or equal to maxWordLength',
      instancePath: `/components/question1/response/${responseIndex}`,
    }));
  });

  test('rejects minWordLength that cannot fit within maxCharLength', async () => {
    const studyConfig = makeStudyConfig('contains');
    Object.assign(studyConfig.components.question1.response[0], {
      minWordLength: 2,
      maxCharLength: 2,
    });

    const result = await parseStudyConfig(JSON.stringify(studyConfig));

    expect(result.errors).toContainEqual(expect.objectContaining({
      message: 'minWordLength of 2 requires at least 3 characters, which exceeds maxCharLength of 2',
      instancePath: '/components/question1/response/0',
    }));
  });

  test.each(['equals', 'contains', 'doesNotContain'])(
    'rejects an empty %s validation value',
    async (validationType) => {
      const studyConfig = makeStudyConfig(validationType);
      studyConfig.components.question1.response.forEach((response) => {
        response.textValidation[0].value = '';
      });

      const result = await parseStudyConfig(JSON.stringify(studyConfig));

      [0, 1].forEach((responseIndex) => {
        expect(result.errors).toContainEqual(expect.objectContaining({
          message: `${validationType} value must not be empty`,
          instancePath: `/components/question1/response/${responseIndex}/textValidation/0/value`,
        }));
      });
    },
  );

  test.each(['matchesRegex', 'doesNotEqual'])(
    'warns when an empty %s value does not restrict responses',
    async (validationType) => {
      const studyConfig = makeStudyConfig(validationType);
      studyConfig.components.question1.response.forEach((response) => {
        response.textValidation[0].value = '';
      });

      const result = await parseStudyConfig(JSON.stringify(studyConfig));

      expect(result.errors).toEqual([]);
      [0, 1].forEach((responseIndex) => {
        expect(result.warnings).toContainEqual(expect.objectContaining({
          message: `${validationType} value is empty and does not restrict participant responses`,
          instancePath: `/components/question1/response/${responseIndex}/textValidation/0/value`,
        }));
      });
    },
  );

  test('rejects direct contains and doesNotContain contradictions', async () => {
    const studyConfig = makeStudyConfig('contains');
    studyConfig.components.question1.response[0].textValidation = [
      { type: 'contains', value: 'ReVISit' },
      { type: 'doesNotContain', value: 'ReVISit' },
    ];

    const result = await parseStudyConfig(JSON.stringify(studyConfig));

    expect(result.errors).toContainEqual(expect.objectContaining({
      message: 'contains value `ReVISit` always includes doesNotContain value `ReVISit`',
      instancePath: '/components/question1/response/0/textValidation/1/value',
    }));
  });

  test('rejects equals that conflicts with literal and length constraints', async () => {
    const studyConfig = makeStudyConfig('equals');
    Object.assign(studyConfig.components.question1.response[0], {
      maxCharLength: 6,
      textValidation: [
        { type: 'equals', value: 'ReVISit' },
        { type: 'contains', value: 'study' },
        { type: 'doesNotEqual', value: 'ReVISit' },
      ],
    });

    const result = await parseStudyConfig(JSON.stringify(studyConfig));

    expect(result.errors).toContainEqual(expect.objectContaining({
      message: 'equals value `ReVISit` conflicts with contains value `study`',
      instancePath: '/components/question1/response/0/textValidation/1/value',
    }));
    expect(result.errors).toContainEqual(expect.objectContaining({
      message: 'equals value `ReVISit` conflicts with doesNotEqual value `ReVISit`',
      instancePath: '/components/question1/response/0/textValidation/2/value',
    }));
    expect(result.errors).toContainEqual(expect.objectContaining({
      message: 'equals value `ReVISit` has 7 characters, which exceeds maxCharLength of 6',
      instancePath: '/components/question1/response/0/textValidation/0/value',
    }));
  });

  test('rejects the replaced minLength and maxLength properties', async () => {
    const studyConfig = makeStudyConfig('contains');
    Object.assign(studyConfig.components.question1.response[0], { minLength: 3, maxLength: 100 });

    const result = await parseStudyConfig(JSON.stringify(studyConfig));

    expect(result.errors.some((error) => error.instancePath.includes('/components/question1/response/0'))).toBe(true);
  });

  test('validates text length constraints defined in base components', async () => {
    const studyConfig = makeStudyConfig('contains');
    Object.assign(studyConfig, {
      baseComponents: {
        sharedQuestion: {
          type: 'questionnaire',
          response: [{
            id: 'base-text',
            prompt: 'Base text response',
            type: 'shortText',
            minWordLength: -1,
          }],
        },
      },
    });

    const result = await parseStudyConfig(JSON.stringify(studyConfig));

    expect(result.errors).toContainEqual(expect.objectContaining({
      message: 'minWordLength must be a non-negative integer',
      instancePath: '/baseComponents/sharedQuestion/response/0/minWordLength',
    }));
  });

  test('rejects unsatisfiable text length constraints after merging inherited components', async () => {
    const studyConfig = makeStudyConfig('contains');
    Object.assign(studyConfig, {
      baseComponents: {
        sharedQuestion: {
          type: 'questionnaire',
          response: [{
            id: 'inherited-text',
            prompt: 'Inherited text response',
            type: 'shortText',
            minCharLength: 10,
          }],
        },
      },
      components: {
        inheritedQuestion: {
          baseComponent: 'sharedQuestion',
          response: [{
            id: 'inherited-text',
            prompt: 'Inherited text response',
            type: 'shortText',
            maxCharLength: 5,
          }],
        },
      },
      sequence: {
        order: 'fixed',
        components: ['inheritedQuestion'],
      },
    });

    const result = await parseStudyConfig(JSON.stringify(studyConfig));

    expect(result.errors).toContainEqual(expect.objectContaining({
      message: 'minCharLength must be less than or equal to maxCharLength',
      instancePath: '/components/inheritedQuestion/response/0',
    }));
  });

  test('rejects an unsupported text validation type', async () => {
    const result = await parseStudyConfig(JSON.stringify(makeStudyConfig('startsWith')));

    expect(result.errors.some((error) => error.instancePath.includes('textValidation'))).toBe(true);
  });
});

describe('Component auto-advance config parsing', () => {
  test('accepts component-level auto-advance timeout options on a base component', async () => {
    const studyConfig = {
      $schema: '',
      studyMetadata: {
        title: 'Timeout Config Test',
        version: '1.0',
        authors: ['Test'],
        date: '2026-05-14',
        description: 'Ensures component timeout options are accepted.',
        organizations: ['Test Org'],
      },
      uiConfig: {
        contactEmail: 'test@test.com',
        helpTextPath: '',
        logoPath: '',
        withProgressBar: true,
        autoDownloadStudy: false,
        withSidebar: true,
      },
      baseComponents: {
        timedQuestion: {
          type: 'questionnaire',
          response: [],
          nextButtonAutoAdvanceTime: 5000,
          nextButtonAutoAdvanceWarningTime: 3000,
          nextButtonAutoAdvanceWarningMessage: 'Advancing in {seconds} {unit}.',
        },
      },
      components: {
        question1: {
          baseComponent: 'timedQuestion',
        },
      },
      sequence: {
        order: 'fixed',
        components: ['question1'],
      },
    };

    const result = await parseStudyConfig(JSON.stringify(studyConfig));

    const hasAutoAdvanceFieldError = result.errors.some(
      (error) => error.message?.includes('nextButtonAutoAdvance'),
    );
    expect(hasAutoAdvanceFieldError).toBe(false);
  });
});

describe('Next button alignment config parsing', () => {
  function makeStudyConfig(nextButtonAlignment: string, componentOverride?: string) {
    return {
      $schema: '',
      studyMetadata: {
        title: 'Next Button Alignment Test',
        version: '1.0',
        authors: ['Test'],
        date: '2026-07-16',
        description: 'Ensures next button alignment options are validated.',
        organizations: ['Test Org'],
      },
      uiConfig: {
        contactEmail: 'test@test.com',
        logoPath: '',
        withProgressBar: true,
        withSidebar: true,
        nextButtonAlignment,
      },
      components: {
        question1: {
          type: 'questionnaire',
          response: [],
          ...(componentOverride === undefined ? {} : { nextButtonAlignment: componentOverride }),
        },
      },
      sequence: {
        order: 'fixed',
        components: ['question1'],
      },
    };
  }

  test.each(['left', 'center', 'right'])('accepts the %s alignment globally and on a component', async (alignment) => {
    const result = await parseStudyConfig(JSON.stringify(makeStudyConfig(alignment, alignment)));

    expect(result.errors).toEqual([]);
  });

  test('rejects an unsupported alignment', async () => {
    const result = await parseStudyConfig(JSON.stringify(makeStudyConfig('stretch')));

    const hasAlignmentError = result.errors.some(
      (error) => error.instancePath?.includes('nextButtonAlignment'),
    );
    expect(hasAlignmentError).toBe(true);
  });
});

describe('BaseComponent Macro Expansion', () => {
  test('rejects a built-in response with a custom module path inherited from an imported library', async () => {
    const mockLibraryConfig = {
      $schema: '',
      description: 'Test library',
      baseComponents: {
        customBase: {
          type: 'questionnaire',
          response: [{
            id: 'guess',
            type: 'custom',
            prompt: 'Guess',
            path: 'test-response-functions/assets/ChartChoiceCard.tsx',
            default: { chartType: 'Bar', confidence: 80 },
          }],
        },
      },
      components: {
        inheritedNumerical: {
          baseComponent: 'customBase',
          response: [{ id: 'guess', type: 'numerical', prompt: 'Guess' }],
        },
      },
      sequences: {},
    };
    vi.mocked(fetch).mockResolvedValueOnce(mockFetchText(JSON.stringify(mockLibraryConfig)));

    const studyConfig = {
      $schema: '',
      studyMetadata: {
        title: 'Test Study',
        version: '1.0',
        authors: ['Test'],
        date: '2024-01-01',
        description: 'Test',
        organizations: ['Test Org'],
      },
      uiConfig: {
        contactEmail: 'test@test.com',
        helpTextPath: '',
        logoPath: '',
        withProgressBar: true,
        autoDownloadStudy: false,
        withSidebar: false,
      },
      importedLibraries: ['testLib'],
      components: {},
      sequence: {
        order: 'fixed',
        components: ['$testLib.components.inheritedNumerical'],
      },
    };

    const result = await parseStudyConfig(JSON.stringify(studyConfig));

    expect(result.errors).not.toContainEqual(expect.objectContaining({
      instancePath: '/components/$testLib.components.inheritedNumerical/response/0/path',
    }));
  });

  describe('.co. macro expansion in baseComponent references', () => {
    test('expands .co. to .components. in baseComponent field', async () => {
      const mockLibraryConfig = {
        $schema: '',
        description: 'Test library',
        components: {
          baseComp: {
            type: 'markdown',
            path: 'test.md',
            response: [],
          },
        },
        sequences: {},
      };

      vi.mocked(fetch).mockResolvedValueOnce(mockFetchText(JSON.stringify(mockLibraryConfig)));

      const studyConfig = {
        $schema: '',
        studyMetadata: {
          title: 'Test Study',
          version: '1.0',
          authors: ['Test'],
          date: '2024-01-01',
          description: 'Test',
          organizations: ['Test Org'],
        },
        uiConfig: {
          contactEmail: 'test@test.com',
          helpTextPath: '',
          logoPath: '',
          withProgressBar: true,
          autoDownloadStudy: false,
          withSidebar: true,
        },
        importedLibraries: ['testLib'],
        components: {
          derivedComponent: {
            baseComponent: '$testLib.co.baseComp',
          },
        },
        sequence: {
          order: 'fixed',
          components: ['derivedComponent'],
        },
      };

      const result = await parseStudyConfig(JSON.stringify(studyConfig));

      expect(result.errors).toBeDefined();
      const hasBaseComponentError = result.errors.some(
        (error) => error.message && error.message.includes('$testLib.components.baseComp') && error.message.includes('not defined'),
      );
      expect(hasBaseComponentError).toBe(false);
    });

    test('handles multiple components with .co. in baseComponent', async () => {
      const mockLibraryConfig = {
        $schema: '',
        description: 'Test library',
        components: {
          baseComp1: {
            type: 'markdown',
            path: 'test1.md',
            response: [],
          },
          baseComp2: {
            type: 'markdown',
            path: 'test2.md',
            response: [],
          },
        },
        sequences: {},
      };

      vi.mocked(fetch).mockResolvedValueOnce(mockFetchText(JSON.stringify(mockLibraryConfig)));

      const studyConfig = {
        $schema: '',
        studyMetadata: {
          title: 'Test Study',
          version: '1.0',
          authors: ['Test'],
          date: '2024-01-01',
          description: 'Test',
          organizations: ['Test Org'],
        },
        uiConfig: {
          contactEmail: 'test@test.com',
          helpTextPath: '',
          logoPath: '',
          withProgressBar: true,
          autoDownloadStudy: false,
          withSidebar: true,
        },
        importedLibraries: ['testLib'],
        components: {
          derived1: {
            baseComponent: '$testLib.co.baseComp1',
          },
          derived2: {
            baseComponent: '$testLib.co.baseComp2',
          },
        },
        sequence: {
          order: 'fixed',
          components: ['derived1', 'derived2'],
        },
      };

      const result = await parseStudyConfig(JSON.stringify(studyConfig));

      const hasBaseComponentError = result.errors.some(
        (error) => error.message && error.message.includes('baseComp') && error.message.includes('not defined'),
      );
      expect(hasBaseComponentError).toBe(false);
    });

    test('leaves .components. in baseComponent unchanged', async () => {
      const mockLibraryConfig = {
        $schema: '',
        description: 'Test library',
        components: {
          baseComp: {
            type: 'markdown',
            path: 'test.md',
            response: [],
          },
        },
        sequences: {},
      };

      vi.mocked(fetch).mockResolvedValueOnce(mockFetchText(JSON.stringify(mockLibraryConfig)));

      const studyConfig = {
        $schema: '',
        studyMetadata: {
          title: 'Test Study',
          version: '1.0',
          authors: ['Test'],
          date: '2024-01-01',
          description: 'Test',
          organizations: ['Test Org'],
        },
        uiConfig: {
          contactEmail: 'test@test.com',
          helpTextPath: '',
          logoPath: '',
          withProgressBar: true,
          autoDownloadStudy: false,
          withSidebar: true,
        },
        importedLibraries: ['testLib'],
        components: {
          derivedComponent: {
            baseComponent: '$testLib.components.baseComp',
          },
        },
        sequence: {
          order: 'fixed',
          components: ['derivedComponent'],
        },
      };

      const result = await parseStudyConfig(JSON.stringify(studyConfig));

      const hasBaseComponentError = result.errors.some(
        (error) => error.message && error.message.includes('baseComp') && error.message.includes('not defined'),
      );
      expect(hasBaseComponentError).toBe(false);
    });

    test('does not modify non-library baseComponent references', async () => {
      const studyConfig = {
        $schema: '',
        studyMetadata: {
          title: 'Test Study',
          version: '1.0',
          authors: ['Test'],
          date: '2024-01-01',
          description: 'Test',
          organizations: ['Test Org'],
        },
        uiConfig: {
          contactEmail: 'test@test.com',
          helpTextPath: '',
          logoPath: '',
          withProgressBar: true,
          autoDownloadStudy: false,
          withSidebar: true,
        },
        baseComponents: {
          localBase: {
            type: 'markdown',
            path: 'test.md',
            response: [],
          },
        },
        components: {
          derivedComponent: {
            baseComponent: 'localBase',
          },
        },
        sequence: {
          order: 'fixed',
          components: ['derivedComponent'],
        },
      };

      const result = await parseStudyConfig(JSON.stringify(studyConfig));

      const hasBaseComponentError = result.errors.some(
        (error) => error.message && error.message.includes('baseComp') && error.message.includes('not defined'),
      );
      expect(hasBaseComponentError).toBe(false);
    });

    test('generates correct error for missing baseComponent after expansion', async () => {
      const mockLibraryConfig = {
        $schema: '',
        description: 'Test library',
        components: {
          existingComp: {
            type: 'markdown',
            path: 'existing.md',
            response: [],
          },
        },
        sequences: {},
      };

      vi.mocked(fetch).mockResolvedValueOnce(mockFetchText(JSON.stringify(mockLibraryConfig)));

      const studyConfig = {
        $schema: '',
        studyMetadata: {
          title: 'Test Study',
          version: '1.0',
          authors: ['Test'],
          date: '2024-01-01',
          description: 'Test',
          organizations: ['Test Org'],
        },
        uiConfig: {
          contactEmail: 'test@test.com',
          helpTextPath: '',
          logoPath: '',
          withProgressBar: true,
          autoDownloadStudy: false,
          withSidebar: true,
        },
        importedLibraries: ['testLib'],
        components: {
          derivedComponent: {
            baseComponent: '$testLib.co.missingComp',
          },
        },
        sequence: {
          order: 'fixed',
          components: ['derivedComponent'],
        },
      };

      const result = await parseStudyConfig(JSON.stringify(studyConfig));

      expect(result.errors).toBeDefined();
      const hasExpectedError = result.errors.some(
        (error) => error.message && error.message.includes('$testLib.components.missingComp')
          && error.message.includes('not defined in baseComponents'),
      );
      expect(hasExpectedError).toBe(true);
    });
  });

  describe('Integration: baseComponent and sequence macros together', () => {
    test('expands both .co. in sequences and baseComponent fields', async () => {
      const mockLibraryConfig = {
        $schema: '',
        description: 'Test library',
        components: {
          baseComp: {
            type: 'markdown',
            path: 'test.md',
            response: [],
          },
          directComp: {
            type: 'markdown',
            path: 'direct.md',
            response: [],
          },
        },
        sequences: {},
      };

      vi.mocked(fetch).mockResolvedValueOnce(mockFetchText(JSON.stringify(mockLibraryConfig)));

      const studyConfig = {
        $schema: '',
        studyMetadata: {
          title: 'Test Study',
          version: '1.0',
          authors: ['Test'],
          date: '2024-01-01',
          description: 'Test',
          organizations: ['Test Org'],
        },
        uiConfig: {
          contactEmail: 'test@test.com',
          helpTextPath: '',
          logoPath: '',
          withProgressBar: true,
          autoDownloadStudy: false,
          withSidebar: true,
        },
        importedLibraries: ['testLib'],
        components: {
          derivedComponent: {
            baseComponent: '$testLib.co.baseComp',
          },
        },
        sequence: {
          order: 'fixed',
          components: [
            '$testLib.co.directComp',
            'derivedComponent',
          ],
        },
      };

      const result = await parseStudyConfig(JSON.stringify(studyConfig));

      // Check sequence expansion - the .co. should have been expanded to .components.
      expect(isComponentBlock(result.sequence)).toBe(true);
      if (isComponentBlock(result.sequence)) {
        expect(result.sequence.components).toContain('$testLib.components.directComp');
      }

      const hasBaseComponentError = result.errors.some(
        (error) => error.message && error.message.includes('baseComp') && error.message.includes('not defined'),
      );
      expect(hasBaseComponentError).toBe(false);
    });

    test('expands .se. in study sequence and inlines imported library sequence', async () => {
      const mockLibraryConfig = {
        $schema: '',
        description: 'Test library',
        components: {
          sequenceComp: {
            type: 'markdown',
            path: 'sequence.md',
            response: [],
          },
        },
        sequences: {
          sequenceFromLibrary: {
            order: 'fixed',
            components: ['$testLib.co.sequenceComp'],
          },
        },
      };

      vi.mocked(fetch).mockResolvedValueOnce(mockFetchText(JSON.stringify(mockLibraryConfig)));

      const studyConfig = {
        $schema: '',
        studyMetadata: {
          title: 'Test Study',
          version: '1.0',
          authors: ['Test'],
          date: '2024-01-01',
          description: 'Test',
          organizations: ['Test Org'],
        },
        uiConfig: {
          contactEmail: 'test@test.com',
          helpTextPath: '',
          logoPath: '',
          withProgressBar: true,
          autoDownloadStudy: false,
          withSidebar: true,
        },
        importedLibraries: ['testLib'],
        components: {},
        sequence: {
          order: 'fixed',
          components: ['$testLib.se.sequenceFromLibrary'],
        },
      };

      const result = await parseStudyConfig(JSON.stringify(studyConfig));

      expect(isComponentBlock(result.sequence)).toBe(true);
      if (isComponentBlock(result.sequence)) {
        expect(result.sequence.components).toHaveLength(1);
        const inlinedSequence = result.sequence.components[0];
        expect(typeof inlinedSequence).toBe('object');
        if (isComponentBlock(inlinedSequence)) {
          expect(inlinedSequence.id).toBe('$testLib.sequences.sequenceFromLibrary');
          expect(inlinedSequence.components).toEqual(['$testLib.components.sequenceComp']);
        }
      }
    });

    test('expands .sequences. in study sequence and inlines imported library sequence', async () => {
      const mockLibraryConfig = {
        $schema: '',
        description: 'Test library',
        components: {
          sequenceComp: {
            type: 'markdown',
            path: 'sequence.md',
            response: [],
          },
        },
        sequences: {
          sequenceFromLibrary: {
            order: 'fixed',
            components: ['$testLib.co.sequenceComp'],
          },
        },
      };

      vi.mocked(fetch).mockResolvedValueOnce(mockFetchText(JSON.stringify(mockLibraryConfig)));

      const studyConfig = {
        $schema: '',
        studyMetadata: {
          title: 'Test Study',
          version: '1.0',
          authors: ['Test'],
          date: '2024-01-01',
          description: 'Test',
          organizations: ['Test Org'],
        },
        uiConfig: {
          contactEmail: 'test@test.com',
          helpTextPath: '',
          logoPath: '',
          withProgressBar: true,
          autoDownloadStudy: false,
          withSidebar: true,
        },
        importedLibraries: ['testLib'],
        components: {},
        sequence: {
          order: 'fixed',
          components: ['$testLib.sequences.sequenceFromLibrary'],
        },
      };

      const result = await parseStudyConfig(JSON.stringify(studyConfig));

      expect(isComponentBlock(result.sequence)).toBe(true);
      if (isComponentBlock(result.sequence)) {
        expect(result.sequence.components).toHaveLength(1);
        const inlinedSequence = result.sequence.components[0];
        expect(typeof inlinedSequence).toBe('object');
        if (isComponentBlock(inlinedSequence)) {
          expect(inlinedSequence.id).toBe('$testLib.sequences.sequenceFromLibrary');
          expect(inlinedSequence.components).toEqual(['$testLib.components.sequenceComp']);
        }
      }
    });

    test('expands macros in interruptions and skip targets during parse', async () => {
      const mockLibraryConfig = {
        $schema: '',
        description: 'Test library',
        components: {
          trial: {
            type: 'markdown',
            path: 'trial.md',
            response: [],
          },
          breakComp: {
            type: 'markdown',
            path: 'break.md',
            response: [],
          },
          target: {
            type: 'markdown',
            path: 'target.md',
            response: [],
          },
        },
        sequences: {},
      };

      vi.mocked(fetch).mockResolvedValueOnce(mockFetchText(JSON.stringify(mockLibraryConfig)));

      const studyConfig = {
        $schema: '',
        studyMetadata: {
          title: 'Test Study',
          version: '1.0',
          authors: ['Test'],
          date: '2024-01-01',
          description: 'Test',
          organizations: ['Test Org'],
        },
        uiConfig: {
          contactEmail: 'test@test.com',
          helpTextPath: '',
          logoPath: '',
          withProgressBar: true,
          autoDownloadStudy: false,
          withSidebar: true,
        },
        importedLibraries: ['testLib'],
        components: {},
        sequence: {
          order: 'fixed',
          components: [
            {
              id: 'gateBlock',
              order: 'fixed',
              components: ['$testLib.co.trial'],
              interruptions: [
                {
                  spacing: 'random',
                  numInterruptions: 1,
                  components: ['$testLib.co.breakComp'],
                },
              ],
              skip: [
                {
                  name: '$testLib.components.trial',
                  check: 'response',
                  responseId: 'response1',
                  value: 'yes',
                  comparison: 'equal',
                  to: '$testLib.co.target',
                },
              ],
            },
            '$testLib.co.target',
          ],
        },
      };

      const result = await parseStudyConfig(JSON.stringify(studyConfig));

      expect(isComponentBlock(result.sequence)).toBe(true);
      if (isComponentBlock(result.sequence)) {
        expect(result.sequence.components[1]).toBe('$testLib.components.target');
        const firstComponent = result.sequence.components[0];
        expect(typeof firstComponent).toBe('object');
        if (isComponentBlock(firstComponent)) {
          expect(firstComponent.interruptions?.[0].components).toEqual(['$testLib.components.breakComp']);
          expect(firstComponent.skip?.[0].to).toBe('$testLib.components.target');
        }
      }

      const hasMissingComponentError = result.errors.some(
        (error) => error.message.includes('$testLib.co.breakComp') || error.message.includes('$testLib.co.target'),
      );
      expect(hasMissingComponentError).toBe(false);
    });
  });
});

describe('Parser Warnings', () => {
  test('adds sequence-validation error when conditional blocks are combined with random ordering', async () => {
    const studyConfig = {
      $schema: '',
      studyMetadata: {
        title: 'Test Study',
        version: '1.0',
        authors: ['Test'],
        date: '2024-01-01',
        description: 'Test',
        organizations: ['Test Org'],
      },
      uiConfig: {
        contactEmail: 'test@test.com',
        helpTextPath: '',
        logoPath: '',
        withProgressBar: true,
        autoDownloadStudy: false,
        withSidebar: true,
      },
      components: {
        intro: {
          type: 'markdown',
          path: 'intro.md',
          response: [],
        },
        conditionalComponent: {
          type: 'markdown',
          path: 'conditional.md',
          response: [],
        },
      },
      sequence: {
        order: 'random',
        components: [{
          id: 'conditionA',
          conditional: true,
          order: 'fixed',
          components: ['conditionalComponent'],
        }, 'intro'],
      },
    };

    const result = await parseStudyConfig(JSON.stringify(studyConfig));

    const conditionalOrderError = result.errors.find(
      (error) => error.category === 'sequence-validation'
        && error.message.includes('Conditional URL parameter assignment cannot be combined with random or latinSquare sequence ordering'),
    );
    expect(conditionalOrderError).toBeDefined();
  });

  test('does not add sequence-validation error when a latinSquare block is conditional', async () => {
    const studyConfig = {
      $schema: '',
      studyMetadata: {
        title: 'Test Study',
        version: '1.0',
        authors: ['Test'],
        date: '2024-01-01',
        description: 'Test',
        organizations: ['Test Org'],
      },
      uiConfig: {
        contactEmail: 'test@test.com',
        helpTextPath: '',
        logoPath: '',
        withProgressBar: true,
        autoDownloadStudy: false,
        withSidebar: true,
      },
      components: {
        intro: {
          type: 'markdown',
          path: 'intro.md',
          response: [],
        },
        conditionalA: {
          type: 'markdown',
          path: 'a.md',
          response: [],
        },
        conditionalB: {
          type: 'markdown',
          path: 'b.md',
          response: [],
        },
      },
      sequence: {
        order: 'fixed',
        components: [
          'intro',
          {
            id: 'conditionA',
            conditional: true,
            order: 'latinSquare',
            components: ['conditionalA', 'conditionalB'],
          },
        ],
      },
    };

    const result = await parseStudyConfig(JSON.stringify(studyConfig));

    const conditionalOrderError = result.errors.find(
      (error) => error.category === 'sequence-validation'
        && error.message.includes('Conditional URL parameter assignment cannot be combined with random or latinSquare sequence ordering'),
    );
    expect(conditionalOrderError).toBeUndefined();
  });

  test('does not add sequence-validation error when a random block is conditional', async () => {
    const studyConfig = {
      $schema: '',
      studyMetadata: {
        title: 'Test Study',
        version: '1.0',
        authors: ['Test'],
        date: '2024-01-01',
        description: 'Test',
        organizations: ['Test Org'],
      },
      uiConfig: {
        contactEmail: 'test@test.com',
        helpTextPath: '',
        logoPath: '',
        withProgressBar: true,
        autoDownloadStudy: false,
        withSidebar: true,
      },
      components: {
        intro: {
          type: 'markdown',
          path: 'intro.md',
          response: [],
        },
        conditionalA: {
          type: 'markdown',
          path: 'a.md',
          response: [],
        },
        conditionalB: {
          type: 'markdown',
          path: 'b.md',
          response: [],
        },
      },
      sequence: {
        order: 'fixed',
        components: [
          'intro',
          {
            id: 'conditionA',
            conditional: true,
            order: 'random',
            components: ['conditionalA', 'conditionalB'],
          },
        ],
      },
    };

    const result = await parseStudyConfig(JSON.stringify(studyConfig));

    const conditionalOrderError = result.errors.find(
      (error) => error.category === 'sequence-validation'
        && error.message.includes('Conditional URL parameter assignment cannot be combined with random or latinSquare sequence ordering'),
    );
    expect(conditionalOrderError).toBeUndefined();
  });

  test('adds sequence-validation error when a conditional block is inside a latinSquare block', async () => {
    const studyConfig = {
      $schema: '',
      studyMetadata: {
        title: 'Test Study',
        version: '1.0',
        authors: ['Test'],
        date: '2024-01-01',
        description: 'Test',
        organizations: ['Test Org'],
      },
      uiConfig: {
        contactEmail: 'test@test.com',
        helpTextPath: '',
        logoPath: '',
        withProgressBar: true,
        autoDownloadStudy: false,
        withSidebar: true,
      },
      components: {
        intro: {
          type: 'markdown',
          path: 'intro.md',
          response: [],
        },
        conditionalA: {
          type: 'markdown',
          path: 'a.md',
          response: [],
        },
        conditionalB: {
          type: 'markdown',
          path: 'b.md',
          response: [],
        },
      },
      sequence: {
        order: 'fixed',
        components: [
          'intro',
          {
            order: 'latinSquare',
            components: [
              'conditionalA',
              {
                id: 'conditionA',
                conditional: true,
                order: 'fixed',
                components: ['conditionalB'],
              },
            ],
          },
        ],
      },
    };

    const result = await parseStudyConfig(JSON.stringify(studyConfig));

    const conditionalOrderError = result.errors.find(
      (error) => error.category === 'sequence-validation'
        && error.message.includes('Conditional URL parameter assignment cannot be combined with random or latinSquare sequence ordering'),
    );
    expect(conditionalOrderError).toBeDefined();
  });

  test('does not add sequence-validation error when conditional blocks are combined with dynamic ordering', async () => {
    const studyConfig = {
      $schema: '',
      studyMetadata: {
        title: 'Test Study',
        version: '1.0',
        authors: ['Test'],
        date: '2024-01-01',
        description: 'Test',
        organizations: ['Test Org'],
      },
      uiConfig: {
        contactEmail: 'test@test.com',
        helpTextPath: '',
        logoPath: '',
        withProgressBar: true,
        autoDownloadStudy: false,
        withSidebar: true,
      },
      components: {
        intro: {
          type: 'markdown',
          path: 'intro.md',
          response: [],
        },
      },
      sequence: {
        order: 'fixed',
        components: [
          'intro',
          {
            id: 'conditionA',
            conditional: true,
            order: 'dynamic',
            functionPath: 'dynamic-function.js',
          },
        ],
      },
    };

    const result = await parseStudyConfig(JSON.stringify(studyConfig));

    const conditionalOrderError = result.errors.find(
      (error) => error.category === 'sequence-validation'
        && error.message.includes('Conditional URL parameter assignment cannot be combined with random or latinSquare sequence ordering'),
    );
    expect(conditionalOrderError).toBeUndefined();
  });

  test('validates skip targets for dynamic and runtime factor blocks', async () => {
    const studyConfig = {
      $schema: '',
      studyMetadata: {
        title: 'Skip target test',
        version: '1.0',
        authors: ['Test'],
        date: '2026-08-20',
        description: 'Checks compiled sequence skip targets.',
        organizations: ['Test Org'],
      },
      uiConfig: {
        contactEmail: 'test@test.com',
        logoPath: '',
        withProgressBar: true,
        withSidebar: false,
      },
      baseComponents: {
        trial: {
          type: 'markdown',
          path: 'trial.md',
          response: [],
        },
      },
      components: {
        trial: {
          type: 'markdown',
          path: 'trial.md',
          response: [],
        },
      },
      factors: {
        ordered: {
          values: ['A', 'B'],
          order: 'random',
        },
      },
      sequence: {
        order: 'fixed',
        components: [
          {
            order: 'fixed',
            components: ['trial'],
            skip: [{ name: 'trial', check: 'responses', to: 'dynamicGate' }],
          },
          {
            id: 'dynamicGate',
            order: 'dynamic',
            functionPath: 'dynamic-function.js',
          },
          {
            order: 'fixed',
            components: ['trial'],
            skip: [{ name: 'trial', check: 'responses', to: 'factorGate' }],
          },
          {
            type: 'factor',
            id: 'factorGate',
            factor: 'ordered',
            components: 'trial',
          },
        ],
      },
    };

    const result = await parseStudyConfig(JSON.stringify(studyConfig));

    expect(result.errors.filter((error) => error.category === 'skip-validation')).toEqual([]);
    expect(result.warnings.filter((warning) => warning.category === 'unused-component')).toEqual([]);
  });

  test('adds sequence-validation warning for empty components block', async () => {
    const studyConfig = {
      $schema: '',
      studyMetadata: {
        title: 'Test Study',
        version: '1.0',
        authors: ['Test'],
        date: '2024-01-01',
        description: 'Test',
        organizations: ['Test Org'],
      },
      uiConfig: {
        contactEmail: 'test@test.com',
        helpTextPath: '',
        logoPath: '',
        withProgressBar: true,
        autoDownloadStudy: false,
        withSidebar: true,
      },
      components: {
        testComponent: {
          type: 'markdown',
          path: 'test.md',
          response: [],
        },
      },
      sequence: {
        order: 'fixed',
        components: [],
      },
    };

    const result = await parseStudyConfig(JSON.stringify(studyConfig));

    const emptySequenceWarning = result.warnings.find(
      (warning) => warning.category === 'sequence-validation' && warning.message === 'Sequence has an empty components array',
    );

    expect(emptySequenceWarning).toBeDefined();
    expect(emptySequenceWarning?.instancePath).toBe('/sequence/');
    expect((emptySequenceWarning?.params as { action: string }).action).toBe('Remove empty components block or add components to the sequence');
    expect(result.warnings.filter((warning) => warning.category === 'empty-sidebar')).toHaveLength(1);
  });

  test('adds unused-component warning with expected message and action', async () => {
    const studyConfig = {
      $schema: '',
      studyMetadata: {
        title: 'Test Study',
        version: '1.0',
        authors: ['Test'],
        date: '2024-01-01',
        description: 'Test',
        organizations: ['Test Org'],
      },
      uiConfig: {
        contactEmail: 'test@test.com',
        helpTextPath: '',
        logoPath: '',
        withProgressBar: true,
        autoDownloadStudy: false,
        withSidebar: true,
      },
      components: {
        testComponent: {
          type: 'markdown',
          path: 'test.md',
          response: [],
        },
      },
      sequence: {
        order: 'fixed',
        components: [],
      },
    };

    const result = await parseStudyConfig(JSON.stringify(studyConfig));

    const unusedComponentWarning = result.warnings.find(
      (warning) => warning.category === 'unused-component' && warning.message.includes('Component `testComponent` is defined in components object but not used deterministically in the sequence'),
    );

    expect(unusedComponentWarning).toBeDefined();
    expect(unusedComponentWarning?.instancePath).toBe('/components/');
    expect((unusedComponentWarning?.params as { action: string }).action).toBe('Remove the component from the components object or add it to the sequence');
  });

  test.each([false, true])('does not warn about unused components with a dynamic block (nested: %s)', async (nested) => {
    const dynamicBlock = {
      id: 'adaptive', order: 'dynamic' as const, functionPath: 'demo-dynamic/assets/dynamic.tsx',
    };
    const studyConfig = makeTestStudyConfig({
      components: { dynamicTrial: { type: 'questionnaire', response: [] } },
      sequence: nested
        ? { order: 'fixed', components: [{ order: 'fixed', components: [dynamicBlock] }] }
        : dynamicBlock,
    });

    const result = await parseStudyConfig(JSON.stringify(studyConfig));

    expect(result.errors).toEqual([]);
    expect(result.warnings.filter((warning) => warning.category === 'unused-component')).toEqual([]);
  });

  test('still rejects missing static components when a dynamic block is present', async () => {
    const studyConfig = makeTestStudyConfig({
      sequence: {
        order: 'fixed',
        components: ['missing', { id: 'adaptive', order: 'dynamic', functionPath: 'demo-dynamic/assets/dynamic.tsx' }],
      },
    });

    const result = await parseStudyConfig(JSON.stringify(studyConfig));

    expect(result.errors).toContainEqual(expect.objectContaining({
      category: 'undefined-component',
      message: 'Component `missing` is not defined in components object',
    }));
  });

  test('adds unused-component warning for components not used in sequence', async () => {
    const studyConfig = {
      $schema: '',
      studyMetadata: {
        title: 'Test Study',
        version: '1.0',
        authors: ['Test'],
        date: '2024-01-01',
        description: 'Test',
        organizations: ['Test Org'],
      },
      uiConfig: {
        contactEmail: 'test@test.com',
        helpTextPath: '',
        logoPath: '',
        withProgressBar: true,
        autoDownloadStudy: false,
        withSidebar: true,
      },
      components: {
        usedComponent: {
          type: 'markdown',
          path: 'used.md',
          response: [],
        },
        unusedComponent: {
          type: 'markdown',
          path: 'unused.md',
          response: [],
        },
      },
      sequence: {
        order: 'fixed',
        components: ['usedComponent'],
      },
    };

    const result = await parseStudyConfig(JSON.stringify(studyConfig));

    const hasUnusedWarning = result.warnings.some(
      (warning) => warning.category === 'unused-component' && warning.message.includes('unusedComponent'),
    );
    expect(hasUnusedWarning).toBe(true);
  });

  test('warns when an enabled sidebar has no content', async () => {
    const studyConfig = {
      $schema: '',
      studyMetadata: {
        title: 'Test Study', version: '1.0', authors: ['Test'], date: '2024-01-01', description: 'Test', organizations: ['Test Org'],
      },
      uiConfig: {
        contactEmail: 'test@test.com', logoPath: '', withProgressBar: true, withSidebar: true,
      },
      components: {
        question: {
          type: 'questionnaire',
          instruction: 'Answer the question',
          instructionLocation: 'aboveStimulus',
          response: [{ id: 'answer', type: 'shortText', prompt: 'Answer' }],
        },
      },
      sequence: { order: 'fixed', components: ['question'] },
    };

    const result = await parseStudyConfig(JSON.stringify(studyConfig));

    expect(result.errors).toEqual([]);
    expect(result.warnings).toContainEqual(expect.objectContaining({
      category: 'empty-sidebar', instancePath: '/uiConfig/withSidebar',
    }));
  });

  test.each([
    ['instruction with default location', { instruction: 'Answer the question', response: [] }],
    ['instruction with explicit location', { instruction: 'Answer the question', instructionLocation: 'sidebar', response: [] }],
    ['response', {
      response: [{
        id: 'answer', type: 'shortText', prompt: 'Answer', location: 'sidebar',
      }],
    }],
    ['navigation', { nextButtonLocation: 'sidebar', response: [] }],
  ])('does not warn when an inherited component puts %s in the sidebar', async (_, sidebarContent) => {
    const studyConfig = {
      $schema: '',
      studyMetadata: {
        title: 'Test Study', version: '1.0', authors: ['Test'], date: '2024-01-01', description: 'Test', organizations: ['Test Org'],
      },
      uiConfig: {
        contactEmail: 'test@test.com', logoPath: '', withProgressBar: true, withSidebar: true,
      },
      baseComponents: {
        question: { type: 'questionnaire', ...sidebarContent },
      },
      components: { question: { baseComponent: 'question' } },
      sequence: { order: 'fixed', components: ['question'] },
    };

    const result = await parseStudyConfig(JSON.stringify(studyConfig));

    expect(result.errors).toEqual([]);
    expect(result.warnings.filter((warning) => warning.category === 'empty-sidebar')).toEqual([]);
  });

  test('does not warn when an imported library supplies sidebar content', async () => {
    vi.mocked(fetch).mockResolvedValueOnce(mockFetchText(JSON.stringify({
      $schema: '',
      description: 'Test library',
      components: {
        question: {
          type: 'questionnaire',
          response: [{
            id: 'answer', type: 'shortText', prompt: 'Answer', location: 'sidebar',
          }],
        },
      },
      sequences: {},
    })));
    const studyConfig = {
      $schema: '',
      studyMetadata: {
        title: 'Test Study', version: '1.0', authors: ['Test'], date: '2024-01-01', description: 'Test', organizations: ['Test Org'],
      },
      uiConfig: {
        contactEmail: 'test@test.com', logoPath: '', withProgressBar: true, withSidebar: true,
      },
      importedLibraries: ['testLib'],
      components: {},
      sequence: { order: 'fixed', components: ['$testLib.components.question'] },
    };

    const result = await parseStudyConfig(JSON.stringify(studyConfig));

    expect(result.errors).toEqual([]);
    expect(result.warnings.filter((warning) => warning.category === 'empty-sidebar')).toEqual([]);
  });

  test.each([
    { label: 'default location', warn: true },
    { label: 'global sidebar location', uiLocation: 'sidebar', warn: true },
    { label: 'global visible location', uiLocation: 'aboveStimulus', warn: false },
    {
      label: 'component visible override', uiLocation: 'sidebar', location: 'aboveStimulus', warn: false,
    },
    { label: 'enabled sidebar', withSidebar: true, warn: false },
    { label: 'empty instruction', instruction: '', warn: false },
    { label: 'inherited default location', inherited: true, warn: true },
    { label: 'imported default location', imported: true, warn: true },
    {
      label: 'instruction added to a library component', imported: true, override: { instruction: 'Read this' }, warn: true,
    },
    {
      label: 'library instruction moved above the question', imported: true, override: { instructionLocation: 'aboveStimulus' }, warn: false,
    },
    {
      label: 'sidebar enabled on a library component', imported: true, override: { withSidebar: true }, warn: false,
    },
  ] as const)('checks hidden instructions with $label', async (options) => {
    const settings: {
      instruction?: string; uiLocation?: 'sidebar' | 'aboveStimulus'; location?: 'aboveStimulus';
      withSidebar?: boolean; inherited?: boolean; imported?: boolean;
      override?: { instruction?: string; instructionLocation?: 'aboveStimulus'; withSidebar?: boolean };
    } = options;
    const question = {
      type: 'questionnaire' as const,
      instruction: settings.instruction ?? 'Read these instructions',
      instructionLocation: settings.location,
      response: [],
    };
    const studyConfig: StudyConfig = {
      $schema: '',
      studyMetadata: {
        title: 'Test', version: '1.0', authors: [], date: '2024-01-01', description: 'Test', organizations: [],
      },
      uiConfig: {
        contactEmail: '',
        logoPath: '',
        withProgressBar: true,
        withSidebar: settings.withSidebar ?? false,
        instructionLocation: settings.uiLocation,
      },
      baseComponents: settings.inherited ? { base: question } : undefined,
      components: settings.override
        ? { question: { baseComponent: '$testLib.components.question', ...settings.override } }
        : settings.imported ? {} : { question: settings.inherited ? { baseComponent: 'base' } : question },
      importedLibraries: settings.imported ? ['testLib'] : undefined,
      sequence: { order: 'fixed', components: [settings.imported && !settings.override ? '$testLib.components.question' : 'question'] },
    };
    if (settings.imported) {
      vi.mocked(fetch).mockResolvedValueOnce(mockFetchText(JSON.stringify({
        $schema: '',
        description: 'Test library',
        components: { question: settings.override?.instruction ? { ...question, instruction: undefined } : question },
        sequences: {},
      })));
    }

    const result = await parseStudyConfig(JSON.stringify(studyConfig));

    expect(result.errors).toEqual([]);
    expect(result.warnings.filter((warning) => warning.category === 'disabled-sidebar')).toHaveLength(options.warn ? 1 : 0);
  });

  test('adds disabled-sidebar warning when sidebar location is used but sidebar is disabled', async () => {
    const studyConfig = {
      $schema: '',
      studyMetadata: {
        title: 'Test Study',
        version: '1.0',
        authors: ['Test'],
        date: '2024-01-01',
        description: 'Test',
        organizations: ['Test Org'],
      },
      uiConfig: {
        contactEmail: 'test@test.com',
        helpTextPath: '',
        logoPath: '',
        withProgressBar: true,
        autoDownloadStudy: false,
        withSidebar: false,
      },
      components: {
        sidebarComponent: {
          type: 'markdown',
          path: 'sidebar.md',
          response: [
            {
              id: 'sidebarResponse',
              type: 'shortText',
              prompt: 'Sidebar response',
              location: 'sidebar',
            },
          ],
        },
      },
      sequence: {
        order: 'fixed',
        components: ['sidebarComponent'],
      },
    };

    const result = await parseStudyConfig(JSON.stringify(studyConfig));

    const hasDisabledSidebarWarning = result.warnings.some(
      (warning) => warning.category === 'disabled-sidebar' && warning.message.includes('sidebarComponent'),
    );
    expect(hasDisabledSidebarWarning).toBe(true);
  });

  test('adds disabled-sidebar warning when inherited component uses sidebar locations from base component', async () => {
    const studyConfig = {
      $schema: '',
      studyMetadata: {
        title: 'Test Study',
        version: '1.0',
        authors: ['Test'],
        date: '2024-01-01',
        description: 'Test',
        organizations: ['Test Org'],
      },
      uiConfig: {
        contactEmail: 'test@test.com',
        helpTextPath: '',
        logoPath: '',
        withProgressBar: true,
        autoDownloadStudy: false,
        withSidebar: true,
      },
      baseComponents: {
        baseSidebarComponent: {
          type: 'markdown',
          path: 'sidebar.md',
          withSidebar: false,
          response: [
            {
              id: 'sidebarResponse',
              type: 'shortText',
              prompt: 'Sidebar response',
              location: 'sidebar',
            },
          ],
        },
      },
      components: {
        inheritedSidebarComponent: {
          baseComponent: 'baseSidebarComponent',
        },
      },
      sequence: {
        order: 'fixed',
        components: ['inheritedSidebarComponent'],
      },
    };

    const result = await parseStudyConfig(JSON.stringify(studyConfig));

    const hasDisabledSidebarWarning = result.warnings.some(
      (warning) => warning.category === 'disabled-sidebar'
        && warning.message.includes('inheritedSidebarComponent')
        && warning.instancePath === '/baseComponents/',
    );
    expect(hasDisabledSidebarWarning).toBe(true);
  });

  test('does not duplicate disabled-sidebar warnings for imported library components', async () => {
    const mockLibraryConfig = {
      $schema: '',
      description: 'Test library',
      components: {
        baseComp: {
          type: 'markdown',
          path: 'test.md',
          response: [
            {
              id: 'sidebarResponse',
              type: 'shortText',
              prompt: 'Sidebar response',
              location: 'sidebar',
            },
          ],
        },
      },
      sequences: {},
    };

    vi.mocked(fetch).mockResolvedValueOnce(mockFetchText(JSON.stringify(mockLibraryConfig)));

    const studyConfig = {
      $schema: '',
      studyMetadata: {
        title: 'Test Study',
        version: '1.0',
        authors: ['Test'],
        date: '2024-01-01',
        description: 'Test',
        organizations: ['Test Org'],
      },
      uiConfig: {
        contactEmail: 'test@test.com',
        helpTextPath: '',
        logoPath: '',
        withProgressBar: true,
        autoDownloadStudy: false,
        withSidebar: false,
      },
      importedLibraries: ['testLib'],
      components: {
        derivedComponent: {
          baseComponent: '$testLib.components.baseComp',
        },
      },
      sequence: {
        order: 'fixed',
        components: ['derivedComponent'],
      },
    };

    const result = await parseStudyConfig(JSON.stringify(studyConfig));

    const disabledSidebarWarnings = result.warnings.filter(
      (warning) => warning.category === 'disabled-sidebar',
    );
    expect(disabledSidebarWarnings).toHaveLength(1);
    expect(disabledSidebarWarnings[0].instancePath).toBe('/uiConfig/');
  });

  test('adds disabled-sidebar warning when component disables sidebar inherited from imported base component', async () => {
    const mockLibraryConfig = {
      $schema: '',
      description: 'Test library',
      components: {
        baseComp: {
          type: 'markdown',
          path: 'test.md',
          response: [
            {
              id: 'sidebarResponse',
              type: 'shortText',
              prompt: 'Sidebar response',
              location: 'sidebar',
            },
          ],
        },
      },
      sequences: {},
    };

    vi.mocked(fetch).mockResolvedValueOnce(mockFetchText(JSON.stringify(mockLibraryConfig)));

    const studyConfig = {
      $schema: '',
      studyMetadata: {
        title: 'Test Study',
        version: '1.0',
        authors: ['Test'],
        date: '2024-01-01',
        description: 'Test',
        organizations: ['Test Org'],
      },
      uiConfig: {
        contactEmail: 'test@test.com',
        helpTextPath: '',
        logoPath: '',
        withProgressBar: true,
        autoDownloadStudy: false,
        withSidebar: true,
      },
      importedLibraries: ['testLib'],
      components: {
        derivedComponent: {
          baseComponent: '$testLib.components.baseComp',
          withSidebar: false,
        },
      },
      sequence: {
        order: 'fixed',
        components: ['derivedComponent'],
      },
    };

    const result = await parseStudyConfig(JSON.stringify(studyConfig));

    const matchingWarnings = result.warnings.filter(
      (warning) => warning.category === 'disabled-sidebar'
        && warning.message.includes('derivedComponent')
        && warning.instancePath === '/components/',
    );
    expect(matchingWarnings).toHaveLength(1);
  });

  test('reports missing base component from imported library after namespacing merge', async () => {
    const mockLibraryConfig = {
      $schema: '',
      description: 'Test library',
      components: {
        derivedComp: {
          baseComponent: 'missingBase',
        },
      },
      sequences: {},
    };

    vi.mocked(fetch).mockResolvedValueOnce(mockFetchText(JSON.stringify(mockLibraryConfig)));

    const studyConfig = {
      $schema: '',
      studyMetadata: {
        title: 'Test Study',
        version: '1.0',
        authors: ['Test'],
        date: '2024-01-01',
        description: 'Test',
        organizations: ['Test Org'],
      },
      uiConfig: {
        contactEmail: 'test@test.com',
        helpTextPath: '',
        logoPath: '',
        withProgressBar: true,
        autoDownloadStudy: false,
        withSidebar: true,
      },
      importedLibraries: ['testLib'],
      components: {},
      sequence: {
        order: 'fixed',
        components: ['$testLib.components.derivedComp'],
      },
    };

    const result = await parseStudyConfig(JSON.stringify(studyConfig));

    const missingBaseErrors = result.errors.filter(
      (error) => error.category === 'undefined-base-component'
        && error.instancePath === '/importedLibraries/testLib/baseComponents/'
        && error.message.includes('missingBase'),
    );
    expect(missingBaseErrors).toHaveLength(1);
  });

  test('attributes imported inherited sidebar warning to library baseComponents after merge', async () => {
    const mockLibraryConfig = {
      $schema: '',
      description: 'Test library',
      baseComponents: {
        baseComp: {
          type: 'markdown',
          path: 'test.md',
          withSidebar: false,
          response: [
            {
              id: 'sidebarResponse',
              type: 'shortText',
              prompt: 'Sidebar response',
              location: 'sidebar',
            },
          ],
        },
      },
      components: {
        derivedComp: {
          baseComponent: 'baseComp',
        },
      },
      sequences: {},
    };

    vi.mocked(fetch).mockResolvedValueOnce(mockFetchText(JSON.stringify(mockLibraryConfig)));

    const studyConfig = {
      $schema: '',
      studyMetadata: {
        title: 'Test Study',
        version: '1.0',
        authors: ['Test'],
        date: '2024-01-01',
        description: 'Test',
        organizations: ['Test Org'],
      },
      uiConfig: {
        contactEmail: 'test@test.com',
        helpTextPath: '',
        logoPath: '',
        withProgressBar: true,
        autoDownloadStudy: false,
        withSidebar: true,
      },
      importedLibraries: ['testLib'],
      components: {},
      sequence: {
        order: 'fixed',
        components: ['$testLib.components.derivedComp'],
      },
    };

    const result = await parseStudyConfig(JSON.stringify(studyConfig));

    const inheritedSidebarWarnings = result.warnings.filter(
      (warning) => warning.category === 'disabled-sidebar'
        && warning.message.includes('$testLib.components.derivedComp')
        && warning.instancePath === '/importedLibraries/testLib/baseComponents/',
    );
    expect(inheritedSidebarWarnings).toHaveLength(1);
  });

  function buildContactEmailStudyConfig(contactEmail: string) {
    return {
      $schema: '',
      studyMetadata: {
        title: 'Test Study',
        version: '1.0',
        authors: ['Test'],
        date: '2024-01-01',
        description: 'Test',
        organizations: ['Test Org'],
      },
      uiConfig: {
        contactEmail,
        helpTextPath: '',
        logoPath: '',
        withProgressBar: true,
        autoDownloadStudy: false,
        withSidebar: true,
      },
      components: {
        testComponent: {
          type: 'markdown',
          path: 'test.md',
          response: [],
        },
      },
      sequence: {
        order: 'fixed',
        components: ['testComponent'],
      },
    };
  }

  test('adds default-contact-email warning when contactEmail is contact@revisit.dev and not on a ReVISit domain', async () => {
    vi.stubGlobal('window', { location: { hostname: 'example.com' } });

    const result = await parseStudyConfig(JSON.stringify(buildContactEmailStudyConfig('contact@revisit.dev')));
    vi.unstubAllGlobals();

    const contactEmailWarning = result.warnings.find(
      (warning) => warning.category === 'default-contact-email',
    );

    expect(contactEmailWarning).toBeDefined();
    expect(contactEmailWarning?.instancePath).toBe('/uiConfig/contactEmail');
    expect((contactEmailWarning?.params as { action: string }).action).toBe('Update the contactEmail field in uiConfig to your own email address');
  });

  test('does not add default-contact-email warning when contactEmail is contact@revisit.dev and hosted on revisit.dev', async () => {
    vi.stubGlobal('window', { location: { hostname: 'revisit.dev' } });

    const result = await parseStudyConfig(JSON.stringify(buildContactEmailStudyConfig('contact@revisit.dev')));
    vi.unstubAllGlobals();

    const contactEmailWarning = result.warnings.find(
      (warning) => warning.category === 'default-contact-email',
    );

    expect(contactEmailWarning).toBeUndefined();
  });

  test('does not add default-contact-email warning when contactEmail is contact@revisit.dev and hosted on vdl.sci.utah.edu', async () => {
    vi.stubGlobal('window', { location: { hostname: 'vdl.sci.utah.edu' } });

    const result = await parseStudyConfig(JSON.stringify(buildContactEmailStudyConfig('contact@revisit.dev')));
    vi.unstubAllGlobals();

    const contactEmailWarning = result.warnings.find(
      (warning) => warning.category === 'default-contact-email',
    );

    expect(contactEmailWarning).toBeUndefined();
  });

  test('does not add default-contact-email warning when contactEmail is contact@revisit.dev on localhost', async () => {
    vi.stubGlobal('window', { location: { hostname: 'localhost' } });

    const result = await parseStudyConfig(JSON.stringify(buildContactEmailStudyConfig('contact@revisit.dev')));
    vi.unstubAllGlobals();

    const contactEmailWarning = result.warnings.find(
      (warning) => warning.category === 'default-contact-email',
    );

    expect(contactEmailWarning).toBeUndefined();
  });

  test('does not add default-contact-email warning when a custom email is used', async () => {
    vi.stubGlobal('window', { location: { hostname: 'example.com' } });

    const result = await parseStudyConfig(JSON.stringify(buildContactEmailStudyConfig('researcher@university.edu')));
    vi.unstubAllGlobals();

    const contactEmailWarning = result.warnings.find(
      (warning) => warning.category === 'default-contact-email',
    );

    expect(contactEmailWarning).toBeUndefined();
  });

  test('warns when local storage is used outside local development', async () => {
    vi.stubEnv('VITE_STORAGE_ENGINE', 'localStorage');
    vi.stubGlobal('window', { location: { hostname: 'study.example.com' } });

    const result = await parseStudyConfig(JSON.stringify(buildContactEmailStudyConfig('researcher@university.edu')));
    const warning = result.warnings.find((item) => item.category === 'local-storage-deployment');

    expect(warning?.instancePath).toBe('environment/VITE_STORAGE_ENGINE');
    expect(warning?.message).toContain('local storage');
    expect((warning?.params as { action?: string })?.action).toContain('VITE_STORAGE_ENGINE');
  });

  test.each([
    ['localStorage', 'localhost'],
    ['firebase', 'study.example.com'],
  ])('does not warn about local storage for %s on %s', async (engine, hostname) => {
    vi.stubEnv('VITE_STORAGE_ENGINE', engine);
    vi.stubGlobal('window', { location: { hostname } });

    const result = await parseStudyConfig(JSON.stringify(buildContactEmailStudyConfig('researcher@university.edu')));

    expect(result.warnings.some((item) => item.category === 'local-storage-deployment')).toBe(false);
  });

  test('adds default-firebase-config warning for the default Firebase project on a custom host', async () => {
    vi.stubEnv('VITE_STORAGE_ENGINE', 'firebase');
    vi.stubEnv('VITE_FIREBASE_CONFIG', JSON.stringify({ projectId: 'revisit-utah' }));
    vi.stubGlobal('window', { location: { hostname: 'study.example.com' } });

    const result = await parseStudyConfig(JSON.stringify(buildContactEmailStudyConfig('researcher@university.edu')));

    const defaultFirebaseWarning = result.warnings.find(
      (warning) => warning.category === 'default-firebase-config',
    );

    expect(defaultFirebaseWarning).toBeDefined();
    expect(defaultFirebaseWarning?.instancePath).toBe('environment/VITE_FIREBASE_CONFIG');
    expect(defaultFirebaseWarning?.message).toContain('default Firebase project');
    expect(defaultFirebaseWarning?.message).toContain('backend controlled by the study designer');
  });

  test('adds default-firebase-config warning when authDomain identifies the default Firebase project', async () => {
    vi.stubEnv('VITE_STORAGE_ENGINE', 'firebase');
    vi.stubEnv('VITE_FIREBASE_CONFIG', JSON.stringify({ authDomain: 'revisit-utah.firebaseapp.com' }));
    vi.stubGlobal('window', { location: { hostname: 'study.example.com' } });

    const result = await parseStudyConfig(JSON.stringify(buildContactEmailStudyConfig('researcher@university.edu')));

    expect(result.warnings.some((warning) => warning.category === 'default-firebase-config')).toBe(true);
  });

  test('adds default-firebase-config warning when storageBucket identifies the default Firebase project', async () => {
    vi.stubEnv('VITE_STORAGE_ENGINE', 'firebase');
    vi.stubEnv('VITE_FIREBASE_CONFIG', JSON.stringify({ storageBucket: 'revisit-utah.appspot.com' }));
    vi.stubGlobal('window', { location: { hostname: 'study.example.com' } });

    const result = await parseStudyConfig(JSON.stringify(buildContactEmailStudyConfig('researcher@university.edu')));

    expect(result.warnings.some((warning) => warning.category === 'default-firebase-config')).toBe(true);
  });

  test('does not add default-firebase-config warning for a custom Firebase project', async () => {
    vi.stubEnv('VITE_STORAGE_ENGINE', 'firebase');
    vi.stubEnv('VITE_FIREBASE_CONFIG', JSON.stringify({ projectId: 'research-owned-project' }));
    vi.stubGlobal('window', { location: { hostname: 'study.example.com' } });

    const result = await parseStudyConfig(JSON.stringify(buildContactEmailStudyConfig('researcher@university.edu')));

    expect(result.warnings.some((warning) => warning.category === 'default-firebase-config')).toBe(false);
  });

  test.each([
    ['supabase'],
    ['localStorage'],
  ])('does not add default-firebase-config warning when storage engine is %s', async (storageEngine) => {
    vi.stubEnv('VITE_STORAGE_ENGINE', storageEngine);
    vi.stubEnv('VITE_FIREBASE_CONFIG', JSON.stringify({ projectId: 'revisit-utah' }));
    vi.stubGlobal('window', { location: { hostname: 'study.example.com' } });

    const result = await parseStudyConfig(JSON.stringify(buildContactEmailStudyConfig('researcher@university.edu')));

    expect(result.warnings.some((warning) => warning.category === 'default-firebase-config')).toBe(false);
  });

  test.each([
    ['localhost'],
    ['revisit.dev'],
    ['study.revisit.dev'],
    ['vdl.sci.utah.edu'],
    ['study.vdl.sci.utah.edu'],
  ])('does not add default-firebase-config warning on %s', async (hostname) => {
    vi.stubEnv('VITE_STORAGE_ENGINE', 'firebase');
    vi.stubEnv('VITE_FIREBASE_CONFIG', JSON.stringify({ projectId: 'revisit-utah' }));
    vi.stubGlobal('window', { location: { hostname } });

    const result = await parseStudyConfig(JSON.stringify(buildContactEmailStudyConfig('researcher@university.edu')));

    expect(result.warnings.some((warning) => warning.category === 'default-firebase-config')).toBe(false);
  });

  test('adds default-supabase-config warning when Supabase URL is a revisit.dev domain on a custom host', async () => {
    vi.stubEnv('VITE_STORAGE_ENGINE', 'supabase');
    vi.stubEnv('VITE_SUPABASE_URL', 'https://supabase.revisit.dev');
    vi.stubGlobal('window', { location: { hostname: 'study.example.com' } });

    const result = await parseStudyConfig(JSON.stringify(buildContactEmailStudyConfig('researcher@university.edu')));

    const defaultSupabaseWarning = result.warnings.find(
      (warning) => warning.category === 'default-supabase-config',
    );

    expect(defaultSupabaseWarning).toBeDefined();
    expect(defaultSupabaseWarning?.instancePath).toBe('environment/VITE_SUPABASE_URL');
    expect(defaultSupabaseWarning?.message).toContain('default Supabase project');
    expect(defaultSupabaseWarning?.message).toContain('backend controlled by the study designer');
  });

  test('does not add default-supabase-config warning for a custom Supabase URL', async () => {
    vi.stubEnv('VITE_STORAGE_ENGINE', 'supabase');
    vi.stubEnv('VITE_SUPABASE_URL', 'https://research-project.supabase.co');
    vi.stubGlobal('window', { location: { hostname: 'study.example.com' } });

    const result = await parseStudyConfig(JSON.stringify(buildContactEmailStudyConfig('researcher@university.edu')));

    expect(result.warnings.some((warning) => warning.category === 'default-supabase-config')).toBe(false);
  });

  test('does not add default-supabase-config warning on local or ReVISit-controlled hosts', async () => {
    vi.stubEnv('VITE_STORAGE_ENGINE', 'supabase');
    vi.stubEnv('VITE_SUPABASE_URL', 'https://supabase.revisit.dev');
    vi.stubGlobal('window', { location: { hostname: 'revisit.dev' } });

    const result = await parseStudyConfig(JSON.stringify(buildContactEmailStudyConfig('researcher@university.edu')));

    expect(result.warnings.some((warning) => warning.category === 'default-supabase-config')).toBe(false);
  });

  test('keeps Zach\'s factor demo valid', async () => {
    const config = readFileSync('public/test-factors/config.json', 'utf8');
    const result = await parseStudyConfig(config);

    expect(result.errors).toEqual([]);
  });

  test('keeps the correlation demo independent of participant recruitment', async () => {
    const config = readFileSync('public/incentives-corr/config.json', 'utf8');
    const result = await parseStudyConfig(config);

    expect(result.uiConfig.studyEndAutoRedirectURL).toBeUndefined();
    expect(result.uiConfig.studyEndMsg).toMatch(/demo/i);
    expect(result.uiConfig.studyEndMsg).not.toMatch(/prolific/i);
    expect(result.uiConfig.contactEmail).toBe('contact@revisit.dev');
    expect(result.uiConfig.urlParticipantIdParam).toBeUndefined();
    expect(result.uiConfig.participantNameField).toBeUndefined();
    expect(result.components.introduction).toMatchObject({ response: [] });
  });

  test('parses the factorized correlation study', async () => {
    const config = readFileSync('public/incentives-corr/config.json', 'utf8');
    const result = await parseStudyConfig(config);
    const generatedComponents = Object.values(result.components);

    expect(result.errors).toEqual([]);
    generatedComponents.filter((component) => (
      'parameters' in component && component.parameters?.taskid === 'test'
    )).forEach((component) => {
      expect(component).toMatchObject({
        type: 'website',
        response: [{ id: 'test', type: 'reactive' }],
        correctAnswer: [{ id: 'test', answer: true }],
      });
    });
    generatedComponents.filter((component) => (
      'parameters' in component && component.parameters?.r1Training !== undefined
    )).forEach((component) => {
      expect(component).toMatchObject({
        type: 'website',
        response: [{ id: 'training', type: 'reactive' }],
        correctAnswer: [{ id: 'training', answer: true }],
      });
    });
    expect(generatedComponents.filter((component) => (
      'parameters' in component && component.parameters?.taskid === 'test'
    ))).toHaveLength(65);
    expect(generatedComponents.filter((component) => (
      'parameters' in component && component.parameters?.r1Training !== undefined
    ))).toHaveLength(9);
    expect(generatedComponents.filter((component) => (
      'parameters' in component
      && component.parameters?.r1Training !== undefined
    )).map((component) => (
      'parameters' in component
        ? [component.parameters?.r1Training, component.parameters?.r2Training]
        : []
    ))).toEqual(expect.arrayContaining([
      [0.3, 0.7],
      [0.9, 0.6],
      [0.6, 0.3],
      [0.6, 0.9],
      [0.3, 0.1],
      [0.5, 0.3],
      [0.9, 0.8],
      [0.6, 0.7],
      [0.99, 0.9],
    ]));

    const sequences = generateSequenceArray({
      ...result,
      uiConfig: { ...result.uiConfig, numSequences: 4 },
    });
    expect(sequences.map((sequence) => sequence.parameters)).toEqual([
      { incentive: 'base', vis: 'pcp' },
      { incentive: 'base', vis: 'scatter' },
      { incentive: 'inc', vis: 'pcp' },
      { incentive: 'inc', vis: 'scatter' },
    ]);
    sequences.forEach((sequence) => {
      const componentNames = getSequenceFlatMap(sequence);
      const sequenceComponents = componentNames.map((name) => result.components[name]).filter(Boolean);
      const incentive = sequence.parameters?.incentive;
      const vis = sequence.parameters?.vis;
      const runtimeConfig = materializeParticipantConfig(result, sequence.parameters || {});
      expect(componentNames).toContain('introduction');
      expect(componentNames).toContain('task-details');
      expect(runtimeConfig.components.introduction).toMatchObject({
        path: `incentives-corr/assets/00-intro-${incentive}.md`,
      });
      expect(runtimeConfig.components['task-details']).toMatchObject({
        path: `incentives-corr/assets/04-instructions-${incentive}.md`,
      });
      expect(runtimeConfig.components.tutorial).toMatchObject({
        path: `incentives-corr/assets/02-tutorial-${vis}.md`,
      });
      expect(sequenceComponents.filter((component) => (
        'parameters' in component && component.parameters?.taskid === 'test'
      ))).toHaveLength(65);
      expect(sequenceComponents.filter((component) => (
        'parameters' in component && component.parameters?.taskid === 'attention'
      ))).toHaveLength(0);
      expect(sequenceComponents.filter((component) => (
        'parameters' in component && component.parameters?.r1Training !== undefined
      ))).toHaveLength(9);
    });
  });
});

describe('React component path validation', () => {
  function makeReactComponentStudyConfig(path: string) {
    return {
      $schema: '',
      studyMetadata: {
        title: 'React Path Test',
        version: '1.0',
        authors: ['Test'],
        date: '2026-08-22',
        description: 'Ensures react-component path validation behaves as expected.',
        organizations: ['Test Org'],
      },
      uiConfig: {
        contactEmail: '',
        logoPath: '',
        withProgressBar: true,
        withSidebar: false,
      },
      components: {
        trial: {
          type: 'react-component',
          path,
          response: [],
        },
      },
      sequence: {
        order: 'fixed',
        components: ['trial'],
      },
    };
  }

  test('accepts a real path under src/public', async () => {
    const result = await parseStudyConfig(JSON.stringify(
      makeReactComponentStudyConfig('demo-react-trrack/assets/DemoReactTrrack.tsx'),
    ));

    expect(result.errors).not.toContainEqual(expect.objectContaining({ message: 'Unresolved path' }));
  });

  test('rejects a path that does not resolve to a real file', async () => {
    const result = await parseStudyConfig(JSON.stringify(
      makeReactComponentStudyConfig('demo-react-trrack/assets/DoesNotExist.tsx'),
    ));

    expect(result.errors).toContainEqual(expect.objectContaining({
      message: 'Unresolved path',
      instancePath: '/components/trial/path',
    }));
  });

  test('does not flag a Handlebars-templated path, since it can only resolve at runtime', async () => {
    const result = await parseStudyConfig(JSON.stringify(
      makeReactComponentStudyConfig('demo-react-trrack/assets/{{file}}.tsx'),
    ));

    expect(result.errors).not.toContainEqual(expect.objectContaining({ message: 'Unresolved path' }));
  });

  test('rejects a path with malformed Handlebars syntax instead of treating it as templated', async () => {
    const result = await parseStudyConfig(JSON.stringify(
      makeReactComponentStudyConfig('demo-react-trrack/assets/{{file.tsx'),
    ));

    expect(result.errors).toContainEqual(expect.objectContaining({
      message: 'Unresolved path',
      instancePath: '/components/trial/path',
    }));
  });

  test.each([
    'demo-react-trrack/assets/{{#if file}}thing.tsx',
    'demo-react-trrack/assets/{{else}}.tsx',
    'demo-react-trrack/assets/{{! comment}}missing.tsx',
    'demo-react-trrack/assets/{{"literal"}}.tsx',
    'demo-react-trrack/assets/{{> missingPartial}}.tsx',
  ])('rejects a path with no valid runtime expression: %s', async (path) => {
    const result = await parseStudyConfig(JSON.stringify(makeReactComponentStudyConfig(path)));

    expect(result.errors).toContainEqual(expect.objectContaining({
      message: 'Unresolved path',
      instancePath: '/components/trial/path',
    }));
  });
});

describe('conditional response config', () => {
  function configWithCondition(condition: object, controller: object = { type: 'radio', options: ['yes', 'no'] }) {
    return {
      $schema: '',
      studyMetadata: {
        title: 'Visibility', version: '1', authors: [], date: '', description: '', organizations: [],
      },
      uiConfig: {
        contactEmail: '', logoPath: '', withSidebar: false, withProgressBar: true,
      },
      components: {
        form: {
          type: 'questionnaire',
          response: [
            {
              id: 'attended', prompt: '', ...controller,
            },
            {
              id: 'name', type: 'shortText', prompt: '', visibleIf: condition,
            },
            {
              id: 'text', type: 'textOnly', prompt: '', visibleIf: condition,
            },
            { id: 'divider', type: 'divider', visibleIf: condition },
          ],
        },
      },
      sequence: { order: 'fixed', components: ['form'] },
    };
  }

  describe.each([
    { option: 'withOther', suffix: 'other' },
    { option: 'withDontKnow', suffix: 'dontKnow' },
  ])('auxiliary key collisions for $option', ({ option, suffix }) => {
    test.each(['local', 'base', 'library'])('rejects a conflicting response ID in a %s component', async (source) => {
      const config = configWithCondition({ responseId: 'attended', comparison: 'equals', value: 'yes' });
      const form = {
        ...config.components.form,
        response: [
          config.components.form.response[0],
          {
            id: 'q',
            type: 'radio',
            prompt: '',
            options: ['yes', 'no'],
            [option]: true,
            visibleIf: { responseId: 'attended', comparison: 'equals', value: 'yes' },
          },
          { id: `q-${suffix}`, type: 'shortText', prompt: '' },
        ],
      };
      if (source === 'library') {
        vi.mocked(fetch).mockResolvedValueOnce(mockFetchText(JSON.stringify({
          $schema: '', description: 'Auxiliary key test', components: { form }, sequences: {},
        })));
      }
      const result = await parseStudyConfig(JSON.stringify({
        ...config,
        baseComponents: source === 'base' ? { base: form } : undefined,
        importedLibraries: source === 'library' ? ['conditional'] : [],
        components: { form: source === 'local' ? form : { baseComponent: source === 'base' ? 'base' : '$conditional.components.form' } },
      }));
      expect(result.errors).toContainEqual(expect.objectContaining({
        message: `Response ID "q-${suffix}" conflicts with an auxiliary answer key for response "q"`,
        instancePath: '/components/form/response/2/id',
      }));
    });

    test('allows a suffixed response ID when the auxiliary option is disabled', async () => {
      const config = configWithCondition({ responseId: 'attended', comparison: 'equals', value: 'yes' }, {
        type: 'radio', options: ['yes', 'no'], [option]: false,
      });
      config.components.form.response[1].id = `attended-${suffix}`;
      const result = await parseStudyConfig(JSON.stringify(config));
      expect(result.errors).toEqual([]);
    });
  });

  test.each(['matrix-radio', 'matrix-checkbox'])('allows a separate -dontKnow response ID beside %s', async (type) => {
    const config = configWithCondition({ responseId: 'attended', comparison: 'equals', value: 'yes' });
    const result = await parseStudyConfig(JSON.stringify({
      ...config,
      components: {
        form: {
          type: 'questionnaire',
          response: [
            {
              id: 'matrix', type, prompt: '', withDontKnow: true, questionOptions: ['Question'], answerOptions: ['Answer'],
            },
            { id: 'matrix-dontKnow', type: 'shortText', prompt: '' },
          ],
        },
      },
    }));
    expect(result.errors).toEqual([]);
  });

  test.each([{ comparison: 'equals', value: 'yes' }, { comparison: 'doesNotEqual', value: 'no' }])('accepts visibility on input, textOnly and divider: %j', async (operator) => {
    const result = await parseStudyConfig(JSON.stringify(configWithCondition({ responseId: 'attended', ...operator })));
    expect(result.errors).toEqual([]);
  });

  test.each([
    { responseId: 'attended' },
    {
      responseId: 'attended', comparison: 'equals', value: 'yes', notEquals: 'no',
    },
    { responseId: 'attended', comparison: 'equals', value: null },
    { responseId: 'missing', comparison: 'equals', value: 'yes' },
    { responseId: 'name', comparison: 'equals', value: 'yes' },
    { responseId: 'divider', comparison: 'equals', value: 'yes' },
  ])('rejects invalid condition %j', async (condition) => {
    const result = await parseStudyConfig(JSON.stringify(configWithCondition(condition)));
    expect(result.errors.length).toBeGreaterThan(0);
  });

  describe.each(['equals', 'doesNotEqual'])('%s operand types', (comparison) => {
    test.each([
      { controller: { type: 'checkbox', options: ['yes'] }, valid: ['yes'], invalid: 'yes' },
      { controller: { type: 'dropdown', options: ['yes'], minSelections: 1 }, valid: ['yes'], invalid: 'yes' },
      { controller: { type: 'dropdown', options: ['yes'], maxSelections: 2 }, valid: ['yes'], invalid: 'yes' },
      { controller: { type: 'dropdown', options: ['yes'], maxSelections: 1 }, valid: 'yes', invalid: ['yes'] },
      { controller: { type: 'radio', options: ['yes'] }, valid: 'yes', invalid: ['yes'] },
      { controller: { type: 'buttons', options: ['yes'] }, valid: 'yes', invalid: true },
      { controller: { type: 'shortText' }, valid: '21', invalid: 21 },
      { controller: { type: 'date' }, valid: '2020-01-01', invalid: ['2020-01-01'] },
      { controller: { type: 'numerical' }, valid: 21, invalid: '21' },
    ])('matches the runtime answer shape of $controller', async ({ controller, valid, invalid }) => {
      const config = configWithCondition({ responseId: 'attended', comparison, value: valid }, controller);
      expect((await parseStudyConfig(JSON.stringify(config))).errors).toEqual([]);
      const invalidConfig = configWithCondition({ responseId: 'attended', comparison, value: invalid }, controller);
      const result = await parseStudyConfig(JSON.stringify(invalidConfig));
      expect(result.errors).toContainEqual(expect.objectContaining({
        message: expect.stringContaining(`visibleIf ${comparison} requires a `),
        instancePath: '/components/form/response/1/visibleIf',
      }));
    });
  });

  test.each(['lessThan', 'lessThanOrEqual', 'greaterThan', 'greaterThanOrEqual'])('%s accepts numerical controllers and rejects text controllers', async (comparison) => {
    const condition = { responseId: 'attended', comparison, value: 21 };
    const valid = await parseStudyConfig(JSON.stringify(configWithCondition(condition, { type: 'numerical' })));
    expect(valid.errors).toEqual([]);
    const invalid = await parseStudyConfig(JSON.stringify(configWithCondition(condition, { type: 'shortText' })));
    expect(invalid.errors).toContainEqual(expect.objectContaining({
      message: `visibleIf ${comparison} requires a numerical controller`,
      instancePath: '/components/form/response/1/visibleIf',
    }));
  });

  test.each([
    { type: 'shortText' },
    { type: 'date' },
    { type: 'radio', options: ['yes', 'no'] },
    { type: 'buttons', options: ['yes', 'no'] },
    { type: 'dropdown', options: ['yes', 'no'] },
  ])('accepts string comparisons on %j', async (controller) => {
    const config = configWithCondition({ responseId: 'attended', comparison: 'matchesRegex', value: '^(yes|no)$' }, controller);
    const result = await parseStudyConfig(JSON.stringify(config));
    expect(result.errors).toEqual([]);
  });

  test.each([
    ['contains', { type: 'numerical' }],
    ['doesNotContain', { type: 'checkbox', options: ['yes', 'no'] }],
    ['matchesRegex', { type: 'dropdown', options: ['yes', 'no'], maxSelections: 2 }],
    ['contains', { type: 'dropdown', options: ['yes', 'no'], minSelections: 1 }],
  ])('rejects %s on a non-string controller %j', async (comparison, controller) => {
    const config = configWithCondition({ responseId: 'attended', comparison, value: 'yes' }, controller);
    const result = await parseStudyConfig(JSON.stringify(config));
    expect(result.errors).toContainEqual(expect.objectContaining({
      message: `visibleIf ${comparison} requires a controller with a single string value`,
    }));
  });

  test('rejects an invalid visibility regex', async () => {
    const config = configWithCondition({ responseId: 'attended', comparison: 'matchesRegex', value: '[' });
    const result = await parseStudyConfig(JSON.stringify(config));
    expect(result.errors).toContainEqual(expect.objectContaining({
      message: 'visibleIf matchesRegex value must be a valid regular expression',
      instancePath: '/components/form/response/1/visibleIf',
      params: { action: 'Fix the regular expression pattern' },
    }));
  });

  test.each([true, false])('isCorrect=%s requires a matching correctAnswer', async (value) => {
    const config = configWithCondition({ responseId: 'attended', comparison: 'isCorrect', value });
    const valid = await parseStudyConfig(JSON.stringify({
      ...config,
      components: { form: { ...config.components.form, correctAnswer: [{ id: 'attended', answer: 'yes' }] } },
    }));
    expect(valid.errors).toEqual([]);
    const missing = await parseStudyConfig(JSON.stringify(config));
    expect(missing.errors).toContainEqual(expect.objectContaining({
      message: 'visibleIf isCorrect requires a correctAnswer for response "attended"',
    }));
    const wrongId = await parseStudyConfig(JSON.stringify({
      ...config,
      components: { form: { ...config.components.form, correctAnswer: [{ id: 'name', answer: 'yes' }] } },
    }));
    expect(wrongId.errors).toContainEqual(expect.objectContaining({
      message: 'visibleIf isCorrect requires a correctAnswer for response "attended"',
    }));
  });

  test('isCorrect accepts a scorer-only controller without a correctAnswer', async () => {
    const config = configWithCondition(
      { responseId: 'attended', comparison: 'isCorrect', value: true },
      { type: 'numerical', path: 'test-response-functions/assets/PartialScore.response.ts' },
    );

    const result = await parseStudyConfig(JSON.stringify(config));
    expect(result.errors).toEqual([]);
  });

  test('parsing downloads no study code unless a response visibility rule needs a scorer', async () => {
    const scorer = 'test-response-functions/assets/SelectionScore.response.ts';
    const stimulus = 'tutorial/assets/replication/JNDDynamic.tsx';
    const plain = configWithCondition({ responseId: 'attended', comparison: 'equals', value: 'yes' });
    (plain.components as Record<string, object>).stimulus = { type: 'react-component', path: stimulus, response: [] };
    expect((await parseStudyConfig(JSON.stringify(plain))).errors).toEqual([]);
    expect(getStudyModuleStatus(stimulus)).not.toBe('loaded');

    const scored = configWithCondition(
      { responseId: 'attended', comparison: 'isCorrect', value: true },
      { type: 'numerical', path: scorer },
    );
    (scored.components as Record<string, object>).stimulus = { type: 'react-component', path: stimulus, response: [] };
    expect((await parseStudyConfig(JSON.stringify(scored))).errors).toEqual([]);
    // Only response modules load, so the scorer check can run; stimuli wait for the study shell.
    expect(getStudyModuleStatus(scorer)).toBe('loaded');
    expect(getStudyModuleStatus(stimulus)).not.toBe('loaded');
  });

  test('isCorrect rejects a validation-only controller without a correctAnswer', async () => {
    const config = configWithCondition(
      { responseId: 'attended', comparison: 'isCorrect', value: true },
      { type: 'numerical', path: 'test-response-functions/assets/EvenNumber.response.ts' },
    );

    const result = await parseStudyConfig(JSON.stringify(config));
    expect(result.errors).toContainEqual(expect.objectContaining({
      message: 'visibleIf isCorrect requires a correctAnswer for response "attended"',
    }));
  });

  test.each(['local', 'library'])('isCorrect accepts a correctAnswer inherited from a %s base', async (source) => {
    const config = configWithCondition({ responseId: 'attended', comparison: 'isCorrect', value: true });
    const base = { ...config.components.form, correctAnswer: [{ id: 'attended', answer: 'yes' }] };
    if (source === 'library') {
      vi.mocked(fetch).mockResolvedValueOnce(mockFetchText(JSON.stringify({
        $schema: '', description: 'Correctness conditions', components: { form: base }, sequences: {},
      })));
    }
    const result = await parseStudyConfig(JSON.stringify({
      ...config,
      baseComponents: source === 'local' ? { base } : undefined,
      importedLibraries: source === 'library' ? ['conditional'] : [],
      components: { form: { baseComponent: source === 'local' ? 'base' : '$conditional.components.form' } },
    }));
    expect(result.errors).toEqual([]);
  });

  test('rejects cyclic dependencies', async () => {
    const config = configWithCondition({ responseId: 'attended', comparison: 'equals', value: 'yes' });
    Object.assign(config.components.form.response[0], { visibleIf: { responseId: 'name', comparison: 'equals', value: 'university' } });
    const result = await parseStudyConfig(JSON.stringify(config));
    expect(result.errors.some((error) => error.message.includes('cyclic'))).toBe(true);
  });

  test('validates inherited responses using the same merged config as runtime', async () => {
    const config = configWithCondition({ responseId: 'attended', comparison: 'equals', value: 'yes' });
    const result = await parseStudyConfig(JSON.stringify({
      ...config,
      baseComponents: { base: config.components.form },
      components: { form: { baseComponent: 'base' } },
    }));
    expect(result.errors).toEqual([]);
  });

  test.each(['local', 'library-internal', 'library-external'])('replaces inherited visibility operators through %s inheritance and materialization', async (source) => {
    const config = configWithCondition({ responseId: 'attended', comparison: 'equals', value: 'yes' });
    const replacement = { responseId: 'attended', comparison: 'doesNotEqual', value: 'yes' };
    const override = configWithCondition(replacement).components.form.response;
    const library = {
      $schema: '',
      description: 'Conditional inheritance test',
      baseComponents: { base: config.components.form },
      components: source === 'library-internal'
        ? { form: { baseComponent: 'base', response: override } }
        : { form: config.components.form },
      sequences: {},
    };
    if (source !== 'local') vi.mocked(fetch).mockResolvedValueOnce(mockFetchText(JSON.stringify(library)));
    const result = await parseStudyConfig(JSON.stringify({
      ...config,
      baseComponents: source === 'local' ? { base: config.components.form } : undefined,
      importedLibraries: source === 'local' ? [] : ['conditional'],
      components: {
        form: {
          baseComponent: source === 'local' ? 'base' : '$conditional.components.form',
          ...(source === 'library-internal' ? {} : { response: override }),
        },
      },
    }));
    expect(result.errors).toEqual([]);
    const materialized = materializeParticipantConfig(result, {});
    const responses = materialized.components.form.response ?? [];
    expect(responses[1].visibleIf).toEqual(replacement);
    expect(resolveResponseVisibility(responses, { attended: 'no' }).visibleIds.has('name')).toBe(true);
    expect(resolveResponseVisibility(responses, { attended: 'yes' }).visibleIds.has('name')).toBe(false);
  });

  test('accepts conditional responses from imported libraries', async () => {
    const config = configWithCondition({ responseId: 'attended', comparison: 'equals', value: 'yes' });
    vi.mocked(fetch).mockResolvedValueOnce(mockFetchText(JSON.stringify({
      $schema: '',
      description: 'Conditional response library',
      components: { form: config.components.form },
      sequences: {},
    })));
    const result = await parseStudyConfig(JSON.stringify({
      ...config,
      importedLibraries: ['conditional'],
      components: { form: { baseComponent: '$conditional.components.form' } },
    }));
    expect(result.errors).toEqual([]);
  });
});

describe('training feedback configuration', () => {
  const makeConfig = () => {
    const config = JSON.parse(readFileSync('public/demo-training/config.json', 'utf8'));
    config.components['simple-dropbox'].correctAnswer[0].acceptableAnswers = ['Stacked Bar'];
    config.components['simple-dropbox'].correctAnswer[0].feedback = {
      correctText: ['Good choice', 'You got it!'], incorrectText: 'Try again', incorrectTextByValue: { '100% Stacked Bar': 'This option hides the total.' }, hints: ['Think about the shape', 'Hint: choose a bar'], exhaustedText: 'Training finished',
    };
    return config;
  };

  test('accepts and preserves alternative answers and answer-specific feedback', async () => {
    const config = makeConfig();
    const parsed = await parseStudyConfig(JSON.stringify(config));
    expect(parsed.errors).toEqual([]);
    expect(parsed.components['simple-dropbox']).toMatchObject(config.components['simple-dropbox']);
  });

  test.each(['uiConfig', 'component'])('rejects custom feedback at the %s level', async (level) => {
    const config = makeConfig();
    const target = level === 'uiConfig' ? config.uiConfig : config.components['simple-dropbox'];
    target.feedback = { correctText: 'This belongs on an answer' };
    const parsed = await parseStudyConfig(JSON.stringify(config));
    expect(parsed.errors.length).toBeGreaterThan(0);
  });

  test.each([
    ['acceptableAnswers', 'Bar'],
    ['feedback', { correctText: 4 }],
    ['feedback', { incorrectText: ['Try again', 4] }],
    ['feedback', { incorrectTextByValue: { a: 4 } }],
    ['feedback', { hints: 'Try a bar' }],
    ['feedback', { hints: ['First hint', 4] }],
  ])('rejects invalid %s', async (field, value) => {
    const config = makeConfig();
    config.components['simple-dropbox'].correctAnswer[0][field] = value;
    const parsed = await parseStudyConfig(JSON.stringify(config));
    expect(parsed.errors.length).toBeGreaterThan(0);
  });
});

describe('standalone correct-answer acceptance rules', () => {
  const makeConfig = (definition: object) => {
    const config = JSON.parse(readFileSync('public/demo-answer-feedback/config.json', 'utf8'));
    config.components['Numeric Ranges'].correctAnswer[0] = { id: 'closed-range', ...definition };
    return config;
  };

  test.each([
    { answer: 0 },
    { acceptableAnswers: [-3, 0, 3] },
    { acceptableLow: -1, acceptableHigh: 1 },
    { acceptableLow: 0 },
    { acceptableHigh: 0 },
    { answer: 0, acceptableLow: -1, acceptableHigh: 1 },
    { answer: 23, acceptableLow: 23, acceptableHigh: 25 },
    { answer: 25, acceptableLow: 23, acceptableHigh: 25 },
    { answer: 0, acceptableAnswers: [1, 2] },
  ])('accepts %j', async (definition) => {
    const config = makeConfig(definition);
    const parsed = await parseStudyConfig(JSON.stringify(config));
    expect(parsed.errors).toEqual([]);
    expect(parsed.components['Numeric Ranges'].correctAnswer?.[0]).toEqual({ id: 'closed-range', ...definition });
  });

  test.each([
    { answer: 0, acceptableLow: 1 },
    { answer: 2, acceptableHigh: 1 },
    { answer: 0, acceptableLow: 2, acceptableHigh: 1 },
  ])('rejects answers outside or inverted numeric bounds: %j', async (definition) => {
    const parsed = await parseStudyConfig(JSON.stringify(makeConfig(definition)));
    expect(parsed.errors).toContainEqual(expect.objectContaining({
      instancePath: '/components/Numeric Ranges/correctAnswer/0',
    }));
  });

  test.each([
    ['NaN', '.nan'],
    ['positive infinity', '.inf'],
    ['negative infinity', '-.inf'],
  ])('rejects a %s numeric bound in parser errors', async (_description, yamlValue) => {
    const config = makeConfig({ answer: 24, acceptableLow: 23, acceptableHigh: 25 });
    const yaml = JSON.stringify(config).replace('"acceptableLow":23', `"acceptableLow": ${yamlValue}`);

    const parsed = await parseStudyConfig(yaml);

    expect(parsed.errors).toContainEqual(expect.objectContaining({
      instancePath: '/components/Numeric Ranges/correctAnswer/0/acceptableLow',
      message: 'must be number',
    }));
  });

  test('accepts a numeric answer template with bounds', async () => {
    const config = makeConfig({ answer: '{{target}}', acceptableLow: 23, acceptableHigh: 25 });
    const parsed = await parseStudyConfig(JSON.stringify(config));
    expect(parsed.errors).toEqual([]);
  });

  test.each([
    {},
    { acceptableAnswers: [] },
    { answer: 'not numeric', acceptableLow: 0 },
  ])('rejects an invalid acceptance rule %j', async (definition) => {
    const parsed = await parseStudyConfig(JSON.stringify(makeConfig(definition)));
    expect(parsed.errors).toContainEqual(expect.objectContaining({
      instancePath: '/components/Numeric Ranges/correctAnswer/0',
    }));
  });

  test('validates acceptance rules inherited from base components', async () => {
    const config = makeConfig({ acceptableHigh: 0 });
    config.baseComponents = { rangeBase: config.components['Numeric Ranges'] };
    config.components['Numeric Ranges'] = { baseComponent: 'rangeBase' };
    expect((await parseStudyConfig(JSON.stringify(config))).errors).toEqual([]);
    config.baseComponents.rangeBase.correctAnswer[0] = { id: 'closed-range' };
    const parsed = await parseStudyConfig(JSON.stringify(config));
    expect(parsed.errors).toContainEqual(expect.objectContaining({
      instancePath: '/baseComponents/rangeBase/correctAnswer/0',
    }));
  });
});

test('test-parser-errors study config displays numeric answer-bound parser errors', async () => {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
    text: () => Promise.resolve(readFileSync('public/libraries/test/config.json', 'utf8')),
  }));
  const parsed = await parseStudyConfig(readFileSync('public/test-parser-errors/config.json', 'utf8'));

  expect(parsed.errors).toContainEqual(expect.objectContaining({
    instancePath: '/components/answer-higher/correctAnswer/0',
    message: 'answer must be less than or equal to acceptableHigh (15)',
    category: 'invalid-config',
  }));
  expect(parsed.errors).toContainEqual(expect.objectContaining({
    instancePath: '/components/answer-lower/correctAnswer/0',
    message: 'answer must be greater than or equal to acceptableLow (13)',
    category: 'invalid-config',
  }));
});

test.each([['date', '11/02/2026'], ['time', '12:30']])('followup: validates materialized %s defaults', async (type, value) => {
  const config = JSON.parse(readFileSync('public/demo-factors-markdown-stroop/config.json', 'utf8'));
  config.factors = { visit: [value] };
  config.betweenSubjects = [];
  config.baseComponents = {
    task: {
      type: 'questionnaire',
      response: [{
        id: 'visit', type, prompt: 'Visit', default: '{{visit}}',
      }],
    },
  };
  config.components = {};
  config.sequence = {
    order: 'fixed',
    components: [{
      type: 'factor', id: 'visits', factor: 'visit', components: 'task',
    }],
  };
  const parsed = await parseStudyConfig(JSON.stringify(config));
  expect(Object.values(parsed.components)[0].response?.[0]).toMatchObject({ default: value });
  expect(parsed.errors).toEqual([]);
  config.factors.visit = ['invalid'];
  expect((await parseStudyConfig(JSON.stringify(config))).errors).not.toEqual([]);
});

describe('YAML parser loading', () => {
  // Other tests in this file may load YAML, so start each test from a clean count.
  beforeEach(() => {
    yamlLoader.calls = 0;
    yamlLoader.failure = null;
  });

  test('is skipped for JSON configs', async () => {
    await parseStudyConfig('{}');
    expect(yamlLoader.calls).toBe(0);
  });

  test('propagates a failed download instead of reporting an invalid config', async () => {
    yamlLoader.failure = new DeferredModuleLoadError(new TypeError('Failed to fetch dynamically imported module'));
    await expect(parseStudyConfig('title: yaml')).rejects.toBe(yamlLoader.failure);
  });
});

describe('factor parameters in numerical correct answers', () => {
  function makeConfig(answer: string): StudyConfig {
    return {
      $schema: '',
      studyMetadata: {
        title: 'Factor answer', version: 'pilot', authors: ['reVISit'], date: '2026-11-25', description: '', organizations: [],
      },
      uiConfig: {
        contactEmail: 'researcher@example.com', logoPath: '', withProgressBar: false, withSidebar: false, autoDownloadStudy: false, numSequences: 2,
      },
      baseComponents: {
        training: {
          type: 'questionnaire',
          parameters: { taskid: 'train' },
          response: [{ id: 'trainingProp', type: 'numerical', prompt: '{{promptText}}' }],
          correctAnswer: [{ id: 'trainingProp', answer }],
        },
      },
      components: {},
      factors: {
        mapping: ['pitch', 'loudness', 'speech'],
        trainProp: [20, 37, 52, 74],
        trainPropCond: { action: 'cross', factors: ['mapping', 'trainProp'], as: ['mapping', 'value'] },
      },
      sequence: {
        order: 'fixed',
        components: [{
          type: 'factor', id: 'trainingBlock', factor: 'trainPropCond', components: 'training',
        }],
      },
    };
  }

  test('reports the missing factor name once at the authored answer', async () => {
    const parsed = await parseStudyConfig(JSON.stringify(makeConfig('{{ trainProp }}')));

    expect(parsed.errors).toEqual([]);
    expect(JSON.parse(JSON.stringify(parsed))).not.toHaveProperty('gradingWarnings');
    expect(parsed.gradingWarnings).toEqual([expect.objectContaining({
      instancePath: '/baseComponents/training/correctAnswer/0/answer',
      message: expect.stringMatching(/trainingBlock.*\{\{ trainProp \}\}.*trainingProp/),
      params: { action: expect.stringContaining('mapping, taskid, value') },
    })]);
  });

  test.each([
    [' {{missing}} ', ['missing']],
    ['{{value}}.{{missing}}0{{other}}{{missing}}', ['missing', 'other']],
  ] as const)('reports each unresolved parameter in %s', async (answer, names) => {
    const parsed = await parseStudyConfig(JSON.stringify(makeConfig(answer)));
    expect(parsed.gradingWarnings?.map((warning) => warning.message)).toEqual(
      names.map((name) => expect.stringContaining(`"{{${name}}}"`)),
    );
  });

  test('reports the unresolved alternative at its own field and preserves valid alternatives', async () => {
    const config = makeConfig('{{value}}');
    config.baseComponents!.training.correctAnswer = [{
      id: 'trainingProp', acceptableAnswers: ['{{value}}', '{{missing}}'],
    }];
    const parsed = await parseStudyConfig(JSON.stringify(config));

    expect(parsed.errors).toEqual([]);
    expect(parsed.gradingWarnings).toEqual([expect.objectContaining({
      instancePath: '/baseComponents/training/correctAnswer/0/acceptableAnswers/1',
      message: expect.stringContaining('{{missing}}'),
    })]);
    const trial = Object.values(materializeParticipantConfig(parsed, {}).components)[0];
    if ('baseComponent' in trial) throw new Error('Expected a materialized trial');
    expect(unresolvedNumericalAnswers(trial)).toEqual([{
      id: 'trainingProp', index: 0, field: 'acceptableAnswers/1', token: '{{missing}}',
    }]);
    expect(scoreResponseAnswer(20, trial.correctAnswer?.[0], trial.response?.[0])).toBe(1);
  });

  test('does not require a preferred answer when numeric bounds determine the grade', async () => {
    const config = makeConfig('{{missing}}');
    config.baseComponents!.training.correctAnswer![0].acceptableLow = 10;
    config.baseComponents!.training.correctAnswer![0].acceptableHigh = 20;
    const parsed = await parseStudyConfig(JSON.stringify(config));

    expect(parsed.errors).toEqual([]);
    expect(parsed.gradingWarnings).toBeUndefined();
    const trial = Object.values(materializeParticipantConfig(parsed, {}).components)[0];
    if ('baseComponent' in trial) throw new Error('Expected a materialized trial');
    expect(unresolvedNumericalAnswers(trial)).toEqual([]);
    expect(scoreResponseAnswer(15, trial.correctAnswer?.[0], trial.response?.[0])).toBe(1);
  });

  test('grades a number assembled from multiple parameter tokens', async () => {
    const config = makeConfig(' {{value}}.{{digit}} ');
    config.baseComponents!.training.parameters = { digit: 5 };
    const parsed = await parseStudyConfig(JSON.stringify(config));
    expect(parsed.errors).toEqual([]);
    const trial = Object.values(parsed.components)[0];
    expect(scoreResponseAnswer(20.5, trial.correctAnswer?.[0], trial.response?.[0])).toBe(1);
  });

  test('grades every generated trial using the aliased value', async () => {
    const parsed = await parseStudyConfig(JSON.stringify(makeConfig('{{value}}')));
    expect(parsed.errors).toEqual([]);

    const trials = Object.values(parsed.components);
    expect(trials).toHaveLength(12);
    trials.forEach((trial) => {
      const value = 'parameters' in trial ? trial.parameters?.value : undefined;
      if (typeof value !== 'number') throw new Error('Expected a numerical trial value');
      expect([20, 37, 52, 74]).toContain(value);
      expect(trial.parameters).not.toHaveProperty('trainProp');
      expect(trial.correctAnswer?.[0].answer).toBe(String(value));
      expect(scoreResponseAnswer(value, trial.correctAnswer?.[0], trial.response?.[0])).toBe(1);
      expect(scoreResponseAnswer(1, trial.correctAnswer?.[0], trial.response?.[0])).toBe(0);
    });
  });

  test('warns about a local numerical answer that still references itself after the final pass', async () => {
    const config = makeConfig('{{expected}}');
    config.baseComponents!.training.parameters = { expected: '{{expected}}' };
    const parsed = await parseStudyConfig(JSON.stringify(config));
    expect(parsed.errors).toEqual([]);
    expect(parsed.gradingWarnings).toEqual([expect.objectContaining({
      instancePath: '/baseComponents/training/correctAnswer/0/answer',
      message: expect.stringContaining('{{expected}}'),
      params: { action: 'Set parameter "expected" to a concrete numeric value or supply a numeric answer' },
    })]);
  });

  test('checks heterogeneous assignments after resolving the parameters for their trial', async () => {
    const config = makeConfig('{{expected}}');
    config.betweenSubjects = ['arm'];
    config.factors!.arm = [{ expected: 20 }, { other: 37 }];
    const parsed = await parseStudyConfig(JSON.stringify(config));
    expect(parsed.errors).toEqual([]);
    const issues = generateSequenceArray(parsed).map((sequence) => {
      const runtime = materializeParticipantConfig(parsed, sequence.parameters ?? {});
      const trial = runtime.components[getSequenceFlatMap(sequence)[0]];
      if ('baseComponent' in trial) throw new Error('Expected a materialized trial');
      return unresolvedNumericalAnswers(trial);
    });
    expect(issues).toEqual([[], [{
      id: 'trainingProp', index: 0, field: 'answer', token: '{{expected}}',
    }]]);
  });

  test('allows a local token that resolves during participant materialization', async () => {
    const config = makeConfig('{{expected}}');
    config.baseComponents!.training.parameters = { expected: '{{alias}}', alias: '{{value}}' };

    const parsed = await parseStudyConfig(JSON.stringify(config));
    expect(parsed.errors).toEqual([]);
    expect(Object.values(parsed.components)[0].correctAnswer?.[0].answer).toBe('{{value}}');
    const runtime = materializeParticipantConfig(parsed, {});
    const trial = Object.values(runtime.components)[0];
    expect(scoreResponseAnswer(20, trial.correctAnswer?.[0], trial.response?.[0])).toBe(1);
  });

  test.each<[string, Record<string, Factor>]>([
    ['expected', { expected: [20, 37] }],
    ['arm', { arm: [{ expected: 20 }, { expected: 37 }] }],
    ['crossed', {
      expectedLevels: [20, 37],
      label: ['training'],
      crossed: { action: 'cross', factors: ['expectedLevels', 'label'], as: ['expected', 'kind'] },
    }],
  ])('resolves the answer from between-subjects factor %s', async (factorName, factors) => {
    const config = makeConfig('{{expected}}');
    const parsed = await parseStudyConfig(JSON.stringify({
      ...config,
      betweenSubjects: [factorName],
      factors: { ...config.factors, ...factors },
    }));
    expect(parsed.errors).toEqual([]);
    const sequences = generateSequenceArray(parsed);
    const expectedValues = [20, 37];
    expect(sequences.map((sequence) => sequence.parameters?.expected)).toEqual(expectedValues);
    sequences.forEach((sequence, index) => {
      const runtime = materializeParticipantConfig(parsed, sequence.parameters ?? {});
      const trial = runtime.components[getSequenceFlatMap(sequence)[0]];
      expect(scoreResponseAnswer(expectedValues[index], trial.correctAnswer?.[0], trial.response?.[0])).toBe(1);
    });
  });

  test('leaves unused base templates and literal text answers alone', async () => {
    const config = makeConfig('{{unusedParameter}}');
    config.baseComponents!.unused = config.baseComponents!.training;
    config.baseComponents!.training = {
      type: 'questionnaire',
      response: [{ id: 'trainingProp', type: 'shortText', prompt: '{{promptText}}' }],
      correctAnswer: [{ id: 'trainingProp', answer: '{{literalText}}' }],
    };
    const parsed = await parseStudyConfig(JSON.stringify(config));
    expect(parsed.errors).toEqual([]);
    expect(Object.values(parsed.components)[0].correctAnswer?.[0].answer).toBe('{{literalText}}');
  });

  test('checks numerical answers when the response module only validates input', async () => {
    const config = makeConfig('{{missing}}');
    config.baseComponents!.training.response![0].path = 'test-response-functions/assets/EvenNumber.response.ts';
    const parsed = await parseStudyConfig(JSON.stringify(config));
    expect(parsed.errors).toEqual([]);
    expect(parsed.gradingWarnings).toEqual([expect.objectContaining({
      instancePath: '/baseComponents/training/correctAnswer/0/answer',
      message: expect.stringContaining('{{missing}}'),
    })]);
  });

  test('lets a response module interpret its expected answer', async () => {
    const config = makeConfig('{{literalText}}');
    config.baseComponents!.training.response = [{
      id: 'trainingProp',
      type: 'numerical',
      prompt: '',
      path: 'test-response-functions/assets/PartialScore.response.ts',
    }];

    const parsed = await parseStudyConfig(JSON.stringify(config));
    expect(parsed.errors).toEqual([]);
    expect(Object.values(parsed.components)[0].correctAnswer?.[0].answer).toBe('{{literalText}}');
  });
});

test('a parsed inherited component with an omitted response list has no unresolved numerical grading rules', async () => {
  const config = {
    ...makeTestStudyConfig(),
    baseComponents: { blank: { type: 'questionnaire', correctAnswer: [{ id: 'retired', answer: 20 }] } },
    components: { intro: { baseComponent: 'blank' } },
    sequence: { order: 'fixed', components: ['intro'] },
  };
  const parsed = await parseStudyConfig(JSON.stringify(config));
  expect(parsed.errors).toEqual([]);
  const participantConfig = materializeParticipantConfig(parsed, {});
  const authored = studyComponentToIndividualComponent(parsed.components.intro, parsed);
  expect(authored.response).toBeUndefined();
  expect(unresolvedNumericalAnswers(authored)).toEqual([]);

  const [sequence] = await generateSequenceArray(parsed);
  const { store } = await studyStoreCreator(
    'inherited-test',
    participantConfig,
    sequence,
    {
      userAgent: 'test-agent', resolution: { width: 1024, height: 768 }, language: 'en', ip: null,
    },
    {},
    { dataCollectionEnabled: true, developmentModeEnabled: false, dataSharingEnabled: false },
    'participant',
    false,
    false,
  );
  expect(store.getState().answers.intro_0.formOrder?.response).toEqual([]);
});
