import { IndividualComponent, ParserErrorWarning } from './types';
import { addFactorWarning, fillTemplate } from './libraryParser';
import { getNumericalAnswerFields, PARAMETER_TOKENS } from './answerTemplates';
import { hasResponseScorer, isResponseScorerUnavailable } from '../utils/correctAnswer';

/** Without a deferred assignment, the answer has already had its final substitution pass. */
export function unresolvedNumericalAnswers(
  component: IndividualComponent,
  participantParameterNames?: ReadonlySet<string>,
) {
  // At compile time a participant parameter can still override a local value, even a self-reference.
  const parameters = participantParameterNames && {
    ...component.parameters,
    ...Object.fromEntries(Array.from(participantParameterNames, (name) => [name, 0])),
  };
  return (component.correctAnswer ?? []).flatMap((rule, index) => {
    const { id } = rule;
    const response = component.response?.find((candidate) => candidate.id === id);
    if (response?.type !== 'numerical' || hasResponseScorer(response) || isResponseScorerUnavailable(response)) return [];

    return getNumericalAnswerFields(rule).flatMap(({ field, value }) => {
      if (typeof value !== 'string') return [];
      const finalAnswer = parameters ? fillTemplate(value, parameters) : value;
      const tokens = new Map(Array.from(finalAnswer.matchAll(PARAMETER_TOKENS), ([token, key]) => [key, token]));
      return Array.from(tokens.values(), (token) => ({
        id, index, field, token,
      }));
    });
  });
}

export function validateFactorCorrectAnswers(
  component: IndividualComponent,
  baseComponent: string,
  blockId: string,
  participantParameterNames: ReadonlySet<string>,
  warnings: ParserErrorWarning[],
) {
  unresolvedNumericalAnswers(component, participantParameterNames).forEach(({
    id, index, field, token,
  }) => {
    const localParameterNames = Object.entries(component.parameters ?? {})
      .filter(([, value]) => value !== undefined && value !== null)
      .map(([name]) => name);
    const available = [...new Set([...localParameterNames, ...participantParameterNames])].sort();
    const key = token.slice(2, -2).trim();
    let action = 'Define the parameter or supply a numeric answer';
    if (available.includes(key)) {
      action = `Set parameter "${key}" to a concrete numeric value or supply a numeric answer`;
    } else if (available.length) {
      action = `Use an available parameter name (${available.join(', ')}) or supply a numeric answer`;
    }
    const basePath = baseComponent.replace(/~/g, '~0').replace(/\//g, '~1');
    addFactorWarning(
      warnings,
      `Factor block "${blockId}" cannot resolve "${token}" in the correct answer for numerical response "${id}"`,
      `/baseComponents/${basePath}/correctAnswer/${index}/${field}`,
      action,
    );
  });
}
