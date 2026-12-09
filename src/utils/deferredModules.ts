/**
 * Code a participant does not need to start a study, loaded on demand so it
 * stays out of the main bundle.
 *
 * Every `import()` in `src/` lives in this file or in
 * `components/deferredComponents.ts`. Only core application
 * modules and dependencies that are always installed belong here; optional or
 * template-excluded libraries must stay static imports so a missing module
 * fails the build instead of crashing at runtime (see AGENTS.md).
 */

/** Thrown when a deferred chunk cannot be downloaded, for example after a deploy replaced it. */
export class DeferredModuleLoadError extends Error {
  readonly moduleName: string;

  constructor(moduleName: string, cause: unknown) {
    super(`Failed to load ${moduleName}`, { cause });
    this.name = 'DeferredModuleLoadError';
    this.moduleName = moduleName;
  }
}

export function isDeferredModuleLoadError(error: unknown): error is DeferredModuleLoadError {
  return error instanceof DeferredModuleLoadError;
}

/** Wraps a dynamic import so a failed download is reported as a `DeferredModuleLoadError`. */
export function deferModule<T>(moduleName: string, load: () => Promise<T>): () => Promise<T> {
  return () => load().catch((error: unknown) => {
    throw new DeferredModuleLoadError(moduleName, error);
  });
}

// Components are deferred in components/deferredComponents.ts.
export const loadPdfExport = deferModule('PDF export', () => import('./pdfExport'));
export const loadJsZip = deferModule('zip downloads', () => import('jszip'));
export const loadYaml = deferModule('the YAML parser', () => import('yaml'));
