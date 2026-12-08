import { RuleConstraint, SequenceConstraint } from '../parser/types';
import {
  canonicalKey, DatalogChecker, DatalogProgram, datalogViolates, parseDatalog,
} from './datalog';

type TrialParameters = Record<string, unknown> | undefined;

/** How a constrained order was produced. `uniform` orders are drawn uniformly from all valid orders. */
export type ConstraintSamplingMethod = 'uniform' | 'backtracking';

/** Every result reports `steps`, the number of placements the backtracking search tried (0 when shuffling succeeded). */
export type ConstrainedOrderResult<T> = { steps: number } & (
  | { status: 'found'; order: T[]; method: ConstraintSamplingMethod }
  /** The search proved that no valid order exists. */
  | { status: 'impossible' }
  /** The search stopped at its step limit without finding a valid order. */
  | { status: 'gaveUp' }
  /** The search passed `deadline` without finding a valid order. */
  | { status: 'timedOut' }
);

export type ConstrainedOrderOptions = {
  /** Number of shuffle-and-test attempts before falling back to backtracking. */
  rejectionAttempts?: number;
  /** Maximum number of placements the backtracking search may try. */
  maxBacktrackingSteps?: number;
  /** A `performance.now()` time after which the search stops and reports `timedOut`. */
  deadline?: number;
  /** Source of randomness in [0, 1). Defaults to `Math.random`; pass `seededRandom(...)` for reproducible orders. */
  random?: () => number;
};

/* eslint-disable no-bitwise -- the seed hash and generator below are defined in terms of 32-bit integer operations. */
/** Turns a string into a 32-bit seed (FNV-1a). */
function seedFromString(seed: string): number {
  let value = 0x811c9dc5;
  for (let index = 0; index < seed.length; index += 1) {
    value ^= seed.charCodeAt(index);
    value = Math.imul(value, 0x01000193);
  }
  return value >>> 0;
}

/**
 * A small, fast pseudo-random generator (mulberry32) seeded from a string, so the same seed gives the same orders
 * on every machine. Not suitable for anything security related.
 */
export function seededRandom(seed: string): () => number {
  let state = seedFromString(seed);
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let value = state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}
/* eslint-enable no-bitwise */

const DEFAULT_REJECTION_ATTEMPTS = 100;
export const DEFAULT_MAX_BACKTRACKING_STEPS = 100_000;
/** How many placements the backtracking search makes between deadline checks. */
const DEADLINE_CHECK_INTERVAL = 256;

/** A constraint whose parameter and value are replaced by indices and keys for fast comparison. */
type KeyedConstraint =
  /** maxConsecutive, minConsecutive, and exactConsecutive: runs of a value must be between `minRun` and `maxRun` long. */
  | { kind: 'run'; parameterIndex: number; minRun: number; maxRun: number; valueKey?: string }
  | { kind: 'noRepeat'; parameterIndex: number; window: number; valueKey?: string }
  /** startsWith (`required`) and notFirst: the first `trials` trials must, or must not, have the value. */
  | { kind: 'start'; parameterIndex: number; valueKey: string; trials: number; required: boolean };

/** Each trial's constrained values as canonical keys, or null when the trial lacks the parameter. */
type KeyedTrial = (string | null)[];

type NamedConstraint = Exclude<SequenceConstraint, RuleConstraint>;

const parsedRules = new WeakMap<RuleConstraint, DatalogProgram>();

/**
 * Splits constraints into named ones, checked with fast key comparisons, and rule constraints,
 * checked by evaluating their Datalog program on the order so far.
 */
function prepareConstraints(constraints: SequenceConstraint[], trials: TrialParameters[]) {
  const named = constraints.filter((constraint): constraint is NamedConstraint => constraint.type !== 'rule');
  const programs = constraints
    .filter((constraint): constraint is RuleConstraint => constraint.type === 'rule')
    .map((constraint) => {
      // Every participant's order uses the same constraint objects, so each rule is parsed once.
      const cached = parsedRules.get(constraint);
      if (cached) return cached;
      const parsed = parseDatalog(constraint.rule);
      if (parsed.error !== undefined) {
        throw new Error(`Invalid rule constraint: ${parsed.error}`);
      }
      parsedRules.set(constraint, parsed.program);
      return parsed.program;
    });
  const ruleParameters = programs.some((program) => program.parameters === 'all')
    ? trials.flatMap((trial) => Object.keys(trial ?? {}))
    : programs.flatMap((program) => program.parameters as string[]);
  // Every parameter a constraint can see goes into the key, so trials with equal keys are interchangeable.
  const parameterNames = [...new Set([...named.map((constraint) => constraint.parameter), ...ruleParameters])];
  const keyed = named.map((constraint): KeyedConstraint => {
    const parameterIndex = parameterNames.indexOf(constraint.parameter);
    switch (constraint.type) {
      case 'noRepeatWithin':
        return {
          kind: 'noRepeat',
          parameterIndex,
          window: constraint.trials,
          valueKey: constraint.value === undefined ? undefined : canonicalKey(constraint.value),
        };
      case 'startsWith':
      case 'notFirst':
        return {
          kind: 'start',
          parameterIndex,
          valueKey: canonicalKey(constraint.value),
          trials: constraint.trials ?? 1,
          required: constraint.type === 'startsWith',
        };
      default: {
        const valueKey = constraint.value === undefined ? undefined : canonicalKey(constraint.value);
        if (constraint.type === 'maxConsecutive') {
          return {
            kind: 'run', parameterIndex, minRun: 1, maxRun: constraint.max, valueKey,
          };
        }
        if (constraint.type === 'minConsecutive') {
          return {
            kind: 'run', parameterIndex, minRun: constraint.min, maxRun: Infinity, valueKey,
          };
        }
        return {
          kind: 'run', parameterIndex, minRun: constraint.count, maxRun: constraint.count, valueKey,
        };
      }
    }
  });
  const keyTrial = (trial: TrialParameters): KeyedTrial => parameterNames.map((name) => (
    trial?.[name] === undefined ? null : canonicalKey(trial[name])
  ));
  return { keyed, programs, keyTrial };
}

