import isEqual from 'lodash.isequal';
import { compareResponseValues } from './compareResponseValues';
import { parseStringOptionValue } from './stringOptions';
import {
  Answer, JsonValue, MatrixCheckboxResponse, Response, StoredAnswer,
} from '../parser/types';
import { hasUnresolvedNumericalAnswer } from '../parser/answerTemplates';
import type { CheckAnswerState } from '../store/types';
import { getCustomResponseModule, getResponseCodeModule } from '../components/response/customResponseModules';
import { isResponseAnswered, isResponseDontKnowSelected } from './responseValue';

export { compareResponseValues } from './compareResponseValues';

export { isResponseAnswered, isResponseDontKnowSelected } from './responseValue';

type ResponseFunctionModule = {
  default?: unknown;
  validate?: (value: unknown, values: Record<string, unknown>, response: Response) => string | boolean | null;
  score?: (value: unknown, values: Record<string, unknown>, response: Response, expected?: unknown) => number | boolean | null;
};

export const RESPONSE_CORRECTNESS_THRESHOLD = 1;

export function getFiniteNumericAnswer(value: unknown): number | undefined {
  const numericValue = typeof value === 'string' && value.trim() !== '' ? Number(value) : value;
  return typeof numericValue === 'number' && Number.isFinite(numericValue) ? numericValue : undefined;
}

function getCorrectAnswerBoundsError(answer: Answer): string | undefined {
  const { acceptableLow, acceptableHigh } = answer;
  if (acceptableLow === undefined && acceptableHigh === undefined) return undefined;
  if (acceptableLow !== undefined && !Number.isFinite(acceptableLow)) return 'acceptableLow must be a finite number';
  if (acceptableHigh !== undefined && !Number.isFinite(acceptableHigh)) return 'acceptableHigh must be a finite number';
  if (acceptableLow !== undefined && acceptableHigh !== undefined && acceptableLow > acceptableHigh) {
    return 'acceptableLow cannot be greater than acceptableHigh';
  }

  if (answer.answer === undefined) return undefined;
  // A templated answer is only known once participant parameters resolve.
  if (typeof answer.answer === 'string' && /\{\{\s*[A-Za-z_][\w-]*\s*\}\}/.test(answer.answer)) return undefined;
  const numericAnswer = getFiniteNumericAnswer(answer.answer);
  if (numericAnswer === undefined) return 'answer must be a finite number when numeric bounds are set';
  if (acceptableLow !== undefined && numericAnswer < acceptableLow) return `answer must be greater than or equal to acceptableLow (${acceptableLow})`;
  if (acceptableHigh !== undefined && numericAnswer > acceptableHigh) return `answer must be less than or equal to acceptableHigh (${acceptableHigh})`;
  return undefined;
}

export function getCorrectAnswerConfigError(answer: Answer): string | undefined {
  if (answer.answer === undefined && !answer.acceptableAnswers?.length
    && answer.acceptableLow === undefined && answer.acceptableHigh === undefined) {
    return 'A correctAnswer must define an answer, a non-empty acceptableAnswers list, or a numeric bound';
  }
  return getCorrectAnswerBoundsError(answer);
}

export function answerSnapshotMatches(
  checkAnswer: Pick<CheckAnswerState, 'answerSnapshot'> | undefined,
  answer: StoredAnswer['answer'],
) {
  return !!checkAnswer?.answerSnapshot && isEqual(checkAnswer.answerSnapshot, answer);
}

export function getSavedScoresForAnswer(
  checkAnswer: Pick<CheckAnswerState, 'answerSnapshot' | 'scores'> | undefined,
  answer: StoredAnswer['answer'],
) {
  return answerSnapshotMatches(checkAnswer, answer) ? checkAnswer?.scores : undefined;
}

export function hasSavedScores(checkAnswer?: Pick<CheckAnswerState, 'scores'>) {
  return Object.keys(checkAnswer?.scores ?? {}).length > 0;
}

export function normalizeResponseValue(response: Response | undefined, value: unknown): unknown {
  return response?.type === 'numerical'
    && typeof value === 'string'
    && value.trim() !== ''
    && Number.isFinite(Number(value))
    ? Number(value)
    : value;
}

export function isResponseScoreCorrect(score: number | null, threshold = RESPONSE_CORRECTNESS_THRESHOLD): boolean | null {
  return score === null ? null : score >= threshold;
}

export function getResponseFunctionModule(path: string): ResponseFunctionModule | null {
  return getResponseCodeModule(path) as unknown as ResponseFunctionModule | null;
}

