import Ajv from 'ajv';
import Handlebars from 'handlebars';
import { hasUnresolvedNumericalAnswer } from './answerTemplates';
import { validateFactorCorrectAnswers } from './factorCorrectAnswers';
import { verifyGlobalStoreConfig } from './globalStore';
import configSchema from './StudyConfigSchema.json';
import globalSchema from './GlobalConfigSchema.json';
import {
  GlobalConfig, LibraryConfig, ParsedConfig, StudyConfig, ParserErrorWarning, IndividualComponent, ResponseVisibilityCondition,
} from './types';
import { getSequenceFlatMapWithInterruptions } from '../utils/getSequenceFlatMap';
import { memoizeValidator } from './memoizeValidator';
import { loadYaml } from '../utils/deferredModules';
import {
  compileFactorBlocks, expandLibrarySequences, loadLibrariesParseNamespace, validateBetweenSubjects, verifyLibraryUsage,
} from './libraryParser';
import {
  hasSidebarInstruction, isDynamicBlock, isFactorBlock, isFactorRuntimePlanBlock, isInheritedComponent,
} from './utils';
import {
  DEFAULT_CONTACT_EMAIL,
  DEFAULT_FIREBASE_WARNING_ACTION,
  DEFAULT_FIREBASE_WARNING_MESSAGE,
  DEFAULT_SUPABASE_WARNING_ACTION,
  DEFAULT_SUPABASE_WARNING_MESSAGE,
  LOCAL_STORAGE_WARNING_ACTION,
  LOCAL_STORAGE_WARNING_MESSAGE,
  getCurrentHostname,
  shouldSuppressDefaultDeploymentWarnings,
  shouldWarnForLocalStorage,
  shouldWarnForDefaultFirebaseConfig,
  shouldWarnForDefaultSupabaseConfig,
} from '../utils/defaultStorageConfig';
import { studyComponentToIndividualComponent } from '../utils/handleComponentInheritance';
import {
  getDateValueFormat,
  isValidTime,
  parseDateValue,
} from '../utils/dateTimeValidation';
import { verifyTextResponseConstraints } from '../utils/textResponseConstraints';
import { responseValueKeys, visibilityControllerTypes } from '../utils/responseVisibility';
import { getDropdownOptions, isMultiselectDropdown } from '../utils/dropdownOptions';
import { normalizeKeyMapping } from '../utils/keyMapping';
import { getCorrectAnswerConfigError, hasResponseScorer } from '../utils/correctAnswer';
import {
  collectStudyModulePaths, getStudyModuleStatus, hasStudyModule, preloadStudyModules,
} from '../utils/studyModules';

// Compiling the schemas takes 100-200 ms of main-thread time, several times
// that on slow devices. Compile each on first use instead of while the app's
// code loads, so it no longer delays the first config request.
const getGlobalValidate = memoizeValidator(() => {
  const ajv = new Ajv({ allowUnionTypes: true });
  ajv.addSchema(globalSchema);
  return ajv.getSchema<GlobalConfig>('#/definitions/GlobalConfig')!;
});

const getStudyAjv = memoizeValidator(() => {
  const ajv = new Ajv({ allowUnionTypes: true });
  ajv.addSchema(configSchema);
  return ajv;
});
const getStudyValidate = memoizeValidator(() => getStudyAjv().getSchema<StudyConfig>('#/definitions/StudyConfig')!);
const getVisibilityConditionValidate = memoizeValidator(
  () => getStudyAjv().getSchema<ResponseVisibilityCondition>('#/definitions/ResponseVisibilityCondition')!,
);

/**
 * Compiles the study config validator ahead of time. Call it while waiting on
 * the network, so the compile does not add to the time before the first trial.
 */
export function warmStudyConfigValidator() {
  getStudyValidate();
}

// This function verifies the global config file satisfies conditions that are not covered by the schema
function verifyGlobalConfig(data: GlobalConfig) {
  const errors: { message: string; instancePath: string }[] = [];
  data.configsList.forEach((configName, index) => {
    if (data.configs[configName] === undefined) {
      errors.push({
        message: `Config \`${configName}\` is not defined in configs object, but is present in configsList`,
        instancePath: `/configsList/${index}`,
      });
    }
  });

  const labels = new Set<string>();
  const groupsByTab = new Map<string, Set<string>>();
  data.tabs?.forEach(({ label, groups }, index) => {
    if (!label.trim()) {
      errors.push({ message: 'Tab label must not be blank', instancePath: `/tabs/${index}/label` });
    } else if (labels.has(label)) {
      errors.push({ message: `Tab label "${label}" is duplicated; tab labels must be unique`, instancePath: `/tabs/${index}/label` });
    }
    labels.add(label);

    const groupLabels = new Set<string>();
    groups?.forEach((group, groupIndex) => {
      if (!group.label.trim()) {
        errors.push({ message: 'Group label must not be blank', instancePath: `/tabs/${index}/groups/${groupIndex}/label` });
      } else if (groupLabels.has(group.label)) {
        errors.push({ message: `Group label "${group.label}" is duplicated in tab "${label}"; group labels must be unique within a tab`, instancePath: `/tabs/${index}/groups/${groupIndex}/label` });
      }
      groupLabels.add(group.label);
    });
    groupsByTab.set(label, groupLabels);
  });

  Object.entries(data.configs).forEach(([configName, config]) => {
    const configPath = `/configs/${configName.replace(/~/g, '~0').replace(/\//g, '~1')}`;
    if (config.tab !== undefined && !labels.has(config.tab)) {
      errors.push({
        message: `Config "${configName}" references undefined tab "${config.tab}"; use a label from tabs or omit tab`,
        instancePath: `${configPath}/tab`,
      });
    }
    // Studies without a tab land in the default Studies tab, which may itself define groups.
    const tabLabel = config.tab ?? 'Studies';
    if (config.group !== undefined && !groupsByTab.get(tabLabel)?.has(config.group)) {
      errors.push({
        message: `Config "${configName}" references undefined group "${config.group}" in tab "${tabLabel}"; use a label from that tab's groups or omit group`,
        instancePath: `${configPath}/group`,
      });
    }
  });

  return errors;
}

