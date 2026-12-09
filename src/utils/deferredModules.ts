/**
 * Code a participant does not need to start a study, loaded on demand to keep it out of the main bundle.
 * Every `import()` in `src/` lives here or in `components/deferredComponents.ts`; see AGENTS.md for
 * which modules may be deferred.
 */

/** A deferred chunk failed to download, for example after a deploy replaced it. Reloading fixes it. */
export class DeferredModuleLoadError extends Error {
  constructor(cause: unknown) {
    super('Failed to load part of the application', { cause });
    this.name = 'DeferredModuleLoadError';
  }
}

export function deferModule<T>(load: () => Promise<T>): () => Promise<T> {
  return () => load().catch((error: unknown) => {
    throw new DeferredModuleLoadError(error);
  });
}

export const loadPdfExport = deferModule(() => import('./pdfExport'));
export const loadJsZip = deferModule(() => import('jszip'));
export const loadYaml = deferModule(() => import('yaml'));
