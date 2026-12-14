import { describe, expect, test } from 'vitest';
import { getParticipantDuration, getParticipantStartTime } from '../participantTimes';

type Answers = Parameters<typeof getParticipantStartTime>[0];

const answers = (...times: [number, number][]): Answers => Object.fromEntries(
  times.map(([startTime, endTime], index) => [`task_${index}`, { startTime, endTime }]),
);

const NOV_1 = Date.UTC(2026, 10, 1);

describe('participant time helpers', () => {
  test('use the earliest positive start and latest positive end', () => {
    const value = answers([NOV_1 + 1_000, NOV_1 + 4_000], [NOV_1, NOV_1 + 2_000], [0, -1]);
    expect(getParticipantStartTime(value)).toEqual(new Date(NOV_1));
    expect(getParticipantDuration(value)).toEqual(new Date(4_000));
  });

  test('return undefined when times are missing or zero', () => {
    for (const value of [{}, answers([0, -1]), answers([0, 0])]) {
      expect(getParticipantStartTime(value)).toBeUndefined();
      expect(getParticipantDuration(value)).toBeUndefined();
    }
    expect(getParticipantDuration(answers([NOV_1, -1]))).toBeUndefined();
    expect(getParticipantDuration(answers([0, NOV_1]))).toBeUndefined();
  });

  test('return undefined instead of an invalid Date', () => {
    expect(getParticipantStartTime(answers([1e20, -1]))).toBeUndefined();
    expect(getParticipantDuration(answers([1, 1e20]))).toBeUndefined();
  });
});
