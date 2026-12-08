import { ReactNode } from 'react';
import { useParams } from 'react-router';
import { useStartupInteractionBlocked } from '../components/StartupContext';
import { ResourceNotFound } from '../ResourceNotFound';
import { useStudyConfig } from '../store/hooks/useStudyConfig';
import { useFlatSequence, useStoreSelector } from '../store/store';
import { encryptIndex, parseStepIndex } from '../utils/encryptDecryptIndex';
import { NavigateWithParams } from '../utils/NavigateWithParams';
import { parseTrialOrder } from '../utils/parseTrialOrder';
import { getNextTrialOrder, getStoredAnswersForSkipEvaluation } from '../utils/skipConditions';
import { NumericalAnswerError } from '../components/NumericalAnswerError';
import { unresolvedNumericalAnswers } from '../parser/factorCorrectAnswers';
import { getActiveGlobalStoreSubmissions, getGlobalStoreEntryValues } from '../store/globalStoreProvenance';
import { canResponseBecomeVisible } from '../utils/responseVisibility';
import { useIsAnalysis } from '../store/hooks/useIsAnalysis';
import { studyComponentToIndividualComponent } from '../utils/handleComponentInheritance';
import { findBlockForStep, findFuncBlock } from '../utils/getSequenceFlatMap';

