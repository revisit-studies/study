import {
  Anchor, AppShell, Badge, Box, Button, Card, Container, Flex, Grid, Image, MultiSelect, Popover, Select, SimpleGrid, Skeleton, TableOfContents, Text, Title, Tooltip,
  useComputedColorScheme, VisuallyHidden,
} from '@mantine/core';
import { useReducedMotion } from '@mantine/hooks';
import {
  IconAlertTriangle, IconBan, IconBrandFirebase, IconBrandGithub, IconBrandSupabase, IconCamera, IconChartHistogram, IconCheck, IconCopy, IconDatabase, IconDeviceDesktop, IconGraph, IconGraphOff, IconListCheck, IconMicrophone, IconSchema, IconSchemaOff,
} from '@tabler/icons-react';
import {
  MouseEvent as ReactMouseEvent, ReactElement, ReactNode, useEffect, useMemo, useState,
} from 'react';
import { useLocation, useSearchParams } from 'react-router';
import {
  GlobalConfig, ParsedConfig, StudyConfig,
} from '../parser/types';
import { sanitizeStringForUrl } from '../utils/sanitizeStringForUrl';
import { PREFIX } from '../utils/Prefix';
import { getRevisitWordmarkUrl } from '../utils/studyLogo';
import { ErrorLoadingConfig } from './ErrorLoadingConfig';
import { ReactMarkdownWrapper } from './ReactMarkdownWrapper';
import { ParticipantStatusBadges } from '../analysis/interface/ParticipantStatusBadges';
import { countParticipantStatuses, getSequenceAssignmentStatus, ParticipantStatusCounts } from '../storage/participantStatus';
import { useStorageEngine } from '../storage/storageEngineHooks';
import {
  getConfigConditionKeys, isStageParticipantLimitEnabled, StageData, StudyModes,
} from '../storage/engines/types';
import { ParticipantLimitSummary, summarizeParticipantLimits } from '../utils/participantLimits';
import { getConditionParticipantCounts, getSequenceConditions } from '../utils/handleConditionLogic';
import { useStudyRecordings } from '../utils/useStudyRecordings';
import { useDeviceRules } from '../utils/useDeviceRules';
import { getUnmetDeviceRestrictionLines, getUnmetDeviceRestrictionTooltip } from './interface/DeviceRestrictionString';
import { getStaticAssetByPath } from '../utils/getStaticAsset';
import { AppHeader } from '../analysis/interface/AppHeader';
import classes from './ConfigSwitcher.module.css';
import { isTabVisible, useLandingPreferences } from '../utils/landingPreferences';
import { useStudyStorageReady } from './StartupContext';
import { getBetweenSubjectsUrlOptions } from '../utils/betweenSubjectsUrl';

const DEFAULT_TAB_LABEL = 'Studies';
const STUDY_FULL_STATUS = 'Reached Participant Limit, Study Full';

/** Returns a synthetic option value that cannot collide with any real condition ID. */
export function getDefaultConditionOptionValue(conditions: string[]) {
  let value = '__revisit_all_conditions__';
  while (conditions.includes(value)) value += '_';
  return value;
}

/** Access modes as read for the landing page, including the study's stage data when it has any. */
type LandingStudyModes = StudyModes & { stage?: StageData };

// Breakpoints are container queries, so the number of card columns follows the
// width of the study column rather than the window.
const STUDY_GRID_COLS = { base: 1, '640px': 2, '1200px': 3 };

/** Loads the optional landing-page introduction Markdown referenced by the global config. */
function useIntroduction(introductionPath: string | undefined) {
  const [introduction, setIntroduction] = useState<{ path: string; text: string | null } | null>(null);

  useEffect(() => {
    if (!introductionPath) return undefined;
    let isCancelled = false;
    const url = /^https?:\/\//.test(introductionPath) ? introductionPath : `${PREFIX}${introductionPath}`;
    getStaticAssetByPath(url).then((text) => {
      if (isCancelled) return;
      if (text === undefined) console.error(`Landing page introduction not found at ${introductionPath}`);
      setIntroduction({ path: introductionPath, text: text ?? null });
    }).catch((error) => {
      console.error('Failed to load landing page introduction:', error);
      if (!isCancelled) setIntroduction({ path: introductionPath, text: null });
    });
    return () => { isCancelled = true; };
  }, [introductionPath]);

  if (!introductionPath) return { enabled: false, loading: false, text: null };
  // Ignore results that belong to a previous path while the new one loads.
  const current = introduction?.path === introductionPath ? introduction : null;
  return { enabled: true, loading: current === null, text: current?.text ?? null };
}

/** Mirrors the layout of `ValidStudyCard` (thumbnail, title, description, actions, status footer) so cards replace it in place. */
function StudyCardSkeleton() {
  return (
    <Card shadow="sm" radius="md" padding="sm" h="100%" withBorder>
      <Card.Section h={140}>
        <Skeleton height="100%" radius={0} />
      </Card.Section>
      <Skeleton height={16} width="60%" mt={16} mb={4} />
      {[100, 100, 100, 70].map((width, index) => (
        <Skeleton key={index} height={12} width={`${width}%`} mt={10} />
      ))}
      <Flex gap={6} mt="auto" pt="sm">
        <Skeleton height={30} radius="sm" flex={1} />
        <Skeleton height={30} radius="sm" flex={1} />
      </Flex>
      <Card.Section
        mt="sm"
        px="sm"
        py={6}
        style={{ borderTop: '1px solid var(--mantine-color-default-border)' }}
      >
        <Skeleton height={12} width={120} my={4} />
      </Card.Section>
    </Card>
  );
}

/**
 * Reserves exactly the space of content known before studies load (such as a description from the global
 * config, which wraps differently at each width), while hiding it from view, focus and assistive technology.
 */
function TextPlaceholder({ children }: { children: ReactNode }) {
  return (
    <Skeleton visible>
      <Box style={{ visibility: 'hidden' }}>{children}</Box>
    </Skeleton>
  );
}

function decodeHashAnchor(hash: string) {
  try {
    return decodeURIComponent(hash);
  } catch {
    return hash;
  }
}