export function hasResponseScorer(response?: Response): boolean {
  if (!response?.path) return false;
  const module = response.type === 'custom'
    ? getCustomResponseModule(response)
    : getResponseFunctionModule(response.path);
  return typeof module?.score === 'function';
}

function getUnverifiedNumericalRules(
  checkAnswer: CheckAnswerState | undefined,
  responses: Response[],
  rules: Answer[],
) {
  if (!checkAnswer?.scores || checkAnswer.numericalFallbackChecked) return [];
  const { scores } = checkAnswer;
  return rules.flatMap((rule) => {
    // Built-in matching can only yield 0 or 1. A fractional grade already came from the scorer.
    const score = scores[rule.id];
    if (score !== 0 && score !== 1) return [];
    const response = responses.find(({ id }) => id === rule.id);
    return response?.type === 'numerical' && hasResponseScorer(response) && hasUnresolvedNumericalAnswer(rule)
      ? [{ rule, response }] : [];
  });
}

export function getCheckAnswerForLiveGrading(
  checkAnswer: CheckAnswerState | undefined,
  responses: Response[],
  rules: Answer[],
): CheckAnswerState | undefined {
  const unverified = getUnverifiedNumericalRules(checkAnswer, responses, rules);
  if (!checkAnswer || !unverified.length) return checkAnswer;
  // Older attempts did not distinguish a custom grade from built-in fallback.
  const scores = { ...checkAnswer.scores };
  unverified.forEach(({ rule }) => { delete scores[rule.id]; });
  return { ...checkAnswer, scores };
}

export function isResponseScorerUnavailable(response?: Response): boolean {
  if (!response?.path) return false;
  return response.type === 'custom'
    ? !getCustomResponseModule(response)
    : !getResponseFunctionModule(response.path);
}

export function isResponseAnsweredForScoring(
  response: Response | undefined,
  value: unknown,
  values: StoredAnswer['answer'] = {},
): boolean {
  return !isResponseDontKnowSelected(response, values) && isResponseAnswered(value);
}

export function isRequiredResponseUngraded(response: Response, value: unknown, values: StoredAnswer['answer'] = {}): boolean {
  return response.required !== false
    && (hasResponseScorer(response) || isResponseScorerUnavailable(response))
    && !isResponseAnsweredForScoring(response, value, values);
}

export function getResponseScoreResultError(result: unknown, path: string): string | null {
  if (typeof result === 'number' && (!Number.isFinite(result) || result < 0 || result > 1)) {
    return `Score function at ${path} must return a score between 0 and 1`;
  }
  if (result !== null && typeof result !== 'boolean' && typeof result !== 'number') {
    return `Score function at ${path} must return a number, boolean, or null`;
  }
  return null;
}

export function getResponseValidationResultError(result: unknown, path: string): string | null {
  if (result !== null && result !== '' && typeof result !== 'string' && typeof result !== 'boolean') {
    return `Validation function at ${path} must return a string, boolean, or null`;
  }
  return null;
}

export type AnswerStatus = 'correct' | 'almost correct' | 'incorrect' | 'partially correct';

export function evaluateSelectionAnswer(
  userAnswer: unknown,
  correctAnswer: unknown,
  acceptableAnswers: unknown[] = [],
): AnswerStatus {
  const selected = Array.isArray(userAnswer)
    ? userAnswer
    : typeof userAnswer === 'string' && userAnswer !== '' ? userAnswer.split('|') : [];
  const correctAnswers = [correctAnswer, ...acceptableAnswers].filter(Array.isArray) as unknown[][];
  const statuses = correctAnswers.map((correctValues) => {
    if (isEqual([...selected].sort(), [...correctValues].sort())) return 'correct';
    const matched = selected.filter((value) => correctValues.includes(value));
    if (matched.length === 0) return 'incorrect';
    return 'partially correct';
  });

  return statuses.includes('correct')
    ? 'correct'
    : statuses.includes('partially correct') ? 'partially correct' : 'incorrect';
}

function matrixCheckboxSelectionsAreEqual(userAnswer: unknown, correctAnswer: unknown[]): boolean {
  const selected = typeof userAnswer === 'string' && userAnswer !== '' ? userAnswer.split('|') : [];
  if (selected.length !== correctAnswer.length) return false;
  const sortedSelected = [...selected].sort();
  const sortedCorrect = [...correctAnswer].sort();
  return sortedSelected.every((value, index) => value === sortedCorrect[index]);
}

