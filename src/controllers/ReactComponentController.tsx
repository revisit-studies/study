import {
  ComponentType, Suspense, useCallback, useMemo, useState,
} from 'react';
import { useGlobalStore, useGlobalStoreUpdaterRegistration } from '../store/hooks/useGlobalStore';
import { ParticipantData, ReactComponent } from '../parser/types';
import { StimulusParams, TrrackedProvenance } from '../store/types';
import { ResourceNotFound } from '../ResourceNotFound';
import { useStudyConfig } from '../store/hooks/useStudyConfig';
import { useStoreDispatch, useStoreActions, useStoreSelector } from '../store/store';
import { useCurrentIdentifier } from '../routes/utils';
import { useIsAnalysis } from '../store/hooks/useIsAnalysis';
import { RevisitProvenanceProvider } from '../store/hooks/useRevisitTrrack';
import { ErrorBoundary } from './ErrorBoundary';
import { useTrialProvenance } from '../store/hooks/useTrialProvenance';
import { StudyStateContext } from '../store/hooks/useStudyState';
import { RestorationError } from '../components/interface/RestorationError';
import { responseValueKeys } from '../utils/responseVisibility';
import { compileTemplate } from '../utils/handlebars';
import { useTemplateAnswerContext } from '../store/hooks/useTemplateAnswerContext';
import { useAssetStatus, useAssetLoadStatus } from '../store/hooks/useAssetStatus';
import { getStudyModule, getStudyModuleStatus, useStudyModules } from '../utils/studyModules';

export function ReactComponentController({ currentConfig, provState, answers }: { currentConfig: ReactComponent; provState?: unknown, answers: ParticipantData['answers'] }) {
  const globalVariables = useGlobalStore();
  const registerGlobalStoreUpdater = useGlobalStoreUpdaterRegistration();
  const studyConfig = useStudyConfig();
  const templateData = useTemplateAnswerContext();
  const parameters = useMemo(
    () => ({ ...currentConfig.parameters, factor_definitions: studyConfig.factors ?? {} }),
    [currentConfig.parameters, studyConfig.factors],
  );
  const templatedPath = templateData ? compileTemplate(currentConfig.path, currentConfig.parameters ?? {}, { noEscape: true, data: templateData }) : undefined;
  const reactPath = templatedPath ? `../public/${templatedPath}` : undefined;
  // Re-render once this stimulus's code arrives. The parser preloads paths named
  // in the config; templated paths are only known here and load on first use.
  useStudyModules();
  const StimulusComponent = templatedPath
    ? getStudyModule(templatedPath)?.default as ComponentType<StimulusParams<ReactComponent['parameters'], unknown>> | undefined
    : undefined;
  const moduleLoading = !!templatedPath && getStudyModuleStatus(templatedPath) === 'loading';
  const identifier = useCurrentIdentifier();
  const provenance = useTrialProvenance('stimulus');
  const retainedValues = useStoreSelector((state) => state.trialValidation[identifier]?.stimulus.values);
  const [restoredAnswers] = useState(() => ({ ...answers[identifier]?.answer, ...retainedValues }));
  const [restoreAttempt, setRestoreAttempt] = useState(0);
  const stateContext = useMemo(() => ({ answers: restoredAnswers }), [restoredAnswers]);
  const hostResponseKeys = new Set((currentConfig.response ?? [])
    .filter((response) => response.type !== 'reactive').flatMap(responseValueKeys));
  const hasSavedData = !!provenance || Object.keys(stateContext.answers).some((key) => !hostResponseKeys.has(key));

  const storeDispatch = useStoreDispatch();
  const {
    updateProvenance, updateResponseBlockValidation, setReactiveAnswers,
  } = useStoreActions();
  const isAnalysis = useIsAnalysis();
  const onProvenanceChange = useCallback((provenanceGraph: TrrackedProvenance) => {
    if (isAnalysis) return;
    storeDispatch(updateProvenance({
      location: 'stimulus',
      identifier,
      provenanceGraph,
    }));
  }, [identifier, isAnalysis, storeDispatch, updateProvenance]);
  const setAnswer = useCallback(({
    status,
    provenanceGraph,
    answers: stimulusAnswers,
    reason,
    message,
  }: Parameters<StimulusParams<unknown>['setAnswer']>[0]) => {
    if (isAnalysis) return;
    storeDispatch(updateResponseBlockValidation({
      location: 'stimulus',
      identifier,
      status,
      values: stimulusAnswers,
      provenanceGraph,
      reason,
      message,
    }));

    storeDispatch(setReactiveAnswers(stimulusAnswers));
  }, [isAnalysis, setReactiveAnswers, storeDispatch, updateResponseBlockValidation, identifier]);

  const requestKey = `${identifier}:${reactPath}`;
  const { status: componentStatus, onReady: handleReady, onError: handleRuntimeError } = useAssetLoadStatus(requestKey);
  const assetStatus = !templateData || moduleLoading ? 'loading' : !StimulusComponent ? 'error' : componentStatus;
  useAssetStatus(assetStatus);

  if (!templateData || moduleLoading) {
    return null;
  }

  return (
    <Suspense fallback={<div>Loading...</div>}>
      {StimulusComponent
        ? (
          <ErrorBoundary
            key={`${requestKey}:${restoreAttempt}`}
            onReady={handleReady}
            onError={handleRuntimeError}
            fallback={hasSavedData ? <RestorationError onRetry={() => setRestoreAttempt((value) => value + 1)} /> : <ResourceNotFound path={templatedPath} />}
          >
            <StudyStateContext.Provider value={stateContext}>
              <RevisitProvenanceProvider
                key={identifier}
                onProvenanceChange={onProvenanceChange}
                provenance={provenance}
              >
                {(useTrrack) => (
                  <StimulusComponent
                    globalVariables={globalVariables}
                    registerGlobalStoreUpdater={registerGlobalStoreUpdater}
                    parameters={parameters}
                    setAnswer={setAnswer}
                    answers={answers}
                    provenanceState={provState}
                    useTrrack={useTrrack}
                  />
                )}
              </RevisitProvenanceProvider>
            </StudyStateContext.Provider>
          </ErrorBoundary>
        )
        : <ResourceNotFound email={studyConfig.uiConfig.contactEmail} path={templatedPath} />}
    </Suspense>
  );
}
