import { describe, expect, test } from 'vitest';
import { SequenceConstraint } from '../../parser/types';
import { generateConstrainedOrder, satisfiesConstraints } from '../sequenceConstraints';

const trials = (values: string[]) => values.map((color) => ({ color }));

describe('satisfiesConstraints', () => {
  test('limits runs of any value with maxConsecutive', () => {
    const constraints: SequenceConstraint[] = [{ type: 'maxConsecutive', parameter: 'color', max: 2 }];

    expect(satisfiesConstraints(trials(['RED', 'RED', 'BLUE', 'RED', 'RED']), constraints)).toBe(true);
    expect(satisfiesConstraints(trials(['RED', 'BLUE', 'BLUE', 'BLUE']), constraints)).toBe(false);
  });

  test('limits runs of only the given value when maxConsecutive has a value', () => {
    const constraints: SequenceConstraint[] = [{
      type: 'maxConsecutive', parameter: 'color', value: 'RED', max: 1,
    }];

    expect(satisfiesConstraints(trials(['BLUE', 'BLUE', 'RED', 'BLUE']), constraints)).toBe(true);
    expect(satisfiesConstraints(trials(['BLUE', 'RED', 'RED']), constraints)).toBe(false);
  });

  test('blocks repeats inside the noRepeatWithin window', () => {
    const backToBack: SequenceConstraint[] = [{ type: 'noRepeatWithin', parameter: 'color', trials: 1 }];
    const twoApart: SequenceConstraint[] = [{ type: 'noRepeatWithin', parameter: 'color', trials: 2 }];
    const order = trials(['RED', 'BLUE', 'RED']);

    expect(satisfiesConstraints(order, backToBack)).toBe(true);
    expect(satisfiesConstraints(order, twoApart)).toBe(false);
    expect(satisfiesConstraints(trials(['RED', 'RED']), backToBack)).toBe(false);
  });

  test('compares object and array values by value', () => {
    const constraints: SequenceConstraint[] = [{ type: 'noRepeatWithin', parameter: 'items', trials: 1 }];

    expect(satisfiesConstraints([{ items: ['a', 'b'] }, { items: ['a', 'b'] }], constraints)).toBe(false);
    expect(satisfiesConstraints([{ items: ['a', 'b'] }, { items: ['b', 'a'] }], constraints)).toBe(true);
  });

  test('ignores trials without the constrained parameter', () => {
    const constraints: SequenceConstraint[] = [{ type: 'maxConsecutive', parameter: 'color', max: 1 }];

    expect(satisfiesConstraints([{ other: 1 }, { other: 1 }], constraints)).toBe(true);
  });
});

describe('generateConstrainedOrder', () => {
  const colors = ['RED', 'RED', 'RED', 'BLUE', 'BLUE', 'BLUE', 'GREEN', 'GREEN', 'GREEN'];
  const noBackToBack: SequenceConstraint[] = [{ type: 'noRepeatWithin', parameter: 'color', trials: 1 }];

  test('returns a valid permutation of every item', () => {
    for (let run = 0; run < 50; run += 1) {
      const result = generateConstrainedOrder(trials(colors), (trial) => trial, noBackToBack);

      expect(result.status).toBe('found');
      if (result.status === 'found') {
        expect(satisfiesConstraints(result.order, noBackToBack)).toBe(true);
        expect(result.order.map((trial) => trial.color).sort()).toEqual([...colors].sort());
      }
    }
  });

  test('reports uniform sampling when shuffle-and-test succeeds', () => {
    const result = generateConstrainedOrder(trials(colors), (trial) => trial, []);

    expect(result).toMatchObject({ status: 'found', method: 'uniform' });
  });

  test('falls back to backtracking when shuffle-and-test fails', () => {
    const result = generateConstrainedOrder(trials(colors), (trial) => trial, noBackToBack, colors.length, { rejectionAttempts: 0 });

    expect(result).toMatchObject({ status: 'found', method: 'backtracking' });
    if (result.status === 'found') {
      expect(satisfiesConstraints(result.order, noBackToBack)).toBe(true);
    }
  });

  test('picks a constrained subset when length is shorter than the item list', () => {
    const result = generateConstrainedOrder(trials(colors), (trial) => trial, noBackToBack, 4, { rejectionAttempts: 0 });

    expect(result.status).toBe('found');
    if (result.status === 'found') {
      expect(result.order).toHaveLength(4);
      expect(satisfiesConstraints(result.order, noBackToBack)).toBe(true);
    }
  });

  test('proves impossible designs impossible', () => {
    const result = generateConstrainedOrder(trials(['RED', 'RED', 'RED', 'BLUE']), (trial) => trial, noBackToBack);

    expect(result).toEqual({ status: 'impossible' });
  });

  test('gives up at the backtracking step limit', () => {
    const result = generateConstrainedOrder(trials(colors), (trial) => trial, noBackToBack, colors.length, {
      rejectionAttempts: 0,
      maxBacktrackingSteps: 1,
    });

    expect(result).toEqual({ status: 'gaveUp' });
  });

  test('times out once its deadline has passed', () => {
    const result = generateConstrainedOrder(trials(colors), (trial) => trial, noBackToBack, colors.length, {
      deadline: performance.now() - 1,
    });

    expect(result).toEqual({ status: 'timedOut' });
  });
});
