import { lazy } from 'react';
import { deferModule } from '../utils/deferredModules';

// Components a participant does not need to start a study. Render them inside a `DeferredBoundary`.
// They live apart from utils/deferredModules.ts because these imports would create dependency cycles there.
export const LazyStudyAnalysisTabs = lazy(deferModule(() => import('../analysis/individualStudy/StudyAnalysisTabs').then((m) => ({ default: m.StudyAnalysisTabs }))));
export const LazyAnalysisFooter = lazy(deferModule(() => import('./interface/AnalysisFooter').then((m) => ({ default: m.AnalysisFooter }))));
export const LazyVegaController = lazy(deferModule(() => import('../controllers/VegaController').then((m) => ({ default: m.VegaController }))));
export const LazyVideoController = lazy(deferModule(() => import('../controllers/VideoController').then((m) => ({ default: m.VideoController }))));