function shuffledIndices(length: number, random: () => number): number[] {
  const indices = Array.from({ length }, (_, index) => index);
  for (let index = indices.length - 1; index > 0; index -= 1) {
    const randomIndex = Math.floor(random() * (index + 1));
    [indices[index], indices[randomIndex]] = [indices[randomIndex], indices[index]];
  }
  return indices;
}

/** Length of the run of equal values that ends at `end`, counting back at most `cap` trials. */
function runLengthEndingAt(trials: KeyedTrial[], end: number, parameterIndex: number, cap = Infinity): number {
  const key = trials[end][parameterIndex];
  let length = 1;
  for (let previous = end - 1; previous >= 0 && length <= cap && trials[previous][parameterIndex] === key; previous -= 1) {
    length += 1;
  }
  return length;
}

/** True when the run that ends at `end` is a run the constraint limits but is shorter than its minimum. */
function runTooShort(trials: KeyedTrial[], end: number, constraint: KeyedConstraint & { kind: 'run' }): boolean {
  const key = trials[end][constraint.parameterIndex];
  if (constraint.minRun <= 1 || key === null || (constraint.valueKey !== undefined && key !== constraint.valueKey)) {
    return false;
  }
  return runLengthEndingAt(trials, end, constraint.parameterIndex, constraint.minRun) < constraint.minRun;
}

/**
 * Returns true when the trial at `index` breaks a constraint, given the trials before it.
 * A run's minimum length can only be checked once the run ends, so a run that ends at the last trial is checked
 * by `violatesAtEnd` instead.
 */
function violatesAt(trials: KeyedTrial[], index: number, constraints: KeyedConstraint[]): boolean {
  return constraints.some((constraint) => {
    const key = trials[index][constraint.parameterIndex];

    if (constraint.kind === 'start') {
      return index < constraint.trials && (key === constraint.valueKey) !== constraint.required;
    }

    if (constraint.kind === 'run') {
      // Placing a different value ends the previous run, which must have reached its minimum.
      if (index > 0 && trials[index - 1][constraint.parameterIndex] !== key && runTooShort(trials, index - 1, constraint)) {
        return true;
      }
      if (key === null || (constraint.valueKey !== undefined && key !== constraint.valueKey)) {
        return false;
      }
      return constraint.maxRun !== Infinity
        && runLengthEndingAt(trials, index, constraint.parameterIndex, constraint.maxRun) > constraint.maxRun;
    }

    if (key === null || (constraint.valueKey !== undefined && key !== constraint.valueKey)) {
      return false;
    }
    for (let previous = index - 1; previous >= Math.max(0, index - constraint.window); previous -= 1) {
      if (trials[previous][constraint.parameterIndex] === key) {
        return true;
      }
    }
    return false;
  });
}

/** Returns true when a complete order breaks a constraint that only applies once the order ends. */
function violatesAtEnd(trials: KeyedTrial[], constraints: KeyedConstraint[]): boolean {
  if (trials.length === 0) {
    return false;
  }
  return constraints.some((constraint) => constraint.kind === 'run' && runTooShort(trials, trials.length - 1, constraint));
}

function satisfiesKeyed(trials: KeyedTrial[], constraints: KeyedConstraint[]): boolean {
  return trials.every((_, index) => !violatesAt(trials, index, constraints)) && !violatesAtEnd(trials, constraints);
}

function rulesViolate(programs: DatalogProgram[], trials: TrialParameters[]): boolean {
  return programs.some((program) => datalogViolates(program, trials));
}

/** Checks a complete trial order against every constraint. */
export function satisfiesConstraints(trials: TrialParameters[], constraints: SequenceConstraint[]): boolean {
  const { keyed, programs, keyTrial } = prepareConstraints(constraints, trials);
  return satisfiesKeyed(trials.map(keyTrial), keyed) && !rulesViolate(programs, trials);
}

