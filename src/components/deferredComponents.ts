import { lazy } from 'react';
import { deferModule } from '../utils/deferredModules';

// Components a participant does not need to start a study. Render them inside a `DeferredBoundary`.
// They live apart from utils/deferredModules.ts because these imports would create dependency cycles there.
const loadVegaController = deferModule(() => import('../controllers/VegaController'));
const loadVideoController = deferModule(() => import('../controllers/VideoController'));

export const LazyStudyAnalysisTabs = lazy(deferModule(() => import('../analysis/individualStudy/StudyAnalysisTabs').then((m) => ({ default: m.StudyAnalysisTabs }))));
export const LazyAnalysisFooter = lazy(deferModule(() => import('./interface/AnalysisFooter').then((m) => ({ default: m.AnalysisFooter }))));
export const LazyVegaController = lazy(() => loadVegaController().then((m) => ({ default: m.VegaController })));
export const LazyVideoController = lazy(() => loadVideoController().then((m) => ({ default: m.VideoController })));

/** Downloads the stimulus code a study uses up front, so the download isn't counted in a trial's time. */
export function preloadStimulusControllers(componentTypes: Set<string | undefined>) {
  // A failed preload is reported by the trial's DeferredBoundary when it renders.
  const ignoreFailure = () => {};
  if (componentTypes.has('vega')) loadVegaController().catch(ignoreFailure);
  if (componentTypes.has('video')) loadVideoController().catch(ignoreFailure);
}
