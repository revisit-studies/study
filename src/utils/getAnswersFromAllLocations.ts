import { normalizeResponseAnswerValues, resolveResponseVisibility } from './responseVisibility';
import { getSavedScoresForAnswer } from './correctAnswer';
import type { Answer, GlobalStoreValues, Response } from '../parser/types';
import type {
  CheckAnswerState, StoredAnswer, TrialValidation,
} from '../store/types';

export function getPersistedAnswerValues(
  currentAnswers: StoredAnswer['answer'],
  responses: Response[] = [],
  correctAnswers: Answer[] = [],
  checkAnswer?: CheckAnswerState,
  store: GlobalStoreValues = {},
): StoredAnswer['answer'] {
  const normalizedAnswers = normalizeResponseAnswerValues(currentAnswers, responses);
  const persistedScores = getSavedScoresForAnswer(checkAnswer, normalizedAnswers);
  const { answers } = resolveResponseVisibility(responses, normalizedAnswers, {}, correctAnswers, persistedScores, store);
  return structuredClone(normalizeResponseAnswerValues(answers, responses));
}

// Merge the answer values from all locations of a trial's validation entry into a single answer object.
// The stimulus goes last because a response block's copy of a reactive answer only catches up after a render.
export function getAnswersFromAllLocations(trialValidationEntry: TrialValidation[string] | undefined): StoredAnswer['answer'] {
  if (!trialValidationEntry) {
    return {};
  }
  const {
    aboveStimulus, belowStimulus, sidebar, stimulus,
  } = trialValidationEntry;

  return structuredClone({
    ...aboveStimulus?.values, ...belowStimulus?.values, ...sidebar?.values, ...stimulus?.values,
  });
}

export function getPersistedAnswersFromAllLocations(
  trialValidationEntry: TrialValidation[string] | undefined,
  responses: Response[] = [],
  correctAnswers: Answer[] = [],
  checkAnswer?: CheckAnswerState,
  store: GlobalStoreValues = {},
): StoredAnswer['answer'] {
  return getPersistedAnswerValues(
    getAnswersFromAllLocations(trialValidationEntry),
    responses,
    correctAnswers,
    checkAnswer,
    store,
  );
}
