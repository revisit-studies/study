import { useMemo } from 'react';
import { useStudyConfig } from './useStudyConfig';
import { useCurrentComponent, useCurrentStep } from '../../routes/utils';
import { useStoreSelector } from '../store';
import { getSequenceFlatMap } from '../../utils/getSequenceFlatMap';
import { getComponent } from '../../utils/handleComponentInheritance';
import type { IndividualComponent } from '../../parser/types';
import { getStudyRecordings } from '../../utils/useStudyRecordings';
import type { Sequence } from '../types';

function isScreenRecordingPermission(component: IndividualComponent | null) {
  return component?.type === 'react-component'
    && component.path === 'libraries/screen-recording/assets/ScreenRecording.tsx';
}

function isWebcamRecordingPermission(component: IndividualComponent | null) {
  return component?.type === 'react-component'
    && component.path === 'libraries/webcam-recording/assets/WebcamRecording.tsx';
}

function getAssignedComponentNames(
  flatSequence: string[],
  participantSequence: Sequence,
  funcSequence: Record<string, string[]>,
) {
  const componentNames = new Set(flatSequence);

  const collectDynamicComponents = (sequence: Sequence) => {
    sequence.components.forEach((component) => {
      if (typeof component === 'string') {
        return;
      }

      if (component.order === 'dynamic') {
        if (component.id) {
          funcSequence[component.id]?.forEach((componentName) => componentNames.add(componentName));
        }
        return;
      }

      collectDynamicComponents(component);
    });
  };

  collectDynamicComponents(participantSequence);
  return Array.from(componentNames);
}

export function useRecordingConfig() {
  const studyConfig = useStudyConfig();
  const participantSequence = useStoreSelector((state) => state.sequence);
  const funcSequence = useStoreSelector((state) => state.funcSequence);
  const currentComponent = useCurrentComponent();
  const currentStep = useCurrentStep();
  const resolvedStepConfig = getComponent(currentComponent, studyConfig);
  const flatSequence = useMemo(() => getSequenceFlatMap(participantSequence), [participantSequence]);
  const firstScreenPermission = useMemo(() => flatSequence.findIndex(
    (name) => isScreenRecordingPermission(getComponent(name, studyConfig)),
  ), [flatSequence, studyConfig]);
  const firstRecordingPermission = useMemo(() => flatSequence.findIndex((name) => {
    const component = getComponent(name, studyConfig);
    return isScreenRecordingPermission(component) || isWebcamRecordingPermission(component);
  }), [flatSequence, studyConfig]);

  const {
    recordScreen,
    recordAudio,
    recordWebcam,
    clickToRecord,
    allowPauseRecording,
  } = studyConfig.uiConfig;

  const {
    hasAudioRecording: studyHasAudioRecording,
    hasScreenRecording: studyHasScreenRecording,
    hasWebcamRecording: studyHasWebcamRecording,
  } = useMemo(() => getStudyRecordings(
    studyConfig,
    [...getAssignedComponentNames(flatSequence, participantSequence, funcSequence), currentComponent],
  ), [currentComponent, flatSequence, funcSequence, participantSequence, studyConfig]);

  const currentComponentHasScreenRecording = useMemo(
    () => resolvedStepConfig?.recordScreen ?? !!recordScreen,
    [recordScreen, resolvedStepConfig],
  );

  const currentComponentHasAudioRecording = useMemo(
    () => resolvedStepConfig?.recordAudio ?? !!recordAudio,
    [recordAudio, resolvedStepConfig],
  );

  const currentComponentHasWebcamRecording = useMemo(
    () => resolvedStepConfig?.recordWebcam ?? !!recordWebcam,
    [recordWebcam, resolvedStepConfig],
  );

  const currentComponentHasClickToRecord = useMemo(
    () => resolvedStepConfig?.clickToRecord ?? !!clickToRecord,
    [clickToRecord, resolvedStepConfig],
  );

  const currentComponentAllowsPauseRecording = useMemo(
    () => resolvedStepConfig?.allowPauseRecording ?? !!allowPauseRecording,
    [allowPauseRecording, resolvedStepConfig],
  );

  return {
    isScreenRecordingPermission: isScreenRecordingPermission(resolvedStepConfig),
    isWebcamRecordingPermission: isWebcamRecordingPermission(resolvedStepConfig),
    hasRecordingPermissionStep: firstRecordingPermission !== -1,
    // Browse Components previews the task outside the sequence, as it would run after setup.
    isAfterRecordingPermission: firstRecordingPermission !== -1
      && (typeof currentStep === 'number' ? currentStep > firstRecordingPermission : currentStep.startsWith('reviewer-')),
    // Existing studies often inherit recordScreen on introductory steps before permission.
    isBeforeScreenRecordingPermission: resolvedStepConfig?.recordScreen !== true
      && typeof currentStep === 'number' && currentStep < firstScreenPermission,
    studyHasAudioRecording,
    studyHasScreenRecording,
    studyHasWebcamRecording,
    currentComponentHasAudioRecording,
    currentComponentHasScreenRecording,
    currentComponentHasWebcamRecording,
    explicitlyRecordsAudio: resolvedStepConfig?.recordAudio === true,
    explicitlyRecordsWebcam: resolvedStepConfig?.recordWebcam === true,
    currentComponentHasClickToRecord,
    currentComponentAllowsPauseRecording,
  };
}
