import { RuleConstraint, SequenceConstraint } from '../parser/types';
import {
  canonicalKey, DatalogChecker, DatalogProgram, datalogViolates, parseDatalog,
} from './datalog';

type TrialParameters = Record<string, unknown> | undefined;

/** How a constrained order was produced. `uniform` orders are drawn uniformly from all valid orders. */
export type ConstraintSamplingMethod = 'uniform' | 'backtracking';

export type ConstrainedOrderResult<T> =
  | { status: 'found'; order: T[]; method: ConstraintSamplingMethod }
  /** The search proved that no valid order exists. */
  | { status: 'impossible' }
  /** The search stopped at its step limit without finding a valid order. */
  | { status: 'gaveUp' }
  /** The search passed `deadline` without finding a valid order. */
  | { status: 'timedOut' };

export type ConstrainedOrderOptions = {
  /** Number of shuffle-and-test attempts before falling back to backtracking. */
  rejectionAttempts?: number;
  /** Maximum number of placements the backtracking search may try. */
  maxBacktrackingSteps?: number;
  /** A `performance.now()` time after which the search stops and reports `timedOut`. */
  deadline?: number;
};

const DEFAULT_REJECTION_ATTEMPTS = 100;
const DEFAULT_MAX_BACKTRACKING_STEPS = 100_000;
/** How many placements the backtracking search makes between deadline checks. */
const DEADLINE_CHECK_INTERVAL = 256;

/** A constraint whose parameter and value are replaced by indices and keys for fast comparison. */
type KeyedConstraint = {
  type: 'maxConsecutive' | 'noRepeatWithin';
  parameterIndex: number;
  limit: number;
  valueKey?: string;
};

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
  const keyed = named.map((constraint): KeyedConstraint => ({
    type: constraint.type,
    parameterIndex: parameterNames.indexOf(constraint.parameter),
    limit: constraint.type === 'maxConsecutive' ? constraint.max : constraint.trials,
    valueKey: constraint.type === 'maxConsecutive' && constraint.value !== undefined ? canonicalKey(constraint.value) : undefined,
  }));
  const keyTrial = (trial: TrialParameters): KeyedTrial => parameterNames.map((name) => (
    trial?.[name] === undefined ? null : canonicalKey(trial[name])
  ));
  return { keyed, programs, keyTrial };
}

function shuffledIndices(length: number): number[] {
  const indices = Array.from({ length }, (_, index) => index);
  for (let index = indices.length - 1; index > 0; index -= 1) {
    const randomIndex = Math.floor(Math.random() * (index + 1));
    [indices[index], indices[randomIndex]] = [indices[randomIndex], indices[index]];
  }
  return indices;
}

/** Returns true when the trial at `index` breaks a constraint, given the trials before it. */
function violatesAt(trials: KeyedTrial[], index: number, constraints: KeyedConstraint[]): boolean {
  return constraints.some(({
    type, parameterIndex, limit, valueKey,
  }) => {
    const key = trials[index][parameterIndex];
    if (key === null || (valueKey !== undefined && key !== valueKey)) {
      return false;
    }

    if (type === 'maxConsecutive') {
      let runLength = 1;
      for (let previous = index - 1; previous >= 0 && trials[previous][parameterIndex] === key; previous -= 1) {
        runLength += 1;
        if (runLength > limit) {
          return true;
        }
      }
      return false;
    }

    for (let previous = index - 1; previous >= Math.max(0, index - limit); previous -= 1) {
      if (trials[previous][parameterIndex] === key) {
        return true;
      }
    }
    return false;
  });
}

function satisfiesKeyed(trials: KeyedTrial[], constraints: KeyedConstraint[]): boolean {
  return trials.every((_, index) => !violatesAt(trials, index, constraints));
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
  const pastDeadline = () => deadline !== undefined && performance.now() > deadline;

  if (constraints.length === 0) {
    return { status: 'found', order: shuffledIndices(items.length).slice(0, targetLength).map((index) => items[index]), method: 'uniform' };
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
      return { status: 'timedOut' };
    }
    const indices = shuffledIndices(items.length).slice(0, targetLength);
    if (satisfiesKeyed(indices.map((index) => trials[index]), keyed) && rulesHold(indices)) {
      return { status: 'found', order: indices.map((index) => items[index]), method: 'uniform' };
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
      return 'found';
    }

    // Candidates for this position are tried in uniform random order.
    const triedKeys = new Set<string>();
    for (const index of shuffledIndices(items.length)) {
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
    return { status };
  }
  return { status: 'found', order: chosen.map((index) => items[index]), method: 'backtracking' };
}