/** A clickable badge summarizing config issues that opens the full list in a popover. */
function CardIssueBadge({ issues, type }: { issues: ParsedConfig<StudyConfig>['warnings']; type: 'error' | 'warning' }) {
  const noun = type === 'error' ? 'error' : 'warning';
  const label = `${issues.length} ${noun}${issues.length === 1 ? '' : 's'}`;

  return (
    <Popover width={420} position="bottom-end" withArrow shadow="md" withinPortal>
      <Popover.Target>
        <Badge
          component="button"
          type="button"
          color={type === 'error' ? 'red.9' : 'orange.6'}
          variant="filled"
          autoContrast
          size="sm"
          aria-label={`Show ${label}`}
          leftSection={<IconAlertTriangle size={12} aria-hidden />}
          style={{ cursor: 'pointer', flexShrink: 0 }}
        >
          {label}
        </Badge>
      </Popover.Target>
      <Popover.Dropdown p="xs" mah={400} style={{ overflowY: 'auto', maxWidth: 'calc(100vw - 16px)' }}>
        <ErrorLoadingConfig issues={issues} type={type} collapsible={false} />
      </Popover.Dropdown>
    </Popover>
  );
}

/** One study-setting icon: the tooltip shows its meaning on hover, and screen readers read the same text. */
function StatusIcon({ label, tooltip, children }: { label: string; tooltip?: string; children: ReactElement }) {
  return (
    <Tooltip label={tooltip ?? label} withinPortal position="bottom" multiline={!!tooltip} style={tooltip ? { whiteSpace: 'pre-line' } : undefined}>
      <Box component="span" role="listitem" display="inline-flex">
        {children}
        <VisuallyHidden>{label}</VisuallyHidden>
      </Box>
    </Tooltip>
  );
}

