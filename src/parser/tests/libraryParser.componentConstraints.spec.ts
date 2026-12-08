import { describe, expect, test } from 'vitest';
import { generateSequenceArray } from '../../utils/handleRandomSequences';
import { getSequenceFlatMap } from '../../utils/getSequenceFlatMap';
import { parseStudyConfig } from '../parser';
import {
  ComponentBlock, SequenceConstraint, StudyConfig,
} from '../types';

/** A study with trials t1..t6 (chart alternating bar/pie), three attention checks, and one random block. */
function studyWith(block: Partial<ComponentBlock>, components: StudyConfig['components'] = {}): StudyConfig {
  return {
    $schema: '',
    studyMetadata: {
      title: '', version: '', authors: [], date: '', description: '', organizations: [],
    },
    uiConfig: {
      logoPath: '', contactEmail: '', withProgressBar: true, withSidebar: false, numSequences: 50,
    },
    baseComponents: {
      trial: { type: 'markdown', path: 'trial.md', response: [] },
    },
    components: {
      ...Object.fromEntries([1, 2, 3, 4, 5, 6].map((index) => [`t${index}`, {
        baseComponent: 'trial', parameters: { chart: index % 2 === 0 ? 'pie' : 'bar' },
      }])),
      check: { type: 'markdown', path: 'check.md', response: [] },
      ...components,
    },
    sequence: {
      id: 'trials',
      order: 'random',
      components: ['t1', 't2', 't3', 't4', 't5', 't6', 'check', 'check', 'check'],
      ...block,
    } as ComponentBlock,
  };
}

async function orders(config: StudyConfig) {
  const parsed = await parseStudyConfig(JSON.stringify(config));
  return { parsed, orders: parsed.errors.length > 0 ? [] : generateSequenceArray(parsed).map((sequence) => getSequenceFlatMap(sequence).filter((id) => id !== 'end')) };
}

describe('constraints on component blocks', () => {
  test('constrains by component name, including a component listed more than once', async () => {
    const constraints: SequenceConstraint[] = [
      {
        type: 'noRepeatWithin', parameter: 'component', value: 'check', trials: 2,
      },
      { type: 'notFirst', parameter: 'component', value: 'check' },
    ];
    const { parsed, orders: generated } = await orders(studyWith({ constraints }));
    expect(parsed.errors).toEqual([]);
    expect(generated).toHaveLength(50);
    generated.forEach((order) => {
      expect(order).toHaveLength(9);
      expect(order.filter((id) => id === 'check')).toHaveLength(3);
      expect(order[0]).not.toBe('check');
      const checks = order.flatMap((id, position) => (id === 'check' ? [position] : []));
      checks.slice(1).forEach((position, index) => expect(position - checks[index]).toBeGreaterThan(2));
    });
    expect(new Set(generated.map((order) => order.join())).size).toBeGreaterThan(1);
  });

  test('constrains by parameters inherited through a base component', async () => {
    const { parsed, orders: generated } = await orders(studyWith({
      components: ['t1', 't2', 't3', 't4', 't5', 't6'],
      constraints: [{ type: 'maxConsecutive', parameter: 'chart', max: 1 }],
    }));
    expect(parsed.errors).toEqual([]);
    generated.forEach((order) => {
      const charts = order.map((id) => (Number(id.slice(1)) % 2 === 0 ? 'pie' : 'bar'));
      charts.slice(1).forEach((chart, index) => expect(chart).not.toBe(charts[index]));
    });
  });

  test('uses a nested block id as its component name, and keeps the nested block whole', async () => {
    const { parsed, orders: generated } = await orders(studyWith({
      components: ['t1', 't2', 't3', { id: 'pair', order: 'fixed', components: ['check', 't4'] }],
      constraints: [{ type: 'startsWith', parameter: 'component', value: 'pair' }],
    }));
    expect(parsed.errors).toEqual([]);
    generated.forEach((order) => expect(order.slice(0, 2)).toEqual(['check', 't4']));
  });

  test('applies constraints to a sampled subset', async () => {
    const { parsed, orders: generated } = await orders(studyWith({
      numSamples: 4,
      constraints: [{ type: 'startsWith', parameter: 'component', value: 'check' }],
    }));
    expect(parsed.errors).toEqual([]);
    generated.forEach((order) => {
      expect(order).toHaveLength(4);
      expect(order[0]).toBe('check');
    });
  });

  test('supports rules over component names and parameters', async () => {
    const { parsed, orders: generated } = await orders(studyWith({
      constraints: [{ type: 'rule', rule: 'violation :- val(P, component, "check"), val(P - 1, chart, "pie").' }],
    }));
    expect(parsed.errors).toEqual([]);
    generated.forEach((order) => order.forEach((id, position) => {
      if (id === 'check' && position > 0) expect(['t2', 't4', 't6']).not.toContain(order[position - 1]);
    }));
  });

  test('rejects constraints on a block that is not randomly ordered', async () => {
    const { parsed } = await orders(studyWith({
      order: 'fixed',
      constraints: [{ type: 'notFirst', parameter: 'component', value: 'check' }],
    }));
    expect(parsed.errors.map((error) => error.message)).toContainEqual(expect.stringContaining('Block `trials` has constraints but its order is `fixed`'));
  });

  test('reports unknown parameters and values with the available ones', async () => {
    const unknownParameter = await orders(studyWith({ constraints: [{ type: 'maxConsecutive', parameter: 'chrt', max: 2 }] }));
    expect(unknownParameter.parsed.errors.map((error) => error.message)).toContainEqual(expect.stringMatching(/on block `trials` uses parameter `chrt`.*Did you mean `chart`/));

    const unknownValue = await orders(studyWith({ constraints: [{ type: 'notFirst', parameter: 'component', value: 'missing' }] }));
    expect(unknownValue.parsed.errors.map((error) => error.message)).toContainEqual(expect.stringContaining('refers to value `missing`, which `component` never takes. Available values: `t1`'));
  });

  test('rejects a component parameter named `component`', async () => {
    const { parsed } = await orders(studyWith(
      { components: ['t1', 'clash'], constraints: [{ type: 'notFirst', parameter: 'component', value: 't1' }] },
      { clash: { baseComponent: 'trial', parameters: { component: 'x' } } },
    ));
    expect(parsed.errors.map((error) => error.message)).toContainEqual(expect.stringContaining('Component `clash` in constrained block `trials` has a parameter named `component`'));
  });

  test('reports impossible constraints at parse time', async () => {
    const { parsed } = await orders(studyWith({
      constraints: [{
        type: 'noRepeatWithin', parameter: 'component', value: 'check', trials: 4,
      }],
    }));
    expect(parsed.errors.map((error) => error.message)).toContainEqual(expect.stringContaining('No trial order for block `trials` satisfies all of its constraints'));
  });
});
