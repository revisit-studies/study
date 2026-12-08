import { sanitizeStringForUrl } from './sanitizeStringForUrl';
import { GlobalConfig, ParsedConfig, StudyConfig } from '../parser/types';
import { parseStudyConfig } from '../parser/parser';
import { PREFIX } from './Prefix';

function createConfigLoadError(message: string): ParsedConfig<StudyConfig> {
  return {
    errors: [{
      message,
      instancePath: 'root',
      params: { action: 'Check that the config path exists and the deployment is serving it' },
      category: 'invalid-config',
    }],
    warnings: [],
  } as unknown as ParsedConfig<StudyConfig>;
}

type ConfigTextResult = { text: string } | { error: string };

async function fetchStudyConfigText(configLocation: string): Promise<ConfigTextResult> {
  try {
    const response = await fetch(`${PREFIX}${configLocation}`);
    if (!response.ok) {
      return { error: `Unable to load study config \`${configLocation}\`: ${response.status} ${response.statusText || 'Request failed'}` };
    }
    return { text: await response.text() };
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    return { error: `Unable to load study config \`${configLocation}\`: ${detail}` };
  }
}

// Participant startup asks for the same config from the storage route and the
// study shell at nearly the same time. Share a download while it is in flight;
// later calls fetch again, so an edited or fixed config is never served stale.
const studyConfigRequests = new WeakMap<GlobalConfig, Map<string, Promise<ConfigTextResult>>>();

function fetchStudyConfigTextOnce(configLocation: string, globalConfig: GlobalConfig) {
  let requests = studyConfigRequests.get(globalConfig);
  if (!requests) {
    requests = new Map();
    studyConfigRequests.set(globalConfig, requests);
  }
  const existing = requests.get(configLocation);
  if (existing) return existing;

  const request = fetchStudyConfigText(configLocation);
  requests.set(configLocation, request);
  request.finally(() => {
    if (requests.get(configLocation) === request) requests.delete(configLocation);
  });
  return request;
}

async function fetchStudyConfig(configLocation: string, globalConfig: GlobalConfig): Promise<ParsedConfig<StudyConfig>> {
  const result = await fetchStudyConfigTextOnce(configLocation, globalConfig);
  if ('error' in result) return createConfigLoadError(result.error);
  // Parse for each caller: callers may change their config object, so they must not share one.
  return await parseStudyConfig(result.text);
}

function sanitizeStringForUrlLegacy(fileName: string) {
  const groups = fileName.split('/') || [];
  const last = groups[groups.length - 1];
  return last
    .replace(/\.[^.]+$/, '')
    .replace('.', '_')
    .replace(' ', '_')
    .replace('/', '_');
}

export function resolveConfigKey(studyId: string, globalConfig: GlobalConfig): string | null {
  if (Object.prototype.hasOwnProperty.call(globalConfig.configs, studyId)) {
    return studyId;
  }

  return globalConfig.configsList.find(
    (configName) => sanitizeStringForUrl(configName) === studyId || sanitizeStringForUrlLegacy(configName) === studyId,
  ) || null;
}

export async function getStudyConfig(studyId: string, globalConfig: GlobalConfig) {
  const configKey = resolveConfigKey(studyId, globalConfig);
  if (configKey) {
    const configJSON = globalConfig.configs[configKey];
    return await fetchStudyConfig(`${configJSON.path}`, globalConfig);
  }
  return null;
}

export async function fetchStudyConfigs(globalConfig: GlobalConfig) {
  const studyConfigs: Record<string, ParsedConfig<StudyConfig> | null> = {};
  const configPromises = globalConfig.configsList
    .map(async (configId) => getStudyConfig(configId, globalConfig));

  const configs = await Promise.all(configPromises);

  globalConfig.configsList.forEach((configId, idx) => {
    studyConfigs[configId] = configs[idx];
  });

  return studyConfigs;
}