function ValidStudyCard({
  configName,
  config,
  url,
  sourcePath,
  modes,
  canViewAnalytics,
}: {
  configName: string;
  config: ParsedConfig<StudyConfig>;
  url: string;
  sourcePath: string;
  modes: LandingStudyModes | null;
  canViewAnalytics: boolean;
}) {
  const { storageEngine } = useStorageEngine();
  const colorMode = useComputedColorScheme('light');

  const conditions = useMemo(() => getSequenceConditions(config.sequence), [config.sequence]);
  const defaultConditionOptionValue = useMemo(() => getDefaultConditionOptionValue(conditions), [conditions]);

  // `currentStage` is a name-and-color snapshot, so resolve the full stage from `allStages` the way admission does.
  const stageData = modes?.stage;
  const currentStage = useMemo(() => (stageData
    ? stageData.allStages.find((stage) => stage.stageName === stageData.currentStage.stageName) ?? stageData.currentStage
    : undefined), [stageData]);
  const [participantSummary, setParticipantSummary] = useState<{
    status: ParticipantStatusCounts;
    limits: ParticipantLimitSummary | null;
    conditionCounts: Record<string, number>;
  } | null>();

  useEffect(() => {
    setParticipantSummary(undefined);
    if (!storageEngine) return undefined;
    let isCancelled = false;
    storageEngine.getAllSequenceAssignments(configName).then((history) => {
      if (isCancelled) return;
      const limitEnabled = !!currentStage && isStageParticipantLimitEnabled(currentStage);
      const conditionKeys = limitEnabled && config.betweenSubjects?.length ? getConfigConditionKeys(config) : [];
      // Share one download, and retain only aggregates instead of the full participant history.
      setParticipantSummary({
        status: countParticipantStatuses(history, getSequenceAssignmentStatus),
        limits: limitEnabled ? summarizeParticipantLimits(currentStage, history, conditionKeys) : null,
        conditionCounts: canViewAnalytics && conditions.length > 0 ? getConditionParticipantCounts(history) : {},
      });
    }).catch((error) => {
      if (isCancelled) return;
      setParticipantSummary(null);
      console.error('Failed to load participant counts:', error);
    });
    return () => { isCancelled = true; };
  }, [canViewAnalytics, conditions, config, configName, currentStage, storageEngine]);

  const studyStatus = participantSummary?.status;
  const participantLimits = participantSummary?.limits;

  const currentMode = useMemo(() => {
    if (!modes) return 'Unknown';
    if (!modes.dataCollectionEnabled) return 'Data Collection Disabled';
    if (participantSummary === undefined) return 'Loading study status…';
    if (participantSummary === null) return 'Study status unavailable';
    if (participantSummary.limits?.full) return STUDY_FULL_STATUS;
    const { inProgress, completed, completedLate } = participantSummary.status;
    return inProgress || completed || completedLate ? 'Collecting Data' : 'Ready to Collect Data';
  }, [modes, participantSummary]);
  const { hasAudioRecording, hasScreenRecording, hasWebcamRecording } = useStudyRecordings(config);
  const {
    isBrowserAllowed,
    isDeviceAllowed,
    isInputAllowed,
    isDisplayAllowed,
  } = useDeviceRules(config.studyRules);
  const unmetRestrictions = useMemo(() => getUnmetDeviceRestrictionLines(config.studyRules, {
    isBrowserAllowed,
    isDeviceAllowed,
    isInputAllowed,
    isDisplayAllowed,
  }), [config.studyRules, isBrowserAllowed, isDeviceAllowed, isDisplayAllowed, isInputAllowed]);
  const restrictionsTooltip = useMemo(() => getUnmetDeviceRestrictionTooltip(config.studyRules, {
    isBrowserAllowed,
    isDeviceAllowed,
    isInputAllowed,
    isDisplayAllowed,
  }), [config.studyRules, isBrowserAllowed, isDeviceAllowed, isDisplayAllowed, isInputAllowed]);

  const [selectedConditions, setSelectedConditions] = useState<string[]>([]);
  const [selectedFactors, setSelectedFactors] = useState(new Map<string, string>());
  const factorOptions = useMemo(() => getBetweenSubjectsUrlOptions(config), [config]);
  const factorLinks = useMemo(() => {
    if (!factorOptions.length) return [];
    const combinations = factorOptions.reduce<[string, string][][]>((rows, { name, options }) => (
      rows.flatMap((row) => options.map(({ value }): [string, string][] => [...row, [name, value]]))
    ), [[]]);
    return combinations.map((row) => ({
      query: new URLSearchParams(row).toString(),
      label: row.map(([name, value]) => `${name}=${value}`).join(', '),
    }));
  }, [factorOptions]);
  const [copyResult, setCopyResult] = useState<{
    description: string;
    link: string;
    status: 'pending' | 'copied' | 'failed';
  } | null>(null);
  useEffect(() => {
    if (!copyResult || copyResult.status === 'pending') return undefined;
    const timer = window.setTimeout(() => setCopyResult(null), 2000);
    return () => window.clearTimeout(timer);
  }, [copyResult]);

  async function copyStudyLink(description: string, link: string) {
    const request = { description, link, status: 'pending' as const };
    setCopyResult(request);
    let status: 'copied' | 'failed';
    try {
      await navigator.clipboard.writeText(link);
      status = 'copied';
    } catch {
      status = 'failed';
    }
    // A slower clipboard request must never announce the outcome of a newer one.
    setCopyResult((current) => (current === request ? { description, link, status } : current));
  }

  const conditionParticipantCounts = participantSummary?.conditionCounts;

  const conditionOptions = useMemo(() => (
    [
      { value: defaultConditionOptionValue, label: 'All conditions' },
      ...conditions.map((condition) => {
        const count = conditionParticipantCounts?.[condition] ?? 0;
        return {
          value: condition,
          label: canViewAnalytics && conditionParticipantCounts ? `${condition} (${count} participant${count === 1 ? '' : 's'})` : condition,
        };
      }),
    ]
  ), [conditions, conditionParticipantCounts, canViewAnalytics, defaultConditionOptionValue]);

  const studyQuery = [
    selectedConditions.length ? `condition=${selectedConditions.map(encodeURIComponent).join(',')}` : '',
    new URLSearchParams([...selectedFactors]).toString(),
  ].filter(Boolean).join('&');
  const studyHref = `${PREFIX}${url}${studyQuery ? `?${studyQuery}` : ''}`;
  const studyLinks = [
    {
      title: 'Condition links (select to copy)',
      links: conditions.map((condition) => ({
        query: new URLSearchParams({ condition }).toString(),
        label: condition,
        description: `condition ${condition}`,
      })),
    },
    {
      title: 'Factor links (select to copy)',
      links: factorLinks.map(({ query, label }) => ({ query, label, description: `factor values ${label}` })),
    },
  ];

  const warnings = [...config.warnings, ...(config.gradingWarnings ?? [])];
  const showWarnings = canViewAnalytics && warnings.length > 0;
  const isFull = currentMode === STUDY_FULL_STATUS;
  // Card-level alerts shown in the top-right corner.
  const alertBadges = (isFull || showWarnings) && (
    <Flex gap={6} wrap="wrap" justify="flex-end">
      {isFull && (
        <Tooltip label="This study reached its participant limit, so no new participants can join." withinPortal multiline w={240}>
          <Badge color="orange.6" variant="filled" autoContrast size="sm" leftSection={<IconAlertTriangle size={12} aria-hidden />}>
            Study full
          </Badge>
        </Tooltip>
      )}
      {showWarnings && <CardIssueBadge issues={warnings} type="warning" />}
    </Flex>
  );
  const { thumbnail } = config.studyMetadata;
  const thumbnailSrc = thumbnail
    ? (/^https?:\/\//.test(thumbnail) ? thumbnail : `${PREFIX}${thumbnail}`)
    : getRevisitWordmarkUrl(colorMode);

  return (
    <Card key={configName} shadow="sm" radius="md" padding="sm" h="100%" withBorder>
      {/* Center the configured thumbnail or default ReVISit logo in the gray header. */}
      {thumbnailSrc && (
        <Card.Section h={140} pos="relative" style={{ backgroundColor: 'light-dark(var(--mantine-color-gray-2), var(--mantine-color-dark-7))' }}>
          {/* Decorative: the study title beside it names the card. */}
          <Image
            src={thumbnailSrc}
            alt=""
            h="100%"
            w="100%"
            fit="contain"
          />
          {alertBadges && (
            <Box pos="absolute" top={8} right={8}>
              {alertBadges}
            </Box>
          )}
        </Card.Section>
      )}
      <Flex justify="space-between" align="flex-start" gap="xs" mt={thumbnailSrc ? 'sm' : 0}>
        <Text fw="bold" lineClamp={2} title={config.studyMetadata.title}>
          {config.studyMetadata.title}
          <Tooltip label="View source on GitHub" withinPortal>
            <Anchor
              href={`${import.meta.env.VITE_REPO_URL}${sourcePath}`}
              target="_blank"
              rel="noopener noreferrer"
              aria-label="View source on GitHub"
              c="dimmed"
              ml={6}
              style={{ verticalAlign: 'middle', display: 'inline-flex' }}
            >
              <IconBrandGithub size={16} aria-hidden />
            </Anchor>
          </Tooltip>
        </Text>
        <Flex gap={6} pt={4} align="center" style={{ flexShrink: 0 }}>
          {!thumbnailSrc && alertBadges}
          <Flex gap={6} role="list" aria-label="Study settings">
            {hasAudioRecording && (
              <StatusIcon label="Audio recording enabled"><IconMicrophone size={16} color="var(--mantine-color-orange-text)" aria-hidden /></StatusIcon>
            )}
            {hasScreenRecording && (
              <StatusIcon label="Screen recording enabled"><IconDeviceDesktop size={16} color="var(--mantine-color-orange-text)" aria-hidden /></StatusIcon>
            )}
            {hasWebcamRecording && (
              <StatusIcon label="Webcam recording enabled"><IconCamera size={16} color="var(--mantine-color-orange-text)" aria-hidden /></StatusIcon>
            )}
            {modes?.developmentModeEnabled
              ? <StatusIcon label="Development mode enabled"><IconSchema size={16} color="var(--mantine-color-green-text)" aria-hidden /></StatusIcon>
              : <StatusIcon label="Development mode disabled"><IconSchemaOff size={16} color="var(--mantine-color-red-text)" aria-hidden /></StatusIcon>}
            {modes?.dataSharingEnabled
              ? <StatusIcon label="Data sharing enabled"><IconGraph size={16} color="var(--mantine-color-green-text)" aria-hidden /></StatusIcon>
              : <StatusIcon label="Data sharing disabled"><IconGraphOff size={16} color="var(--mantine-color-red-text)" aria-hidden /></StatusIcon>}
            {storageEngine?.getEngine() === 'localStorage'
              ? <StatusIcon label="Local storage enabled"><IconDatabase size={16} color="var(--mantine-color-green-text)" aria-hidden /></StatusIcon>
              : storageEngine?.getEngine() === 'firebase'
                ? <StatusIcon label="Firebase enabled"><IconBrandFirebase size={16} color="var(--mantine-color-green-text)" aria-hidden /></StatusIcon>
                : storageEngine?.getEngine() === 'supabase'
                  ? <StatusIcon label="Supabase enabled"><IconBrandSupabase size={16} color="var(--mantine-color-green-text)" aria-hidden /></StatusIcon>
                  : <StatusIcon label="Unknown storage engine enabled"><IconDatabase size={16} color="var(--mantine-color-red-text)" aria-hidden /></StatusIcon>}
            {unmetRestrictions.length > 0 && (
              <StatusIcon label={`Device requirements not met: ${unmetRestrictions.join('; ')}`} tooltip={restrictionsTooltip}>
                <IconBan size={16} color="var(--mantine-color-red-text)" aria-hidden />
              </StatusIcon>
            )}
          </Flex>
        </Flex>
      </Flex>
      <Text size="sm" component="div" mt={4} mb="xs">
        <ReactMarkdownWrapper text={config.studyMetadata.description} inline linkTarget="_blank" />
      </Text>

      {participantLimits && (
        <Box mb="xs">
          <Text size="xs" fw={500}>
            {`Participant limit: ${participantLimits.maxParticipants}`}
            {canViewAnalytics && (
              <Text span size="xs" c="dimmed">{` · ${participantLimits.enrolled} enrolled (${participantLimits.completed} completed)`}</Text>
            )}
          </Text>
          {participantLimits.conditions.map((condition) => (
            <Text key={condition.key} size="xs" c="dimmed">
              {`Condition ${condition.label}: `}
              {condition.enabled ? `limit ${condition.target}` : 'disabled'}
              {canViewAnalytics && condition.enabled ? ` · ${condition.enrolled} enrolled (${condition.completed} completed)` : ''}
            </Text>
          ))}
        </Box>
      )}

      <Box mt="auto" />

      {studyLinks.filter(({ links }) => links.length > 0).map(({ title, links }) => (
        <Flex key={title} direction="column" gap={4} mt="sm">
          <Text size="xs" fw={500} c="dimmed">{title}</Text>
          <Flex direction="row" align="center" gap={6} wrap="wrap">
            {links.map(({ query, label, description }) => {
              const link = new URL(`${PREFIX}${url}?${query}`, window.location.origin).toString();
              const copied = copyResult?.status === 'copied' && copyResult.link === link;
              return (
                <Tooltip key={query} label={copied ? 'Copied!' : 'Copy URL'}>
                  <Badge
                    component="button"
                    type="button"
                    size="xs"
                    variant="light"
                    aria-label={`Copy study link for ${description}`}
                    rightSection={copied ? <IconCheck size={12} aria-hidden /> : <IconCopy size={12} aria-hidden />}
                    onClick={() => copyStudyLink(description, link)}
                    style={{ cursor: 'pointer' }}
                  >
                    {label}
                  </Badge>
                </Tooltip>
              );
            })}
          </Flex>
        </Flex>
      ))}
      {(conditions.length > 0 || factorLinks.length > 0) && (
        <VisuallyHidden role="status">
          {copyResult && copyResult.status !== 'pending' && `${copyResult.status === 'copied' ? 'Copied' : 'Could not copy'} study link for ${copyResult.description}`}
        </VisuallyHidden>
      )}

      <Flex gap={6} wrap="wrap" mt="sm">
        {canViewAnalytics && (
          <Button
            component="a"
            href={`${PREFIX}analysis/stats/${url}`}
            size="xs"
            px={8}
            flex="1 0 max-content"
            variant="default"
            leftSection={<IconChartHistogram size={19} aria-hidden />}
          >
            Analyze & Manage
          </Button>
        )}
        {conditions.length > 0 && (
          <MultiSelect
            data={conditionOptions}
            value={selectedConditions.length > 0 ? selectedConditions : [defaultConditionOptionValue]}
            onChange={(value) => {
              if (value.includes(defaultConditionOptionValue)) {
                setSelectedConditions(selectedConditions.length === 0
                  ? value.filter((condition) => condition !== defaultConditionOptionValue)
                  : []);
              } else {
                setSelectedConditions(value);
              }
            }}
            aria-label="Study conditions"
            size="xs"
            flex="1 1 8.5rem"
            miw={0}
          />
        )}
        {factorOptions.map(({ name, options }) => (
          <Select
            key={name}
            aria-label={`Study factor ${name}`}
            placeholder={`Any ${name}`}
            data={options.map(({ value }) => value)}
            value={selectedFactors.get(name) ?? null}
            onChange={(value) => setSelectedFactors((current) => {
              const next = new Map(current);
              if (value === null) next.delete(name);
              else next.set(name, value);
              return next;
            })}
            clearable
            clearButtonProps={{ 'aria-label': `Clear study factor ${name}` }}
            size="xs"
            flex="1 1 8.5rem"
            miw={0}
          />
        ))}
        <Button component="a" href={studyHref} size="xs" px={8} flex="1 0 max-content" leftSection={<IconListCheck size={19} aria-hidden />}>
          Go to Study
        </Button>
      </Flex>
      <Card.Section
        mt="sm"
        px="sm"
        py={6}
        // Neutral on purpose: status is conveyed by text so it doesn't compete with the colored icons.
        style={{
          borderTop: '1px solid var(--mantine-color-default-border)',
          backgroundColor: 'light-dark(var(--mantine-color-gray-1), var(--mantine-color-dark-5))',
        }}
      >
        <Flex gap="xs" wrap="wrap" align="center" justify="space-between">
          {isFull ? (
            <Flex align="center" gap={4}>
              <IconAlertTriangle size={12} color="var(--mantine-color-orange-text)" aria-hidden />
              <Text size="xs" fw={600}>{currentMode}</Text>
            </Flex>
          ) : (
            <Text size="xs" fw={600} c="dimmed">{currentMode}</Text>
          )}
          {canViewAnalytics && studyStatus && (
          <ParticipantStatusBadges
            completed={studyStatus.completed}
            inProgress={studyStatus.inProgress}
            rejected={studyStatus.rejected}
            timedOut={studyStatus.timedOut}
            completedLate={studyStatus.completedLate}
            // Turning auto-timeout off does not clear earlier timeouts, and those
            // participants are not counted in any other badge.
            showTimeoutStatuses={
              modes?.autoTimeoutMinutes !== undefined
              || studyStatus.timedOut > 0
              || studyStatus.completedLate > 0
            }
          />
          )}
        </Flex>
      </Card.Section>
    </Card>
  );
}

function StudyCard({
  configName,
  config,
  url,
  sourcePath,
  modes,
}: {
  configName: string;
  config: ParsedConfig<StudyConfig>;
  url: string;
  sourcePath: string;
  modes: LandingStudyModes | null;
}) {
  const canViewAnalytics = !!modes?.dataSharingEnabled;

  if (config.errors.length > 0) {
    const warnings = [...config.warnings, ...(config.gradingWarnings ?? [])];
    return (
      <Card key={configName} shadow="sm" radius="md" padding="sm" h="100%" withBorder>
        <Flex justify="space-between" align="flex-start" gap="xs">
          <Text size="md" fw="bold">{configName}</Text>
          {canViewAnalytics && (
            <Flex gap={6} wrap="wrap" justify="flex-end">
              <CardIssueBadge issues={config.errors} type="error" />
              {warnings.length > 0 && <CardIssueBadge issues={warnings} type="warning" />}
            </Flex>
          )}
        </Flex>
        <Text size="sm" mt="xs" fw={500} c="red">
          This study can&apos;t be used right now.
        </Text>
        <Text size="sm" c="dimmed">
          Its config has errors that stop it from loading, so it can&apos;t be started or analyzed until they are fixed.
          {canViewAnalytics ? ' Select the error badge for details.' : ''}
        </Text>
      </Card>
    );
  }

  return <ValidStudyCard configName={configName} config={config} url={url} sourcePath={sourcePath} modes={modes} canViewAnalytics={canViewAnalytics} />;
}

function StudyCards({
  configNames,
  studyConfigs,
  modesByConfig,
  configSources,
}: {
  configNames: string[];
  studyConfigs: Record<string, ParsedConfig<StudyConfig> | null>;
  modesByConfig: Record<string, LandingStudyModes | null>;
  configSources: GlobalConfig['configs'];
}) {
  return (
    <SimpleGrid type="container" cols={STUDY_GRID_COLS} spacing="sm" verticalSpacing="sm" mt="sm">
      {configNames.map((configName) => {
        const config = studyConfigs[configName];
        if (!config) {
          return null;
        }
        const url = sanitizeStringForUrl(configName);
        return <StudyCard key={configName} configName={configName} config={config} url={url} sourcePath={configSources[configName].path.replace(/\/?[^/]+$/, '')} modes={modesByConfig[configName] ?? null} />;
      })}
    </SimpleGrid>
  );
}

export const OTHER_GROUP_LABEL = 'Other';

type TabGroup = NonNullable<NonNullable<GlobalConfig['tabs']>[number]['groups']>[number];

/**
 * Splits a tab's studies into its configured groups (in group order, keeping configsList order within a group).
 * Ungrouped studies collect in a trailing "Other" group, and empty groups are dropped.
 */
export function groupConfigNames(groups: TabGroup[], configNames: string[], configs: GlobalConfig['configs']) {
  const known = new Set(groups.map(({ label }) => label));
  const hasOtherGroup = known.has(OTHER_GROUP_LABEL);
  const sections = groups.map((group) => ({
    ...group,
    configNames: configNames.filter((configName) => (
      configs[configName].group === group.label
      || (group.label === OTHER_GROUP_LABEL && !configs[configName].group)
    )),
  }));
  const ungrouped = hasOtherGroup ? [] : configNames.filter((configName) => !known.has(configs[configName].group ?? ''));
  return [...sections, ...(hasOtherGroup ? [] : [{ label: OTHER_GROUP_LABEL, configNames: ungrouped }])]
    .filter((section) => section.configNames.length > 0);
}

const NAV_SCROLL_MARGIN = 86;
const APP_HEADER_HEIGHT = 70;
/** Height reserved for a tab's pinned heading, so group sections scroll into view below it. */
const STICKY_TAB_HEADING_HEIGHT = 52;
/**
 * Page scroll padding while the landing page is shown, so keyboard focus and scrolled-to targets
 * land below both the app header and a pinned tab heading instead of behind them.
 */
export const LANDING_SCROLL_PADDING = APP_HEADER_HEIGHT + STICKY_TAB_HEADING_HEIGHT + 8;
// Section anchors add their scroll margin to the page padding, so subtract it to avoid a double offset.
const TAB_SECTION_SCROLL_MARGIN = APP_HEADER_HEIGHT - LANDING_SCROLL_PADDING;
const GROUP_SECTION_SCROLL_MARGIN = APP_HEADER_HEIGHT + STICKY_TAB_HEADING_HEIGHT + 16 - LANDING_SCROLL_PADDING;

/** Applies `LANDING_SCROLL_PADDING` to the page while mounted and restores the previous value afterwards. */
function useLandingScrollPadding() {
  useEffect(() => {
    const root = document.documentElement;
    const previous = root.style.scrollPaddingTop;
    root.style.scrollPaddingTop = `${LANDING_SCROLL_PADDING}px`;
    return () => { root.style.scrollPaddingTop = previous; };
  }, []);
}
/** Readable, URL-safe anchor text, e.g. `Example Studies` -> `example-studies`. */
export function slugify(text: string) {
  return text.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '') || 'section';
}
/** Anchor ids double as the URL hash, so navigating persists across refreshes and shared links. */
export const tabHeadingId = (label: string) => slugify(label);
const groupHeadingId = (tabLabel: string, label: string) => `${slugify(tabLabel)}--${slugify(label)}`;
const tabHeadingKey = (label: string) => JSON.stringify(['tab', label]);
const groupHeadingKey = (tabLabel: string, label: string) => JSON.stringify(['group', tabLabel, label]);