export function getMatrixCheckboxRowStatuses(
  response: MatrixCheckboxResponse,
  userAnswer: unknown,
  correctAnswer: Answer,
): Record<string, AnswerStatus> {
  const questions = response.questionOptions.map(parseStringOptionValue);
  const userRows = userAnswer && typeof userAnswer === 'object' && !Array.isArray(userAnswer)
    ? userAnswer as Record<string, unknown>
    : {};
  const answerSets = [correctAnswer.answer, ...(correctAnswer.acceptableAnswers ?? [])];

  let bestStatuses: AnswerStatus[] = [];
  let bestCorrectCount = -1;
  let bestPartialCount = -1;

  answerSets.forEach((answerSet) => {
    const statuses: AnswerStatus[] = questions.map((question, index) => {
      const selected = typeof userRows[question] === 'string' && userRows[question] !== ''
        ? (userRows[question] as string).split('|')
        : [];
      if (Array.isArray(answerSet)) {
        const expected = answerSet[index];
        if (expected === undefined) return 'incorrect';
        if (!Array.isArray(answerSet[0]) && String(userRows[question]) === String(expected)) return 'correct';
        if (Array.isArray(expected) && matrixCheckboxSelectionsAreEqual(userRows[question], expected)) return 'correct';
        const expectedValues = Array.isArray(expected)
          ? expected
          : typeof expected === 'string' && expected.includes('|') ? expected.split('|') : [expected];
        return selected.some((value) => expectedValues.includes(value)) ? 'partially correct' : 'incorrect';
      }
      const expected = answerSet && typeof answerSet === 'object'
        ? (answerSet as Record<string, unknown>)[question]
        : undefined;
      if (expected === undefined) return 'incorrect';
      if (Array.isArray(expected) ? matrixCheckboxSelectionsAreEqual(userRows[question], expected) : isEqual(userRows[question], expected)) return 'correct';
      const expectedValues = Array.isArray(expected)
        ? expected
        : typeof expected === 'string' && expected.includes('|') ? expected.split('|') : [expected];
      return selected.some((value) => expectedValues.includes(value)) ? 'partially correct' : 'incorrect';
    });
    const correctCount = statuses.filter((status) => status === 'correct').length;
    const partialCount = statuses.filter((status) => status === 'partially correct').length;
    if (correctCount > bestCorrectCount || (correctCount === bestCorrectCount && partialCount > bestPartialCount)) {
      bestStatuses = statuses;
      bestCorrectCount = correctCount;
      bestPartialCount = partialCount;
    }
  });

  return Object.fromEntries(questions.map((question, index) => [question, bestStatuses[index] ?? 'incorrect']));
}

export function shouldIgnoreArrayOrder(response?: Response) {
  return response?.type === 'checkbox' || response?.type === 'dropdown';
}

export function getMatrixQuestionIds(response?: Response): string[] | undefined {
  return response?.type === 'matrix-checkbox' || response?.type === 'matrix-radio'
    ? response.questionOptions.map(parseStringOptionValue)
    : undefined;
}

/** Describe the configured answer and any accepted alternatives or numeric bounds. */
export function getCorrectAnswerDisplayValue(rule?: Answer): unknown {
  const {
    answer, acceptableAnswers, acceptableLow, acceptableHigh,
  } = rule ?? {};
  const hasBounds = acceptableLow !== undefined || acceptableHigh !== undefined;
  if (acceptableAnswers === undefined && !hasBounds) return answer;
  if (answer === undefined && !hasBounds) return acceptableAnswers;
  return {
    ...(answer !== undefined ? { answer } : {}),
    ...(acceptableAnswers !== undefined ? { acceptableAnswers } : {}),
    ...(acceptableLow !== undefined ? { acceptableLow } : {}),
    ...(acceptableHigh !== undefined ? { acceptableHigh } : {}),
  };
}

