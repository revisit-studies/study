import { describe, expect, test } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import {
  collectStudyModulePaths, ensureStudyConfigModules, getStudyModule, getStudyModuleStatus, hasStudyModule, loadStudyModule, preloadStudyConfigModules, StudyModuleLoadError, useStudyModules,
} from '../studyModules';
import { materializeParticipantConfig } from '../../parser/libraryParser';
import { makeStudyConfig } from '../../tests/utils';

// Each test uses its own file: loaded modules stay loaded for the whole run.
describe('studyModules', () => {
  test('knows which study files exist without loading them', () => {
    expect(hasStudyModule('test-step-logic/func.ts')).toBe(true);
    expect(hasStudyModule('test-step-logic/missing.ts')).toBe(false);
    expect(getStudyModuleStatus('test-step-logic/missing.ts')).toBe('missing');
  });

  test('a synchronous lookup starts loading and reports the file once it arrives', async () => {
    const path = 'test-step-logic/func.ts';
    expect(getStudyModule(path)).toBeUndefined();
    expect(getStudyModuleStatus(path)).toBe('loading');

    const module = await loadStudyModule(path);

    expect(typeof module?.default).toBe('function');
    expect(getStudyModule(path)).toBe(module);
    expect(getStudyModuleStatus(path)).toBe('loaded');
  });

  test('concurrent loads share one request', async () => {
    const path = 'test-response-functions/assets/EvenNumber.response.ts';
    const first = loadStudyModule(path);
    const second = loadStudyModule(path);
    expect(second).toBe(first);
    expect(await first).toBe(await second);
  });

  test('a missing file resolves to null', async () => {
    await expect(loadStudyModule('test-step-logic/missing.ts')).resolves.toBeNull();
  });

  test('collects every study file a config names, wherever it appears', () => {
    const paths = collectStudyModulePaths({
      components: {
        stimulus: { type: 'react-component', path: 'test-step-logic/Example.tsx' },
        markdown: { type: 'markdown', path: 'test-step-logic/intro.md' },
        scored: {
          type: 'questionnaire',
          response: [{ id: 'q', type: 'numerical', path: 'test-response-functions/assets/GameScore.ts' }],
        },
      },
      sequence: { order: 'dynamic', functionPath: 'test-step-logic/func.ts', components: [] },
      templated: { type: 'react-component', path: '{{file}}.tsx' },
    });

    expect([...paths].sort()).toEqual([
      'test-response-functions/assets/GameScore.ts',
      'test-step-logic/Example.tsx',
      'test-step-logic/func.ts',
    ]);
  });

  test('preloading a config makes its files available synchronously', async () => {
    await preloadStudyConfigModules({ response: [{ path: 'test-response-functions/assets/SliderScore.ts' }] });
    expect(getStudyModuleStatus('test-response-functions/assets/SliderScore.ts')).toBe('loaded');
  });

  test('a templated scorer path is loaded once a participant\'s parameters fill it in', async () => {
    const config = makeStudyConfig({
      components: {
        trial: {
          type: 'questionnaire',
          response: [{
            id: 'controller', type: 'numerical', prompt: 'Score', path: 'test-response-functions/assets/{{scorer}}.response.ts',
          }],
        },
      },
      sequence: { order: 'fixed', components: ['trial'] },
    });
    const scorer = 'test-response-functions/assets/ContextAwareScore.response.ts';
    // The canonical config names no loadable file; the participant's does.
    expect(collectStudyModulePaths(config).size).toBe(0);
    await ensureStudyConfigModules(materializeParticipantConfig(config, { scorer: 'ContextAwareScore' }));
    expect(getStudyModuleStatus(scorer)).toBe('loaded');
  });

  test('a dynamic block whose function file is missing stops startup instead of loading forever', async () => {
    const config = makeStudyConfig({
      sequence: {
        order: 'fixed',
        components: [{
          id: 'funcBlock', order: 'dynamic', functionPath: 'test-step-logic/removed.ts', parameters: {},
        }],
      },
    } as never);
    await expect(ensureStudyConfigModules(config)).rejects.toThrow(StudyModuleLoadError);
    await expect(ensureStudyConfigModules(config)).rejects.toMatchObject({ paths: ['test-step-logic/removed.ts'] });
    // Analysis only scores answers, so a function file removed since an older
    // config was active must not block it.
    await expect(ensureStudyConfigModules(config, { requireDynamicFunctions: false })).resolves.toBeUndefined();
  });

  test('components re-render when a study file finishes loading', async () => {
    const path = 'test-response-functions/assets/SelectionScore.response.ts';
    const { result } = renderHook(() => {
      useStudyModules();
      return getStudyModule(path);
    });
    expect(result.current).toBeUndefined();

    await act(async () => {
      await loadStudyModule(path);
    });

    expect(result.current).toBeDefined();
  });
});