function getUniqueHeadingIds(globalConfig: GlobalConfig) {
  const ids = new Map<string, string>();
  const used = new Set<string>();
  const add = (key: string, base: string) => {
    let id = base;
    let suffix = 2;
    while (used.has(id) || used.has(`${id}-heading`)) {
      id = `${base}-${suffix}`;
      suffix += 1;
    }
    used.add(id);
    used.add(`${id}-heading`);
    ids.set(key, id);
  };

  const configuredTabs = globalConfig.tabs ?? [];
  const tabDefinitions = configuredTabs.some(({ label }) => label === DEFAULT_TAB_LABEL)
    ? configuredTabs
    : [...configuredTabs, { label: DEFAULT_TAB_LABEL }];

  tabDefinitions.forEach(({ label, groups }) => {
    add(tabHeadingKey(label), tabHeadingId(label));
    const groupLabels = groups?.map(({ label: groupLabel }) => groupLabel) ?? [];
    if (groupLabels.length > 0 && !groupLabels.includes(OTHER_GROUP_LABEL)) groupLabels.push(OTHER_GROUP_LABEL);
    groupLabels.forEach((sectionLabel) => {
      add(groupHeadingKey(label, sectionLabel), groupHeadingId(label, sectionLabel));
    });
  });

  return ids;
}

