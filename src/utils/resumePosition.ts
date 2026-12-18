import type { GlobalStoreValues, StudyConfig } from '../parser/types';
import type { Sequence, StoredAnswer } from '../store/types';
import { findFuncBlock } from './getSequenceFlatMap';
import { compareTrialPositions, parseTrialOrder, type TrialPosition } from './parseTrialOrder';
import { getSkipTargetStep, getStoredAnswersForSkipEvaluation } from './skipConditions';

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
  const getSkipTarget = (position: TrialPosition, answer: StoredAnswer) => getSkipTargetStep(
    position.step,
    sequence,
    flatSequence,
    getStoredAnswersForSkipEvaluation(answers, position),
    studyConfig,
    storesAfterSubmission[answer.identifier],
  );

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
      // With no submitted iterations, let the function decide whether to start or end the block.
      // Otherwise, a later trial submitted after the last iteration indicates that the block ended.
      if (skipTarget === null && (funcIndex === 0 || !endedAfter(step, lastEndTime))) return { step, funcIndex };
    } else {
      const answer = findSubmitted({ step });
      if (!answer) return { step };
      skipTarget = getSkipTarget({ step }, answer);
    }
    step = skipTarget ?? step + 1;
  }
  return { step };
}
