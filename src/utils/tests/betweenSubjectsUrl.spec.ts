import { expect, test } from 'vitest';
import { makeStudyConfig } from '../../tests/utils';
import { materializeParticipantConfig } from '../../parser/libraryParser';
import type { Sequence } from '../../store/types';
import { getBetweenSubjectsUrlOptions, getSequencesMatchingUrlFactors } from '../betweenSubjectsUrl';

test('parses plain URL values and keeps generated links stable when a level is appended', () => {
  const original = makeStudyConfig({
    betweenSubjects: ['size', 'palette', 'stacked'],
    factors: { size: ['24'], palette: [{ theme: 'dark', contrast: true }], stacked: [true] },
  });
  const updated = { ...original, factors: { ...original.factors, size: ['24', 24] } };
  const row: Sequence = {
    orderPath: '', order: 'fixed', components: [], skip: [],
  };
  const parameters = { palette: { theme: 'dark', contrast: true }, stacked: true };
  const numeric = { ...row, parameters: { ...parameters, size: 24 } };
  const text = { ...row, parameters: { ...parameters, size: '24' } };
  const originalLink = getBetweenSubjectsUrlOptions(original)[0].options[0].value;
  expect(getSequencesMatchingUrlFactors(original, { size: '24' }, [text])).toEqual([text]);
  expect(getSequencesMatchingUrlFactors(updated, { size: originalLink }, [numeric, text])).toEqual([text]);
  expect(getSequencesMatchingUrlFactors(updated, { size: 'number:24' }, [numeric, text])).toEqual([numeric]);
  expect(() => getSequencesMatchingUrlFactors(updated, { size: '24' }, [numeric, text])).toThrow(/ambiguous value/);
  expect(getSequencesMatchingUrlFactors(updated, {
    size: '24.0', palette: '{ "contrast": true, "theme": "dark" }', stacked: 'true',
  }, [numeric, text])).toEqual([numeric]);
});

test('leaves built-in and study-specific URL parameters available for their existing uses', () => {
  const config = makeStudyConfig({
    uiConfig: { urlParticipantIdParam: 'recruitmentId' },
    components: {
      survey: {
        response: [{
          id: 'group', type: 'shortText', prompt: 'Group', paramCapture: 'group',
        }],
      },
    },
    betweenSubjects: ['condition', 'recruitmentId', 'group', 'theme'],
    factors: {
      condition: ['color'], recruitmentId: ['A'], group: ['test'], theme: ['dark'],
    },
  });
  expect(getBetweenSubjectsUrlOptions(config).map(({ name }) => name)).toEqual(['theme']);
  expect(getSequencesMatchingUrlFactors(config, {
    condition: 'other', recruitmentId: 'user-17', group: 'other', campaign: 'fall',
  }, [])).toBeUndefined();
});

test('reserves response capture names from inherited and participant templates', () => {
  const config = makeStudyConfig({
    betweenSubjects: ['group', 'theme', 'stimulus'],
    factors: { group: ['control', 'treatment'], theme: ['dark'], stimulus: [{ captureTheme: 'theme' }] },
    baseComponents: {
      survey: {
        response: [
          {
            id: 'group', type: 'shortText', prompt: 'Group', paramCapture: '{{captureGroup}}',
          },
          {
            id: 'theme', type: 'shortText', prompt: 'Theme', paramCapture: '{{captureTheme}}',
          },
        ],
      },
    },
    components: {
      trial: { baseComponent: 'survey', parameters: { captureGroup: 'group' } },
    },
  });
  const runtime = materializeParticipantConfig(config, { captureTheme: 'theme' });
  expect(runtime.components.trial.response?.map(({ paramCapture }) => paramCapture)).toEqual(['group', 'theme']);
  expect(getBetweenSubjectsUrlOptions(config).map(({ name }) => name)).toEqual(['stimulus']);
  expect(getSequencesMatchingUrlFactors(config, { group: 'recruitment-code', theme: 'captured-value' }, [])).toBeUndefined();
});