export function responseAnswerIsCorrect(
  responseUserAnswer: StoredAnswer['answer'][string] | undefined,
  responseCorrectAnswer: Answer['answer'],
  acceptableLow?: number,
  acceptableHigh?: number,
  options: {
    ignoreArrayOrder?: boolean;
    acceptableAnswers?: Answer['acceptableAnswers'];
    caseSensitive?: boolean;
    matrixQuestionIds?: string[];
  } = {},
): boolean {
  if (responseUserAnswer === undefined) return false;
  if (options.acceptableAnswers?.some((answer) => responseAnswerIsCorrect(responseUserAnswer, answer, undefined, undefined, {
    ignoreArrayOrder: options.ignoreArrayOrder,
    caseSensitive: options.caseSensitive,
    matrixQuestionIds: options.matrixQuestionIds,
  }))) return true;

  // Numeric bounds accept in-range values in addition to the answer itself.
  if ((acceptableLow !== undefined || acceptableHigh !== undefined)
    && (typeof responseUserAnswer === 'number' || typeof responseUserAnswer === 'string')
    && String(responseUserAnswer).trim() !== '') {
    const value = Number(responseUserAnswer);
    if (Number.isFinite(value)
      && (acceptableLow === undefined || value >= acceptableLow)
      && (acceptableHigh === undefined || value <= acceptableHigh)) return true;
  }

  if (responseCorrectAnswer === undefined) return false;

  if (typeof responseUserAnswer === 'string' && typeof responseCorrectAnswer === 'string') {
    const matchesText = options.caseSensitive === false
      ? responseUserAnswer.toLowerCase() === responseCorrectAnswer.toLowerCase()
      : responseUserAnswer === responseCorrectAnswer;
    if (matchesText) return true;
  }

  // Handle numeric-string comparison for likert and slider responses.
  if ((typeof responseUserAnswer === 'number' || typeof responseUserAnswer === 'string')
    && (typeof responseCorrectAnswer === 'string' || typeof responseCorrectAnswer === 'number')) {
    const userAnswerNumber = Number(responseUserAnswer);
    const hasNumericAnswer = Number.isFinite(userAnswerNumber) && String(responseUserAnswer).trim() !== '';
    return String(responseUserAnswer) === String(responseCorrectAnswer)
      || (hasNumericAnswer && String(responseCorrectAnswer).trim() !== '' && userAnswerNumber === Number(responseCorrectAnswer));
  }

  // Checkbox and dropdown answers ignore selection order; ranking answers do not.
  if (Array.isArray(responseUserAnswer) && Array.isArray(responseCorrectAnswer)) {
    return compareResponseValues(responseUserAnswer, responseCorrectAnswer, 'equals', {
      ignoreArrayOrder: options.ignoreArrayOrder ?? true,
    });
  }

  // Handle array of object (e.g. matrix-radio and matrix-checkbox)
  if (responseUserAnswer !== null && typeof responseUserAnswer === 'object' && !Array.isArray(responseUserAnswer) && Array.isArray(responseCorrectAnswer)) {
    const userAnswerObject = responseUserAnswer as Record<string, unknown>;
    const userAnswerArray = options.matrixQuestionIds
      ? options.matrixQuestionIds.map((questionId) => userAnswerObject[questionId])
      : Object.values(userAnswerObject);

    if (options.matrixQuestionIds && (
      Object.keys(userAnswerObject).length !== options.matrixQuestionIds.length
      || options.matrixQuestionIds.some((questionId) => !Object.prototype.hasOwnProperty.call(userAnswerObject, questionId))
    )) return false;

    if (userAnswerArray.length !== responseCorrectAnswer.length) return false;

    // Check matrix-checkbox
    const isMatrixCheckbox = Array.isArray(responseCorrectAnswer[0]);
    if (isMatrixCheckbox) {
      return userAnswerArray.every((userVal, idx) => {
        const correctVal = responseCorrectAnswer[idx];
        if (!Array.isArray(correctVal)) return false;

        return matrixCheckboxSelectionsAreEqual(userVal, correctVal);
      });
    }

    return userAnswerArray.every((val, idx) => String(val) === String(responseCorrectAnswer[idx]));
  }

  return compareResponseValues(responseUserAnswer, responseCorrectAnswer, 'equals');
}

/** A value within the bounds that differs from a finite preferred answer can be almost correct. */
export function responseAnswerIsAlmostCorrect(
  responseUserAnswer: StoredAnswer['answer'][string] | undefined,
  correctAnswer: Answer | undefined,
): boolean {
  if (!correctAnswer || getFiniteNumericAnswer(correctAnswer.answer) === undefined
    || (correctAnswer.acceptableLow === undefined && correctAnswer.acceptableHigh === undefined)) return false;
  return responseAnswerIsCorrect(responseUserAnswer, undefined, correctAnswer.acceptableLow, correctAnswer.acceptableHigh)
    && !responseAnswerIsCorrect(responseUserAnswer, correctAnswer.answer, undefined, undefined, {
      acceptableAnswers: correctAnswer.acceptableAnswers,
    });
}

export type ResponseAnswerScoreResult = { score: number | null; error: boolean; unresolvedNumericalFallback?: true };

