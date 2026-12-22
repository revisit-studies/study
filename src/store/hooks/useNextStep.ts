import { openConfirmModal } from '@mantine/modals';
import isEqual from 'lodash.isequal';
import {
  useCallback, useContext, useEffect, useMemo, useRef,
} from 'react';
import { flushSync } from 'react-dom';
import { useNavigate, useParams } from 'react-router';
import { useTrialAssetIdentifier } from './useTrialAssetIdentifier';
import { RecordingContext } from './useRecording';
import { summarizeResponseIssues } from '../../components/response/responseErrors';
import { getCustomResponseModule, getCustomResponseModuleLoadError } from '../../components/response/customResponseModules';
import { useGlobalStore } from './useGlobalStore';
import { evaluateGlobalStoreUpdates, resolveGlobalStoreResponses } from '../../utils/globalStore';
import { createGlobalStoreSubmission, getGlobalStoreNodeState } from '../globalStoreProvenance';
import { projectGlobalStoreAnswers } from '../globalStoreProjection';
import {
  StudyStoreContext,
  useStoreSelector,
  useStoreActions,
  useStoreDispatch,
  useFlatSequence,
} from '../store';
import {
  useCurrentIdentifier, useCurrentStep, useStudyId,
} from '../../routes/utils';

import { useStorageEngine } from '../../storage/storageEngineHooks';
import { getPersistedAnswersFromAllLocations } from '../../utils/getAnswersFromAllLocations';
import type { Answer, Response } from '../../parser/types';
import { useStoredAnswer } from './useStoredAnswer';
import { useTrialVisitOpen } from './useTrialProvenance';
import { useWindowEvents } from './useWindowEvents';
import { useStudyConfig } from './useStudyConfig';
import { decryptIndex, encryptIndex } from '../../utils/encryptDecryptIndex';
import { useIsAnalysis } from './useIsAnalysis';
import { showNotification } from '../../utils/notifications';
import {
  answerSnapshotMatches, getCheckAnswerForLiveGrading, getSavedScoresForAnswer, hasResponseScorer, isRequiredResponseUngraded, isResponseAnsweredForScoring, isResponseScoreCorrect, scoreResponseAnswerWithStatus,
} from '../../utils/correctAnswer';
import { getApplicableCorrectAnswers, resolveResponseVisibility } from '../../utils/responseVisibility';
import { studyComponentToIndividualComponent } from '../../utils/handleComponentInheritance';
import { getSkipTargetStep, getStoredAnswersForSkipEvaluation } from '../../utils/skipConditions';
import { useStartupInteractionBlocked, useStartupPreview } from '../../components/StartupContext';
import { getVisitWindowEvents } from '../../utils/windowFocus';

// The router matches a path with or without a trailing slash, so both belong to the same trial.
const getTrialPath = () => window.location.pathname.replace(/\/+$/, '');

