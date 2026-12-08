import { describe, expect, test } from 'vitest';
import { SequenceConstraint } from '../../parser/types';
import {
  DatalogChecker, datalogViolates, DatalogProgram, parseDatalog, programUsesCount,
} from '../datalog';
import { generateConstrainedOrder, satisfiesConstraints } from '../sequenceConstraints';

function program(source: string | string[]): DatalogProgram {
  const parsed = parseDatalog(source);
  if (parsed.error !== undefined) {
    throw new Error(parsed.error);
  }
  return parsed.program;
}

function parseError(source: string | string[]) {
  return parseDatalog(source).error;
}

const colors = ['RED', 'GREEN', 'BLUE'];
const stroop = colors.flatMap((word) => colors.filter((ink) => ink !== word).map((inkColor) => ({ word, inkColor })));

function shuffled<T>(items: T[]): T[] {
  const copy = [...items];
  for (let index = copy.length - 1; index > 0; index -= 1) {
    const other = Math.floor(Math.random() * (index + 1));
    [copy[index], copy[other]] = [copy[other], copy[index]];
  }
  return copy;
}

describe('parseDatalog', () => {
  test('accepts rules with comments, quoted values, and arrays of strings', () => {
    expect(parseError([
      '% words may not repeat back to back',
      'violation :- val(P, word, V), val(P - 1, word, V).',
      'violation :- val(1, inkColor, "RED").',
    ])).toBeUndefined();
  });

  test('records the parameters and values a program refers to', () => {
    expect(program('violation :- val(P, word, "RED"), val(P - 1, inkColor, V).')).toMatchObject({
      parameters: ['word', 'inkColor'],
      parameterValues: { word: ['"RED"'], inkColor: [] },
    });
    expect(program('violation :- val(P, Param, V), val(P - 1, Param, V).').parameters).toBe('all');
  });

  test.each([
    ['violation :- val(P, word, V)', 'Unexpected end of rule; rules end with `.`'],
    ['violation.', 'Expected `:-` after `violation`; every rule needs a body'],
    ['same(P) :- val(P, word, V), val(P - 1, word, V).', 'At least one rule must define `violation`'],
    ['violation :- repeated(P).', '`repeated` is used but no rule defines it'],
    ['val(P, word, V) :- val(P, inkColor, V). violation :- val(P, word, V).', '`val` is built in and cannot be defined by a rule'],
    ['violation :- val(P, word).', '`val` is used with 2 arguments but expects 3'],
    ['violation :- val(P, word, V), Q > P.', 'In `violation :- …`, `Q` must appear as a plain argument of a positive atom such as val(...) before it can be used in arithmetic, comparisons, `not`, or counts'],
    ['violation :- val(P, word, V), not val(Q, inkColor, V).', 'In `violation :- …`, `Q` must appear as a plain argument of a positive atom such as val(...) before it can be used in arithmetic, comparisons, `not`, or counts'],
    ['red(N) :- N = #count { P : val(P, word, "RED") }. violation :- red(N), N > 2.', '`#count` can only be used in `violation` rules, not in `red`'],
    ['violation :- val(P, word, V), #count { P : val(P, word, V) } > 2.', 'The counted variable `P` can only be used inside its `#count`'],
    ['violation :- #count { V : val(P, word, V) } > 2.', '`#count { V : ... }` must count positions: use `V` as the position in val(V, ...) or as an argument of a helper'],
    ['violation :- #sum { P : val(P, reward, R) } > 2.', '`#sum` is not supported; use `#count`'],
    ['a(P) :- val(P, word, V), not b(P). b(P) :- val(P, word, V), not a(P). violation :- a(P).', '`a` depends on itself through `not`, which is not supported'],
    ['same(Q) :- val(P, word, V). violation :- same(P).', 'In `same(…) :- …`, head variable `Q` must also appear in the body'],
    ['violation :- val(P, word, V) & val(P, inkColor, V).', 'Unexpected character `&`'],
  ])('rejects %s', (source, message) => {
    expect(parseError(source)).toBe(message);
  });
});