export function parseGlobalConfig(fileData: string) {
  const data = JSON.parse(fileData);

  const globalValidate = getGlobalValidate();
  const validatedData = globalValidate(data);
  const extraValidation = validatedData ? verifyGlobalConfig(data) : [];

  if (validatedData && extraValidation.length === 0) {
    return data;
  }
  const errors = [...(globalValidate.errors || []), ...extraValidation];
  console.error('Global config parsing errors', errors);
  throw Error(`There was an issue validating your file global.json: ${errors.map(({ instancePath, message }) => `${instancePath}: ${message}`).join('; ')}`);
}

// Recursive function to verify that the skip.to component exists after the block it is used in
// When we encounter a skip block, add the skip.to component to the skipTargets array
// When we then encounter a component that is in the skipTargets array, remove it from the array
// Return the array of skipTargets at the end of the sequence
function verifyStudySkip(
  sequence: StudyConfig['sequence'],
  skipTargets: string[],
  errors: ParserErrorWarning[] = [],
  warnings: ParserErrorWarning[] = [],
) {
  const removeTargetInPlace = (targetName: string) => {
    // Walk backward so removing items does not affect yet-to-visit indices.
    for (let index = skipTargets.length - 1; index >= 0; index -= 1) {
      if (skipTargets[index] === targetName) {
        skipTargets.splice(index, 1);
      }
    }
  };

  if (isDynamicBlock(sequence)) {
    if (sequence.id) {
      removeTargetInPlace(sequence.id);
    }
    return;
  }

  if (isFactorBlock(sequence) || isFactorRuntimePlanBlock(sequence)) {
    if (sequence.id) {
      removeTargetInPlace(sequence.id);
    }
    if (sequence.skip && sequence.skip.length > 0) {
      skipTargets.push(...sequence.skip.map((skip) => skip.to).filter((target) => target !== 'end'));
    }
    return;
  }

  // If the block has an ID, remove it from the skipTargets array
  if (sequence.id) {
    removeTargetInPlace(sequence.id);
  }

  // Base case: empty sequence
  if (sequence.components.length === 0) {
    // Push a warning for an empty components array
    warnings.push({
      message: 'Sequence has an empty components array',
      instancePath: '/sequence/',
      params: { action: 'Remove empty components block or add components to the sequence' },
      category: 'sequence-validation',
    });
    return;
  }

  // Recursive case: sequence has at least one component
  sequence.components.forEach((component) => {
    if (typeof component === 'string') {
      // If the component is a string, check if it is in the skipTargets array
      if (skipTargets.includes(component)) {
        removeTargetInPlace(component);
      }
    } else {
      // Recursive case: component is a block
      verifyStudySkip(component, skipTargets, errors, warnings);
    }
  });

  // If this block has a skip, add the skip.to component to the skipTargets array
  if (sequence.skip && sequence.skip.length > 0) {
    skipTargets.push(...sequence.skip.map((skip) => skip.to).filter((target) => target !== 'end'));
  }
}

function isTemplatedPath(path: string) {
  if (!path.includes('{{')) {
    return false;
  }

  try {
    const ast = Handlebars.parse(path) as unknown;
    const hasRuntimeExpression = (node: unknown): boolean => {
      if (Array.isArray(node)) {
        return node.some(hasRuntimeExpression);
      }
      if (!node || typeof node !== 'object') {
        return false;
      }

      const { type } = node as { type?: unknown };
      if (type === 'MustacheStatement' || type === 'BlockStatement') {
        const pathType = (node as { path?: { type?: unknown } }).path?.type;
        return pathType === 'PathExpression';
      }

      return Object.entries(node).some(([key, value]) => key !== 'loc' && hasRuntimeExpression(value));
    };

    return hasRuntimeExpression(ast);
  } catch {
    return false;
  }
}

// The module paths named by responses anywhere in a config.
function collectResponseModulePaths(value: unknown, paths = new Set<string>()): Set<string> {
  if (Array.isArray(value)) {
    value.forEach((item) => collectResponseModulePaths(item, paths));
  } else if (value && typeof value === 'object') {
    Object.entries(value).forEach(([key, item]) => {
      if (key === 'response' && Array.isArray(item)) {
        item.forEach((response) => collectStudyModulePaths((response as { path?: unknown })?.path, paths));
      } else {
        collectResponseModulePaths(item, paths);
      }
    });
  }
  return paths;
}

