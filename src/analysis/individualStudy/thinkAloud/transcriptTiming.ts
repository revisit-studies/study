import { TranscribedAudio } from './types';

/**
 * Index of the transcript result playing at timeInSeconds. Speech-to-Text only gives each
 * result's end time, so a result covers the time after the previous result's end up to its own.
 * Times after the last result keep the last one active.
 */
export function getActiveResultIndex(results: TranscribedAudio['results'], timeInSeconds: number): number {
  const index = results.findIndex((result) => timeInSeconds <= (result.resultEndTime as number));
  return index === -1 ? Math.max(results.length - 1, 0) : index;
}
