import { useMemo } from 'react';
import { useStudyConfig } from './useStudyConfig';
import { useCurrentComponent, useCurrentStep } from '../../routes/utils';
import { useStoreSelector } from '../store';
import { findFuncBlock, getSequenceFlatMap } from '../../utils/getSequenceFlatMap';
import { getComponent } from '../../utils/handleComponentInheritance';
import type { IndividualComponent } from '../../parser/types';
import { getStudyRecordings } from '../../utils/useStudyRecordings';
import type { Sequence } from '../types';

function isScreenRecordingPermission(component: IndividualComponent | null) {
  return component?.type === 'react-component'
    && component.path === 'libraries/screen-recording/assets/ScreenRecording.tsx';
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
  const screenPermissionNames = useMemo(() => new Set(Object.keys(studyConfig.components).filter(
    (name) => isScreenRecordingPermission(getComponent(name, studyConfig)),
  )), [studyConfig]);
  const firstScreenPermission = useMemo(() => flatSequence.findIndex(
    (name) => screenPermissionNames.has(name),
  ), [flatSequence, screenPermissionNames]);
  const mayHaveDynamicScreenPermission = useMemo(
    () => firstScreenPermission === -1 && screenPermissionNames.size > 0
      && flatSequence.some((name) => findFuncBlock(name, participantSequence)),
    [firstScreenPermission, screenPermissionNames, flatSequence, participantSequence],
  );
  const waitingForDynamicScreenPermission = useStoreSelector((state) => mayHaveDynamicScreenPermission
    && !Object.values(state.answers).some((answer) => answer.endTime > 0 && screenPermissionNames.has(answer.componentName)));

  const {
    recordScreen,
    recordAudio,
    recordWebcam,
    clickToRecord,
  } = studyConfig.uiConfig;

  const {
    hasAudioRecording: studyHasAudioRecording,
    hasScreenRecording: studyHasScreenRecording,
    hasWebcamRecording: studyHasWebcamRecording,
  } = useMemo(() => getStudyRecordings(
    studyConfig,
    getAssignedComponentNames(flatSequence, participantSequence, funcSequence),
  ), [flatSequence, funcSequence, participantSequence, studyConfig]);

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

  return {
    isScreenRecordingPermission: isScreenRecordingPermission(resolvedStepConfig),
    // Existing studies often inherit recordScreen on introductory steps before permission.
    isBeforeScreenRecordingPermission: resolvedStepConfig?.recordScreen !== true
      && (waitingForDynamicScreenPermission || (typeof currentStep === 'number' && currentStep < firstScreenPermission)),
    studyHasAudioRecording,
    studyHasScreenRecording,
    studyHasWebcamRecording,
    currentComponentHasAudioRecording,
    currentComponentHasScreenRecording,
    currentComponentHasWebcamRecording,
    currentComponentHasClickToRecord,
  };
}
