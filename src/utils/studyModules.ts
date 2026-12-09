import { useSyncExternalStore } from 'react';

/**
 * Study code under `src/public/` (React stimuli, custom responses, scorers and
 * dynamic block functions), loaded on demand.
 *
 * Bundling every study's code eagerly made each participant download all of
 * it, about 1 MB gzipped. Instead, each file becomes its own chunk. Shell
 * loads the files a study config references while the storage engine connects
 * and waits for those of the participant's config before the study starts, so
 * by the first trial they are available synchronously through
 * `getStudyModule`. Other paths only known at runtime load when first requested, and `useStudyModules` re-renders their components once they arrive.
 */

export type StudyModule = Record<string, unknown>;

export type StudyModuleStatus = 'missing' | 'loading' | 'loaded' | 'failed';

// Keys are relative to this file, e.g. `../public/my-study/assets/Chart.tsx`.
const loaders = import.meta.glob<StudyModule>(
  [
    '../public/**/*.{mjs,js,mts,ts,jsx,tsx}',
    '!../public/**/*.spec.{mjs,js,mts,ts,jsx,tsx}',
  ],
  { eager: false },
);

const loaded = new Map<string, StudyModule>();
const failed = new Set<string>();
const requests = new Map<string, Promise<StudyModule | null>>();
const listeners = new Set<() => void>();
let version = 0;

function moduleKey(path: string) {
  return `../public/${path}`;
}

function notify() {
  version += 1;
  listeners.forEach((listener) => listener());
}

/** Whether a study file exists at this path under `src/public/`. */
export function hasStudyModule(path: string) {
  return moduleKey(path) in loaders;
}

/**
 * Loads a study file, sharing one request between callers. Resolves to null
 * when no such file exists or it failed to load. An explicit load after a
 * failure tries again, though a browser may keep the failed import until the
 * page reloads; `getStudyModule` does not retry on its own.
 */
export function loadStudyModule(path: string): Promise<StudyModule | null> {
  const key = moduleKey(path);
  const existing = loaded.get(key);
  if (existing) return Promise.resolve(existing);
  const loader = loaders[key];
  if (!loader) return Promise.resolve(null);
  const pending = requests.get(key);
  if (pending) return pending;

  const request = loader()
    .then((module) => {
      loaded.set(key, module);
      failed.delete(key);
      return module;
    })
    .catch((error) => {
      console.error(`Failed to load study module ${path}:`, error);
      failed.add(key);
      return null;
    })
    .finally(() => {
      requests.delete(key);
      notify();
    });
  requests.set(key, request);
  return request;
}

/** Loads several study files in parallel. Never rejects; failures are reported per file. */
export async function preloadStudyModules(paths: Iterable<string>) {
  await Promise.all([...new Set(paths)].map((path) => loadStudyModule(path)));
}

/**
 * Returns a loaded study file, or undefined while it is missing, loading or
 * failed. Asking for a file that exists but is not loaded starts loading it.
 */
export function getStudyModule(path: string): StudyModule | undefined {
  const module = loaded.get(moduleKey(path));
  if (!module && hasStudyModule(path) && !requests.has(moduleKey(path)) && !failed.has(moduleKey(path))) {
    loadStudyModule(path);
  }
  return module;
}

export function getStudyModuleStatus(path: string): StudyModuleStatus {
  const key = moduleKey(path);
  if (loaded.has(key)) return 'loaded';
  if (!(key in loaders)) return 'missing';
  if (failed.has(key) && !requests.has(key)) return 'failed';
  return 'loading';
}

/**
 * Collects every string in a study config that names a study file, wherever
 * the config places it: component paths, custom response and scorer paths,
 * dynamic block function paths, and those of imported library components.
 */
export function collectStudyModulePaths(value: unknown, paths = new Set<string>()): Set<string> {
  if (typeof value === 'string') {
    if (hasStudyModule(value)) paths.add(value);
  } else if (Array.isArray(value)) {
    value.forEach((item) => collectStudyModulePaths(item, paths));
  } else if (value && typeof value === 'object') {
    Object.values(value).forEach((item) => collectStudyModulePaths(item, paths));
  }
  return paths;
}

/** Loads every study file a config references. */
export function preloadStudyConfigModules(config: unknown) {
  return preloadStudyModules(collectStudyModulePaths(config));
}

/**
 * Dynamic block function paths in a config. The general walk skips strings that
 * name no study file, but a missing function would leave its block loading
 * forever, so these are checked by field instead.
 */
function collectDynamicFunctionPaths(value: unknown, paths = new Set<string>()): Set<string> {
  if (Array.isArray(value)) {
    value.forEach((item) => collectDynamicFunctionPaths(item, paths));
  } else if (value && typeof value === 'object') {
    const block = value as { order?: unknown; functionPath?: unknown };
    if (block.order === 'dynamic' && typeof block.functionPath === 'string') paths.add(block.functionPath);
    Object.values(value).forEach((item) => collectDynamicFunctionPaths(item, paths));
  }
  return paths;
}

/** Study code that a study needs is missing or could not be downloaded. */
export class StudyModuleLoadError extends Error {
  constructor(public readonly paths: string[]) {
    super(`Some of this study's code could not be loaded (${paths.join(', ')}). Check your connection and reload the page.`);
    this.name = 'StudyModuleLoadError';
  }
}

/**
 * Loads every study file a config references and throws a
 * `StudyModuleLoadError` if any could not be downloaded, so a study never
 * starts without code it needs: its trials would render blank, and scoring
 * or visibility rules would act as if the code did not exist. Analysis passes
 * `requireDynamicFunctions: false`: it only scores answers, and older configs
 * may name function files that have since been removed.
 */
export async function ensureStudyConfigModules(config: unknown, { requireDynamicFunctions = true } = {}) {
  const paths = [...collectStudyModulePaths(config)];
  const missingPaths = requireDynamicFunctions
    ? [...collectDynamicFunctionPaths(config)].filter((path) => !hasStudyModule(path)) : [];
  await preloadStudyModules(paths);
  const failedPaths = paths.filter((path) => getStudyModuleStatus(path) === 'failed');
  if (missingPaths.length > 0 || failedPaths.length > 0) throw new StudyModuleLoadError([...missingPaths, ...failedPaths]);
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

const getVersion = () => version;

/**
 * Re-renders the calling component whenever a study file finishes loading.
 * Use it alongside `getStudyModule` in components that may ask for a file
 * before it has loaded.
 */
export function useStudyModules() {
  return useSyncExternalStore(subscribe, getVersion, getVersion);
}
