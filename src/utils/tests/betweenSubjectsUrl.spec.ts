import { expect, test } from 'vitest';
import { makeStudyConfig } from '../../tests/utils';
import type { Sequence } from '../../store/types';
import { getBetweenSubjectsUrlOptions, getSequencesMatchingUrlFactors } from '../betweenSubjectsUrl';

test('factor links distinguish levels with the same spelling and match object levels', () => {
  const config = makeStudyConfig({
    betweenSubjects: ['size', 'palette'],
    factors: { size: [24, '24'], palette: [{ theme: 'light' }, { theme: 'dark' }] },
  });
  const row: Sequence = {
    orderPath: '', order: 'fixed', components: [], skip: [],
  };
  const numeric = { ...row, parameters: { size: 24, palette: { theme: 'dark' } } };
  const text = { ...row, parameters: { size: '24', palette: { theme: 'dark' } } };
  expect(getSequencesMatchingUrlFactors(config, { size: '24' }, [numeric, text])).toEqual([numeric]);
  expect(getSequencesMatchingUrlFactors(config, { size: '"24"' }, [numeric, text])).toEqual([text]);
  expect(getSequencesMatchingUrlFactors(config, { palette: '{"theme":"dark"}' }, [numeric, text])).toEqual([numeric, text]);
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
