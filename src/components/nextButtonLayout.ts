import type { IndividualComponent, StudyConfig } from '../parser/types';

// Shared by NextButton and the startup preview's placeholder, so both put Next in the same place.
export const nextButtonJustify = {
  left: 'flex-start',
  center: 'center',
  right: 'flex-end',
} as const;

type NextButtonSettings = Pick<IndividualComponent, 'nextButtonAlignment' | 'nextButtonText'> | undefined;

export function getNextButtonAlignment(config: NextButtonSettings, uiConfig: StudyConfig['uiConfig']) {
  return config?.nextButtonAlignment ?? uiConfig.nextButtonAlignment ?? 'right';
}

export function getNextButtonText(config: NextButtonSettings, uiConfig: StudyConfig['uiConfig']) {
  return config?.nextButtonText ?? uiConfig.nextButtonText ?? 'Next';
}
