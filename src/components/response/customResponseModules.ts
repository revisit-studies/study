import type { ComponentType } from 'react';
import { getStudyModule } from '../../utils/studyModules';
import { CustomResponse, JsonValue } from '../../parser/types';
import {
  CustomResponseParams, CustomResponseScore, CustomResponseValidate,
} from '../../store/types';

export type CustomResponseModule = {
  default?: ComponentType<CustomResponseParams<Record<string, unknown>, JsonValue>>;
  validate?: CustomResponseValidate;
  score?: CustomResponseScore;
};

export function getCustomResponseModuleLoadError(response: CustomResponse) {
  return `Unable to load custom response module at ${response.path}`;
}

// The parser loads the modules a config references before startup finishes,
// so these lookups can stay synchronous.
export function getResponseCodeModule(path: string): CustomResponseModule | null {
  return (getStudyModule(path) as CustomResponseModule | undefined) ?? null;
}

export function getCustomResponseModule(response: CustomResponse): CustomResponseModule | null {
  return getResponseCodeModule(response.path);
}
