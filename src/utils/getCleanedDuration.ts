import { EventType } from '../store/types';
import { getBrowsedAwayIntervals } from './browsedAway';
import { hasTabCapture } from './windowFocus';

export function getCleanedDuration(answer: { startTime: number; endTime: number; windowEvents: EventType[] }): number {
  if (hasTabCapture(answer.windowEvents)) return -1;
  const duration = answer.endTime === -1 ? undefined : answer.endTime - answer.startTime;
  const timeNavigatedAway = getBrowsedAwayIntervals(answer).reduce((total, { start, end }) => total + end - start, 0);
  const cleanedDuration = duration ? duration - timeNavigatedAway : undefined;

  // If the cleaned duration is negative, return -1
  return cleanedDuration && cleanedDuration >= 0 ? cleanedDuration : -1;
}