describe('datalogViolates', () => {
  const trials = (pairs: [string, string][]) => pairs.map(([word, inkColor]) => ({ word, inkColor }));

  test('compares parameters across neighboring trials', () => {
    const wordMatchesPreviousInk = program('violation :- val(P, word, V), val(P - 1, inkColor, V).');

    expect(datalogViolates(wordMatchesPreviousInk, trials([['RED', 'BLUE'], ['BLUE', 'GREEN']]))).toBe(true);
    expect(datalogViolates(wordMatchesPreviousInk, trials([['RED', 'BLUE'], ['GREEN', 'RED']]))).toBe(false);
  });

  test('numbers positions from 1', () => {
    const redFirst = program('violation :- val(1, word, "RED").');

    expect(datalogViolates(redFirst, trials([['RED', 'BLUE'], ['GREEN', 'RED']]))).toBe(true);
    expect(datalogViolates(redFirst, trials([['GREEN', 'RED'], ['RED', 'BLUE']]))).toBe(false);
  });

  test('derives helper facts, including recursive ones', () => {
    const runs = program([
      'run(P, 1) :- val(P, inkColor, V), P = 1.',
      'run(P, 1) :- val(P, inkColor, V), val(P - 1, inkColor, W), V != W.',
      'run(P, N) :- run(P - 1, M), val(P, inkColor, V), val(P - 1, inkColor, V), N = M + 1.',
      'violation :- run(P, N), N > 2.',
    ]);

    expect(datalogViolates(runs, trials([['RED', 'BLUE'], ['GREEN', 'BLUE'], ['RED', 'GREEN']]))).toBe(false);
    expect(datalogViolates(runs, trials([['RED', 'BLUE'], ['GREEN', 'BLUE'], ['RED', 'BLUE']]))).toBe(true);
  });

  test('matches noRepeatWithin and maxConsecutive on random orders', () => {
    const pairs: [SequenceConstraint, string][] = [
      [{ type: 'noRepeatWithin', parameter: 'word', trials: 2 }, 'violation :- val(P, word, V), val(Q, word, V), Q > P, Q - P <= 2.'],
      [{ type: 'maxConsecutive', parameter: 'inkColor', max: 1 }, 'violation :- val(P, inkColor, V), val(P - 1, inkColor, V).'],
    ];
    pairs.forEach(([named, rule]) => {
      const ruleProgram = program(rule);
      for (let run = 0; run < 300; run += 1) {
        const order = shuffled(stroop);
        expect(datalogViolates(ruleProgram, order)).toBe(!satisfiesConstraints(order, [named]));
      }
    });
  });

  test('compares numeric values numerically', () => {
    const bigJump = program('violation :- val(P, reward, A), val(P - 1, reward, B), A - B > 5.');

    expect(datalogViolates(bigJump, [{ reward: 1 }, { reward: 4 }, { reward: 9 }])).toBe(false);
    expect(datalogViolates(bigJump, [{ reward: 1 }, { reward: 10 }])).toBe(true);
  });
});

const taskTrials = (tasks: string[], stimuli: number) => tasks.flatMap((task) => Array.from({ length: stimuli }, (_, stimulus) => ({ task, stimulus })));
const balanced = [
  'switch(P) :- val(P, task, X), val(P - 1, task, Y), X != Y.',
  'repeat(P) :- val(P, task, X), val(P - 1, task, X).',
  'violation :- #count { P : switch(P) } != #count { P : repeat(P) }.',
];
const redBeforeBlue = [
  'seenBlue(P) :- val(P, word, _), val(Q, word, "BLUE"), Q < P.',
  'violation :- val(P, word, "RED"), not seenBlue(P).',
];

function countTransitions(order: { task: string }[]) {
  const switches = order.filter((trial, index) => index > 0 && trial.task !== order[index - 1].task).length;
  return { switches, repeats: order.length - 1 - switches };
}