export function StudyRouteGuard({ children }: { children: ReactNode }) {
  const { studyId, index, funcIndex } = useParams();
  const startupInteractionBlocked = useStartupInteractionBlocked();
  const studyConfig = useStudyConfig();
  const flatSequence = useFlatSequence();
  const answers = useStoreSelector((state) => state.answers);

  const sequence = useStoreSelector((state) => state.sequence);
  const globalStoreGraph = useStoreSelector((state) => state.globalStoreGraph);
  const completed = useStoreSelector((state) => state.completed);
  const clickedPrevious = useStoreSelector((state) => state.clickedPrevious);
  const developmentMode = useStoreSelector((state) => state.modes.developmentModeEnabled);
  const isAnalysis = useIsAnalysis();

  if (startupInteractionBlocked) {
    // Assignment-dependent bounds must wait, but descendants still need safe URL indices.
    const namedRoute = index?.startsWith('reviewer-') || index === '__trainingFailed' || index === '__timedOut';
    const validSyntax = index === undefined || namedRoute
      ? funcIndex === undefined
      : parseStepIndex(index) !== null && (funcIndex === undefined || parseStepIndex(funcIndex) !== null);
    return validSyntax ? children : <ResourceNotFound email={studyConfig.uiConfig.contactEmail} />;
  }

  // The study root redirects to the first step.
  let isValid = index === undefined;
  if (index?.startsWith('reviewer-')) {
    // Reviewer URLs reference a configured component by name.
    isValid = Object.hasOwn(studyConfig.components, index.slice('reviewer-'.length)) && funcIndex === undefined;
  } else if (index === '__trainingFailed' || index === '__timedOut') {
    // These terminal screens do not use numeric step indices.
    isValid = funcIndex === undefined;
  } else if (index !== undefined) {
    // Participant URLs must resolve to a step in their assigned sequence.
    const step = parseStepIndex(index);
    isValid = step !== null && step < flatSequence.length;
    let dynamicIdentifier: string | undefined;
    const iteration = funcIndex === undefined ? null : parseStepIndex(funcIndex);
    if (isValid && step !== null && funcIndex !== undefined) {
      // Only dynamic blocks accept an additional iteration index.
      isValid = iteration !== null
        && Boolean(findFuncBlock(flatSequence[step], studyConfig.sequence));
      if (isValid && iteration !== null) {
        // Use answer records because funcSequence starts empty after a page reload.
        const existingIterations = new Set<number>();
        Object.entries(answers).forEach(([identifier, answer]) => {
          const ordinal = Number(identifier.slice(identifier.lastIndexOf('_') + 1));
          // Count only records for this block and step with a known component.
          if (Number.isSafeInteger(ordinal) && ordinal >= 0
            && Object.hasOwn(studyConfig.components, answer.componentName)
            && identifier === `${flatSequence[step]}_${step}_${answer.componentName}_${ordinal}`) {
            existingIterations.add(ordinal);
            if (ordinal === iteration) dynamicIdentifier ??= identifier;
          }
        });

        // Find the first missing iteration: [0, 1] allows 2; [0, 2] allows 1.
        let nextIteration = 0;
        while (existingIterations.has(nextIteration)) {
          nextIteration += 1;
        }
        // Allow revisiting an existing iteration or creating the next one, without skipping ahead.
        isValid = existingIterations.has(iteration) || iteration === nextIteration;
      }
    }
    if (isValid && step !== null && !isAnalysis && !completed) {
      const identifier = funcIndex === undefined ? `${flatSequence[step]}_${step}` : dynamicIdentifier;
      const saved = identifier === undefined ? undefined : answers[identifier];
      const name = funcIndex === undefined ? flatSequence[step] : saved?.componentName;
      const trial = name === undefined ? undefined : studyConfig.components[name];
      // Restore progress from a submitted trial before checking the grading rule at the destination.
      const canResumeSubmittedTrial = trial && saved && saved.endTime > 0
        && !studyConfig.globalVariables && !developmentMode && name !== 'end' && !name?.startsWith('__');
      if (canResumeSubmittedTrial) {
        const lastAnswer = Object.values(answers).reverse().find((answer) => answer.endTime > 0);
        const last = parseTrialOrder(lastAnswer?.trialOrder);
        if (last.step !== null && last.step < flatSequence.length
          && (last.step > step || (last.step === step && iteration !== null && last.funcIndex !== null && last.funcIndex > iteration))) {
          const destination = `/${studyId}/${encryptIndex(last.step)}${last.funcIndex === null ? '' : `/${encryptIndex(last.funcIndex)}`}`;
          return <NavigateWithParams to={destination} />;
        }
      }
      if (trial && identifier !== undefined) {
        const component = studyComponentToIndividualComponent(trial, studyConfig);
        const issues = unresolvedNumericalAnswers({ ...component, correctAnswer: saved?.correctAnswer ?? component.correctAnswer });
        const entryStore = issues.length
          ? getGlobalStoreEntryValues(globalStoreGraph, studyConfig.globalVariables ?? {}, identifier)
          : {};
        const visibleIssues = issues.filter(({ id }) => canResponseBecomeVisible(id, component.response, entryStore));
        if (visibleIssues.length) {
          const acceptedHistory = !clickedPrevious && !developmentMode && studyConfig.globalVariables
            ? getActiveGlobalStoreSubmissions(globalStoreGraph) : [];
          const accepted = acceptedHistory.find(({ submission }) => submission.answer.identifier === identifier);
          if ((canResumeSubmittedTrial && !clickedPrevious) || accepted) {
            const submittedAnswers = accepted
              ? Object.fromEntries(acceptedHistory.map(({ submission }) => [submission.answer.identifier, submission.answer]))
              : answers;
            const next = getNextTrialOrder({
              currentStep: step,
              funcIndex: iteration,
              sequence,
              flatSequence,
              studyConfig,
              answers: getStoredAnswersForSkipEvaluation(submittedAnswers, { step, funcIndex: iteration }),
              store: accepted?.values ?? entryStore,
            });
            const nextIteration = next.funcIndex === null ? '' : `/${encryptIndex(next.funcIndex)}`;
            return <NavigateWithParams to={`/${studyId}/${encryptIndex(next.step)}${nextIteration}`} replace />;
          }
          const block = findBlockForStep(sequence, step)?.find(({ currentBlock }) => currentBlock.id)?.currentBlock.id;
          return (
            <NumericalAnswerError
              config={studyConfig}
              blockId={block}
              issues={visibleIssues}
            />
          );
        }
      }
    }
  }

  if (isValid) return children;
  return <ResourceNotFound email={studyConfig.uiConfig.contactEmail} />;
}
