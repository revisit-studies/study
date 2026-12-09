import {
  afterEach, beforeEach, describe, expect, test, vi,
} from 'vitest';
import { readFileSync } from 'node:fs';
import { parseStudyConfig } from '../parser';
import { DeferredModuleLoadError } from '../../utils/deferredModules';
import type * as DeferredModules from '../../utils/deferredModules';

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

const minimalConfig = {
  $schema: '',
  studyMetadata: {
    title: 'YAML Test',
    version: '1.0',
    authors: ['Test'],
    date: '2026-12-08',
    description: 'Checks when the YAML parser is loaded.',
    organizations: ['Test Org'],
  },
  uiConfig: {
    contactEmail: '',
    logoPath: '',
    withProgressBar: true,
    withSidebar: false,
  },
  components: {
    question: { type: 'questionnaire', response: [] },
  },
  sequence: { order: 'fixed', components: ['question'] },
};

describe('parseStudyConfig YAML loading', () => {
  beforeEach(() => {
    yamlLoader.calls = 0;
    yamlLoader.failure = null;
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  test('does not load the YAML parser for a JSON config', async () => {
    const result = await parseStudyConfig(JSON.stringify(minimalConfig));

    expect(result.errors).toEqual([]);
    expect(yamlLoader.calls).toBe(0);
  });

  test('loads the YAML parser on demand for a YAML config', async () => {
    const yamlConfig = readFileSync('public/demo-yaml/config.yaml', 'utf8');

    const result = await parseStudyConfig(yamlConfig);

    expect(yamlLoader.calls).toBe(1);
    expect(result.studyMetadata.title).toBe('HTML stimulus loaded from YAML config');
    expect(result.errors).toEqual([]);
  });

  test('propagates a failed YAML parser download instead of reporting an invalid config', async () => {
    const failure = new DeferredModuleLoadError('the YAML parser', new TypeError('Failed to fetch dynamically imported module'));
    yamlLoader.failure = failure;

    await expect(parseStudyConfig('title: not json')).rejects.toBe(failure);
  });
});