/**
 * Orders `length` of the given items so that every constraint holds.
 * Shuffle-and-test runs first, which samples uniformly from all valid orders. When it keeps failing,
 * a randomized backtracking search finds a valid order if one exists, without the uniformity guarantee.
 */
export function generateConstrainedOrder<T>(
  items: T[],
  getParameters: (item: T) => TrialParameters,
  constraints: SequenceConstraint[],
  length = items.length,
  options: ConstrainedOrderOptions = {},
): ConstrainedOrderResult<T> {
  const targetLength = Math.min(length, items.length);
  const parameters = items.map(getParameters);
  const { keyed, programs, keyTrial } = prepareConstraints(constraints, parameters);
  const trials = parameters.map(keyTrial);
  const rejectionAttempts = options.rejectionAttempts ?? DEFAULT_REJECTION_ATTEMPTS;
  const maxBacktrackingSteps = options.maxBacktrackingSteps ?? DEFAULT_MAX_BACKTRACKING_STEPS;
  const { deadline } = options;
  const random = options.random ?? Math.random;
  const pastDeadline = () => deadline !== undefined && performance.now() > deadline;

  if (constraints.length === 0) {
    return {
      status: 'found', order: shuffledIndices(items.length, random).slice(0, targetLength).map((index) => items[index]), method: 'uniform', steps: 0,
    };
  }

  const checkers = programs.map((program) => new DatalogChecker(program, targetLength));
  // Checks an order trial by trial, stopping at the first trial that breaks a rule.
  const rulesHold = (indices: number[]) => {
    checkers.forEach((checker) => checker.clear());
    return indices.every((index) => {
      checkers.forEach((checker) => checker.push(parameters[index]));
      return !checkers.some((checker) => checker.violates());
    });
  };

  for (let attempt = 0; attempt < rejectionAttempts; attempt += 1) {
    if (pastDeadline()) {
      return { status: 'timedOut', steps: 0 };
    }
    const indices = shuffledIndices(items.length, random).slice(0, targetLength);
    if (satisfiesKeyed(indices.map((index) => trials[index]), keyed) && rulesHold(indices)) {
      return {
        status: 'found', order: indices.map((index) => items[index]), method: 'uniform', steps: 0,
      };
    }
  }

  // Items with the same constrained values are interchangeable, so only one of them is tried at each position.
  const itemKeys = trials.map((trial) => trial.join('|'));
  const used = new Array<boolean>(items.length).fill(false);
  const chosen: number[] = [];
  const chosenTrials: KeyedTrial[] = [];
  let steps = 0;
  let stepLimit = 0;
  type SearchStatus = 'found' | 'impossible' | 'gaveUp' | 'timedOut';

  const search = (): SearchStatus => {
    if (chosen.length === targetLength) {
      // The last run's minimum length is only known now; a short final run fails this branch, not the whole search.
      return violatesAtEnd(chosenTrials, keyed) ? 'impossible' : 'found';
    }

    // Candidates for this position are tried in uniform random order.
    const triedKeys = new Set<string>();
    for (const index of shuffledIndices(items.length, random)) {
      if (!used[index] && !triedKeys.has(itemKeys[index])) {
        triedKeys.add(itemKeys[index]);
        steps += 1;
        if (steps > stepLimit) {
          return 'gaveUp';
        }
        if (steps % DEADLINE_CHECK_INTERVAL === 0 && pastDeadline()) {
          return 'timedOut';
        }

        chosenTrials.push(trials[index]);
        checkers.forEach((checker) => checker.push(parameters[index]));
        // A rule violation on a partial order holds for every way of finishing it, so the branch can be dropped.
        if (!violatesAt(chosenTrials, chosenTrials.length - 1, keyed) && !checkers.some((checker) => checker.violates())) {
          used[index] = true;
          chosen.push(index);
          const result = search();
          if (result !== 'impossible') {
            return result;
          }
          chosen.pop();
          used[index] = false;
        }
        chosenTrials.pop();
        checkers.forEach((checker) => checker.pop());
      }
    }
    return 'impossible';
  };

  // Restart with a growing budget: short runs escape unlucky early choices, and the final runs are long enough to prove impossibility.
  let restartBudget = Math.max(1_000, targetLength * 20);
  let status: SearchStatus = 'gaveUp';
  while (status === 'gaveUp' && steps < maxBacktrackingSteps) {
    used.fill(false);
    chosen.length = 0;
    chosenTrials.length = 0;
    checkers.forEach((checker) => checker.clear());
    stepLimit = Math.min(maxBacktrackingSteps, steps + restartBudget);
    status = search();
    restartBudget *= 2;
  }

  if (status !== 'found') {
    return { status, steps };
  }
  return {
    status: 'found', order: chosen.map((index) => items[index]), method: 'backtracking', steps,
  };
}