describe('counts and negation on complete orders', () => {
  test('counts positions that match', () => {
    const tooManyEarlyReds = program('violation :- #count { P : val(P, word, "RED"), P <= 3 } > 1.');

    expect(datalogViolates(tooManyEarlyReds, [{ word: 'RED' }, { word: 'BLUE' }, { word: 'RED' }, { word: 'RED' }])).toBe(true);
    expect(datalogViolates(tooManyEarlyReds, [{ word: 'RED' }, { word: 'BLUE' }, { word: 'GREEN' }, { word: 'RED' }])).toBe(false);
  });

  test('compares two counts', () => {
    const balancedProgram = program(balanced);
    for (let run = 0; run < 200; run += 1) {
      const order = shuffled(taskTrials(['color', 'word'], 3)).slice(0, 5);
      const { switches, repeats } = countTransitions(order);
      expect(datalogViolates(balancedProgram, order)).toBe(switches !== repeats);
    }
  });

  test('supports arithmetic between counts', () => {
    const nearlyBalanced = program([...balanced.slice(0, 2), 'violation :- #count { P : switch(P) } - #count { P : repeat(P) } > 1.']);
    const tasks = (names: string[]) => names.map((task) => ({ task }));

    expect(datalogViolates(nearlyBalanced, tasks(['a', 'b', 'a', 'b']))).toBe(true);
    expect(datalogViolates(nearlyBalanced, tasks(['a', 'b', 'a', 'a']))).toBe(false);
  });

  test('applies not to helper predicates and val', () => {
    const blueFirst = program(redBeforeBlue);
    const precededByGreenInk = program('violation :- val(P, word, "RED"), P > 1, not val(P - 1, inkColor, "GREEN").');
    const words = (names: string[]) => names.map((word) => ({ word }));

    expect(datalogViolates(blueFirst, words(['GREEN', 'BLUE', 'RED']))).toBe(false);
    expect(datalogViolates(blueFirst, words(['GREEN', 'RED', 'BLUE']))).toBe(true);
    expect(datalogViolates(precededByGreenInk, [{ word: 'BLUE', inkColor: 'GREEN' }, { word: 'RED', inkColor: 'BLUE' }])).toBe(false);
    expect(datalogViolates(precededByGreenInk, [{ word: 'BLUE', inkColor: 'RED' }, { word: 'RED', inkColor: 'BLUE' }])).toBe(true);
  });

  test('treats _ inside not as any value', () => {
    const needsPrevious = program('violation :- val(P, word, "RED"), not val(P - 1, word, _).');

    expect(datalogViolates(needsPrevious, [{ word: 'RED' }, { word: 'BLUE' }])).toBe(true);
    expect(datalogViolates(needsPrevious, [{ word: 'BLUE' }, { word: 'RED' }])).toBe(false);
  });
});

describe('counts and negation on partial orders', () => {
  test.each([
    ['balanced transitions', balanced, taskTrials(['color', 'word'], 4).slice(0, 7)],
    ['red before blue', redBeforeBlue, stroop],
    ['early red limit', ['violation :- #count { P : val(P, word, "RED"), P <= 3 } > 1.'], stroop],
    ['red minimum', ['violation :- #count { P : val(P, word, "RED") } < 2.'], stroop],
    ['previous green ink', ['violation :- val(P, word, "RED"), P > 1, not val(P - 1, inkColor, "GREEN").'], stroop],
  ] as [string, string[], Record<string, unknown>[]][])('never rejects a partial order that can still be finished validly: %s', (_, rule, items) => {
    const ruleProgram = program(rule);
    for (let run = 0; run < 200; run += 1) {
      const order = shuffled(items);
      const completeViolates = datalogViolates(ruleProgram, order);
      let earlierViolates = false;
      for (let length = 0; length <= order.length; length += 1) {
        const partialViolates = datalogViolates(ruleProgram, order.slice(0, length), order.length);
        // A violation on a partial order must hold for the complete order and every longer partial order.
        if (partialViolates) expect(completeViolates).toBe(true);
        if (earlierViolates) expect(partialViolates).toBe(true);
        earlierViolates = partialViolates;
      }
      expect(earlierViolates).toBe(completeViolates);
    }
  });

  test('rejects doomed partial orders before they are complete', () => {
    const words = (names: string[]) => names.map((word) => ({ word }));

    // A RED word first can never have a BLUE word before it.
    expect(datalogViolates(program(redBeforeBlue), words(['RED']), 6)).toBe(true);
    // With no RED in the first 5 of 6 trials, at most one RED remains possible.
    const redMinimum = program('violation :- #count { P : val(P, word, "RED") } < 2.');
    expect(datalogViolates(redMinimum, words(['BLUE', 'BLUE', 'GREEN', 'GREEN']), 6)).toBe(false);
    expect(datalogViolates(redMinimum, words(['BLUE', 'BLUE', 'GREEN', 'GREEN', 'BLUE']), 6)).toBe(true);
    // After 4 repeats out of 7 transitions, switches can no longer catch up.
    const tasks = (names: string[]) => names.map((task) => ({ task }));
    expect(datalogViolates(program(balanced), tasks(['a', 'a', 'a', 'a']), 8)).toBe(false);
    expect(datalogViolates(program(balanced), tasks(['a', 'a', 'a', 'a', 'a']), 8)).toBe(true);
  });
});