function isScorerModulePending(path: string | undefined) {
  return !!path && hasStudyModule(path) && getStudyModuleStatus(path) !== 'loaded';
}

function verifyReactComponent(
  instancePath: string,
  component: Partial<IndividualComponent>,
  errors: ParserErrorWarning[],
) {
  if (
    'path' in component
      && component.path != null
      && component.type === 'react-component'
      // A templated path (e.g. `{{file}}.tsx`) can't be resolved until runtime, once
      // parameters/answers are known, so it can never match a real file in this static glob.
      && !isTemplatedPath(component.path)
      && !hasStudyModule(component.path)
  ) {
    errors.push({
      message: 'Unresolved path',
      instancePath,
      params: {
        action: 'Make sure the React component is in `src/public/`, not `public/`',
      },
      category: 'undefined-component',
    });
  }
}

function verifyWebsiteComponent(
  instancePath: string,
  component: Partial<IndividualComponent>,
  warnings: ParserErrorWarning[],
) {
  if (component.type !== 'website' || !component.templated || component.path == null) {
    return;
  }

  if (component.path.startsWith('http')) {
    warnings.push({
      message: '`templated` is ignored for external websites, which cannot be fetched and rewritten',
      instancePath,
      params: { action: 'Remove `templated` or move the website into the study\'s public folder' },
      category: 'invalid-config',
    });
    return;
  }

  // A templated path can't be resolved until runtime, so its extension is unknown here.
  if (!isTemplatedPath(component.path) && !/\.x?html?$/i.test(component.path)) {
    warnings.push({
      message: '`templated` is set on a website component whose path is not an HTML file',
      instancePath,
      params: { action: 'Point `path` at an HTML file or remove `templated`' },
      category: 'invalid-config',
    });
  }
}

function isUrlConditionalBlock(sequence: StudyConfig['sequence']): boolean {
  return !isFactorBlock(sequence) && sequence.conditional === true && Boolean(sequence.id);
}

function verifyDropdownResponseConstraints(
  componentPath: string,
  component: Partial<IndividualComponent>,
  errors: ParserErrorWarning[],
) {
  component.response?.forEach((response, index) => {
    if (response.type !== 'dropdown' || response.options !== 'countries') {
      return;
    }

    const responsePath = `${componentPath}/response/${index}`;
    const countryValues = new Set(getDropdownOptions(response).map((option) => option.value));

    (['default', 'requiredValue'] as const).forEach((field) => {
      const configuredValue = field === 'default' ? response.default : response.requiredValue;
      if (configuredValue === undefined || configuredValue === null) {
        return;
      }

      const values = Array.isArray(configuredValue) ? configuredValue : [configuredValue];
      values.forEach((value, valueIndex) => {
        if (typeof value === 'string' && countryValues.has(value)) {
          return;
        }

        const valuePath = Array.isArray(configuredValue)
          ? `${responsePath}/${field}/${valueIndex}`
          : `${responsePath}/${field}`;
        errors.push({
          message: `dropdown ${field} value \`${String(value)}\` is not a valid country code`,
          instancePath: valuePath,
          params: { action: `Set ${field} to a valid country code from the countries preset` },
          category: 'invalid-config',
        });
      });
    });
  });
}

function verifyDateTimeResponseConstraints(
  componentPath: string,
  component: Partial<IndividualComponent>,
  errors: ParserErrorWarning[],
  allowTemplates = false,
) {
  component.response?.forEach((response, index) => {
    if (response.type !== 'date' && response.type !== 'time') {
      return;
    }

    const responsePath = `${componentPath}/response/${index}`;
    const isDateResponse = response.type === 'date';
    const dateOptions = isDateResponse ? response.options ?? 'date' : 'date';
    const isValidValue = isDateResponse
      ? (value: string) => parseDateValue(value, dateOptions) !== null
      : (value: string) => isValidTime(value, response.withSeconds);
    const expectedFormat = response.type === 'date'
      ? getDateValueFormat(dateOptions)
      : response.withSeconds ? 'HH:mm:ss' : 'HH:mm';
    const fields = ['default', 'requiredValue', 'min', 'max'] as const;

    fields.forEach((field) => {
      const value = response[field];
      if (value === undefined || value === null) {
        return;
      }

      if (allowTemplates && /{{[^}]+}}/.test(value)) return;
      if (!isValidValue(value)) {
        errors.push({
          message: `${response.type} ${field} must be a valid ${expectedFormat} value`,
          instancePath: `${responsePath}/${field}`,
          params: { action: `Set ${field} to a valid ${expectedFormat} value` },
          category: 'invalid-config',
        });
      }
    });

    const toComparableValue = (value: string) => {
      if (isDateResponse) {
        return parseDateValue(value, dateOptions)?.getTime() ?? null;
      }
      if (!isValidTime(value, response.withSeconds)) {
        return null;
      }
      return value.split(':').reduce((total, part) => (total * 60) + Number(part), 0);
    };
    const min = response.min ? toComparableValue(response.min) : null;
    const max = response.max ? toComparableValue(response.max) : null;
    if (min !== null && max !== null && min > max) {
      errors.push({
        message: `${response.type} min must be less than or equal to max`,
        instancePath: responsePath,
        params: { action: 'Set min to a value less than or equal to max' },
        category: 'invalid-config',
      });
      return;
    }

    (['default', 'requiredValue'] as const).forEach((field) => {
      const value = response[field];
      const comparableValue = value ? toComparableValue(value) : null;
      if (comparableValue === null) {
        return;
      }

      if (min !== null && comparableValue < min) {
        errors.push({
          message: `${response.type} ${field} must be ${isDateResponse ? 'on' : 'at'} or after min`,
          instancePath: `${responsePath}/${field}`,
          params: { action: `Set ${field} to a value greater than or equal to min` },
          category: 'invalid-config',
        });
      }
      if (max !== null && comparableValue > max) {
        errors.push({
          message: `${response.type} ${field} must be ${isDateResponse ? 'on' : 'at'} or before max`,
          instancePath: `${responsePath}/${field}`,
          params: { action: `Set ${field} to a value less than or equal to max` },
          category: 'invalid-config',
        });
      }
    });
  });
}

