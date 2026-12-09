import { lazy } from 'react';
import { deferModule } from '../utils/deferredModules';

// Components a participant does not need to start a study, loaded with `React.lazy`.
// See utils/deferredModules.ts for which modules may be deferred.
// Render these inside a `DeferredBoundary`, which shows their loading and failed-download states.

// Analysis routes and replay
export const loadStudyAnalysisTabs = deferModule('the analysis page', () => import('../analysis/individualStudy/StudyAnalysisTabs'));
export const loadAnalysisFooter = deferModule('the replay controls', () => import('./interface/AnalysisFooter'));

// Stimuli
export const loadVegaController = deferModule('the Vega stimulus', () => import('../controllers/VegaController'));
export const loadVideoController = deferModule('the video stimulus', () => import('../controllers/VideoController'));

export const LazyStudyAnalysisTabs = lazy(() => loadStudyAnalysisTabs().then((module) => ({ default: module.StudyAnalysisTabs })));
export const LazyAnalysisFooter = lazy(() => loadAnalysisFooter().then((module) => ({ default: module.AnalysisFooter })));
export const LazyVegaController = lazy(() => loadVegaController().then((module) => ({ default: module.VegaController })));
export const LazyVideoController = lazy(() => loadVideoController().then((module) => ({ default: module.VideoController })));
