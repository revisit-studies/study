import type { GlobalStoreValues, StudyConfig } from '../parser/types';
import type { Sequence, StoredAnswer } from '../store/types';
import { findFuncBlock } from './getSequenceFlatMap';
import { parseTrialOrder } from './parseTrialOrder';
import { getSkipTargetStep, getStoredAnswersForSkipEvaluation } from './skipConditions';

export type TrialPosition = { step: number; funcIndex?: number };

/** Orders positions along the participant's path; a dynamic block's bare step precedes its first iteration. */
export function compareTrialPositions(a: TrialPosition, b: TrialPosition) {
  return a.step - b.step || (a.funcIndex ?? -1) - (b.funcIndex ?? -1);
}

function getTrialPosition(answer: StoredAnswer): TrialPosition | null {
  const { step, funcIndex } = parseTrialOrder(answer.trialOrder);
  if (step === null) return null;
  return funcIndex === null ? { step } : { step, funcIndex };
}

/**
 * Returns the first unanswered trial on the participant's assigned path, or the end of the study.
 * Each submitted trial is followed the way Next follows it, through its skip rules.
 * `storesAfterSubmission` holds each accepted answer's resulting global store values, keyed by identifier.
 */
export function getResumePosition(
  answers: Record<string, StoredAnswer>,
  sequence: Sequence,
  flatSequence: string[],
  studyConfig: StudyConfig,
  storesAfterSubmission: Record<string, GlobalStoreValues> = {},
): TrialPosition {
  const submitted = Object.values(answers).filter((answer) => answer.endTime > 0 && getTrialPosition(answer));
  const lastSubmittedStep = Math.max(-1, ...submitted.map((answer) => getTrialPosition(answer)!.step));
  const findSubmitted = (position: TrialPosition) => submitted.find((answer) => compareTrialPositions(getTrialPosition(answer)!, position) === 0);
  const answersForSkipEvaluation = getStoredAnswersForSkipEvaluation(answers);
  const getSkipTarget = (step: number, answer: StoredAnswer) => getSkipTargetStep(step, sequence, flatSequence, answersForSkipEvaluation, studyConfig, storesAfterSubmission[answer.identifier]);

  let step = 0;
  while (step < flatSequence.length && flatSequence[step] !== 'end') {
    let skipTarget: number | null = null;
    if (findFuncBlock(flatSequence[step], sequence)) {
      let funcIndex = 0;
      let answer = findSubmitted({ step, funcIndex });
      while (answer && skipTarget === null) {
        skipTarget = getSkipTarget(step, answer);
        funcIndex += 1;
        answer = findSubmitted({ step, funcIndex });
      }
      // The block ends only when its function returns no task, which is not saved; a later submission shows it ended.
      if (skipTarget === null && lastSubmittedStep <= step) return { step, funcIndex };
    } else {
      const answer = findSubmitted({ step });
      if (!answer) return { step };
      skipTarget = getSkipTarget(step, answer);
    }
    step = skipTarget ?? step + 1;
  }
  return { step };
}