function hasDynamicBlock(sequence: StudyConfig['sequence']): boolean {
  if (isDynamicBlock(sequence)) return true;
  if (isFactorBlock(sequence)) return false;
  return sequence.components.some((component) => (
    typeof component !== 'string' && hasDynamicBlock(component)
  ));
}

function hasConditionalBlock(sequence: StudyConfig['sequence']): boolean {
  if (isUrlConditionalBlock(sequence)) {
    return true;
  }

  if (isDynamicBlock(sequence) || isFactorBlock(sequence)) {
    return false;
  }

  return sequence.components.some((component) => (
    typeof component !== 'string'
    && hasConditionalBlock(component)
  ));
}

function hasConditionalBlockInsideRestrictedOrderAncestor(
  sequence: StudyConfig['sequence'],
  hasRestrictedOrderAncestor = false,
): boolean {
  if (hasRestrictedOrderAncestor && isUrlConditionalBlock(sequence)) {
    return true;
  }

  if (isDynamicBlock(sequence) || isFactorBlock(sequence)) {
    return false;
  }

  const childHasRestrictedOrderAncestor = hasRestrictedOrderAncestor
    || sequence.order === 'random'
    || sequence.order === 'latinSquare';

  return sequence.components.some((component) => (
    typeof component !== 'string'
    && hasConditionalBlockInsideRestrictedOrderAncestor(component, childHasRestrictedOrderAncestor)
  ));
}

function verifyKeyMappings(
  basePath: string,
  component: Partial<IndividualComponent>,
  errors: ParsedConfig<StudyConfig>['errors'],
  warnings: ParsedConfig<StudyConfig>['warnings'],
  nextOnEnter = false,
) {
  if (!component.response || !Array.isArray(component.response)) return;

  const seenMappings = new Map<string, { responseIndex: number; optionIndex: number; label: string }>();

  component.response.forEach((res, resIdx) => {
    if (res.type !== 'buttons') {
      return;
    }

    res.options.forEach((opt, optIdx) => {
      if (typeof opt !== 'object' || opt === null || !('key' in opt)) {
        return;
      }

      const normalizedKey = normalizeKeyMapping(String(opt.key));
      if (normalizedKey === null) {
        errors.push({
          message: `Invalid key mapping \`${String(opt.key)}\` in option \`${opt.label || opt.value}\`. Key mappings must use a single character, a known named key (for example "ArrowRight" or "Space"), or a modifier-plus-key combination such as "Shift+X".`,
          instancePath: `${basePath}/response/${resIdx}/options/${optIdx}/key`,
          params: { action: 'Use a single printable key, a valid named key, or a canonical modifier-plus-key value like Shift+X' },
          category: 'invalid-config',
        });
        return;
      }

      const instancePath = `${basePath}/response/${resIdx}/options/${optIdx}/key`;
      const parts = normalizedKey.split('+');
      const baseKey = parts[parts.length - 1];
      if (baseKey === 'Tab' || (nextOnEnter && normalizedKey === 'Enter')) {
        errors.push({
          message: baseKey === 'Tab'
            ? 'Tab cannot be mapped to a button because it is needed to move keyboard focus.'
            : 'Enter cannot be mapped to a button when nextOnEnter is enabled.',
          instancePath,
          params: { action: baseKey === 'Tab' ? 'Choose another shortcut' : 'Disable nextOnEnter or choose another shortcut' },
          category: 'invalid-config',
        });
      }

      const ignoredModifier = parts.includes('Ctrl') || parts.includes('Meta');
      const layoutDependent = parts.length > 1 && baseKey.length === 1 && !(parts.length === 2 && parts[0] === 'Shift' && /^[A-Z]$/.test(baseKey));
      if (ignoredModifier || layoutDependent) {
        warnings.push({
          message: `Key mapping \`${String(opt.key)}\` may not work: ${ignoredModifier ? 'Ctrl and Meta shortcuts are ignored.' : 'Modified printable keys can produce different values across keyboard layouts.'}`,
          instancePath,
          params: { action: 'Use an unmodified key or a supported named key such as ArrowLeft' },
          category: 'invalid-config',
        });
      }

      const previous = seenMappings.get(normalizedKey);
      if (previous) {
        errors.push({
          message: `Duplicate key mapping \`${normalizedKey}\` in option \`${opt.label || opt.value}\`. A component cannot assign the same key to multiple responses.`,
          instancePath: `${basePath}/response/${resIdx}/options/${optIdx}/key`,
          params: { action: `Remove or rename the duplicate mapping for \`${normalizedKey}\`` },
          category: 'invalid-config',
        });
      }
      seenMappings.set(normalizedKey, { responseIndex: resIdx, optionIndex: optIdx, label: String(opt.label || opt.value) });
    });
  });
}

