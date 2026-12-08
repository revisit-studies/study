import type { Answer } from './types';

export const PARAMETER_TOKENS = /\{\{\s*([A-Za-z_][\w-]*)\s*\}\}/g;

export function getNumericalAnswerFields({
  answer, acceptableAnswers, acceptableLow, acceptableHigh,
}: Answer) {
  // Built-in grading uses bounds instead of the preferred answer when either bound is present.
  return [
    ...(acceptableLow === undefined && acceptableHigh === undefined ? [{ field: 'answer', value: answer }] : []),
    ...(acceptableAnswers ?? []).map((value, alternative) => ({ field: `acceptableAnswers/${alternative}`, value })),
  ];
}

export function hasUnresolvedNumericalAnswer(rule: Answer): boolean {
  return getNumericalAnswerFields(rule)
    .some(({ value }) => typeof value === 'string' && value.search(PARAMETER_TOKENS) !== -1);
}