describe('DatalogChecker', () => {
  test.each([
    ['violation :- val(P, word, V), val(P - 1, inkColor, V).'],
    ['violation :- val(P, word, V), val(Q, word, V), Q > P, Q - P <= 2.'],
    ['violation :- val(Q, inkColor, V), val(P, word, V), P = Q + 2.'],
    [['same(P) :- val(P, inkColor, V), val(P - 1, inkColor, V).', 'violation :- same(P), same(P - 1).']],
    [redBeforeBlue],
    [['violation :- #count { P : val(P, word, "RED"), P <= 5 } > 2.']],
    [['afterRed(P) :- val(P, word, _), val(Q, word, "RED"), Q < P.', 'late(P) :- afterRed(P), not val(P - 1, inkColor, "BLUE").', 'violation :- #count { P : late(P) } > 4.']],
  ])('agrees with full evaluation while trials are added and removed: %s', (rule) => {
    const ruleProgram = program(rule);
    for (let run = 0; run < 100; run += 1) {
      const checker = new DatalogChecker(ruleProgram, stroop.length * 2);
      const order: typeof stroop = [];
      // Build an order, undoing a trial whenever it creates a violation, as the generator does.
      shuffled([...stroop, ...stroop]).forEach((trial) => {
        checker.push(trial);
        order.push(trial);
        expect(checker.violates()).toBe(datalogViolates(ruleProgram, order, stroop.length * 2));
        if (checker.violates()) {
          checker.pop();
          order.pop();
        }
      });
    }
  });
});

describe('rule constraints in the generator', () => {
  test('generates orders that satisfy a rule constraint', () => {
    const constraints: SequenceConstraint[] = [{ type: 'rule', rule: 'violation :- val(P, word, V), val(P - 1, inkColor, V).' }];
    for (let run = 0; run < 50; run += 1) {
      const result = generateConstrainedOrder(stroop, (trial) => trial, constraints, stroop.length, { rejectionAttempts: run % 2 === 0 ? 0 : 100 });

      expect(result.status).toBe('found');
      if (result.status === 'found') {
        expect(satisfiesConstraints(result.order, constraints)).toBe(true);
        expect(result.order.every((trial, index) => index === 0 || trial.word !== result.order[index - 1].inkColor)).toBe(true);
      }
    }
  });

  test('combines rule and named constraints', () => {
    const constraints: SequenceConstraint[] = [
      { type: 'noRepeatWithin', parameter: 'word', trials: 1 },
      { type: 'rule', rule: 'violation :- val(P, word, V), val(P - 1, inkColor, V).' },
    ];
    const result = generateConstrainedOrder(stroop, (trial) => trial, constraints);

    expect(result.status).toBe('found');
    if (result.status === 'found') {
      expect(satisfiesConstraints(result.order, constraints)).toBe(true);
    }
  });

  test('balances task switches and repeats', () => {
    const items = taskTrials(['color', 'word', 'shape'], 3);
    const constraints: SequenceConstraint[] = [{ type: 'rule', rule: balanced }];
    for (let run = 0; run < 30; run += 1) {
      const result = generateConstrainedOrder(items, (trial) => trial, constraints);

      expect(result.status).toBe('found');
      if (result.status === 'found') {
        expect(countTransitions(result.order)).toEqual({ switches: 4, repeats: 4 });
      }
    }
  });

  test('proves balance impossible with an odd number of transitions', () => {
    const result = generateConstrainedOrder(taskTrials(['color', 'word'], 4), (trial) => trial, [{ type: 'rule', rule: balanced }]);

    expect(result).toMatchObject({ status: 'impossible' });
  });

  test('proves impossible rule designs impossible', () => {
    const result = generateConstrainedOrder(stroop, (trial) => trial, [{ type: 'rule', rule: 'violation :- val(P, word, V), P > 2.' }]);

    expect(result).toMatchObject({ status: 'impossible' });
  });
});

describe('programUsesCount', () => {
  test('detects #count in violation rules', () => {
    expect(programUsesCount(program([
      'switch(P) :- val(P, task, X), val(P - 1, task, Y), X != Y.',
      'violation :- #count { P : switch(P) } > 3.',
    ]))).toBe(true);
  });

  test('is false for rules that only compare nearby trials', () => {
    expect(programUsesCount(program('violation :- val(P, word, V), val(P - 1, inkColor, V).'))).toBe(false);
  });
});