/** One linear list of every tab and, indented beneath it, its groups. Tracks and scrolls to their headings. */
function LandingNav({ navKey }: { navKey: string }) {
  const reduceMotion = useReducedMotion();
  return (
    <Box component="nav" aria-label="Study navigation">
      <Text size="xs" fw={700} tt="uppercase" mb="xs" c="dimmed">Contents</Text>
      <TableOfContents
        // Re-read the headings whenever the set of tabs or groups changes.
        key={navKey}
        variant="light"
        size="sm"
        radius="sm"
        // Indentation is applied per depth below, alongside the other hierarchy cues.
        depthOffset={0}
        scrollSpyOptions={{
          // Track the sections rather than their headings: a tab's heading is pinned while you scroll its
          // section, so its own position no longer says where you are.
          selector: '[data-landing-nav]',
          getDepth: (element) => Number(element.getAttribute('data-landing-nav')),
          getValue: (element) => element.getAttribute('data-landing-label') ?? '',
          offset: 100,
        }}
        getControlProps={({ data, active }) => {
          const isTab = data.depth === 1;
          // Mantine types controls as buttons; rendering them as links gives each entry a real, shareable anchor.
          const linkProps = { component: 'a', href: `#${data.id}` } as Record<string, string>;
          return {
            ...linkProps,
            onClick: (event: ReactMouseEvent) => {
              // Keep modified clicks (new tab/window, download) native; otherwise scroll and record the anchor.
              if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return;
              event.preventDefault();
              const node = data.getNode();
              node.scrollIntoView({ behavior: reduceMotion ? 'auto' : 'smooth', block: 'start' });
              window.history.replaceState(window.history.state, '', `#${data.id}`);
              // Follow the link with keyboard focus too, so the next Tab continues inside the section.
              (document.getElementById(`${data.id}-heading`) ?? node).focus({ preventScroll: true });
            },
            children: data.value,
            'aria-current': active ? 'location' : undefined,
            'data-nav-depth': data.depth,
            style: isTab
              ? { fontWeight: 700, marginTop: 'var(--mantine-spacing-sm)' }
              : {
                // Groups hang off their tab: smaller, indented, and joined by a guide line.
                fontSize: 'var(--mantine-font-size-xs)',
                marginLeft: 'var(--mantine-spacing-sm)',
                borderRadius: 0,
                borderLeft: `2px solid ${active ? 'var(--mantine-primary-color-filled)' : 'var(--mantine-color-default-border)'}`,
                color: active ? undefined : 'var(--mantine-color-dimmed)',
              },
          };
        }}
      />
    </Box>
  );
}