/** Return a score and distinguish a valid ungraded result from a failed scoring configuration. */
export function scoreResponseAnswerWithStatus(
  value: StoredAnswer['answer'][string] | undefined,
  correctAnswer: Answer | undefined,
  response?: Response,
  values: StoredAnswer['answer'] = {},
): ResponseAnswerScoreResult {
  const module = response?.path && response.type !== 'custom' ? getResponseFunctionModule(response.path) : null;
  const customModule = response?.type === 'custom' && response.path ? getCustomResponseModule(response) : null;
  if (response?.path && response.type === 'custom' && !customModule) {
    console.error(`Unable to load custom response module at ${response.path}`);
    return { score: null, error: true };
  }
  if (response?.path && response.type !== 'custom' && !module) {
    console.error(`Unable to load response module at ${response.path}`);
    return { score: null, error: true };
  }
  let scoreFunction: ((currentValue: unknown) => unknown) | undefined;
  if (response?.type === 'custom') {
    const customScorer = customModule?.score;
    if (customScorer) {
      scoreFunction = (currentValue: unknown) => customScorer(
        currentValue as JsonValue | null,
        values,
        response,
        correctAnswer?.answer,
      );
    }
  } else if (module && response) {
    if (module.score) scoreFunction = (currentValue: unknown) => module.score?.(currentValue, values, response, correctAnswer?.answer);
  }
  if (value === undefined) {
    return { score: correctAnswer ? 0 : null, error: false };
  }
  const scoringValue = normalizeResponseValue(response, value);
  if (!isResponseAnsweredForScoring(response, value, values)) {
    const gradingValue = isResponseDontKnowSelected(response, values) ? null : value;
    if (!correctAnswer) {
      return { score: null, error: false };
    }
    return {
      score: Number(responseAnswerIsCorrect(
        gradingValue,
        correctAnswer.answer,
        correctAnswer.acceptableLow,
        correctAnswer.acceptableHigh,
        {
          ignoreArrayOrder: shouldIgnoreArrayOrder(response),
          acceptableAnswers: correctAnswer.acceptableAnswers,
          caseSensitive: correctAnswer.caseSensitive,
          matrixQuestionIds: getMatrixQuestionIds(response),
        },
      )),
      error: false,
    };
  }
  let result: unknown = null;
  try {
    result = scoreFunction ? scoreFunction(scoringValue) : null;
  } catch (error) {
    console.error(`Validation function at ${response?.path} failed`, error);
    return { score: null, error: true };
  }
  const resultError = getResponseScoreResultError(result, response?.path ?? 'unknown path');
  if (resultError) {
    console.error(resultError);
    return { score: null, error: true };
  }
  if (result !== null) {
    if (typeof result === 'boolean') return { score: Number(result), error: false };
    if (typeof result === 'number') return { score: result, error: false };
  }

  if (!correctAnswer) {
    return { score: null, error: false };
  }
  if (scoreFunction && response?.type === 'numerical' && hasUnresolvedNumericalAnswer(correctAnswer)) {
    return { score: null, error: true, unresolvedNumericalFallback: true };
  }

  return {
    score: Number(responseAnswerIsCorrect(
      value,
      correctAnswer.answer,
      correctAnswer.acceptableLow,
      correctAnswer.acceptableHigh,
      {
        ignoreArrayOrder: shouldIgnoreArrayOrder(response),
        acceptableAnswers: correctAnswer.acceptableAnswers,
        caseSensitive: correctAnswer.caseSensitive,
        matrixQuestionIds: getMatrixQuestionIds(response),
      },
    )),
    error: false,
  };
}

export function canRestoreCheckAnswer(
  checkAnswer: CheckAnswerState,
  responses: Response[],
  rules: Answer[],
  revalidateLegacyScores: boolean,
): boolean {
  const { answerSnapshot, scores } = checkAnswer;
  return getUnverifiedNumericalRules(checkAnswer, responses, rules).every(({ rule, response }) => {
    if (!revalidateLegacyScores || !answerSnapshot || !isResponseAnsweredForScoring(response, answerSnapshot[rule.id], answerSnapshot)) return false;
    const restored = scoreResponseAnswerWithStatus(answerSnapshot[rule.id], rule, response, answerSnapshot);
    return !restored.error && restored.score === scores?.[rule.id];
  });
}

/** Return fractional correctness, or null when the response has no grade. */
export function scoreResponseAnswer(
  value: StoredAnswer['answer'][string] | undefined,
  correctAnswer: Answer | undefined,
  response?: Response,
  values: StoredAnswer['answer'] = {},
): number | null {
  return scoreResponseAnswerWithStatus(value, correctAnswer, response, values).score;
}
