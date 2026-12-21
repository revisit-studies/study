import type {
  GlobalStoreValues, IndividualComponent,
  InheritedComponent,
  SkipConditions,
  StudyConfig,
} from '../parser/types';
import type { CheckAnswerState, Sequence, StoredAnswer } from '../store/types';
import { compareResponseValues, hasResponseScorer, isResponseScorerUnavailable } from './correctAnswer';
import { componentAnswersAreCorrect } from './componentCorrectness';
import { findBlockForStep, findIndexOfBlock } from './getSequenceFlatMap';
import { studyComponentToIndividualComponent } from './handleComponentInheritance';
import { compareTrialPositions, parseTrialOrder, type TrialPosition } from './parseTrialOrder';

export type SkipEvaluationAnswer = Pick<StoredAnswer, 'answer' | 'timedOut' | 'trialOrder' | 'componentName'> & { checkAnswer?: CheckAnswerState; correctAnswer?: StoredAnswer['correctAnswer']; store?: GlobalStoreValues };

export type SkipConditionWithExtents = SkipConditions[number] & {
  firstIndex: number;
  lastIndex: number;
};

export function areComponentAnswersCorrect(
  answers: StoredAnswer['answer'],
  componentConfig: IndividualComponent | InheritedComponent | undefined,
  studyConfig: StudyConfig,
  checkAnswer?: CheckAnswerState,
  correctAnswers?: StoredAnswer['correctAnswer'],
  store: GlobalStoreValues = {},
) {
  if (!componentConfig) return null;
  const resolvedComponentConfig = studyComponentToIndividualComponent(componentConfig, studyConfig);

  const answerRules = correctAnswers ?? resolvedComponentConfig.correctAnswer;
  const hasSavedScores = Object.keys(checkAnswer?.scores ?? {}).length > 0;
  const hasConfiguredScorer = resolvedComponentConfig.response?.some((response) => (
    hasResponseScorer(response) || isResponseScorerUnavailable(response)
  ));
  if (!answerRules?.length
    && !hasConfiguredScorer
    && !hasSavedScores) {
    return true;
  }

  return componentAnswersAreCorrect(
    answers,
    answerRules,
    resolvedComponentConfig.response,
    checkAnswer,
    store,
  );
}

export function getSkipConditionCorrectAnswers(
  componentsToCheck: Pick<SkipEvaluationAnswer, 'answer' | 'componentName' | 'checkAnswer' | 'correctAnswer' | 'store'>[],
  studyConfig: StudyConfig,
) {
  return componentsToCheck.map((responseObj) => areComponentAnswersCorrect(
    responseObj.answer,
    studyConfig.components[responseObj.componentName],
    studyConfig,
    responseObj.checkAnswer,
    responseObj.correctAnswer,
    responseObj.store,
  ));
}

export function getStoredAnswersForSkipEvaluation(answers: Record<string, StoredAnswer>, through?: TrialPosition) {
  return Object.entries(answers).reduce<Record<string, SkipEvaluationAnswer>>((acc, [key, responseObj]) => {
    const { step, funcIndex } = parseTrialOrder(responseObj.trialOrder);
    if (responseObj.endTime > 0 && !responseObj.timedOut && step !== null
      && (!through || compareTrialPositions({ step, funcIndex: funcIndex ?? undefined }, through) <= 0)) {
      acc[key] = {
        answer: responseObj.answer,
        timedOut: false,
        trialOrder: responseObj.trialOrder,
        componentName: responseObj.componentName,
        checkAnswer: responseObj.checkAnswer,
        correctAnswer: responseObj.correctAnswer,
        store: responseObj.globalStoreEntry,
      };
    }
    return acc;
  }, {});
}

/** Resolves a forward skip target; a repeated component or block resolves to its next occurrence. */
export function getConditionTargetIndex(
  condition: SkipConditions[number],
  sequence: Sequence,
  flatSequence: string[],
  triggeringStep: number,
) {
  if (condition.to === 'end') {
    const endIndex = flatSequence.indexOf('end');
    const targetIndex = endIndex === -1 ? flatSequence.length : endIndex;
    return targetIndex > triggeringStep ? targetIndex : null;
  }

  const targetComponentIndex = flatSequence.indexOf(condition.to, triggeringStep + 1);
  if (targetComponentIndex !== -1) {
    return targetComponentIndex;
  }

  const targetBlockIndex = findIndexOfBlock(sequence, condition.to, triggeringStep + 1);
  return targetBlockIndex === -1 ? null : targetBlockIndex;
}

export function conditionIsTriggered(
  condition: SkipConditionWithExtents,
  answersForSkipEvaluation: Record<string, SkipEvaluationAnswer>,
  studyConfig: StudyConfig,
  store: GlobalStoreValues = {},
) {
  if (condition.check === 'globalVariable') {
    return Object.hasOwn(store, condition.variable) && compareResponseValues(store[condition.variable], condition.value, condition.comparison);
  }
  const componentsToCheck = Object.values(answersForSkipEvaluation).filter((answer) => {
    const { step } = parseTrialOrder(answer.trialOrder);
    return !answer.timedOut && step !== null && step >= condition.firstIndex && step <= condition.lastIndex
      && (condition.check === 'block' || answer.componentName === condition.name);
  });

  if (componentsToCheck.length === 0) {
    return false;
  }

  if (condition.check === 'response') {
    const [response] = componentsToCheck;
    return condition.comparison === 'equal'
      ? condition.value === response.answer[condition.responseId]
      : condition.value !== response.answer[condition.responseId];
  }

  if (condition.check === 'responses') {
    const [response] = componentsToCheck;
    return areComponentAnswersCorrect(
      response.answer,
      studyConfig.components[response.componentName],
      studyConfig,
      response.checkAnswer,
      response.correctAnswer,
      response.store,
    ) === false;
  }

  if (componentsToCheck.length < condition.value) {
    return false;
  }

  const correctAnswers = getSkipConditionCorrectAnswers(componentsToCheck, studyConfig);
  const numCorrect = correctAnswers.filter((correct) => correct === true).length;
  const numIncorrect = correctAnswers.filter((correct) => correct === false).length;

  return (condition.condition === 'numCorrect' && numCorrect === condition.value)
    || (condition.condition === 'numIncorrect' && numIncorrect === condition.value);
}

/** Returns where the first triggered skip condition sends a submitted step, or null to continue in order. */
export function getSkipTargetStep(
  step: number,
  sequence: Sequence,
  flatSequence: string[],
  answersForSkipEvaluation: Record<string, SkipEvaluationAnswer>,
  studyConfig: StudyConfig,
  store?: GlobalStoreValues,
) {
  const triggered = (findBlockForStep(sequence, step) ?? [])
    .flatMap((block) => (block.currentBlock.skip ?? []).map((condition) => ({ ...condition, firstIndex: block.firstIndex, lastIndex: step })))
    .find((condition) => conditionIsTriggered(condition, answersForSkipEvaluation, studyConfig, store));
  return triggered ? getConditionTargetIndex(triggered, sequence, flatSequence, step) : null;
}
