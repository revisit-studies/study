import { StoredAnswer } from '../../../store/types';

type Answers = Record<string, Pick<StoredAnswer, 'startTime' | 'endTime'>>;

/** Earliest positive answer start time in ms, or undefined when no answer has started. */
export function getParticipantStartTime(answers: Answers): number | undefined {
  const startTimes = Object.values(answers).map((answer) => answer.startTime).filter((time) => time > 0);
  return startTimes.length > 0 ? Math.min(...startTimes) : undefined;
}

/** Latest positive answer end time in ms, or undefined when no answer has ended. */
export function getParticipantEndTime(answers: Answers): number | undefined {
  const endTimes = Object.values(answers).map((answer) => answer.endTime).filter((time) => time > 0);
  return endTimes.length > 0 ? Math.max(...endTimes) : undefined;
}

/** Time from the first start to the last end in ms, or undefined when either is missing. */
export function getParticipantDuration(answers: Answers): number | undefined {
  const startTime = getParticipantStartTime(answers);
  const endTime = getParticipantEndTime(answers);
  return startTime === undefined || endTime === undefined ? undefined : endTime - startTime;
}

/**
 * Numeric sorting for time columns. Missing values stay at the bottom in both sort directions,
 * so they cannot interleave with real timestamps.
 */
export const timeColumnSorting = {
  sortingFn: 'basic',
  sortUndefined: 'last',
} as const;