function GroupSections({
  tabLabel,
  sections,
  headingIds,
  studyConfigs,
  modesByConfig,
  configSources,
}: {
  tabLabel: string;
  sections: ReturnType<typeof groupConfigNames>;
  headingIds: Map<string, string>;
  studyConfigs: Record<string, ParsedConfig<StudyConfig> | null>;
  modesByConfig: Record<string, LandingStudyModes | null>;
  configSources: GlobalConfig['configs'];
}) {
  return sections.map(({ label, description, configNames }, index) => (
    <Box
      component="section"
      key={label}
      id={headingIds.get(groupHeadingKey(tabLabel, label))}
      aria-labelledby={`${headingIds.get(groupHeadingKey(tabLabel, label))}-heading`}
      data-landing-nav="2"
      data-landing-label={label}
      mt={index === 0 ? 'md' : 40}
      style={{ scrollMarginTop: GROUP_SECTION_SCROLL_MARGIN }}
    >
      <Title order={4} id={`${headingIds.get(groupHeadingKey(tabLabel, label))}-heading`} tabIndex={-1} className={classes.focusTarget}>
        {label}
      </Title>
      {description && (
        <Box mt={4} c="dimmed">
          <ReactMarkdownWrapper text={description} />
        </Box>
      )}
      <StudyCards configNames={configNames} studyConfigs={studyConfigs} modesByConfig={modesByConfig} configSources={configSources} />
    </Box>
  ));
}

type LandingTab = ReturnType<typeof buildLandingTabs>[number];

/** Arranges the given studies into the landing page's visible tabs and, where configured, their groups. */
function buildLandingTabs(
  globalConfig: GlobalConfig,
  configNames: string[],
  preferences: { showTutorials: boolean; showTests: boolean },
) {
  const configuredTabs = globalConfig.tabs ?? [];
  const tabDefinitions = configuredTabs.some(({ label }) => label === DEFAULT_TAB_LABEL)
    ? configuredTabs
    : [...configuredTabs, { label: DEFAULT_TAB_LABEL }];

  return tabDefinitions.filter(({ label }) => isTabVisible(label, preferences)).map((definition) => ({
    ...definition,
    configNames: configNames.filter((configName) => (
      (globalConfig.configs[configName]?.tab ?? DEFAULT_TAB_LABEL) === definition.label
    )),
  })).filter(({ configNames: tabConfigNames }) => tabConfigNames.length > 0).map((definition) => ({
    ...definition,
    sections: definition.groups?.length
      ? groupConfigNames(definition.groups, definition.configNames, globalConfig.configs)
      : null,
  }));
}

