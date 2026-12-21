import isEqual from 'lodash.isequal';
import { fillTemplate, resolveBetweenSubjectsFactorLevels } from '../parser/libraryParser';
import type { FactorValue, StudyConfig } from '../parser/types';
import type { Sequence } from '../store/types';
import { getBetweenSubjectsParameterSets } from './handleRandomSequences';
import { studyComponentToIndividualComponent } from './handleComponentInheritance';

const RESERVED_PARAMS = new Set(['condition', 'participantId', 'globalStoreNode', 'revisitPageId', 'tab', 't']);
const TYPED_VALUE = /^(string|number|boolean|object):/;

function parseValue(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

function toUrlValue(level: FactorValue, serialized: string) {
  if (typeof level !== 'string') return `${typeof level}:${serialized}`;
  // Plain strings stay readable unless they can also be read as a typed value.
  return !level || TYPED_VALUE.test(level) || parseValue(level) !== undefined ? `string:${level}` : level;
}

function getReservedParams(config: StudyConfig) {
  const reserved = new Set(RESERVED_PARAMS);
  if (config.uiConfig.urlParticipantIdParam) reserved.add(config.uiConfig.urlParticipantIdParam);
  const components = Object.values(config.components).map((component) => studyComponentToIndividualComponent(component, config));
  let participantParameters: Record<string, unknown>[] | undefined;
  [...components, ...Object.values(config.baseComponents ?? {})].forEach((component) => {
    component.response?.forEach(({ paramCapture }) => {
      if (!paramCapture) return;
      if (!paramCapture.includes('{{')) {
        reserved.add(paramCapture);
        return;
      }
      // Participant parameters override component parameters during materialization.
      participantParameters ??= getBetweenSubjectsParameterSets(config);
      participantParameters.forEach((parameters) => {
        reserved.add(fillTemplate(paramCapture, {
          ...('parameters' in component ? component.parameters : {}),
          ...parameters,
        }));
      });
    });
  });
  return reserved;
}

export function getBetweenSubjectsUrlOptions(config: StudyConfig) {
  if (!config.betweenSubjects?.length) return [];
  const reserved = getReservedParams(config);
  return config.betweenSubjects.filter((name) => !reserved.has(name)).map((name) => {
    const levels = resolveBetweenSubjectsFactorLevels(name, config.factors ?? {}) ?? [];
    const options = [...new Map(levels.map((level) => {
      const serialized = JSON.stringify(level);
      return [serialized, { level, serialized, value: toUrlValue(level, serialized) }];
    })).values()];
    return { name, options };
  });
}

export class InvalidBetweenSubjectsLinkError extends Error {
  constructor(factor: string, ambiguous = false) {
    const problem = ambiguous ? 'an ambiguous' : 'an invalid';
    super(`This study link specifies ${problem} value for the factor "${factor}". Please ask the study organizer for an updated link.`);
    this.name = 'InvalidBetweenSubjectsLinkError';
  }
}

export function hasBetweenSubjectsUrlParams(config: StudyConfig, searchParams: Record<string, string>) {
  return config.betweenSubjects?.some((name) => Object.hasOwn(searchParams, name)) ?? false;
}

export function getSequencesMatchingUrlFactors(
  config: StudyConfig,
  searchParams: Record<string, string>,
  sequences: Sequence[],
) {
  if (!hasBetweenSubjectsUrlParams(config, searchParams)) return undefined;
  const requested = getBetweenSubjectsUrlOptions(config)
    .filter(({ name }) => Object.hasOwn(searchParams, name))
    .map(({ name, options }) => {
      const raw = searchParams[name];
      const qualifier = TYPED_VALUE.exec(raw)?.[1];
      const exact = qualifier && options.find(({ value }) => value === raw);
      if (exact) return { name, serialized: exact.serialized };
      const input = qualifier ? raw.slice(qualifier.length + 1) : raw;
      const parsed = qualifier === 'string' ? input : parseValue(input);
      const parsedType = typeof parsed;
      const matches = options.filter(({ level }) => {
        if (qualifier) return parsedType === qualifier && isEqual(level, parsed);
        return typeof level === 'string' ? level === raw : isEqual(level, parsed);
      });
      if (matches.length !== 1) throw new InvalidBetweenSubjectsLinkError(name, matches.length > 1);
      return { name, serialized: matches[0].serialized };
    });
  if (!requested.length) return undefined;
  return sequences.filter((row) => requested.every(({ name, serialized }) => JSON.stringify(row.parameters?.[name]) === serialized));
}
