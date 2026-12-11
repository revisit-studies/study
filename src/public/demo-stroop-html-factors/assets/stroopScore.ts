/** 
 * This function evaluates whether a participant has correctly answered the questions in the Stroop experiment
 * This is only necessary if you want to score and give participants feedback on how they performed during the experiment
 * However, if that is not required for your study design, this function and the `path` property in `config.json` can be omitted.
 */
export function score(value: unknown, values: Record<string, unknown>): boolean | null {
  // The stimulus hasn't posted its ink color yet, so leave the response ungraded.
  if (typeof values.inkColor !== 'string') return null;
  return value === values.inkColor;
}
