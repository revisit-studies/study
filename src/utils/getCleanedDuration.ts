import { EventType } from '../store/types';
import { getBrowsedAwayIntervals } from './browsedAway';
import { hasTabCapture } from './windowFocus';

export function getCleanedDuration(answer: { startTime: number; endTime: number; windowEvents: EventType[] }): number {
  if (hasTabCapture(answer.windowEvents) || answer.endTime === -1) return -1;
  const timeNavigatedAway = getBrowsedAwayIntervals(answer).reduce((total, { start, end }) => total + end - start, 0);
  const cleanedDuration = answer.endTime - answer.startTime - timeNavigatedAway;

  // A trial hidden throughout has a cleaned duration of 0; only an invalid duration returns -1
  return cleanedDuration >= 0 ? cleanedDuration : -1;
}
