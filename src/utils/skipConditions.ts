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

export type SkipEvaluationAnswer = Pick<StoredAnswer, 'answer' | 'timedOut'>
  & Partial<Pick<StoredAnswer, 'componentName' | 'trialOrder' | 'checkAnswer' | 'correctAnswer'>>
  & { store?: GlobalStoreValues };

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

function getSkipAnswerComponentName(identifier: string, answer: Pick<SkipEvaluationAnswer, 'componentName'>) {
  return answer.componentName || identifier.slice(0, identifier.lastIndexOf('_'));
}

export function getSkipConditionCorrectAnswers(
  componentsToCheck: Array<[string, Pick<SkipEvaluationAnswer, 'answer' | 'componentName' | 'checkAnswer' | 'correctAnswer' | 'store'>]>,
  studyConfig: StudyConfig,
) {
  return componentsToCheck.map(([identifier, responseObj]) => areComponentAnswersCorrect(
    responseObj.answer,
    studyConfig.components[getSkipAnswerComponentName(identifier, responseObj)],
    studyConfig,
    responseObj.checkAnswer,
    responseObj.correctAnswer,
    responseObj.store,
  ));
}

export function getStoredAnswersForSkipEvaluation(
  answers: Record<string, StoredAnswer>,
  through?: { step: number; funcIndex: number | null },
) {
  return Object.entries(answers).reduce<Record<string, SkipEvaluationAnswer>>((acc, [key, responseObj]) => {
    if (responseObj.timedOut) return acc;
    if (through) {
      const order = parseTrialOrder(responseObj.trialOrder);
      if (responseObj.endTime < 0 || order.step === null || order.step > through.step
        || (order.step === through.step && (order.funcIndex ?? -1) > (through.funcIndex ?? -1))) return acc;
    }

    acc[key] = {
      answer: responseObj.answer,
      timedOut: false,
      componentName: responseObj.componentName,
      trialOrder: responseObj.trialOrder,
      checkAnswer: responseObj.checkAnswer,
      correctAnswer: responseObj.correctAnswer,
      store: responseObj.globalStoreEntry,
    };
    return acc;
  }, {});
}

function getConditionTargetIndex(
  condition: SkipConditions[number],
  sequence: Sequence,
  flatSequence: string[],
  currentStep: number,
) {
  if (condition.to === 'end') {
    const endIndex = flatSequence.indexOf('end', currentStep + 1);
    return endIndex === -1 ? flatSequence.length : endIndex;
  }

  const targetComponentIndex = flatSequence.indexOf(condition.to, currentStep + 1);
  if (targetComponentIndex !== -1) {
    return targetComponentIndex;
  }

  const targetBlockIndex = findIndexOfBlock(sequence, condition.to, currentStep);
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
    const storedStep = parseTrialOrder(responseObj.trialOrder).step;
    const componentIndex = storedStep ?? parseTrialOrder(key.slice(key.lastIndexOf('_') + 1)).step;
    if (componentIndex !== null && componentIndex >= condition.firstIndex && componentIndex <= condition.lastIndex) {
      acc[key] = responseObj;
    }
    return acc;
  }, {});

  const componentsToCheck = condition.check !== 'block'
    ? Object.entries(validationCandidates).filter(([key, answer]) => getSkipAnswerComponentName(key, answer) === condition.name)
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
      studyConfig.components[getSkipAnswerComponentName(componentId, response)],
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

export function getNextTrialOrder({
  currentStep, funcIndex, sequence, flatSequence, studyConfig, answers, store,
}: {
  currentStep: number;
  funcIndex: number | null;
  sequence: Sequence;
  flatSequence: string[];
  studyConfig: StudyConfig;
  answers: Record<string, SkipEvaluationAnswer>;
  store: GlobalStoreValues;
}): { step: number; funcIndex: number | null } {
  const next = funcIndex === null
    ? { step: currentStep + 1, funcIndex: null }
    : { step: currentStep, funcIndex: funcIndex + 1 };
  const blocks = findBlockForStep(sequence, currentStep) ?? [];
  for (const { currentBlock, firstIndex } of blocks) {
    for (const condition of currentBlock.skip ?? []) {
      if (conditionIsTriggered({ ...condition, firstIndex, lastIndex: currentStep }, answers, studyConfig, store)) {
        const target = getConditionTargetIndex(condition, sequence, flatSequence, currentStep);
        return target === null ? next : { step: target, funcIndex: null };
      }
    }
  }
  return next;
}
