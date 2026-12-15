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
 * Returns the first unanswered trial on the participant's assigned path from `fromStep`, or the end of the study.
 * Each submitted trial is followed the way Next followed it: through its skip rules, judged on the answers up to that trial.
 * `storesAfterSubmission` holds each accepted answer's resulting global store values, keyed by identifier.
 */
export function getResumePosition(
  answers: Record<string, StoredAnswer>,
  sequence: Sequence,
  flatSequence: string[],
  studyConfig: StudyConfig,
  storesAfterSubmission: Record<string, GlobalStoreValues> = {},
  fromStep = 0,
): TrialPosition {
  const submitted = Object.values(answers).filter((answer) => answer.endTime > 0 && getTrialPosition(answer));
  const findSubmitted = (position: TrialPosition) => submitted.find((answer) => compareTrialPositions(getTrialPosition(answer)!, position) === 0);
  const getSkipTarget = (position: TrialPosition, answer: StoredAnswer) => {
    const answersUpToTrial = Object.fromEntries(Object.entries(answers).filter(([, other]) => {
      const otherPosition = getTrialPosition(other);
      return otherPosition && compareTrialPositions(otherPosition, position) <= 0;
    }));
    return getSkipTargetStep(position.step, sequence, flatSequence, getStoredAnswersForSkipEvaluation(answersUpToTrial), studyConfig, storesAfterSubmission[answer.identifier]);
  };

  const endedAfter = (blockStep: number, endTime: number) => submitted.some((other) => getTrialPosition(other)!.step > blockStep && other.endTime > endTime);

  let step = fromStep;
  while (step < flatSequence.length && flatSequence[step] !== 'end') {
    let skipTarget: number | null = null;
    if (findFuncBlock(flatSequence[step], sequence)) {
      let funcIndex = 0;
      let lastEndTime = 0;
      let answer = findSubmitted({ step, funcIndex });
      while (answer && skipTarget === null) {
        skipTarget = getSkipTarget({ step, funcIndex }, answer);
        lastEndTime = Math.max(lastEndTime, answer.endTime);
        funcIndex += 1;
        answer = findSubmitted({ step, funcIndex });
      }
      // The block ends only when its function returns no task, which is not saved. A later trial submitted after
      // the block's last answer shows it ended; resubmitting an iteration through Previous reopens the block.
      if (skipTarget === null && !endedAfter(step, lastEndTime)) return { step, funcIndex };
    } else {
      const answer = findSubmitted({ step });
      if (!answer) return { step };
      skipTarget = getSkipTarget({ step }, answer);
    }
    step = skipTarget ?? step + 1;
  }
  return { step };
}
