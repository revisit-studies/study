import isEqual from 'lodash.isequal';
import { FactorObjectValue, ParserErrorWarning, SequenceConstraint } from './types';
import { ConstrainedOrderOptions, generateConstrainedOrder } from '../utils/sequenceConstraints';

type FactorCondition = Record<string, FactorObjectValue>;

/** Number of orders generated at parse time, so constraints that only sometimes fail are caught before a study starts. */
const PARSE_TIME_ORDERS = 50;

function editDistance(a: string, b: string): number {
  let previousRow = Array.from({ length: b.length + 1 }, (_, index) => index);
  for (let i = 1; i <= a.length; i += 1) {
    const currentRow = [i];
    for (let j = 1; j <= b.length; j += 1) {
      currentRow[j] = Math.min(
        previousRow[j] + 1,
        currentRow[j - 1] + 1,
        previousRow[j - 1] + (a[i - 1].toLowerCase() === b[j - 1].toLowerCase() ? 0 : 1),
      );
    }
    previousRow = currentRow;
  }
  return previousRow[b.length];
}

function closestName(name: string, candidates: string[]): string | undefined {
  const [closest] = candidates
    .map((candidate) => ({ candidate, distance: editDistance(name, candidate) }))
    .filter(({ distance }) => distance <= Math.max(2, Math.floor(name.length / 3)))
    .sort((a, b) => a.distance - b.distance);
  return closest?.candidate;
}

function formatValue(value: unknown): string {
  return typeof value === 'string' ? value : JSON.stringify(value);
}

export function describeConstraint(constraint: SequenceConstraint): string {
  if (constraint.type === 'maxConsecutive') {
    return constraint.value === undefined
      ? `maxConsecutive ${constraint.max} on \`${constraint.parameter}\``
      : `maxConsecutive ${constraint.max} on \`${constraint.parameter}\` = \`${formatValue(constraint.value)}\``;
  }
  return `noRepeatWithin ${constraint.trials} on \`${constraint.parameter}\``;
}

function pushConstraintIssue(issues: ParserErrorWarning[], message: string, action: string) {
  issues.push({
    message,
    instancePath: '/sequence/',
    params: { action },
    category: 'sequence-validation',
  });
}

/**
 * Generates up to `count` orders and stops at the first one that cannot be found.
 * Returns the failure, or how many of the orders needed backtracking.
 */
function tryOrders(
  conditions: FactorCondition[],
  constraints: SequenceConstraint[],
  length: number,
  count: number,
  options?: ConstrainedOrderOptions,
): { failure?: 'impossible' | 'gaveUp'; backtracked: number } {
  let backtracked = 0;
  for (let attempt = 0; attempt < count; attempt += 1) {
    const result = generateConstrainedOrder(conditions, (condition) => condition, constraints, length, options);
    if (result.status !== 'found') {
      return { failure: result.status, backtracked };
    }
    if (result.method === 'backtracking') {
      backtracked += 1;
    }
  }
  return { backtracked };
}

/**
 * Checks a factor block's constraints against the conditions it materializes, then generates
 * several orders of `length` conditions to confirm the study can reliably build participant sequences.
 * Returns true when the constraints are usable for sequence generation.
 */
export function validateFactorBlockConstraints(
  blockId: string,
  constraints: SequenceConstraint[],
  conditions: FactorCondition[],
  length: number,
  errors: ParserErrorWarning[],
  warnings: ParserErrorWarning[] = [],
  options?: ConstrainedOrderOptions,
): boolean {
  const parameterNames = [...new Set(conditions.flatMap((condition) => Object.keys(condition)))];
  let valid = true;

  constraints.forEach((constraint, index) => {
    const label = `Constraint ${index + 1} (${constraint.type}) on factor block \`${blockId}\``;
    if (!parameterNames.includes(constraint.parameter)) {
      valid = false;
      const suggestion = closestName(constraint.parameter, parameterNames);
      pushConstraintIssue(
        errors,
        `${label} uses parameter \`${constraint.parameter}\`, which this block's conditions do not have.${suggestion ? ` Did you mean \`${suggestion}\`?` : ''} Available parameters: ${parameterNames.map((name) => `\`${name}\``).join(', ') || 'none'}`,
        'Set parameter to one of the factor parameters used by this block',
      );
      return;
    }

    if (constraint.type === 'maxConsecutive' && constraint.value !== undefined) {
      const levels = conditions
        .map((condition) => condition[constraint.parameter])
        .filter((level, levelIndex, all) => level !== undefined && all.findIndex((other) => isEqual(other, level)) === levelIndex);
      if (!levels.some((level) => isEqual(level, constraint.value))) {
        valid = false;
        pushConstraintIssue(
          errors,
          `${label} limits value \`${formatValue(constraint.value)}\`, which \`${constraint.parameter}\` never takes. Available values: ${levels.map((level) => `\`${formatValue(level)}\``).join(', ')}`,
          `Set value to one of the values of \`${constraint.parameter}\`, or remove value to limit every value`,
        );
      }
    }
  });

  if (!valid) {
    return false;
  }

  const { failure, backtracked } = tryOrders(conditions, constraints, length, PARSE_TIME_ORDERS, options);
  if (!failure) {
    if (backtracked > PARSE_TIME_ORDERS / 2) {
      pushConstraintIssue(
        warnings,
        `Most test orders for factor block \`${blockId}\` (${backtracked} of ${PARSE_TIME_ORDERS}) were found by backtracking, so participants' orders will not be sampled uniformly from all valid orders`,
        'Relax a constraint if participant orders must be uniformly sampled; each sequence records the method in constraintSampling',
      );
    }
    return true;
  }

  // A constraint is a likely culprit when every test order succeeds without it.
  const removable = constraints.filter((_, index) => !tryOrders(
    conditions,
    constraints.filter((__, otherIndex) => otherIndex !== index),
    length,
    PARSE_TIME_ORDERS,
    options,
  ).failure);
  const culprit = removable.length > 0
    ? ` Relaxing ${removable.map(describeConstraint).join(' or ')} would make ${failure === 'impossible' ? 'an order possible' : 'generation reliable'}.`
    : '';
  pushConstraintIssue(
    errors,
    failure === 'impossible'
      ? `No trial order for factor block \`${blockId}\` satisfies all of its constraints.${culprit}`
      : `The constraints on factor block \`${blockId}\` are too strict to generate participant orders reliably: the search gave up on a test order.${culprit}`,
    'Relax or remove a constraint, or add more conditions to the factor',
  );
  return false;
}
