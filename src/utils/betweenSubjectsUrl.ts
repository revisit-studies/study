import { resolveBetweenSubjectsFactorLevels } from '../parser/libraryParser';
import type { StudyConfig } from '../parser/types';
import type { Sequence } from '../store/types';

const RESERVED_PARAMS = new Set(['condition', 'participantId', 'globalStoreNode', 'revisitPageId', 'tab', 't']);

export function getBetweenSubjectsUrlOptions(config: StudyConfig) {
  if (!config.betweenSubjects?.length) return [];
  const reserved = new Set(RESERVED_PARAMS);
  if (config.uiConfig.urlParticipantIdParam) reserved.add(config.uiConfig.urlParticipantIdParam);
  [...Object.values(config.components), ...Object.values(config.baseComponents ?? {})].forEach((component) => {
    component.response?.forEach(({ paramCapture }) => {
      if (paramCapture) reserved.add(paramCapture);
    });
  });

  return config.betweenSubjects.filter((name) => !reserved.has(name)).map((name) => {
    const levels = resolveBetweenSubjectsFactorLevels(name, config.factors ?? {}) ?? [];
    const options = [...new Map(levels.map((level) => {
      const serialized = JSON.stringify(level);
      return [serialized, { serialized, value: typeof level === 'string' && level.length ? level : serialized }];
    })).values()];
    // Use JSON when a number, object, or boolean has the same spelling as a string level.
    if (new Set(options.map(({ value }) => value)).size !== options.length) {
      return { name, options: options.map(({ serialized }) => ({ value: serialized, serialized })) };
    }
    return { name, options };
  });
}

export class InvalidBetweenSubjectsLinkError extends Error {
  constructor(factor: string) {
    super(`This study link specifies an invalid value for the factor "${factor}". Please ask the study organizer for an updated link.`);
    this.name = 'InvalidBetweenSubjectsLinkError';
  }
}

export function getSequencesMatchingUrlFactors(
  config: StudyConfig,
  searchParams: Record<string, string>,
  sequences: Sequence[],
) {
  if (!config.betweenSubjects?.some((name) => Object.hasOwn(searchParams, name))) {
    return undefined;
  }
  const requested = getBetweenSubjectsUrlOptions(config)
    .filter(({ name }) => Object.hasOwn(searchParams, name))
    .map(({ name, options }) => {
      const level = options.find(({ value }) => value === searchParams[name]);
      if (!level) throw new InvalidBetweenSubjectsLinkError(name);
      return { name, serialized: level.serialized };
    });
  if (!requested.length) return undefined;
  return sequences.filter((row) => requested.every(({ name, serialized }) => JSON.stringify(row.parameters?.[name]) === serialized));
}
