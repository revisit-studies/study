import { ReactNode } from 'react';
import { useParams } from 'react-router';
import { useStartupInteractionBlocked } from '../components/StartupContext';
import { ResourceNotFound } from '../ResourceNotFound';
import { useStudyConfig } from '../store/hooks/useStudyConfig';
import { useFlatSequence, useStoreSelector } from '../store/store';
import { parseStepIndex } from '../utils/encryptDecryptIndex';
import { NumericalAnswerError } from '../components/NumericalAnswerError';
import { unresolvedNumericalAnswers } from '../parser/factorCorrectAnswers';
import { useIsAnalysis } from '../store/hooks/useIsAnalysis';
import { studyComponentToIndividualComponent } from '../utils/handleComponentInheritance';
import { findBlockForStep, findFuncBlock } from '../utils/getSequenceFlatMap';

export function StudyRouteGuard({ children }: { children: ReactNode }) {
  const { index, funcIndex } = useParams();
  const startupInteractionBlocked = useStartupInteractionBlocked();
  const studyConfig = useStudyConfig();
  const flatSequence = useFlatSequence();
  const answers = useStoreSelector((state) => state.answers);

  const sequence = useStoreSelector((state) => state.sequence);
  const completed = useStoreSelector((state) => state.completed);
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
    if (isValid && step !== null && funcIndex === undefined && !isAnalysis && !completed) {
      const name = flatSequence[step];
      const trial = studyConfig.components[name];
      const saved = answers[`${name}_${step}`];
      if (trial && (saved?.endTime ?? 0) <= 0) {
        const component = studyComponentToIndividualComponent(trial, studyConfig);
        const issues = unresolvedNumericalAnswers({ ...component, correctAnswer: saved?.correctAnswer ?? component.correctAnswer });
        if (issues.length) {
          const block = findBlockForStep(sequence, step)?.find(({ currentBlock }) => currentBlock.id)?.currentBlock.id;
          return (
            <NumericalAnswerError
              config={studyConfig}
              componentName={name}
              blockId={block}
              issues={issues}
              parameterNames={Object.keys(saved?.parameters ?? component.parameters ?? {})}
            />
          );
        }
      }
    }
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

  if (isValid) return children;
  return <ResourceNotFound email={studyConfig.uiConfig.contactEmail} />;
}
