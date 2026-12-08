import { describe, expect, test } from 'vitest';
import { SequenceConstraint } from '../../parser/types';
import { generateConstrainedOrder, satisfiesConstraints, seededRandom } from '../sequenceConstraints';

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

  test('only spaces out the given value when noRepeatWithin has a value', () => {
    const rareApart: SequenceConstraint[] = [{
      type: 'noRepeatWithin', parameter: 'color', value: 'RED', trials: 2,
    }];

    expect(satisfiesConstraints(trials(['RED', 'BLUE', 'BLUE', 'RED', 'BLUE']), rareApart)).toBe(true);
    expect(satisfiesConstraints(trials(['RED', 'BLUE', 'RED']), rareApart)).toBe(false);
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

describe('satisfiesConstraints run lengths', () => {
  const R = 'RED';
  const B = 'BLUE';

  test('requires every run to reach minConsecutive', () => {
    const constraints: SequenceConstraint[] = [{ type: 'minConsecutive', parameter: 'color', min: 2 }];

    expect(satisfiesConstraints(trials([R, R, B, B, B, R, R]), constraints)).toBe(true);
    expect(satisfiesConstraints(trials([R, B, B, R, R]), constraints)).toBe(false);
  });

  test('checks the final run against minConsecutive', () => {
    const constraints: SequenceConstraint[] = [{ type: 'minConsecutive', parameter: 'color', min: 2 }];

    expect(satisfiesConstraints(trials([R, R, B]), constraints)).toBe(false);
  });

  test('only checks runs of the given value when minConsecutive has a value', () => {
    const constraints: SequenceConstraint[] = [{
      type: 'minConsecutive', parameter: 'color', value: R, min: 3,
    }];

    expect(satisfiesConstraints(trials([B, R, R, R, B]), constraints)).toBe(true);
    expect(satisfiesConstraints(trials([R, R, R, B, R, R]), constraints)).toBe(false);
  });

  test('requires every run to have exactly exactConsecutive trials', () => {
    const constraints: SequenceConstraint[] = [{ type: 'exactConsecutive', parameter: 'color', count: 2 }];

    expect(satisfiesConstraints(trials([R, R, B, B, R, R]), constraints)).toBe(true);
    expect(satisfiesConstraints(trials([R, R, R, B, B]), constraints)).toBe(false);
    expect(satisfiesConstraints(trials([R, R, B]), constraints)).toBe(false);
  });

  test('treats a trial without the parameter as the end of a run', () => {
    const constraints: SequenceConstraint[] = [{ type: 'minConsecutive', parameter: 'color', min: 2 }];

    expect(satisfiesConstraints([{ color: R }, {}, { color: R }, { color: R }], constraints)).toBe(false);
    expect(satisfiesConstraints([{ color: R }, { color: R }, {}, { color: B }, { color: B }], constraints)).toBe(true);
  });
});

describe('satisfiesConstraints start of order', () => {
  test('requires the first trials to match startsWith', () => {
    const constraints: SequenceConstraint[] = [{
      type: 'startsWith', parameter: 'color', value: 'RED', trials: 2,
    }];

    expect(satisfiesConstraints(trials(['RED', 'RED', 'BLUE']), constraints)).toBe(true);
    expect(satisfiesConstraints(trials(['RED', 'BLUE', 'RED']), constraints)).toBe(false);
  });

  test('defaults startsWith to the first trial', () => {
    const constraints: SequenceConstraint[] = [{ type: 'startsWith', parameter: 'color', value: 'RED' }];

    expect(satisfiesConstraints(trials(['RED', 'BLUE']), constraints)).toBe(true);
    expect(satisfiesConstraints(trials(['BLUE', 'RED']), constraints)).toBe(false);
  });

  test('keeps a value out of the first trials with notFirst', () => {
    const constraints: SequenceConstraint[] = [{
      type: 'notFirst', parameter: 'color', value: 'RED', trials: 2,
    }];

    expect(satisfiesConstraints(trials(['BLUE', 'GREEN', 'RED']), constraints)).toBe(true);
    expect(satisfiesConstraints(trials(['BLUE', 'RED', 'GREEN']), constraints)).toBe(false);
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

    expect(result).toMatchObject({ status: 'impossible' });
  });

  test('gives up at the backtracking step limit', () => {
    const result = generateConstrainedOrder(trials(colors), (trial) => trial, noBackToBack, colors.length, {
      rejectionAttempts: 0,
      maxBacktrackingSteps: 1,
    });

    expect(result).toMatchObject({ status: 'gaveUp' });
  });

  test('builds orders whose runs all have exactly two trials', () => {
    const tasks = trials(['RED', 'RED', 'RED', 'RED', 'BLUE', 'BLUE', 'BLUE', 'BLUE']);
    const pairs: SequenceConstraint[] = [{ type: 'exactConsecutive', parameter: 'color', count: 2 }];

    for (let run = 0; run < 20; run += 1) {
      const result = generateConstrainedOrder(tasks, (trial) => trial, pairs, tasks.length, { rejectionAttempts: 0 });
      expect(result.status).toBe('found');
      if (result.status === 'found') {
        expect(satisfiesConstraints(result.order, pairs)).toBe(true);
      }
    }
  });

  test('proves a minConsecutive design impossible when a value is too rare', () => {
    const result = generateConstrainedOrder(
      trials(['RED', 'RED', 'BLUE', 'BLUE', 'BLUE']),
      (trial) => trial,
      [{ type: 'minConsecutive', parameter: 'color', min: 3 }],
    );

    expect(result).toMatchObject({ status: 'impossible' });
  });

  test('backtracks to satisfy startsWith and notFirst', () => {
    const kinds = [...Array(6).fill('standard'), 'rare', 'rare'].map((kind) => ({ kind }));
    const constraints: SequenceConstraint[] = [
      {
        type: 'startsWith', parameter: 'kind', value: 'standard', trials: 3,
      },
      {
        type: 'notFirst', parameter: 'kind', value: 'rare', trials: 4,
      },
    ];

    for (let run = 0; run < 20; run += 1) {
      const result = generateConstrainedOrder(kinds, (trial) => trial, constraints, kinds.length, { rejectionAttempts: 0 });
      expect(result.status).toBe('found');
      if (result.status === 'found') {
        expect(result.order.slice(0, 4).map((trial) => trial.kind)).toEqual(['standard', 'standard', 'standard', 'standard']);
      }
    }
  });

  test('keeps rare trials apart in an oddball order', () => {
    const kinds = [...Array(12).fill('standard'), ...Array(4).fill('rare')].map((kind) => ({ kind }));
    const spaced: SequenceConstraint[] = [{
      type: 'noRepeatWithin', parameter: 'kind', value: 'rare', trials: 2,
    }];

    for (let run = 0; run < 20; run += 1) {
      const result = generateConstrainedOrder(kinds, (trial) => trial, spaced);
      expect(result.status).toBe('found');
      if (result.status === 'found') {
        const rarePositions = result.order.flatMap((trial, position) => (trial.kind === 'rare' ? [position] : []));
        rarePositions.slice(1).forEach((position, index) => expect(position - rarePositions[index]).toBeGreaterThan(2));
      }
    }
  });

  test('gives the same order for the same seed', () => {
    const generate = (seed: string) => generateConstrainedOrder(trials(colors), (trial) => trial, noBackToBack, colors.length, {
      rejectionAttempts: 0,
      random: seededRandom(seed),
    });

    expect(generate('a')).toEqual(generate('a'));
    expect(generate('a')).not.toEqual(generate('b'));
  });

  test('times out once its deadline has passed', () => {
    const result = generateConstrainedOrder(trials(colors), (trial) => trial, noBackToBack, colors.length, {
      deadline: performance.now() - 1,
    });

    expect(result).toMatchObject({ status: 'timedOut' });
  });
});