export function useNextStep(responses?: Response[], correctAnswers?: Answer[]) {
  const context = useContext(StudyStoreContext);
  const {
    studyHasScreenRecording, isRequiredCaptureMissing, hasVisitRecording, getVisitEntireScreenVerification, isCapturingTab,
    getTaskTime = Date.now,
  } = useContext(RecordingContext) ?? {};
  const assetIdentifier = useTrialAssetIdentifier(studyHasScreenRecording);
  const entryStore = useGlobalStore();
  const submitting = useStoreSelector((state) => state.globalStoreSubmitting);
  const completed = useStoreSelector((state) => state.completed);
  const currentStep = useCurrentStep();
  const participantSequence = useFlatSequence();

  const trialValidation = useStoreSelector((state) => state.trialValidation);
  const sequence = useStoreSelector((state) => state.sequence);
  const modes = useStoreSelector((state) => state.modes);
  const clickedPrevious = useStoreSelector((state) => state.clickedPrevious);
  const studyConfig = useStudyConfig();

  const { index, funcIndex } = useParams();
  const identifier = useCurrentIdentifier();
  const advancingLegacyVisit = useRef(false);
  useEffect(() => {
    advancingLegacyVisit.current = false;
  }, [identifier]);
  const responseSubmitAttempted = useStoreSelector((state) => state.responseSubmitAttempted[identifier] ?? false);

  const storeDispatch = useStoreDispatch();
  const {
    setGlobalStoreSubmitting, setGlobalStoreError, acceptGlobalStoreSubmission, setResponseSubmitAttempt, setStimulusSubmitAttempt, saveTrialAnswer, setReactiveAnswers, setMatrixAnswersRadio, setMatrixAnswersCheckbox, setRankingAnswers, setAlertModal,
  } = useStoreActions();
  const { storageEngine } = useStorageEngine();

  const studyId = useStudyId();
  const startupInteractionBlocked = useStartupInteractionBlocked();

  const { dataCollectionEnabled } = modes;
  const isRecordingBlocked = useCallback(() => !!isRequiredCaptureMissing?.(), [isRequiredCaptureMissing]);

  // Status of the next button. If false, the next button should be disabled
  const isAnalysis = useIsAnalysis();
  const assetStatus = trialValidation[identifier]?.assetStatus;
  const isNextDisabled = typeof currentStep !== 'number' || isAnalysis || completed || !!submitting || (assetStatus !== undefined && assetStatus !== 'ready' && assetStatus !== 'missing');

  const storedAnswer = useStoredAnswer();
  const currentComponentConfig = storedAnswer?.componentName
    ? studyConfig.components[storedAnswer.componentName]
    : undefined;
  const resolvedComponentConfig = useMemo(() => (currentComponentConfig
    ? studyComponentToIndividualComponent(currentComponentConfig, studyConfig)
    : undefined), [currentComponentConfig, studyConfig]);
  const responseConfig = useMemo(() => resolveGlobalStoreResponses(resolvedComponentConfig?.response ?? responses ?? [], entryStore), [responses, resolvedComponentConfig, entryStore]);
  const correctAnswerConfig = useMemo(() => correctAnswers
    ?? storedAnswer?.correctAnswer
    ?? resolvedComponentConfig?.correctAnswer
    ?? [], [correctAnswers, storedAnswer?.correctAnswer, resolvedComponentConfig]);

  const navigate = useNavigate();
  const visitOpen = useTrialVisitOpen();
  const trialPath = useMemo(getTrialPath, [index, funcIndex]);

  // A first step shown as the startup preview was visible from then, so its first visit
  // starts when the preview appeared. Later visits start when they mount.
  const { shownAt: previewShownAt } = useStartupPreview();
  const visitStartedAt = useMemo(
    () => (currentStep === 0 && funcIndex === undefined && (storedAnswer?.endTime ?? 0) <= 0 ? previewShownAt : undefined),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [funcIndex, currentStep],
  );
  const windowEvents = useWindowEvents();
  const [startTime, initialFocus, hiddenStartedAt, visibilitySubscriptionAtRender] = useMemo(() => {
    const mountedAt = Date.now();
    return [
      visitStartedAt ?? mountedAt,
      document.hasFocus() ? 'focused' : 'blurred',
      document.visibilityState === 'hidden' ? mountedAt : undefined,
      windowEvents.visibilityAtSubscription,
    ] as const;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [funcIndex, currentStep]);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const taskStartTime = useMemo(() => visitStartedAt ?? getTaskTime(), [getTaskTime, funcIndex, currentStep]);

  const getNextStepTiming = useCallback(() => {
    const elapsed = getTaskTime() - taskStartTime;
    const enableAfter = resolvedComponentConfig?.nextButtonEnableTime ?? studyConfig.uiConfig?.nextButtonEnableTime ?? 0;
    const disableAfter = resolvedComponentConfig?.nextButtonDisableTime ?? studyConfig.uiConfig?.nextButtonDisableTime;
    return {
      eligible: elapsed >= enableAfter && (disableAfter === undefined || elapsed <= disableAfter),
      retryAfterMs: elapsed < enableAfter ? enableAfter - elapsed : undefined,
    };
  }, [getTaskTime, resolvedComponentConfig, studyConfig, taskStartTime]);

  const goToNextStep = useCallback(async (collectData = true, enforceTimeRestrictions = studyConfig.globalVariables !== undefined) => {
    // A stimulus can set its answer and advance before React renders. Let the response blocks take and record that answer
    // first. React cannot flush inside an effect, where a stimulus may call this, so wait for the effect to finish.
    await Promise.resolve();
    flushSync(() => {});
    const usesGlobalStore = studyConfig.globalVariables !== undefined;
    if (!usesGlobalStore && advancingLegacyVisit.current) return;
    let locked = false;
    let navigated = false;
    let bypassResponseValidation = false;
    const route = window.location.href;
    // A stimulus can hold this callback past its visit, for example in a timer. The URL changes before the visit closes.
    if (startupInteractionBlocked || visitOpen?.current === false || getTrialPath() !== trialPath) return;
    try {
      if (isNextDisabled || isRecordingBlocked()) {
        return;
      }
      if (collectData && enforceTimeRestrictions) {
        if (!getNextStepTiming().eligible) return;
      }
      // This callback can hold an earlier render, so read the submission from the store.
      const live = context.store.getState();
      const { answers } = live;
      const checkAnswerState = getCheckAnswerForLiveGrading(live.checkAnswer[identifier], responseConfig, correctAnswerConfig);
      if (usesGlobalStore) {
        if (live.globalStoreSubmitting || live.completed) return;
        if (collectData) {
          const validation = live.trialValidation[identifier];
          const locations = ['aboveStimulus', 'belowStimulus', 'sidebar', 'stimulus'] as const;
          if (!validation || locations.some((location) => !validation[location].valid)) {
            storeDispatch(setResponseSubmitAttempt({ identifier, attempted: true }));
            storeDispatch(setStimulusSubmitAttempt({ identifier, attempted: true }));
            return;
          }
          const feedback = resolvedComponentConfig?.provideFeedback
            ?? (correctAnswerConfig.some((item) => item.feedback !== undefined) || studyConfig.uiConfig.provideFeedback);
          const training = feedback && (correctAnswerConfig.length > 0 || responseConfig.some(hasResponseScorer));
          const attempts = live.checkAnswer[identifier]?.attemptsUsed ?? storedAnswer.checkAnswer?.attemptsUsed ?? 0;
          const limit = resolvedComponentConfig?.trainingAttempts ?? studyConfig.uiConfig.trainingAttempts ?? 2;
          const allowFailed = resolvedComponentConfig?.allowFailedTraining ?? studyConfig.uiConfig.allowFailedTraining ?? true;
          bypassResponseValidation = !!training && allowFailed && limit >= 0 && attempts >= limit;
          if (training && !(attempts > 0 && (live.checkAnswer[identifier]?.correct || (allowFailed && limit >= 0 && attempts >= limit)))) return;
        }
        storeDispatch(setGlobalStoreSubmitting(identifier));
        locked = true;
      } else {
        // The current controls can still receive a second click before the destination renders.
        advancingLegacyVisit.current = true;
      }
      // Get answer from across the 3 response blocks and the provenance graph
      const validation = live.trialValidation[identifier];
      const answer = getPersistedAnswersFromAllLocations(validation, responseConfig, correctAnswerConfig, checkAnswerState, entryStore);
      if (usesGlobalStore && collectData && !bypassResponseValidation) {
        const visible = resolveResponseVisibility(responseConfig, answer, {}, correctAnswerConfig, getSavedScoresForAnswer(checkAnswerState, answer), entryStore).visibleIds;
        const applicable = responseConfig.filter((response) => visible.has(response.id) && !response.hidden);
        const custom = applicable.filter((response) => response.type === 'custom');
        const validators = Object.fromEntries(custom.map((response) => [response.id, getCustomResponseModule(response)?.validate]));
        const loadErrors = Object.fromEntries(custom.map((response) => [response.id, getCustomResponseModule(response)?.default ? undefined : getCustomResponseModuleLoadError(response)]));
        const issues = summarizeResponseIssues(applicable, answer, validators, loadErrors);
        if (issues.invalidCount || issues.unansweredCount) {
          storeDispatch(setResponseSubmitAttempt({ identifier, attempted: true }));
          return;
        }
      }
      const savedScores = getSavedScoresForAnswer(checkAnswerState, answer);
      const applicableAnswers = collectData ? getApplicableCorrectAnswers(responseConfig, answer, correctAnswerConfig, savedScores, entryStore) : [];
      const expectedAnswerIds = new Set(applicableAnswers.map((correctAnswer) => correctAnswer.id));
      const visibleResponseIds = collectData
        ? resolveResponseVisibility(responseConfig, answer, {}, correctAnswerConfig, savedScores, entryStore).visibleIds
        : new Set<string>();
      const scores: Record<string, number> = {};
      const responseScores: Record<string, boolean> = {};
      const currentScores: Record<string, number> = {};
      let hasScoringError = false;
      let hasRequiredExpectedUnanswered = false;
      const invalidFallback = applicableAnswers.some((correctAnswer) => {
        const response = responseConfig.find((candidate) => candidate.id === correctAnswer.id);
        if (response?.required === false && !isResponseAnsweredForScoring(response, answer[correctAnswer.id], answer)) return false;
        if (response?.required !== false && !isResponseAnsweredForScoring(response, answer[correctAnswer.id], answer)) {
          hasRequiredExpectedUnanswered = true;
          responseScores[correctAnswer.id] = false;
          return false;
        }
        const savedScore = savedScores?.[correctAnswer.id];
        const { score, error, unresolvedNumericalFallback } = savedScore === undefined
          ? scoreResponseAnswerWithStatus(answer[correctAnswer.id], correctAnswer, response, answer)
          : { score: savedScore, error: false };
        if (unresolvedNumericalFallback) return true;
        if (error) {
          hasScoringError = true;
          return false;
        }
        if (score !== null) {
          currentScores[correctAnswer.id] = score;
          responseScores[correctAnswer.id] = isResponseScoreCorrect(score, correctAnswer.correctnessThreshold) ?? false;
          if (hasResponseScorer(response) || savedScores?.[correctAnswer.id] !== undefined) scores[correctAnswer.id] = score;
        }
        return false;
      });
      if (invalidFallback) {
        showNotification({
          title: 'Unable to Grade Answer',
          message: 'The grading rule for this trial has an unresolved parameter. Please contact the study administrator.',
          color: 'red',
        });
        return;
      }
      responseConfig.forEach((response) => {
        if (!visibleResponseIds.has(response.id)
          || expectedAnswerIds.has(response.id)
          || !isResponseAnsweredForScoring(response, answer[response.id], answer)
          || !(hasResponseScorer(response) || !!response.path || Object.hasOwn(savedScores ?? {}, response.id))) return;
        const savedScore = savedScores?.[response.id];
        const { score, error } = savedScore === undefined
          ? scoreResponseAnswerWithStatus(answer[response.id], undefined, response, answer)
          : { score: savedScore, error: false };
        if (error) {
          hasScoringError = true;
          return;
        }
        if (score !== null) {
          currentScores[response.id] = score;
          responseScores[response.id] = isResponseScoreCorrect(score) ?? false;
          scores[response.id] = score;
        }
      });
      const hasRequiredUngradedResponse = responseConfig.some((response) => visibleResponseIds.has(response.id)
        && !expectedAnswerIds.has(response.id)
        && isRequiredResponseUngraded(response, answer[response.id], answer));
      const hasRequiredUnscoredResponse = responseConfig.some((response) => visibleResponseIds.has(response.id)
        && !expectedAnswerIds.has(response.id)
        && response.required !== false
        && hasResponseScorer(response)
        && !Object.hasOwn(currentScores, response.id));
      if (hasRequiredUngradedResponse || hasRequiredUnscoredResponse) {
        responseConfig.forEach((response) => {
          if (visibleResponseIds.has(response.id)
            && !expectedAnswerIds.has(response.id)
            && (isRequiredResponseUngraded(response, answer[response.id], answer)
              || (response.required !== false && hasResponseScorer(response) && !Object.hasOwn(currentScores, response.id)))) {
            responseScores[response.id] = false;
          }
        });
      }
      Object.entries(savedScores ?? {}).forEach(([responseId, score]) => {
        if (expectedAnswerIds.has(responseId) || responseConfig.some((response) => response.id === responseId)) return;
        currentScores[responseId] = score;
        responseScores[responseId] = isResponseScoreCorrect(score, correctAnswerConfig.find((candidate) => candidate.id === responseId)?.correctnessThreshold) === true;
        scores[responseId] = score;
      });
      const staleSavedScoreIds = answerSnapshotMatches(checkAnswerState, answer)
        ? []
        : Object.keys(checkAnswerState?.scores ?? {});
      const hasUnaccountedSavedScore = staleSavedScoreIds
        .some((responseId) => !Object.hasOwn(currentScores, responseId));
      let submissionCheckAnswer = checkAnswerState;
      if (collectData && ((checkAnswerState && (applicableAnswers.length > 0 || Object.keys(checkAnswerState.scores ?? {}).length > 0))
        || Object.keys(scores).length > 0
        || hasScoringError
        || hasRequiredExpectedUnanswered
        || hasRequiredUngradedResponse
        || hasRequiredUnscoredResponse)) {
        const hasSavedScores = Object.keys(scores).length > 0;
        submissionCheckAnswer = {
          attemptsUsed: checkAnswerState?.attemptsUsed ?? 0,
          correct: !hasScoringError && !hasUnaccountedSavedScore
            && !hasRequiredExpectedUnanswered
            && !hasRequiredUngradedResponse
            && !hasRequiredUnscoredResponse
            && Object.entries(currentScores).every(([responseId, score]) => isResponseScoreCorrect(
              score,
              correctAnswerConfig.find((candidate) => candidate.id === responseId)?.correctnessThreshold,
            ) === true),
          responses: checkAnswerState ? responseScores : {},
          ...(hasSavedScores ? {
            scores, answerSnapshot: structuredClone(answer), numericalFallbackChecked: true,
          } : {}),
        };
      }
      const provenanceGraph = validation?.provenanceGraph ? structuredClone(validation.provenanceGraph) : undefined;
      windowEvents.sampleFocus?.();
      const endTime = Date.now();
      const answerToPersist = collectData ? answer : {};

      // Get current window events. Splice empties the array and returns the removed elements, which handles clearing the array
      windowEvents.flushPending?.();
      const currentWindowEvents = windowEvents.current.slice();
      const visitWindowEvents = getVisitWindowEvents(currentWindowEvents, startTime, endTime, initialFocus, !!isCapturingTab?.());
      if (hiddenStartedAt !== undefined) {
        const subscription = windowEvents.visibilityAtSubscription;
        // The page may already be visible when a listener attaches after the hidden render sample.
        if (subscription !== visibilitySubscriptionAtRender && subscription?.state === 'visible') {
          visitWindowEvents.unshift([subscription.time, 'visibilityboundary', 'visible']);
        }
        // Keep the starting observation even when the browser emits no visibility change during the visit.
        visitWindowEvents.unshift([hiddenStartedAt, 'visibilityboundary', 'hidden']);
      }
      // A visit that becomes hidden can end before the page becomes visible again.
      if (hiddenStartedAt !== undefined || visitWindowEvents.some(([, type, state]) => type === 'visibility' && state === 'hidden')) {
        visitWindowEvents.push([endTime, 'visibilityboundary', 'visit-end']);
      }

      let committedValues = { ...entryStore };
      let activeAnswers = answers;
      const isRecordedEdit = clickedPrevious && storedAnswer.endTime > 0 && !!hasVisitRecording?.();
      const savesNewVisit = usesGlobalStore || isRecordedEdit;
      const saveVisitAssetIdentifier = savesNewVisit || (studyHasScreenRecording && storedAnswer.endTime === -1);
      const toSave = {
        ...storedAnswer,
        identifier,
        ...(saveVisitAssetIdentifier ? { assetIdentifier, entireScreenVerification: getVisitEntireScreenVerification?.() } : {}),
        ...(usesGlobalStore ? { globalStoreEntry: { ...entryStore } } : {}),
        answer: answerToPersist,
        startTime: savesNewVisit ? startTime : storedAnswer.startTime > 0 ? Math.min(storedAnswer.startTime, startTime) : startTime,
        endTime: Math.max(storedAnswer.endTime, endTime),
        windowEvents: [...(savesNewVisit ? [] : storedAnswer.windowEvents ?? []), ...visitWindowEvents],
        timedOut: !collectData,
        responseSubmitAttempted,
        checkAnswer: submissionCheckAnswer,
        correctAnswer: correctAnswerConfig,
      };
      if (usesGlobalStore) {
        const updater = context.globalStoreUpdaters.get(identifier);
        let timer: ReturnType<typeof setTimeout> | undefined;
        let patch: unknown = {};
        try {
          if (collectData && updater) {
            patch = await Promise.race([
              Promise.resolve().then(() => updater({ store: Object.freeze({ ...entryStore }), answers: Object.freeze(structuredClone(answer)) })),
              new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('The global store updater did not finish. Please try again.')), 10000); }),
            ]);
          }
        } finally { clearTimeout(timer); }
        const preparationIsCurrent = () => {
          const current = context.store.getState();
          const currentValidation = current.trialValidation[identifier];
          return !isRecordingBlocked() && route === window.location.href && !current.completed && current.participantId === live.participantId
            && current.globalStoreRevision === live.globalStoreRevision
            && (!collectData || (updater === context.globalStoreUpdaters.get(identifier)
              && currentValidation && (currentValidation.assetStatus === undefined || currentValidation.assetStatus === 'ready' || currentValidation.assetStatus === 'missing')
              && (['aboveStimulus', 'belowStimulus', 'sidebar', 'stimulus'] as const).every((location) => currentValidation[location].valid)))
            && isEqual(answer, getPersistedAnswersFromAllLocations(currentValidation, responseConfig, correctAnswerConfig, checkAnswerState, entryStore));
        };
        const reportStalePreparation = () => {
          const current = context.store.getState();
          if (route === window.location.href && !current.completed && current.participantId === live.participantId) {
            storeDispatch(setGlobalStoreError('The response changed while it was being submitted. Please try again.'));
          }
        };
        if (!preparationIsCurrent()) {
          reportStalePreparation();
          return;
        }
        const update = collectData
          ? evaluateGlobalStoreUpdates(studyConfig.globalVariables!, entryStore, responseConfig, answer, patch)
          : { values: { ...entryStore }, operations: [] };
        const next = createGlobalStoreSubmission(live.globalStoreGraph, studyConfig.globalVariables!, toSave, update.values, update.operations, provenanceGraph ?? {});
        if (next.invalidated.length > 0) {
          const confirmed = await new Promise<boolean>((resolve) => {
            openConfirmModal({
              title: 'Change earlier answers?',
              children: 'Changing this answer will clear your later answers and recalculate the global store. Your previous answers remain in the study history.',
              labels: { cancel: 'Cancel', confirm: 'Change answers' },
              onCancel: () => resolve(false),
              onConfirm: () => resolve(true),
              onClose: () => resolve(false),
            });
          });
          if (!confirmed) {
            storeDispatch(setGlobalStoreError('Submission canceled. You can retry when ready.'));
            return;
          }
          if (!preparationIsCurrent()) {
            reportStalePreparation();
            return;
          }
        }
        const replacing = !!getGlobalStoreNodeState(next.graph, next.nodeId).submission?.replaces && !next.unchanged;
        activeAnswers = projectGlobalStoreAnswers(answers, toSave, replacing);
        const revision = (live.globalStoreRevision ?? 0) + 1;
        if (!storageEngine) throw new Error('Storage is unavailable. Please reload and try again.');
        await storageEngine.saveGlobalStoreSubmission(activeAnswers, next.graph, revision, identifier, provenanceGraph ?? {
          aboveStimulus: undefined, belowStimulus: undefined, sidebar: undefined, stimulus: undefined,
        });
        if (context.store.getState().participantId !== live.participantId) return;
        storeDispatch(acceptGlobalStoreSubmission({
          graph: next.graph, answers: activeAnswers, revision, invalidateAfter: replacing ? toSave.trialOrder : undefined,
        }));
        // Keep the answer sent while sharing was active, but stay on the stopped screen if capture ended during the write.
        if (route !== window.location.href || isRecordingBlocked()) return;
        committedValues = next.unchanged ? update.values : getGlobalStoreNodeState(next.graph).values;
      } else if (dataCollectionEnabled && (storedAnswer.endTime === -1 || clickedPrevious)) {
        const answersToPersist = { ...answers, [identifier]: toSave };

        if (storageEngine) {
          const onSaveFailure = (error: unknown) => {
            console.error('Failed to save participant response data', error);
            storeDispatch(setAlertModal({
              show: true,
              message: 'Your response could not be saved because the connection to the server was interrupted. Please check your internet connection, then click Retry. You can continue once your response is fully saved.',
              title: 'Failed to Save Response',
            }));
          };

          storageEngine.saveAnswers(answersToPersist).catch(onSaveFailure);
          if (provenanceGraph) {
            storageEngine.saveProvenance(provenanceGraph, identifier).catch(onSaveFailure);
          }
        }

        storeDispatch(
          saveTrialAnswer({
            ...toSave,
          }),
        );
        storeDispatch(setReactiveAnswers({}));
        storeDispatch(setMatrixAnswersCheckbox(null));
        storeDispatch(setMatrixAnswersRadio(null));
        storeDispatch(setRankingAnswers(null));
      }

      windowEvents.current.splice(0, currentWindowEvents.length);

      const iteration = funcIndex ? decryptIndex(funcIndex) : undefined;
      const answersForSkipEvaluation = getStoredAnswersForSkipEvaluation(activeAnswers, { step: currentStep, funcIndex: iteration });

      // Evaluate the current visit even if the asynchronous save hasn't reached the store yet.
      if (collectData) {
        answersForSkipEvaluation[identifier] = {
          answer: answerToPersist,
          timedOut: false,
          trialOrder: storedAnswer.trialOrder,
          componentName: storedAnswer.componentName,
          checkAnswer: submissionCheckAnswer,
          correctAnswer: correctAnswerConfig,
          store: entryStore,
        };
      } else {
        delete answersForSkipEvaluation[identifier];
      }

      const skipTarget = getSkipTargetStep(currentStep, sequence, participantSequence, answersForSkipEvaluation, studyConfig, committedValues);
      const skipped = skipTarget !== null;
      const nextStep = skipTarget ?? currentStep + 1;

      if (iteration !== undefined && !skipped) {
        navigate(`/${studyId}/${encryptIndex(currentStep)}/${encryptIndex(iteration + 1)}${window.location.search}`);
      } else {
        navigate(`/${studyId}/${encryptIndex(nextStep)}${window.location.search}`);
      }
      navigated = true;
    } catch (error) {
      if (usesGlobalStore) {
        storeDispatch(setGlobalStoreError(error instanceof Error ? error.message : 'The response could not be saved. Please try again.'));
        return;
      }
      console.error('Failed to advance to next step', error);
      showNotification({
        title: 'Failed to Advance',
        message: 'Something went wrong while processing your response. Please try again.',
        color: 'red',
      });
    } finally {
      if (locked && !navigated) storeDispatch(setGlobalStoreSubmitting(false));
      if (!usesGlobalStore && !navigated) advancingLegacyVisit.current = false;
    }
  }, [startupInteractionBlocked, assetIdentifier, context, entryStore, setGlobalStoreSubmitting, setGlobalStoreError, acceptGlobalStoreSubmission, setResponseSubmitAttempt, setStimulusSubmitAttempt, isNextDisabled, isRecordingBlocked, studyHasScreenRecording, hasVisitRecording, getVisitEntireScreenVerification, isCapturingTab, currentStep, visitOpen, trialPath, identifier, storedAnswer, windowEvents, dataCollectionEnabled, clickedPrevious, sequence, startTime, initialFocus, hiddenStartedAt, visibilitySubscriptionAtRender, funcIndex, storeDispatch, saveTrialAnswer, storageEngine, setReactiveAnswers, setMatrixAnswersCheckbox, setMatrixAnswersRadio, setRankingAnswers, setAlertModal, studyConfig, participantSequence, navigate, studyId, responseSubmitAttempted, responseConfig, correctAnswerConfig, resolvedComponentConfig, getNextStepTiming]);

  return {
    isNextDisabled: isNextDisabled || startupInteractionBlocked || isRecordingBlocked(),
    goToNextStep,
    getNextStepTiming,
    visitStartedAt,
  };
}
