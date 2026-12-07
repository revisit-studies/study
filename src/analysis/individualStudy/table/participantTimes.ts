import { StoredAnswer } from '../../../store/types';

type Answers = Record<string, Pick<StoredAnswer, 'startTime' | 'endTime'>>;

function positiveTimes(answers: Answers, key: 'startTime' | 'endTime') {
  return Object.values(answers).map((answer) => answer[key]).filter((time) => time > 0);
}

function validDate(ms: number | undefined): Date | undefined {
  if (ms === undefined) return undefined;
  const date = new Date(ms);
  return Number.isNaN(date.getTime()) ? undefined : date;
}

/** Earliest positive answer start time, or undefined when no answer has started. */
export function getParticipantStartTime(answers: Answers): Date | undefined {
  const startTimes = positiveTimes(answers, 'startTime');
  return validDate(startTimes.length > 0 ? Math.min(...startTimes) : undefined);
}

/** Time from the first start to the last end (as a Date of that many ms), or undefined when either is missing. */
export function getParticipantDuration(answers: Answers): Date | undefined {
  const startTimes = positiveTimes(answers, 'startTime');
  const endTimes = positiveTimes(answers, 'endTime');
  if (startTimes.length === 0 || endTimes.length === 0) return undefined;
  return validDate(Math.max(...endTimes) - Math.min(...startTimes));
}

/**
 * Explicit Date sorting for time columns. Missing values stay at the bottom in both sort directions,
 * so they cannot interleave with real timestamps.
 */
export const timeColumnSorting = {
  sortingFn: 'datetime',
  sortUndefined: 'last',
} as const;
