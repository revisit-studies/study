import {
  Suspense, useEffect, useMemo, useRef,
} from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router';
import {
  Box, Center, Loader, Text, Title,
} from '@mantine/core';
import { IconPlugConnectedX } from '@tabler/icons-react';
import { resolveGlobalStoreResponses } from '../utils/globalStore';
import { useGlobalStore } from '../store/hooks/useGlobalStore';
import { ResponseBlock } from '../components/response/ResponseBlock';
import { IframeController } from './IframeController';
import { ImageController } from './ImageController';
import { ReactComponentController } from './ReactComponentController';
import { MarkdownController } from './MarkdownController';
import { useStudyConfig } from '../store/hooks/useStudyConfig';
import {
  useCurrentComponent, useCurrentIdentifier, useCurrentStep, useStudyId,
} from '../routes/utils';
import { useStoredAnswer } from '../store/hooks/useStoredAnswer';
import { ReactMarkdownWrapper } from '../components/ReactMarkdownWrapper';
import { IndividualComponent } from '../parser/types';
import { useParticipantSessionGuards } from '../utils/useParticipantSessionGuards';
import { useStorageEngine } from '../storage/storageEngineHooks';
import {
  useFlatSequence, useStoreActions, useStoreDispatch, useStoreSelector,
} from '../store/store';
import { StudyEnd } from '../components/StudyEnd';
import { TrainingFailed } from '../components/TrainingFailed';
import { ResourceNotFound } from '../ResourceNotFound';
import { TimedOut } from '../components/TimedOut';
import { findBlockForStep } from '../utils/getSequenceFlatMap';
import type { VegaProvState } from './VegaController';
import { useIsAnalysis } from '../store/hooks/useIsAnalysis';
import { studyComponentToIndividualComponent } from '../utils/handleComponentInheritance';
import { useFetchStylesheet } from '../utils/fetchStylesheet';
import { ScreenRecordingReplay } from '../components/screenRecording/ScreenRecordingReplay';
import { decryptIndex, encryptIndex } from '../utils/encryptDecryptIndex';
import { useRecordingConfig } from '../store/hooks/useRecordingConfig';
import { getComponentContainerStyle } from '../utils/componentStyle';
import { useBoundedWidth } from '../utils/useBoundedWidth';
import { compileTemplate } from '../utils/handlebars';
import { generateStimulusErrorMessage } from '../components/response/stimulusErrors';
import { getStimulusProvenanceState, getStimulusShowErrorsFromState } from '../components/response/stimulusProvenance';
import { useStartupInteractionBlocked } from '../components/StartupContext';
import { DeferredBoundary } from '../components/DeferredBoundary';
import { LazyVegaController, LazyVideoController, preloadStimulusControllers } from '../components/deferredComponents';
import { useAssetStatus } from '../store/hooks/useAssetStatus';

// Keeps Next disabled while a stimulus's code downloads.
function StimulusCodeLoader() {
  useAssetStatus('loading');
  return <Center p="md"><Loader aria-label="Loading" /></Center>;
}