const getNavEntries = (tabs: LandingTab[]) => tabs.flatMap(({ label, sections }) => [label, ...(sections ?? []).map((section) => `${label}/${section.label}`)]);

/** The tab heading bar, which stays pinned below the app header while its section scrolls by. */
function TabHeadingBar({ children }: { children: ReactNode }) {
  return (
    <Box
      pos="sticky"
      top={APP_HEADER_HEIGHT}
      py="xs"
      style={{
        zIndex: 3,
        minHeight: STICKY_TAB_HEADING_HEIGHT,
        backgroundColor: 'var(--mantine-color-body)',
        borderBottom: '1px solid var(--mantine-color-default-border)',
      }}
    >
      {children}
    </Box>
  );
}

const MAX_SKELETON_CARDS = 3;

/**
 * Placeholder for the first tab while studies load. It follows the structure the tab is expected to
 * render with (heading, description, first group, card grid) so the loaded content replaces it in place.
 * Labels stay hidden because visibility settings may still remove the tab.
 */
function StudiesSkeleton({ tab }: { tab: LandingTab | undefined }) {
  const firstSection = tab?.sections?.[0];
  const cardCount = Math.min(firstSection?.configNames.length ?? tab?.configNames.length ?? 0, MAX_SKELETON_CARDS);
  return (
    <>
      <TabHeadingBar>
        <Text role="status" c="dimmed">Loading studies...</Text>
      </TabHeadingBar>
      {tab?.description && (
        <Box mt={4}>
          <TextPlaceholder><ReactMarkdownWrapper text={tab.description} /></TextPlaceholder>
        </Box>
      )}
      {firstSection && (
        <Box mt="md">
          <TextPlaceholder><Title order={4}>{firstSection.label}</Title></TextPlaceholder>
          {firstSection.description && (
            <Box mt={4}>
              <TextPlaceholder><ReactMarkdownWrapper text={firstSection.description} /></TextPlaceholder>
            </Box>
          )}
        </Box>
      )}
      {cardCount > 0 && (
        <SimpleGrid type="container" cols={STUDY_GRID_COLS} spacing="sm" verticalSpacing="sm" mt="sm" aria-hidden>
          {Array.from({ length: cardCount }, (_, index) => <StudyCardSkeleton key={index} />)}
        </SimpleGrid>
      )}
    </>
  );
}

/** Placeholder for the contents list, reserving its column while studies load. */
function LandingNavSkeleton() {
  return (
    <Box aria-hidden data-landing-nav-skeleton>
      <Text size="xs" fw={700} tt="uppercase" mb="xs" c="dimmed">Contents</Text>
      {[70, 55, 80, 60].map((width) => <Skeleton key={width} height={12} width={`${width}%`} mt="sm" mb={12} />)}
    </Box>
  );
}