function verifyCorrectAnswers(
  basePath: string,
  component: Partial<IndividualComponent>,
  errors: ParsedConfig<StudyConfig>['errors'],
) {
  component.correctAnswer?.forEach((answer, index) => {
    const validationError = getCorrectAnswerConfigError(answer);
    if (!validationError) return;
    errors.push({
      message: validationError,
      instancePath: `${basePath}/correctAnswer/${index}`,
      params: { action: validationError },
      category: 'invalid-config',
    });
  });
}

// This function verifies the study config file satisfies conditions that are not covered by the schema
function verifyStudyConfig(studyConfig: StudyConfig, importedLibrariesData: Record<string, LibraryConfig>) {
  const errors: ParsedConfig<StudyConfig>['errors'] = [];
  const warnings: ParsedConfig<StudyConfig>['warnings'] = [];

  verifyLibraryUsage(studyConfig, errors, warnings, importedLibrariesData);
  errors.push(...verifyGlobalStoreConfig(studyConfig));

  Object.entries(studyConfig.baseComponents ?? {}).forEach(([componentName, component]) => {
    verifyCorrectAnswers(`/baseComponents/${componentName}`, component, errors);
    verifyTextResponseConstraints(`/baseComponents/${componentName}`, component, errors, warnings);
    verifyDateTimeResponseConstraints(`/baseComponents/${componentName}`, component, errors, true);
    verifyDropdownResponseConstraints(`/baseComponents/${componentName}`, component, errors);
    verifyKeyMappings(`/baseComponents/${componentName}`, component, errors, []);
  });
  Object.entries(studyConfig.components).forEach(([componentName, component]) => {
    const mergedComponent = studyComponentToIndividualComponent(component, studyConfig);
    const componentResponses = mergedComponent.response ?? [];
    const autoAdvancingButtons = componentResponses.some((response) => (
      response.type === 'buttons' && !response.hidden && response.autoAdvanceToNextStep
    ));
    const answerableResponses = componentResponses.filter((response) => response.type !== 'textOnly' && response.type !== 'divider' && !response.hidden);
    if (autoAdvancingButtons && answerableResponses.length > 1) {
      warnings.push({
        message: 'Button auto-advance is enabled on a component with multiple answerable questions.',
        instancePath: `/components/${componentName}/response`,
        params: { action: 'Use button auto-advance only when the component has one answerable question' },
        category: 'response-validation',
      });
    }
    verifyCorrectAnswers(`/components/${componentName}`, mergedComponent, errors);
    verifyTextResponseConstraints(`/components/${componentName}`, mergedComponent, errors, warnings);
    verifyDateTimeResponseConstraints(`/components/${componentName}`, mergedComponent, errors);
    verifyDropdownResponseConstraints(`/components/${componentName}`, mergedComponent, errors);
    verifyKeyMappings(`/components/${componentName}`, mergedComponent, errors, warnings, mergedComponent.nextOnEnter ?? studyConfig.uiConfig.nextOnEnter);
  });

  const hasConditional = hasConditionalBlock(studyConfig.sequence);
  const hasConditionalInsideRestrictedOrderAncestor = hasConditionalBlockInsideRestrictedOrderAncestor(
    studyConfig.sequence,
  );

  if (hasConditional && hasConditionalInsideRestrictedOrderAncestor) {
    errors.push({
      message: 'Conditional URL parameter assignment cannot be combined with random or latinSquare sequence ordering',
      instancePath: '/sequence/',
      params: { action: 'Use fixed ordering when using conditional blocks, or remove conditional blocks' },
      category: 'sequence-validation',
    });
  }

  // Warn if deployment defaults are left in place outside known ReVISit/local hosts.
  const hostname = getCurrentHostname();
  if (studyConfig.uiConfig.contactEmail === DEFAULT_CONTACT_EMAIL && !shouldSuppressDefaultDeploymentWarnings(hostname)) {
    warnings.push({
      message: `The contact email is set to the default value \`${DEFAULT_CONTACT_EMAIL}\`. Please update it to your own email address.`,
      instancePath: '/uiConfig/contactEmail',
      params: { action: 'Update the contactEmail field in uiConfig to your own email address' },
      category: 'default-contact-email',
    });
  }
  if (shouldWarnForDefaultFirebaseConfig({ hostname })) {
    warnings.push({
      message: DEFAULT_FIREBASE_WARNING_MESSAGE,
      instancePath: 'environment/VITE_FIREBASE_CONFIG',
      params: { action: DEFAULT_FIREBASE_WARNING_ACTION },
      category: 'default-firebase-config',
    });
  }
  if (shouldWarnForLocalStorage({ hostname })) {
    warnings.push({
      message: LOCAL_STORAGE_WARNING_MESSAGE,
      instancePath: 'environment/VITE_STORAGE_ENGINE',
      params: { action: LOCAL_STORAGE_WARNING_ACTION },
      category: 'local-storage-deployment',
    });
  }
  if (shouldWarnForDefaultSupabaseConfig({ hostname })) {
    warnings.push({
      message: DEFAULT_SUPABASE_WARNING_MESSAGE,
      instancePath: 'environment/VITE_SUPABASE_URL',
      params: { action: DEFAULT_SUPABASE_WARNING_ACTION },
      category: 'default-supabase-config',
    });
  }

  // Verify components are well defined
  Object.entries(studyConfig.components)
    .forEach(([componentName, component]) => {
      const isImportedLibraryComponent = componentName.startsWith('$') && componentName.includes('.components.');

      // Verify baseComponent is defined in baseComponents object
      if (isInheritedComponent(component) && !studyConfig.baseComponents?.[component.baseComponent]) {
        errors.push({
          message: `Base component \`${component.baseComponent}\` is not defined in baseComponents object`,
          instancePath: '/baseComponents/',
          params: { action: 'Add the base component to the baseComponents object' },
          category: 'undefined-base-component',
        });
      }

      const baseComponent = isInheritedComponent(component)
        ? studyConfig.baseComponents?.[component.baseComponent]
        : undefined;
      const visibilityComponent = studyComponentToIndividualComponent(component, studyConfig);
      const visibilityResponses = visibilityComponent.response ?? [];
      const responseIndices = new Map(visibilityResponses.map((response, index) => [response.id, index]));
      visibilityResponses.forEach((response, index) => {
        responseValueKeys(response).slice(1).forEach((key) => {
          const conflictingIndex = responseIndices.get(key);
          if (conflictingIndex === undefined) return;
          errors.push({
            message: `Response ID "${key}" conflicts with an auxiliary answer key for response "${response.id}"`,
            instancePath: `/components/${componentName}/response/${conflictingIndex}/id`,
            params: { action: 'Rename the conflicting response ID or disable the option that generates the auxiliary key' },
            category: 'invalid-config',
          });
        });
        if (!response.visibleIf || response.visibleIf.globalVariable !== undefined) return;
        const condition = response.visibleIf;
        const controller = visibilityResponses.find((candidate) => candidate.id === response.visibleIf?.responseId);
        let message: string | undefined;
        let action = 'Reference a supported response in this component without creating a cycle';
        if (!getVisibilityConditionValidate()(response.visibleIf)) message = 'visibleIf must specify a valid comparison and value';
        else if (!controller) message = 'visibleIf must reference a response in the same component';
        else if (!visibilityControllerTypes.has(controller.type)) message = `visibleIf cannot use a ${controller.type} response as its controller`;
        else {
          const isMultiselect = controller.type === 'dropdown' && isMultiselectDropdown(controller);
          if (condition.comparison === 'equals' || condition.comparison === 'doesNotEqual') {
            const expectsList = controller.type === 'checkbox' || isMultiselect;
            const expectedType = expectsList ? 'string[]' : controller.type === 'numerical' ? 'number' : 'string';
            const compatible = expectsList
              ? Array.isArray(condition.value)
              : controller.type === 'numerical' ? typeof condition.value === 'number' : typeof condition.value === 'string';
            if (!compatible) {
              message = `visibleIf ${condition.comparison} requires a ${expectedType} value for this controller`;
              action = 'Use a comparison value with the same type as the controlling response answer';
            }
          } else if (['lessThan', 'lessThanOrEqual', 'greaterThan', 'greaterThanOrEqual'].includes(condition.comparison)
            && controller.type !== 'numerical') {
            message = `visibleIf ${condition.comparison} requires a numerical controller`;
            action = 'Reference a numerical response or use a comparison supported by the controller';
          } else if (['contains', 'doesNotContain', 'matchesRegex'].includes(condition.comparison)) {
            if (controller.type === 'numerical' || controller.type === 'checkbox' || isMultiselect) {
              message = `visibleIf ${condition.comparison} requires a controller with a single string value`;
              action = 'Reference a shortText, date, radio, buttons, or single-select dropdown response';
            } else if (condition.comparison === 'matchesRegex') {
              try {
                RegExp(condition.value);
              } catch {
                message = 'visibleIf matchesRegex value must be a valid regular expression';
                action = 'Fix the regular expression pattern';
              }
            }
          } else if (condition.comparison === 'isCorrect'
            && !visibilityComponent.correctAnswer?.some((answer) => answer.id === condition.responseId)
            && !hasResponseScorer(controller)
            // Study code loads on demand, so a scorer module not loaded yet
            // cannot be checked here; the check runs once it has loaded.
            && !isScorerModulePending(controller.path)) {
            message = `visibleIf isCorrect requires a correctAnswer for response "${condition.responseId}"`;
            action = 'Define a correctAnswer or a response scorer for the controlling response in this component';
          }
          const seen = new Set([response.id]);
          let current: typeof controller | undefined = controller;
          while (current && !message) {
            if (seen.has(current.id)) {
              message = 'visibleIf cannot contain self references or cyclic dependencies';
              break;
            }
            seen.add(current.id);
            const nextId: string | undefined = current.visibleIf?.responseId;
            current = visibilityResponses.find((candidate) => candidate.id === nextId);
          }
        }
        if (message) {
          errors.push({
            message,
            instancePath: `/components/${componentName}/response/${index}/visibleIf`,
            params: { action },
            category: 'invalid-config',
          });
        }
      });

      // Verify sidebar is enabled if component uses sidebar locations
      // Imported library components are validated in verifyLibraryUsage to avoid duplicate warnings.
      if (!isImportedLibraryComponent) {
        const sidebarDisabled = !(visibilityComponent.withSidebar ?? studyConfig.uiConfig.withSidebar);
        const isUsingSidebar = hasSidebarInstruction(visibilityComponent, studyConfig.uiConfig)
          || visibilityComponent.nextButtonLocation === 'sidebar'
          || visibilityComponent.response?.some((r) => 'location' in r && r.location === 'sidebar');

        if (sidebarDisabled && isUsingSidebar) {
          const instancePath = component.withSidebar === false
            ? '/components/'
            : baseComponent?.withSidebar === false
              ? '/baseComponents/'
              : '/uiConfig/';
          warnings.push({
            message: `Component \`${componentName}\` uses sidebar locations but sidebar is disabled`,
            instancePath,
            params: { action: 'Enable the sidebar or move the location to belowStimulus or aboveStimulus' },
            category: 'disabled-sidebar',
          });
        }
      }
    });

  const usedComponents = getSequenceFlatMapWithInterruptions(studyConfig.sequence);

  if (studyConfig.uiConfig.withSidebar && !Object.values(studyConfig.components).some((component) => {
    const resolved = studyComponentToIndividualComponent(component, studyConfig);
    return (resolved.withSidebar ?? studyConfig.uiConfig.withSidebar)
      && (hasSidebarInstruction(resolved, studyConfig.uiConfig)
        || (resolved.nextButtonLocation ?? studyConfig.uiConfig.nextButtonLocation) === 'sidebar'
        || resolved.response?.some((response) => 'location' in response && response.location === 'sidebar'));
  })) {
    warnings.push({
      message: 'The sidebar is enabled but no component puts content in it',
      instancePath: '/uiConfig/withSidebar',
      params: { action: 'Set withSidebar to false, or add sidebar instructions, responses, or navigation buttons' },
      category: 'empty-sidebar',
    });
  }

  // Verify sequence is well defined
  usedComponents.forEach((component) => {
    // Verify component is defined in components object
    if (!studyConfig.components[component]) {
      if (studyConfig.baseComponents?.[component]) {
        errors.push({
          message: `Component \`${component}\` is a base component and cannot be used in the sequence`,
          instancePath: '/sequence/',
          params: { action: 'Remove the base component from the sequence' },
          category: 'sequence-validation',
        });
      } else {
        errors.push({
          message: `Component \`${component}\` is not defined in components object`,
          instancePath: '/components/',
          params: { action: 'Add the component to the components object' },
          category: 'undefined-component',
        });
      }
    }
  });

  // Dynamic functions may select any defined component, so static usage is inconclusive.
  const hasDynamic = hasDynamicBlock(studyConfig.sequence);
  Object.keys(studyConfig.components)
    .filter((componentName) => (
      !hasDynamic
      && !usedComponents.includes(componentName)
      && !componentName.includes('.sequences.')
      && !componentName.includes('.components.')
    ))
    .forEach((componentName) => {
      warnings.push({
        message: `Component \`${componentName}\` is defined in components object but not used deterministically in the sequence`,
        instancePath: '/components/',
        params: { action: 'Remove the component from the components object or add it to the sequence' },
        category: 'unused-component',
      });
    });

  // Verify skip blocks are well defined
  const missingSkipTargets: string[] = [];
  verifyStudySkip(studyConfig.sequence, missingSkipTargets, errors, warnings);
  missingSkipTargets.forEach((skipTarget) => {
    errors.push({
      message: `Skip target \`${skipTarget}\` does not occur after the skip block it is used in`,
      instancePath: '/sequence/',
      params: { action: 'Add the target to the sequence after the skip block' },
      category: 'skip-validation',
    });
  });

  // Verify that paths to React components exist under the correct base directory

  for (const [name, component] of Object.entries(studyConfig.baseComponents ?? {})) {
    verifyReactComponent(`/baseComponents/${name}/path`, component, errors);
    verifyWebsiteComponent(`/baseComponents/${name}/path`, component, warnings);
  }

  for (const [name, component] of Object.entries(studyConfig.components ?? {})) {
    const mergedComponent = studyComponentToIndividualComponent(component, studyConfig);
    verifyWebsiteComponent(`/components/${name}/path`, mergedComponent, warnings);
    if ('path' in component) {
      verifyReactComponent(`/components/${name}/path`, mergedComponent, errors);
    } else {
      // Path is inherited and will be verified on the base component
    }
  }

  return { errors, warnings };
}