// current active stimuli presented to the user
export function ComponentController() {
  // Get the config for the current step
  const globalStore = useGlobalStore();
  const completed = useStoreSelector((state) => state.completed);
  const globalStoreSubmitting = useStoreSelector((state) => state.globalStoreSubmitting);
  const globalStoreError = useStoreSelector((state) => state.globalStoreError);
  const studyConfig = useStudyConfig();
  const currentStep = useCurrentStep();
  const currentComponent = useCurrentComponent();
  const currentIdentifier = useCurrentIdentifier();
  const studyId = useStudyId();

  const stepConfig = studyConfig.components[currentComponent];

  useEffect(() => {
    preloadStimulusControllers(new Set([...Object.values(studyConfig.components), ...Object.values(studyConfig.baseComponents ?? {})].map((component) => component.type)));
  }, [studyConfig]);
  const { storageEngine, configuredStorageEngine } = useStorageEngine();

  const answers = useStoreSelector((store) => store.answers);
  const flatSequence = useFlatSequence();
  const analysisCanPlayScreenRecording = useStoreSelector((state) => state.analysisCanPlayScreenRecording);

  const { setAnalysisCanPlayScreenRecording } = useStoreActions();

  const analysisStimulusProvState = useStoreSelector((state) => state.analysisProvState.stimulus);
  const stimulusValidation = useStoreSelector((state) => state.trialValidation[currentIdentifier]?.stimulus);

  const navigate = useNavigate();

  const { studyHasScreenRecording, studyHasWebcamRecording } = useRecordingConfig();

  const isAnalysis = useIsAnalysis();

  // If we have a trial, use that config to render the right component else use the step
  const status = useStoredAnswer();
  const currentStimulusSubmitAttempted = useStoreSelector((state) => state.stimulusSubmitAttempted[currentIdentifier]);
  const sequence = useStoreSelector((state) => state.sequence);
  const modes = useStoreSelector((state) => state.modes);
  const startupInteractionBlocked = useStartupInteractionBlocked();

  const [searchParams] = useSearchParams();

  const storePartId = useStoreSelector((state) => state.participantId);
  const participantId = useMemo(() => searchParams.get('participantId'), [searchParams]);

  // Disable browser back button from all stimuli, and leave when an administrator rejects the participant.
  useParticipantSessionGuards();

  // Check if we have issues connecting to the database, if so show alert modal
  const storeDispatch = useStoreDispatch();
  const { setAlertModal } = useStoreActions();
  useEffect(() => {
    if (startupInteractionBlocked || (configuredStorageEngine && storageEngine !== configuredStorageEngine)) return;
    const configuredEngineName = import.meta.env.VITE_STORAGE_ENGINE;
    const activeStorageEngine = storageEngine?.getEngine();
    if (!configuredEngineName || activeStorageEngine === configuredEngineName) {
      return;
    }

    if (activeStorageEngine === 'localStorage' && !import.meta.env.PROD) {
      storeDispatch(setAlertModal({
        show: true,
        message: `There was an issue connecting to the ${configuredEngineName} database, so this development build is using localStorage instead. Study data will not be saved to cloud storage.`,
        title: 'Using localStorage fallback',
      }));
    } else {
      storeDispatch(setAlertModal({
        show: true,
        message: `There was an issue connecting to the ${configuredEngineName} database. This could be caused by a network issue or your adblocker. If you are using an adblocker, please disable it for this website and refresh.`,
        title: 'Failed to connect to the storage engine',
      }));
    }
  }, [configuredStorageEngine, setAlertModal, startupInteractionBlocked, storageEngine, storeDispatch]);

  // Find current block, if it has an ID, add it as a participant tag
  const prevBlockForStepRef = useRef<string[]>([]);
  useEffect(() => {
    if (startupInteractionBlocked || completed || isAnalysis || !storageEngine) {
      return;
    }
    const blockForStep = findBlockForStep(sequence, currentStep)
      ?.map((block) => block.currentBlock.id)
      .filter((blockId): blockId is string => blockId !== undefined) ?? [];

    const hasChanged = JSON.stringify(prevBlockForStepRef.current) !== JSON.stringify(blockForStep);
    if (hasChanged && blockForStep.length > 0) {
      storageEngine.addParticipantTags(blockForStep);
    }
    prevBlockForStepRef.current = blockForStep;
  }, [completed, currentStep, startupInteractionBlocked, storageEngine, sequence, isAnalysis]);

  const currentConfig = useMemo(() => {
    const toReturn = currentComponent && currentComponent !== 'end' && !currentComponent.startsWith('__') && studyComponentToIndividualComponent(stepConfig, studyConfig) as IndividualComponent;
    if (typeof toReturn === 'object') {
      const funcParams = answers[currentIdentifier]?.parameters;
      const funcCorrectAnswer = answers[currentIdentifier]?.correctAnswer;

      return {
        ...toReturn,
        response: resolveGlobalStoreResponses(toReturn.response ?? [], globalStore),
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        parameters: funcParams || (toReturn as any).parameters || {},
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        correctAnswer: funcCorrectAnswer || (toReturn as any).correctAnswer || undefined,
      };
    }
    return toReturn as unknown as IndividualComponent;
  }, [answers, currentComponent, currentIdentifier, stepConfig, studyConfig, globalStore]);
  const hasAnalysisStimulusProvenance = useMemo(
    () => analysisStimulusProvState !== undefined,
    [analysisStimulusProvState],
  );
  const analysisStimulusErrors = useMemo(
    () => getStimulusShowErrorsFromState(analysisStimulusProvState),
    [analysisStimulusProvState],
  );
  const showStimulusErrors = useMemo(
    () => (isAnalysis
      ? (hasAnalysisStimulusProvenance ? analysisStimulusErrors : false)
      : !!currentStimulusSubmitAttempted),
    [
      analysisStimulusErrors,
      currentStimulusSubmitAttempted,
      hasAnalysisStimulusProvenance,
      isAnalysis,
    ],
  );
  const stimulusProvState = useMemo(
    () => getStimulusProvenanceState(analysisStimulusProvState),
    [analysisStimulusProvState],
  );
  const stimulusMessage = useMemo(
    () => {
      if (isAnalysis) {
        return null;
      }
      return currentConfig
        ? generateStimulusErrorMessage(currentConfig, stimulusValidation, { showStimulusErrors })
        : null;
    },
    [currentConfig, isAnalysis, showStimulusErrors, stimulusValidation],
  );
  const hasStimulusIssue = useMemo(
    () => !!stimulusMessage,
    [stimulusMessage],
  );
  const componentContainerStyle = useMemo(
    () => (currentConfig ? getComponentContainerStyle(currentConfig.type, currentConfig.style) : {}),
    [currentConfig],
  );
  const stimulusContainerStyle = useMemo(() => {
    if (!hasStimulusIssue) {
      return componentContainerStyle;
    }

    return {
      border: '1px solid var(--mantine-color-red-light-color)',
      backgroundColor: 'var(--mantine-color-red-light)',
      borderRadius: 'var(--mantine-radius-md)',
      padding: 'var(--mantine-spacing-sm)',
      ...componentContainerStyle,
    };
  }, [componentContainerStyle, hasStimulusIssue]);
  const stimulusContentStyle = {
    ...stimulusContainerStyle,
    display: 'flex',
    flexDirection: 'column' as const,
    minWidth: componentContainerStyle.minWidth ?? 0,
    overflowX: 'auto' as const,
  };
  const stimulusRef = useBoundedWidth(stimulusContainerStyle);

  useEffect(() => {
    // Assume that screen recording video exists.
    // The value is set to false from ScreenRecordingReplay component if video starts after stimulus start time.
    storeDispatch(setAnalysisCanPlayScreenRecording(true));
  }, [currentIdentifier, setAnalysisCanPlayScreenRecording, storeDispatch]);

  useFetchStylesheet(currentConfig?.stylesheetPath);

  const { funcIndex } = useParams();

  const clickedPrevious = useStoreSelector((state) => state.clickedPrevious);

  // Automatically forward a user to their last completed trial if they are returning to the study
  useEffect(() => {
    if (!startupInteractionBlocked && !studyConfig.globalVariables && status && status.endTime > 0 && !isAnalysis && !modes.developmentModeEnabled && !(studyHasScreenRecording && clickedPrevious) && currentComponent !== 'end' && !currentComponent.startsWith('__') && typeof currentStep === 'number') {
      let lastAnsweredTrialOrder = '0';
      Object.values(answers).forEach((a) => {
        if (a.endTime > 0) {
          lastAnsweredTrialOrder = a.trialOrder;
        }
      });
      const [trialOrderIndex, trialOrderFuncIndex] = lastAnsweredTrialOrder.split('_');
      const indexNumber = Number(trialOrderIndex);
      const funcIndexNumber = trialOrderFuncIndex ? Number(trialOrderFuncIndex) : undefined;

      if (indexNumber > currentStep || (indexNumber === currentStep && funcIndexNumber !== undefined && funcIndex !== undefined && funcIndexNumber > Number(decryptIndex(funcIndex)))) {
        navigate(`/${studyId}/${encryptIndex(indexNumber)}${funcIndexNumber !== undefined ? `/${encryptIndex(funcIndexNumber)}` : ''}${window.location.search}`);
      }
    }
  }, [startupInteractionBlocked, studyConfig.globalVariables, answers, currentComponent, currentStep, funcIndex, isAnalysis, modes.developmentModeEnabled, navigate, status, studyId, studyHasScreenRecording, clickedPrevious]);

  const templateData = useMemo(
    () => ({
      globalVariables: globalStore, answers, flatSequence, currentStep, currentComponent, funcIndex: funcIndex ? decryptIndex(funcIndex) : undefined,
    }),
    [globalStore, answers, flatSequence, currentStep, currentComponent, funcIndex],
  );

  const instruction = useMemo(
    () => compileTemplate(currentConfig?.instruction || '', currentConfig?.parameters ?? {}, { data: templateData }),
    [currentConfig?.instruction, currentConfig?.parameters, templateData],
  );

  // We're not using hooks below here, so we can return early if we're at the end of the study.
  // This avoids issues with the component config being undefined for the end of the study.
  if (currentComponent === 'end' || (completed && !isAnalysis)) {
    return <StudyEnd />;
  }

  if (currentComponent === '__dynamicLoading') {
    return null;
  }

  // Handle failed training
  if (currentComponent === '__trainingFailed') {
    return <TrainingFailed />;
  }

  // Handle timed out participants
  if (currentComponent === '__timedOut') {
    return <TimedOut />;
  }

  if (currentComponent === 'Notfound') {
    return <ResourceNotFound email={studyConfig.uiConfig.contactEmail} />;
  }

  if (!startupInteractionBlocked && !storageEngine?.isConnected()) {
    return (
      <Center style={{ height: '80vh', flexDirection: 'column', textAlign: 'center' }}>
        <IconPlugConnectedX size={48} stroke={1.5} color="var(--mantine-color-red-text)" />
        <Title mt="md" order={4}>Database Disconnected</Title>
        <Text mt="md">Please check your network connection or disable your adblocker for this site, then refresh the page.</Text>
      </Center>
    );
  }

  if (!startupInteractionBlocked && participantId && storePartId !== participantId) {
    return (
      <Center style={{ height: '80vh' }}>
        <Loader />
      </Center>
    );
  }
  const instructionLocation = currentConfig.instructionLocation ?? studyConfig.uiConfig.instructionLocation ?? 'sidebar';
  const instructionInSideBar = instructionLocation === 'sidebar';

  const shouldShowRecordingReplay = (studyHasScreenRecording || studyHasWebcamRecording)
    && isAnalysis
    && analysisCanPlayScreenRecording;
  const isWebcamOnlyReplay = shouldShowRecordingReplay
    && studyHasWebcamRecording
    && !studyHasScreenRecording;

  if (shouldShowRecordingReplay && !isWebcamOnlyReplay) return <ScreenRecordingReplay key={`${currentStep}-stimulus`} />;

  return (
    <>
      {globalStoreError && <Text role="alert" c="red">{globalStoreError}</Text>}
      {instructionLocation === 'aboveStimulus' && (
        <Box className="stimulus-instruction">
          <ReactMarkdownWrapper text={instruction} />
        </Box>
      )}
      <ResponseBlock
        key={`${currentStep}-above-response-block`}
        status={status}
        config={currentConfig}
        location="aboveStimulus"
      />
      <Box
        id={currentComponent}
        data-trial-identifier={currentIdentifier}
        ref={stimulusRef}
        data-stimulus-type={currentConfig.type}
        data-has-stylesheet={currentConfig.stylesheetPath ? 'true' : undefined}
        data-has-configured-padding={componentContainerStyle.padding === undefined ? undefined : 'true'}
        data-has-configured-width={componentContainerStyle.width === undefined ? undefined : 'true'}
        data-has-configured-max-width={componentContainerStyle.maxWidth === undefined ? undefined : 'true'}
        inert={!!globalStoreSubmitting && !isAnalysis}
        className={`stimulus-content stimulus ${currentConfig.type}`}
        style={stimulusContentStyle}
      >
        <Suspense key={`${currentStep}-stimulus`} fallback={<div>Loading...</div>}>
          <>
            {currentConfig.type === 'markdown' && <MarkdownController currentConfig={currentConfig} />}
            {currentConfig.type === 'website' && <IframeController currentConfig={currentConfig} provState={stimulusProvState} answers={answers} />}
            {currentConfig.type === 'image' && <ImageController currentConfig={currentConfig} />}
            {currentConfig.type === 'react-component' && <ReactComponentController currentConfig={currentConfig} provState={stimulusProvState} answers={answers} />}
            {currentConfig.type === 'vega' && (
              <DeferredBoundary fallback={<StimulusCodeLoader />}>
                <LazyVegaController currentConfig={currentConfig} provState={stimulusProvState as VegaProvState} />
              </DeferredBoundary>
            )}
            {currentConfig.type === 'video' && (
              <DeferredBoundary fallback={<StimulusCodeLoader />}>
                <LazyVideoController currentConfig={currentConfig} />
              </DeferredBoundary>
            )}
          </>
        </Suspense>
        {hasStimulusIssue && (
          <Text c="red" size="sm" mt="xs">
            {stimulusMessage}
          </Text>
        )}
      </Box>

      {(instructionLocation === 'belowStimulus' || (instructionLocation === undefined && !instructionInSideBar)) && (
        <Box className="stimulus-instruction">
          <ReactMarkdownWrapper text={instruction} />
        </Box>
      )}
      <ResponseBlock
        key={`${currentStep}-below-response-block`}
        status={status}
        config={currentConfig}
        location="belowStimulus"
      />
      {isWebcamOnlyReplay && <ScreenRecordingReplay key={`${currentStep}-webcam-replay`} webcamOnly />}
    </>
  );
}
