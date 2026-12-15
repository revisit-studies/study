import type { StudyConfig } from '../parser/types';
import type { Sequence, StoredAnswer } from '../store/types';
import { parseTrialOrder } from './parseTrialOrder';
import { getSkipTargetStep, getStoredAnswersForSkipEvaluation } from './skipConditions';

export type TrialPosition = { step: number; funcIndex?: number };

/** Orders positions along the participant's path; a dynamic block's bare step precedes its first iteration. */
export function compareTrialPositions(a: TrialPosition, b: TrialPosition) {
  return a.step - b.step || (a.funcIndex ?? -1) - (b.funcIndex ?? -1);
}

/**
 * Returns the trial after the furthest submitted one, applying the same skip rules as Next.
 * Participants only move forward from submitted trials, so unanswered trials before this position were skipped.
 * Returns null when nothing has been submitted.
 */
export function getResumePosition(
  answers: Record<string, StoredAnswer>,
  sequence: Sequence,
  flatSequence: string[],
  studyConfig: StudyConfig,
): TrialPosition | null {
  const furthest = Object.values(answers).reduce<TrialPosition | null>((latest, answer) => {
    const { step, funcIndex } = parseTrialOrder(answer.trialOrder);
    if (answer.endTime <= 0 || step === null) return latest;
    const position = funcIndex === null ? { step } : { step, funcIndex };
    return !latest || compareTrialPositions(position, latest) > 0 ? position : latest;
  }, null);
  if (!furthest) return null;

  const skipTarget = getSkipTargetStep(furthest.step, sequence, flatSequence, getStoredAnswersForSkipEvaluation(answers), studyConfig);
  if (skipTarget !== null) return { step: skipTarget };
  // A dynamic block decides from its next iteration whether it continues or moves to the following step.
  return furthest.funcIndex === undefined ? { step: furthest.step + 1 } : { step: furthest.step, funcIndex: furthest.funcIndex + 1 };
}
