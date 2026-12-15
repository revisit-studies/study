import { ReactNode, useRef } from 'react';
import { useParams } from 'react-router';
import { useStartupInteractionBlocked } from '../components/StartupContext';
import { ResourceNotFound } from '../ResourceNotFound';
import { getActiveGlobalStoreSubmissions } from '../store/globalStoreProvenance';
import { useIsAnalysis } from '../store/hooks/useIsAnalysis';
import { useStudyConfig } from '../store/hooks/useStudyConfig';
import { useFlatSequence, useStoreSelector } from '../store/store';
import { encryptIndex, parseStepIndex } from '../utils/encryptDecryptIndex';
import { findFuncBlock } from '../utils/getSequenceFlatMap';
import { NavigateWithParams } from '../utils/NavigateWithParams';
import { compareTrialPositions, getResumePosition } from '../utils/resumePosition';
import { useStudyId } from './utils';

export function StudyRouteGuard({ children }: { children: ReactNode }) {
  const { index, funcIndex } = useParams();
  const startupInteractionBlocked = useStartupInteractionBlocked();
  const studyConfig = useStudyConfig();
  const flatSequence = useFlatSequence();
  const answers = useStoreSelector((state) => state.answers);
  const sequence = useStoreSelector((state) => state.sequence);
  const globalStoreGraph = useStoreSelector((state) => state.globalStoreGraph);
  const developmentModeEnabled = useStoreSelector((state) => state.modes.developmentModeEnabled);
  const isAnalysis = useIsAnalysis();
  const studyId = useStudyId();
  // Resume applies when a participant enters the study, not to in-app navigation such as Next or Previous.
  const resumeChecked = useRef(false);
  // The dynamic block whose function decides where resume continues, set while it creates or ends an iteration.
  const resumingBlock = useRef<number | null>(null);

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
    if (isValid && step !== null && funcIndex !== undefined) {
      // Only dynamic blocks accept an additional iteration index.
      const iteration = parseStepIndex(funcIndex);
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
  }

  if (!isValid) return <ResourceNotFound email={studyConfig.uiConfig.contactEmail} />;

  const step = index === undefined ? null : parseStepIndex(index);
  if (step !== null && !resumeChecked.current) {
    // Redirect before a submitted or skipped trial, or its permission prompts, can render.
    if (!isAnalysis && !developmentModeEnabled) {
      const storesAfterSubmission = Object.fromEntries(getActiveGlobalStoreSubmissions(globalStoreGraph)
        .map(({ submission, values }) => [submission.answer.identifier, values]));
      // Once the block's function moved past its iterations, the block has ended and resume continues after it.
      const fromStep = resumingBlock.current !== null && step > resumingBlock.current ? resumingBlock.current + 1 : 0;
      const resume = getResumePosition(answers, sequence, flatSequence, studyConfig, storesAfterSubmission, fromStep);
      const current = { step, funcIndex: funcIndex === undefined ? undefined : parseStepIndex(funcIndex)! };
      const currentAnswer = Object.values(answers).find((answer) => answer.trialOrder === `${step}${current.funcIndex === undefined ? '' : `_${current.funcIndex}`}`);
      // A submitted trial also moves on when an earlier answer change left an unanswered trial before it.
      if (compareTrialPositions(current, resume) < 0 || (currentAnswer && currentAnswer.endTime > 0)) {
        const resumeFuncIndex = resume.funcIndex === undefined ? '' : `/${encryptIndex(resume.funcIndex)}`;
        return <NavigateWithParams to={`/${studyId}/${encryptIndex(resume.step)}${resumeFuncIndex}`} replace />;
      }
      // A dynamic iteration without a task waits for the block's function to create one or end the block.
      if (current.funcIndex !== undefined && !currentAnswer) {
        resumingBlock.current = step;
        return children;
      }
    }
    resumeChecked.current = true;
  }
  return children;
}