export function ConfigSwitcher({
  globalConfig,
  studyConfigs,
}: {
  globalConfig: GlobalConfig;
  studyConfigs: Record<string, ParsedConfig<StudyConfig> | null>;
}) {
  const { storageEngine } = useStorageEngine();
  // The landing page renders before the global storage engine is selected so its skeleton shows right away.
  const storageReady = useStudyStorageReady();
  const { configsList } = globalConfig;

  const [studyVisibility, setStudyVisibility] = useState<Record<string, boolean>>({});
  const [modesByConfig, setModesByConfig] = useState<Record<string, LandingStudyModes | null>>({});
  const [modeLoadErrors, setModeLoadErrors] = useState<string[]>([]);
  const [isLoadingVisibility, setIsLoadingVisibility] = useState(true);

  useEffect(() => {
    let isCancelled = false;

    async function getVisibilitiesAndModes() {
      if (storageEngine === undefined || !storageReady) {
        setIsLoadingVisibility(true);
        return;
      }

      setIsLoadingVisibility(true);
      const visibility: Record<string, boolean> = {};
      const modesMap: Record<string, LandingStudyModes | null> = {};
      const failedConfigNames: string[] = [];
      await Promise.all(
        configsList.map(async (configName) => {
          if (storageEngine) {
            try {
              const [modes, hidden] = await Promise.all([
                storageEngine.getAccessModes(configName),
                storageEngine.getStudyHiddenFromLandingPage(configName),
              ]);
              visibility[configName] = !hidden;
              modesMap[configName] = modes;
            } catch (error) {
              failedConfigNames.push(configName);
              console.error(`Error loading settings for study ${configName}:`, error);
            }
          } else {
            modesMap[configName] = null;
          }
        }),
      );
      if (!isCancelled) {
        setStudyVisibility(visibility);
        setModesByConfig(modesMap);
        setModeLoadErrors(failedConfigNames);
        setIsLoadingVisibility(false);
      }
    }
    getVisibilitiesAndModes();

    return () => {
      isCancelled = true;
    };
  }, [configsList, storageEngine, storageReady]);

  const isLoadingStudyConfigs = useMemo(
    () => configsList.some((configName) => !(configName in studyConfigs)),
    [configsList, studyConfigs],
  );
  const isLoadingStudies = isLoadingVisibility || isLoadingStudyConfigs;
  const configsFiltered = useMemo(() => configsList.filter((configName) => studyVisibility[configName]), [configsList, studyVisibility]);

  const { showTutorials, showTests } = useLandingPreferences();
  const tabs = useMemo(
    () => buildLandingTabs(globalConfig, configsFiltered, { showTutorials, showTests }),
    [configsFiltered, globalConfig, showTests, showTutorials],
  );
  // Until visibility is known, lay the page out as if every study were shown, so the skeleton
  // reserves the same columns and widths as the loaded page. Hidden studies can still remove sections.
  const expectedTabs = useMemo(
    () => (isLoadingStudies ? buildLandingTabs(globalConfig, configsList, { showTutorials, showTests }) : tabs),
    [configsList, globalConfig, isLoadingStudies, showTests, showTutorials, tabs],
  );

  const headingIds = useMemo(() => getUniqueHeadingIds(globalConfig), [globalConfig]);
  const [searchParams] = useSearchParams();
  const requestedTab = searchParams.get('tab');
  // Restore the section in the URL hash once studies render; links that used to select a tab
  // (`?tab=`) scroll to that tab's section instead.
  const { hash } = useLocation();
  const introduction = useIntroduction(globalConfig.introductionPath);
  useEffect(() => {
    if (isLoadingStudies || introduction.loading) return;
    const anchor = hash ? decodeHashAnchor(hash.slice(1)) : requestedTab && headingIds.get(tabHeadingKey(requestedTab));
    if (anchor) document.getElementById(anchor)?.scrollIntoView({ block: 'start' });
  }, [hash, headingIds, introduction.loading, isLoadingStudies, requestedTab]);

  const navEntries = getNavEntries(tabs);
  const showNav = getNavEntries(expectedTabs).length > 1;

  useLandingScrollPadding();

  const studies = (
    <>
      {!isLoadingStudies && modeLoadErrors.length > 0 && (
        // Study names are logged to the console; listing them all here buries the page content.
        <Text c="dimmed" size="sm" role="alert" mb="md">
          {modeLoadErrors.length === 1 ? '1 study is' : `${modeLoadErrors.length} studies are`}
          {' '}
          hidden because study visibility could not be loaded. Check the storage connection and try again.
        </Text>
      )}
      <Flex gap="lg" align="flex-start">
        <Box style={{ flex: 1, minWidth: 0 }} aria-busy={isLoadingStudies || undefined}>
          {isLoadingStudies ? <StudiesSkeleton tab={expectedTabs[0]} /> : tabs.map(({
            label, description, sections, configNames,
          }, index) => (
            <Box
              component="section"
              key={label}
              id={headingIds.get(tabHeadingKey(label))}
              aria-labelledby={`${headingIds.get(tabHeadingKey(label))}-heading`}
              data-landing-nav="1"
              data-landing-label={label}
              mt={index === 0 ? 0 : 72}
              style={{ scrollMarginTop: TAB_SECTION_SCROLL_MARGIN }}
            >
              <TabHeadingBar>
                <Title order={3} id={`${headingIds.get(tabHeadingKey(label))}-heading`} tabIndex={-1} className={classes.focusTarget}>
                  {label}
                </Title>
              </TabHeadingBar>
              {description && (
                <Box mt={4} c="dimmed">
                  <ReactMarkdownWrapper text={description} />
                </Box>
              )}
              {sections ? (
                <GroupSections tabLabel={label} sections={sections} headingIds={headingIds} studyConfigs={studyConfigs} modesByConfig={modesByConfig} configSources={globalConfig.configs} />
              ) : (
                <StudyCards configNames={configNames} studyConfigs={studyConfigs} modesByConfig={modesByConfig} configSources={globalConfig.configs} />
              )}
            </Box>
          ))}
        </Box>
        {showNav && (
          <Box w={190} visibleFrom="md" pos="sticky" top={NAV_SCROLL_MARGIN} mah="calc(100vh - 102px)" style={{ flexShrink: 0, overflowY: 'auto' }}>
            {isLoadingStudies ? <LandingNavSkeleton /> : <LandingNav navKey={navEntries.join('|')} />}
          </Box>
        )}
      </Flex>

      {!isLoadingStudies && (
        <>
          {configsFiltered.length === 0 && modeLoadErrors.length === 0 && (
            <Text ta="center" mt="xl" c="dimmed">
              No studies found. Studies can be added in your
              {' '}
              <Text span ff="monospace">global.json</Text>
              .
              <br />
              Please refer to the
              {' '}
              <Anchor href="https://revisit.dev/docs/getting-started/your-first-study/" target="_blank">
                getting started guide
              </Anchor>
              {' '}
              for more details.
            </Text>
          )}
          {tabs.length === 0 && configsFiltered.length > 0 && modeLoadErrors.length === 0 && (
            <Text ta="center" mt="xl" c="dimmed">
              No studies are currently shown. Create your first study or enable some of the hidden studies to populate the corresponding sections.
            </Text>
          )}
        </>
      )}
    </>
  );

  const header = <AppHeader studyIds={configsList} />;

  const main = introduction.enabled ? (
    <AppShell.Main>
      <Container size={1680} px={0}>
        <Grid gap="xl">
          <Grid.Col span={{ base: 12, sm: 4, lg: 3 }}>
            <Box
              component="section"
              aria-label="Introduction"
              aria-busy={introduction.loading || undefined}
              className={classes.introduction}
              pos={{ sm: 'sticky' }}
              top={{ sm: 86 }}
              // Scroll within the column when the introduction is long.
              mah={{ sm: 'calc(100vh - 102px)' }}
              style={{ overflowY: 'auto' }}
            >
              {introduction.loading && (
                <>
                  <VisuallyHidden role="status">Loading introduction...</VisuallyHidden>
                  <Skeleton height={28} width="60%" mb="md" />
                  <Skeleton height={14} mb="xs" />
                  <Skeleton height={14} mb="xs" />
                  <Skeleton height={14} width="80%" />
                </>
              )}
              {!introduction.loading && introduction.text !== null && (
                <ReactMarkdownWrapper text={introduction.text} />
              )}
              {!introduction.loading && introduction.text === null && (
                <Text role="alert" c="dimmed">
                  Unable to load the introduction from
                  {' '}
                  <Text span ff="monospace">{globalConfig.introductionPath}</Text>
                  .
                </Text>
              )}
            </Box>
          </Grid.Col>
          <Grid.Col span={{ base: 12, sm: 8, lg: 9 }} display={introduction.loading ? { base: 'none', sm: 'block' } : undefined}>
            {studies}
          </Grid.Col>
        </Grid>
      </Container>
    </AppShell.Main>
  ) : (
    <AppShell.Main>
      {/* With neither an introduction nor navigation beside it, a narrower column keeps the cards centered. */}
      <Container size={showNav ? 1440 : 960} px={0}>
        {studies}
      </Container>
    </AppShell.Main>
  );

  return (
    <>
      {header}
      {main}
    </>
  );
}