export async function parseStudyConfig(fileData: string): Promise<ParsedConfig<StudyConfig>> {
  const studyValidate = getStudyValidate();
  let validatedData = false;
  let data: StudyConfig | undefined;

  try {
    // Try JSON parse first
    data = JSON.parse(fileData);
    validatedData = studyValidate(data) as boolean;
  } catch {
    // Try yaml parse. The parser is only downloaded for configs that are not JSON;
    // a failed download propagates so the caller can offer a reload.
    const { parseDocument } = await loadYaml();
    try {
      data = parseDocument(fileData).toJSON() as StudyConfig;
      validatedData = studyValidate(data) as boolean;
    } catch (e) {
      console.error('Error parsing study config file:', e);
      validatedData = false;
    }
  }

  let errors: ParserErrorWarning[] = (studyValidate.errors || []).map((e) => ({
    message: e.message || 'Validation error',
    instancePath: (e.instancePath as string) || '',
    params: (e.params as object) || {},
    category: 'invalid-config',
  }));
  let warnings: ParserErrorWarning[] = [];
  const gradingWarnings: ParserErrorWarning[] = [];

  // We can only run our custom validator if the schema validation passes
  if (validatedData && data) {
    if (data.uiConfig.requireEntireScreen && !data.uiConfig.recordScreen) {
      errors.push({
        message: 'requireEntireScreen requires uiConfig.recordScreen to be true',
        instancePath: '/uiConfig/requireEntireScreen',
        params: {},
        category: 'invalid-config',
      });
    }
    const importedLibraries = data.importedLibraries || [];
    const importedLibrariesData = await loadLibrariesParseNamespace(importedLibraries, errors, warnings);

    // Add the imported libraries to the components object and baseComponents object
    Object.values(importedLibrariesData).forEach((libraryData) => {
      data.components = { ...data.components, ...libraryData.components };
      data.baseComponents = { ...data.baseComponents, ...libraryData.components };
    });

    // Expand .co. macro to .components. in baseComponent references (after merging library components)
    Object.values(data.components).forEach((component) => {
      if (component && typeof component === 'object' && 'baseComponent' in component && typeof component.baseComponent === 'string' && component.baseComponent.includes('.co.')) {
        component.baseComponent = component.baseComponent.replace('.co.', '.components.');
      }
    });

    // Expand the imported sequences to use the correct component names
    data.sequence = expandLibrarySequences(data.sequence, importedLibrariesData, errors);
    const participantParameterNames = validateBetweenSubjects(data, warnings, errors);
    const factorGradingChecks: { component: IndividualComponent; base: string; block: string }[] = [];
    const factorScorerPaths = new Set<string>();
    const compiledFactors = compileFactorBlocks(data.sequence, data, errors, warnings, (component, base, block) => {
      const rulesWithTokens = component.correctAnswer?.filter(hasUnresolvedNumericalAnswer);
      if (!rulesWithTokens?.length) return;
      factorGradingChecks.push({ component, base, block });
      component.response?.forEach((response) => {
        if (response.type === 'numerical' && response.path && rulesWithTokens.some(({ id }) => id === response.id)) {
          factorScorerPaths.add(response.path);
        }
      });
    });
    data.sequence = compiledFactors.sequence;
    data.components = { ...data.components, ...compiledFactors.components };

    // `visibleIf: isCorrect` checks need to know whether a response's module
    // exports a scorer. Study code loads on demand, so load response modules,
    // usually small scorers, for the few configs that use the comparison.
    const responseModulePaths = JSON.stringify(data).includes('"isCorrect"') ? collectResponseModulePaths(data) : new Set<string>();
    if (responseModulePaths.size || factorScorerPaths.size) {
      await preloadStudyModules([...responseModulePaths, ...factorScorerPaths]);
    }
    // Keep historical sessions loadable. The route guard blocks affected live trials.
    factorGradingChecks.forEach(({ component, base, block }) => {
      validateFactorCorrectAnswers(component, base, block, participantParameterNames, gradingWarnings);
    });

    const { errors: parserErrors, warnings: parserWarnings } = verifyStudyConfig(data, importedLibrariesData);
    errors = [...errors, ...parserErrors];
    warnings = [...warnings, ...parserWarnings];
  } else {
    errors = [...errors, {
      message: 'There was an issue validating your config file',
      instancePath: 'root',
      params: { action: 'Fix the errors in your file or make sure the global config references the right file path' },
      category: 'invalid-config',
    }];
  }

  const config: ParsedConfig<StudyConfig> = { ...data as StudyConfig, errors, warnings };
  // Diagnostics from this check must not change the stored config or its hash.
  if (gradingWarnings.length) Object.defineProperty(config, 'gradingWarnings', { value: gradingWarnings });
  return config;
}
