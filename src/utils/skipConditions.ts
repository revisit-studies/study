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
import { parseTrialOrder } from './parseTrialOrder';

export type SkipEvaluationAnswer = Pick<StoredAnswer, 'answer' | 'timedOut'> & { checkAnswer?: CheckAnswerState; correctAnswer?: StoredAnswer['correctAnswer']; store?: GlobalStoreValues };

export type SkipConditionWithExtents = SkipConditions[number] & {
  firstIndex: number;
  lastIndex: number;
};

export function areComponentAnswersCorrect(
  answers: StoredAnswer['answer'],
  componentConfig: IndividualComponent | InheritedComponent,
  studyConfig: StudyConfig,
  checkAnswer?: CheckAnswerState,
  correctAnswers?: StoredAnswer['correctAnswer'],
  store: GlobalStoreValues = {},
) {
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
  componentsToCheck: Array<[string, Pick<SkipEvaluationAnswer, 'answer' | 'checkAnswer' | 'correctAnswer' | 'store'>]>,
  studyConfig: StudyConfig,
) {
  return componentsToCheck.map(([candidateComponentName, responseObj]) => areComponentAnswersCorrect(
    responseObj.answer,
    studyConfig.components[candidateComponentName.slice(0, candidateComponentName.lastIndexOf('_'))],
    studyConfig,
    responseObj.checkAnswer,
    responseObj.correctAnswer,
    responseObj.store,
  ));
}

export function getStoredAnswersForSkipEvaluation(answers: Record<string, StoredAnswer>) {
  return Object.entries(answers).reduce<Record<string, SkipEvaluationAnswer>>((acc, [key, responseObj]) => {
    if (!responseObj.timedOut) {
      acc[key] = {
        answer: responseObj.answer,
        timedOut: false,
        checkAnswer: responseObj.checkAnswer,
        correctAnswer: responseObj.correctAnswer,
        store: responseObj.globalStoreEntry,
      };
    }
    return acc;
  }, {});
}

/** Resolves a skip target for the step that triggered it; a repeated component resolves to its next occurrence. */
export function getConditionTargetIndex(
  condition: SkipConditions[number],
  sequence: Sequence,
  flatSequence: string[],
  triggeringStep: number,
) {
  if (condition.to === 'end') {
    const endIndex = flatSequence.indexOf('end');
    return endIndex === -1 ? flatSequence.length : endIndex;
  }

  const targetComponentIndex = flatSequence.indexOf(condition.to, triggeringStep + 1);
  if (targetComponentIndex !== -1) {
    return targetComponentIndex;
  }

  const targetBlockIndex = findIndexOfBlock(sequence, condition.to);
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
  const validationCandidates = Object.entries(answersForSkipEvaluation).reduce<Record<string, SkipEvaluationAnswer>>((acc, [key, responseObj]) => {
    const componentIndex = parseTrialOrder(key.slice(key.lastIndexOf('_') + 1)).step;
    if (componentIndex !== null && componentIndex >= condition.firstIndex && componentIndex <= condition.lastIndex) {
      acc[key] = responseObj;
    }
    return acc;
  }, {});

  const componentsToCheck = condition.check !== 'block'
    ? Object.entries(validationCandidates).filter(([key]) => key.slice(0, key.lastIndexOf('_')) === condition.name)
    : Object.entries(validationCandidates);

  if (componentsToCheck.length === 0) {
    return false;
  }
  if (componentsToCheck.some(([_, responseObj]) => !responseObj)) {
    throw new Error(`There are components with missing response objects for the skip condition: ${JSON.stringify(condition, null, 2)}`);
  }

  if (condition.check === 'response') {
    const [, response] = componentsToCheck[0];
    return condition.comparison === 'equal'
      ? condition.value === response.answer[condition.responseId]
      : condition.value !== response.answer[condition.responseId];
  }

  if (condition.check === 'responses') {
    const [componentId, response] = componentsToCheck[0];
    return areComponentAnswersCorrect(
      response.answer,
      studyConfig.components[componentId.slice(0, componentId.lastIndexOf('_'))],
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
