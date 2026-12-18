import {
  Stack, TextInput, Button, Group, Table, Text, ColorPicker, Loader, ActionIcon, NumberInput, Paper, Switch, ScrollArea,
  Title, Divider, SegmentedControl, Modal, Popover, Tooltip,
} from '@mantine/core';
import {
  type ComponentPropsWithRef, ReactNode, useCallback, useEffect, useMemo, useRef, useState,
} from 'react';
import isEqual from 'lodash.isequal';
import {
  IconCheck, IconQuestionMark, IconX,
} from '@tabler/icons-react';
import {
  MantineReactTable,
  useMantineReactTable,
  type MRT_ColumnDef as MrtColumnDef,
} from 'mantine-react-table';
import { useStorageEngine } from '../../../storage/storageEngineHooks';
import { FactorObject, FactorPrimitive, StudyConfig } from '../../../parser/types';
import { resolveBetweenSubjectsFactorLevels } from '../../../parser/libraryParser';
import { ParticipantDataWithStatus } from '../../../storage/types';
import { getParticipantDataStatus, statusConsumesCapacity } from '../../../storage/participantStatus';
import { getBetweenSubjectsCombinationKey, isStageParticipantLimitEnabled, StageInfo } from '../../../storage/engines/types';
import { getStageCombinationTargets } from '../../../storage/engines/utils/stageAllocation';
import { DISTINCT_COLOR_PALETTE, getDistinctColorShade } from '../../../utils/colors';
import { ParticipantTimeoutModal } from '../ParticipantTimeoutModal';
import { showNotification } from '../../../utils/notifications';

type BetweenSubjectsLevel = FactorPrimitive | FactorObject;

type BetweenSubjectsFactor = {
  factorName: string;
  levels: BetweenSubjectsLevel[];
};

type BetweenSubjectsCombination = {
  key: string;
  parameters: Record<string, BetweenSubjectsLevel>;
};

type BetweenSubjectsCombinationRow = {
  combinationKey: string;
  participantStatusCounts: { completed: number; inProgress: number };
  desiredParticipants: number | '';
  enabled: boolean;
  factorValues: Record<string, string>;
};

const DEFAULT_STAGE_COLOR = DISTINCT_COLOR_PALETTE[0];

function StageColorButton({
  swatchColor, tooltipDisabled, ...buttonProps
}: ComponentPropsWithRef<'button'> & { swatchColor: string; tooltipDisabled: boolean }) {
  return (
    <Tooltip label="Change color" disabled={tooltipDisabled}>
      <ActionIcon size="sm" variant="default" {...buttonProps}>
        <span
          style={{
            display: 'block',
            width: 14,
            height: 14,
            backgroundColor: swatchColor,
            border: '1px solid var(--mantine-color-default-border)',
            borderRadius: 4,
          }}
        />
      </ActionIcon>
    </Tooltip>
  );
}

function StageColorPopover({
  children, color, label, onChange, onClick, opened,
}: {
  children: ReactNode;
  color: string;
  label: string;
  onChange: (opened: boolean) => void;
  onClick: () => void;
  opened: boolean;
}) {
  return (
    <Popover onChange={onChange} opened={opened} position="bottom-start" returnFocus shadow="md" trapFocus>
      <Popover.Target>
        <StageColorButton aria-label={label} onClick={onClick} swatchColor={color} tooltipDisabled={opened} />
      </Popover.Target>
      <Popover.Dropdown>{children}</Popover.Dropdown>
    </Popover>
  );
}

function StageColorPicker({ label, value, onChange }: { label: string; value: string; onChange: (color: string) => void }) {
  const [hexDraft, setHexDraft] = useState<string | null>(null);

  return (
    <Stack gap="xs">
      <TextInput
        aria-label={`Hex color for ${label}`}
        autoComplete="off"
        data-autofocus
        description="Use # followed by 3 or 6 hex digits."
        error={hexDraft !== null}
        label="Hex color"
        onBlur={() => setHexDraft(null)}
        onChange={(event) => {
          const hex = event.currentTarget.value;
          if (/^#(?:[\da-f]{3}|[\da-f]{6})$/i.test(hex)) {
            setHexDraft(null);
            onChange(hex);
          } else {
            setHexDraft(hex);
          }
        }}
        size="xs"
        spellCheck={false}
        value={hexDraft ?? value}
      />
      <ColorPicker
        aria-label={`Color for ${label}`}
        format="hex"
        onChange={onChange}
        size="md"
        swatches={DISTINCT_COLOR_PALETTE}
        swatchesPerRow={10}
        value={value}
      />
    </Stack>
  );
}

function getParticipantAssignmentMode(stage: StageInfo): 'even' | 'manual' {
  return stage.participantAssignmentMode
    ?? (stage.desiredParticipantsByCombination ? 'manual' : 'even');
}

function getManualDesiredParticipants(stage: StageInfo) {
  return stage.manualDesiredParticipantsByCombination
    ?? stage.desiredParticipantsByCombination;
}

function getActiveDesiredParticipants(stage: StageInfo) {
  return getParticipantAssignmentMode(stage) === 'manual'
    ? getManualDesiredParticipants(stage)
    : undefined;
}

export function getBetweenSubjectsFactors(studyConfig?: StudyConfig): BetweenSubjectsFactor[] {
  return studyConfig?.betweenSubjects?.flatMap((factorName) => {
    const levels = resolveBetweenSubjectsFactorLevels(factorName, studyConfig.factors || {});
    if (!levels || levels.length === 0 || !levels.every((level) => (
      typeof level !== 'object' || (level !== null && !Array.isArray(level))
    ))) {
      return [];
    }

    return [{ factorName, levels: levels as BetweenSubjectsLevel[] }];
  }) || [];
}

type StageParticipantStatusCounts = Record<string, { completed: number; inProgress: number }>;

/** The status under which a participant still occupies a stage slot, else null. */
function getStageSlotStatus(participant: ParticipantDataWithStatus) {
  const status = getParticipantDataStatus(participant);
  return statusConsumesCapacity(status) ? status : null;
}

export function getStageParticipantStatusCounts(participants: ParticipantDataWithStatus[]) {
  return participants.reduce<StageParticipantStatusCounts>((counts, participant) => {
    const status = getStageSlotStatus(participant);
    if (!status) {
      return counts;
    }

    const stageCounts = counts[participant.stage] || { completed: 0, inProgress: 0 };
    stageCounts[status] += 1;
    counts[participant.stage] = stageCounts;
    return counts;
  }, Object.create(null) as StageParticipantStatusCounts);
}

export function getBetweenSubjectsCombinations(
  betweenSubjectsFactors: BetweenSubjectsFactor[],
): BetweenSubjectsCombination[] {
  if (betweenSubjectsFactors.length === 0) {
    return [];
  }

  const factorNames = betweenSubjectsFactors.map((factor) => factor.factorName);
  return betweenSubjectsFactors.reduce<Record<string, BetweenSubjectsLevel>[]>(
    (combinations, factor) => combinations.flatMap((parameters) => factor.levels.map((level) => ({
      ...parameters,
      [factor.factorName]: level,
    }))),
    [{}],
  ).map((parameters) => ({
    key: getBetweenSubjectsCombinationKey(parameters, factorNames),
    parameters,
  }));
}

function participantMatchesBetweenSubjectsCombination(
  participant: ParticipantDataWithStatus,
  stageName: string,
  combination: BetweenSubjectsCombination,
  betweenSubjectsFactors: BetweenSubjectsFactor[],
) {
  return participant.stage === stageName
    && betweenSubjectsFactors.every((factor) => (
      isEqual(participant.sequence.parameters?.[factor.factorName], combination.parameters[factor.factorName])
    ));
}

function getBetweenSubjectsCombinationStatusCounts(
  participants: ParticipantDataWithStatus[],
  stageName: string,
  combination: BetweenSubjectsCombination,
  betweenSubjectsFactors: BetweenSubjectsFactor[],
) {
  return participants.reduce((counts, participant) => {
    const matchesCombination = getStageSlotStatus(participant) !== null
      && participantMatchesBetweenSubjectsCombination(
        participant,
        stageName,
        combination,
        betweenSubjectsFactors,
      );
    if (!matchesCombination) {
      return counts;
    }

    if (participant.completed) {
      counts.completed += 1;
    } else {
      counts.inProgress += 1;
    }
    return counts;
  }, { completed: 0, inProgress: 0 });
}

export function getDefaultDesiredParticipantCounts(
  maxParticipants: number | undefined,
  combinations: BetweenSubjectsCombination[],
) {
  if (maxParticipants === undefined || combinations.length === 0) {
    return {};
  }

  const countPerCombination = Math.floor(maxParticipants / combinations.length);
  const remainder = maxParticipants % combinations.length;

  return Object.fromEntries(combinations.map((combination, index) => [
    combination.key,
    countPerCombination + (index < remainder ? 1 : 0),
  ]));
}

// Uses the same calculation admission enforces, so a disabled condition shows
// the 0 target it is actually given and the enabled ones show their full share.
export function getDesiredParticipantCounts(
  maxParticipants: number | undefined,
  combinations: BetweenSubjectsCombination[],
  desiredParticipantsByCombination: Record<string, number> | undefined,
  disabledCombinationKeys: string[] = [],
): Record<string, number | ''> {
  const targets = getStageCombinationTargets(
    maxParticipants,
    combinations.map((combination) => combination.key),
    desiredParticipantsByCombination,
    disabledCombinationKeys,
  );

  return Object.fromEntries(combinations.map((combination) => [
    combination.key,
    targets?.[combination.key]
      ?? desiredParticipantsByCombination?.[combination.key]
      ?? '',
  ]));
}

function formatBetweenSubjectsLevel(level: BetweenSubjectsLevel) {
  return typeof level === 'object' ? JSON.stringify(level) : String(level);
}

export function validateStageName(stageName: string, allStages: StageInfo[]): string | null {
  const normalizedStageName = stageName.trim();

  if (!normalizedStageName) {
    return 'Stage name cannot be empty';
  }

  const lowerCaseName = normalizedStageName.toLowerCase();

  if (lowerCaseName === 'n/a') {
    return 'Stage name "N/A" is reserved and cannot be used';
  }

  if (lowerCaseName === 'all') {
    return 'Stage name "ALL" is reserved and cannot be used';
  }

  if (lowerCaseName === 'default') {
    return 'Stage name "DEFAULT" is reserved and cannot be used';
  }

  if (allStages.some((stage) => stage.stageName === normalizedStageName)) {
    return 'A stage with this name already exists';
  }

  return null;
}

export function getNextStageColor(allStages: StageInfo[]): string {
  const usedColors = new Set(allStages.map((stage) => stage.color.toLowerCase()));

  return DISTINCT_COLOR_PALETTE.find((color) => !usedColors.has(color.toLowerCase()))
    ?? DISTINCT_COLOR_PALETTE[allStages.length % DISTINCT_COLOR_PALETTE.length];
}

function renderCombinationEnabledCell(
  row: BetweenSubjectsCombinationRow,
  stage: StageInfo,
  betweenSubjectsFactors: BetweenSubjectsFactor[],
  onToggle: (stage: StageInfo, combinationKey: string, enabled: boolean) => Promise<void>,
) {
  const combinationLabel = betweenSubjectsFactors
    .map((factor) => row.factorValues[factor.factorName])
    .join(' / ');

  return (
    <Switch
      aria-label={`Enable ${combinationLabel} for ${stage.stageName}`}
      checked={row.enabled}
      onChange={(event) => onToggle(
        stage,
        row.combinationKey,
        event.currentTarget.checked,
      )}
    />
  );
}

function renderHeaderWithInformation(label: string, information: string) {
  return (
    <Group gap={4} wrap="nowrap">
      <span>{label}</span>
      <Tooltip label={information}>
        <ActionIcon
          aria-label={`Information about ${label.toLowerCase()} participants`}
          color="gray"
          onClick={(event) => event.stopPropagation()}
          radius="xl"
          size="sm"
          variant="light"
        >
          <IconQuestionMark size={16} />
        </ActionIcon>
      </Tooltip>
    </Group>
  );
}

function renderCurrentHeader() {
  return renderHeaderWithInformation(
    'Current',
    'Participants who have started but not yet completed the study',
  );
}

function renderCompletedHeader() {
  return renderHeaderWithInformation(
    'Completed',
    'Completed participants does not include Rejected participants',
  );
}

function renderEnabledHeader() {
  return renderHeaderWithInformation(
    'Enabled',
    'Enable or disable individual combinations of between subject conditions. New participants will only receive one of the active conditions.',
  );
}

function DesiredParticipantsInput({
  value, minimum, label, onSave,
}: { value: number | ''; minimum: number; label: string; onSave: (value: number) => Promise<void> }) {
  const [draft, setDraft] = useState<number | '' | undefined>(undefined);

  return (
    <NumberInput
      aria-label={label}
      min={minimum}
      allowDecimal={false}
      hideControls
      value={draft ?? value}
      onChange={(next) => setDraft(typeof next === 'number' ? next : '')}
      onBlur={async () => {
        setDraft(undefined);
        if (draft === undefined || draft === '') return;
        const next = Math.max(minimum, draft);
        if (next !== value) await onSave(next);
      }}
      w={72}
    />
  );
}

function renderDesiredParticipantsCell(
  row: BetweenSubjectsCombinationRow,
  stage: StageInfo,
  disabled: boolean,
  onSetDesiredParticipants: (stage: StageInfo, combinationKey: string, desiredParticipants: number) => Promise<void>,
) {
  const totalParticipants = row.participantStatusCounts.completed
    + row.participantStatusCounts.inProgress;

  if (disabled) {
    return <Text size="sm">{`${totalParticipants} / ${row.desiredParticipants ?? '—'}`}</Text>;
  }

  return (
    <Group gap={4} wrap="nowrap">
      <Text size="sm">{`${totalParticipants} /`}</Text>
      <DesiredParticipantsInput
        key={`${stage.stageName}:${row.combinationKey}`}
        label={`Desired participants for ${row.combinationKey} in ${stage.stageName}`}
        minimum={totalParticipants}
        value={row.desiredParticipants}
        onSave={(value) => onSetDesiredParticipants(stage, row.combinationKey, value)}
      />
    </Group>
  );
}

function renderCurrentParticipantsCell(
  row: BetweenSubjectsCombinationRow,
  onReviewInProgress: (combinationKey: string) => void,
) {
  const { inProgress } = row.participantStatusCounts;

  if (inProgress === 0) {
    return <Text size="sm">0</Text>;
  }

  return (
    <Button
      aria-label={`Review ${inProgress} in-progress participant${inProgress === 1 ? '' : 's'}`}
      color="dark"
      onClick={() => onReviewInProgress(row.combinationKey)}
      p={0}
      size="compact-xs"
      variant="transparent"
    >
      {inProgress}
    </Button>
  );
}

function renderCompletedParticipantsCell(row: BetweenSubjectsCombinationRow) {
  return <Text size="sm">{row.participantStatusCounts.completed}</Text>;
}

function BetweenSubjectsCombinationTable({
  stage,
  participants,
  betweenSubjectsFactors,
  combinations,
  onToggle,
  onSetDesiredParticipants,
  onReviewInProgress,
  showParticipantCounts,
  showParticipantLimits,
  desiredParticipantsDisabled = false,
}: {
  stage: StageInfo;
  participants: ParticipantDataWithStatus[];
  betweenSubjectsFactors: BetweenSubjectsFactor[];
  combinations: BetweenSubjectsCombination[];
  onToggle: (stage: StageInfo, combinationKey: string, enabled: boolean) => Promise<void>;
  onSetDesiredParticipants: (stage: StageInfo, combinationKey: string, desiredParticipants: number) => Promise<void>;
  onReviewInProgress: (participants: ParticipantDataWithStatus[], description: string) => void;
  showParticipantCounts: boolean;
  showParticipantLimits: boolean;
  desiredParticipantsDisabled?: boolean;
}) {
  const data = useMemo<BetweenSubjectsCombinationRow[]>(() => {
    const desiredParticipantCounts = getDesiredParticipantCounts(
      stage.maxParticipants,
      combinations,
      getActiveDesiredParticipants(stage),
      stage.disabledBetweenSubjectsCombinations,
    );

    return combinations.map((combination) => ({
      combinationKey: combination.key,
      participantStatusCounts: getBetweenSubjectsCombinationStatusCounts(
        participants,
        stage.stageName,
        combination,
        betweenSubjectsFactors,
      ),
      desiredParticipants: desiredParticipantCounts[combination.key],
      enabled: !stage.disabledBetweenSubjectsCombinations?.includes(combination.key),
      factorValues: Object.fromEntries(betweenSubjectsFactors.map((factor) => [
        factor.factorName,
        formatBetweenSubjectsLevel(combination.parameters[factor.factorName]),
      ])),
    }));
  }, [betweenSubjectsFactors, combinations, participants, stage]);

  const handleReviewInProgress = useCallback((combinationKey: string) => {
    const combination = combinations.find((item) => item.key === combinationKey);
    if (!combination) {
      return;
    }

    const combinationDescription = betweenSubjectsFactors
      .map((factor) => `${factor.factorName} = ${formatBetweenSubjectsLevel(combination.parameters[factor.factorName])}`)
      .join(', ');
    onReviewInProgress(
      participants.filter((participant) => (
        getParticipantDataStatus(participant) === 'inProgress'
        && participantMatchesBetweenSubjectsCombination(
          participant,
          stage.stageName,
          combination,
          betweenSubjectsFactors,
        )
      )),
      `Showing only in-progress participants in the ${stage.stageName} stage with ${combinationDescription} — not all in-progress participants in the study.`,
    );
  }, [betweenSubjectsFactors, combinations, onReviewInProgress, participants, stage.stageName]);

  const columns = useMemo<MrtColumnDef<BetweenSubjectsCombinationRow>[]>(() => [
    ...betweenSubjectsFactors.map((factor) => ({
      id: `factor:${factor.factorName}`,
      accessorFn: (row: BetweenSubjectsCombinationRow) => row.factorValues[factor.factorName],
      header: factor.factorName,
    } satisfies MrtColumnDef<BetweenSubjectsCombinationRow>)),
    ...(showParticipantCounts ? [{
      accessorKey: 'participantStatusCounts',
      header: 'Current',
      Header: renderCurrentHeader,
      Cell: ({ row }: { row: { original: BetweenSubjectsCombinationRow } }) => renderCurrentParticipantsCell(row.original, handleReviewInProgress),
    }, {
      id: 'completedParticipants',
      accessorFn: (row: BetweenSubjectsCombinationRow) => row.participantStatusCounts.completed,
      header: 'Completed',
      Header: renderCompletedHeader,
      Cell: ({ row }: { row: { original: BetweenSubjectsCombinationRow } }) => renderCompletedParticipantsCell(row.original),
    }] : []),
    ...(showParticipantLimits ? [{
      accessorKey: 'desiredParticipants',
      header: 'Total / Maximum',
      Cell: ({ row }: { row: { original: BetweenSubjectsCombinationRow } }) => renderDesiredParticipantsCell(
        row.original,
        stage,
        desiredParticipantsDisabled,
        onSetDesiredParticipants,
      ),
    }, {
      accessorKey: 'enabled',
      header: 'Enabled',
      Header: renderEnabledHeader,
      Cell: ({ row }: { row: { original: BetweenSubjectsCombinationRow } }) => renderCombinationEnabledCell(
        row.original,
        stage,
        betweenSubjectsFactors,
        onToggle,
      ),
    }] : []),
  ], [
    betweenSubjectsFactors,
    desiredParticipantsDisabled,
    handleReviewInProgress,
    onSetDesiredParticipants,
    onToggle,
    showParticipantCounts,
    showParticipantLimits,
    stage,
  ]);

  const table = useMantineReactTable({
    columns,
    data,
    enableBottomToolbar: false,
    enableColumnActions: false,
    enableColumnDragging: true,
    enableColumnOrdering: true,
    enableColumnResizing: true,
    enableDensityToggle: false,
    enablePagination: false,
    enableSorting: true,
    enableTopToolbar: false,
    getRowId: (row) => row.combinationKey,
    mantinePaperProps: {
      style: {
        background: 'transparent', boxShadow: 'none', maxWidth: '100%', minWidth: 0,
      },
    },
    mantineTableContainerProps: { style: { maxWidth: '100%', overflowX: 'auto' } },
    mantineTableProps: { style: { minWidth: 'max-content', width: '100%' } },
    mantineTableBodyCellProps: ({ column, row }) => {
      const factorIndex = betweenSubjectsFactors.findIndex((factor) => `factor:${factor.factorName}` === column.id);
      if (factorIndex === -1) {
        return {};
      }

      const factor = betweenSubjectsFactors[factorIndex];
      const levelIndex = factor.levels.findIndex((level) => (
        formatBetweenSubjectsLevel(level) === row.original.factorValues[factor.factorName]
      ));

      return {
        style: {
          backgroundColor: getDistinctColorShade(factorIndex, levelIndex, factor.levels.length),
        },
      };
    },
  });

  return <MantineReactTable table={table} />;
}

export function StageManagementItem({ studyId, studyConfig }: { studyId: string; studyConfig?: StudyConfig }) {
  const { storageEngine } = useStorageEngine();

  const [asyncStatus, setAsyncStatus] = useState(false);
  const [currentStage, setCurrentStage] = useState<StageInfo>({ stageName: 'DEFAULT', color: DEFAULT_STAGE_COLOR });
  const [allStages, setAllStages] = useState<StageInfo[]>([{ stageName: 'DEFAULT', color: DEFAULT_STAGE_COLOR }]);
  const [stageParticipantStatusCounts, setStageParticipantStatusCounts] = useState<StageParticipantStatusCounts>(() => Object.create(null) as StageParticipantStatusCounts);
  const [participants, setParticipants] = useState<ParticipantDataWithStatus[]>([]);
  const [timeoutParticipantSelection, setTimeoutParticipantSelection] = useState<{
    participantIds: string[];
    description: string;
  } | null>(null);
  const [pendingStageChange, setPendingStageChange] = useState<StageInfo | null>(null);
  const [pendingConditionToggle, setPendingConditionToggle] = useState<{
    stage: StageInfo;
    combinationKey: string;
    enabled: boolean;
  } | null>(null);
  const [activeStageTooltipName, setActiveStageTooltipName] = useState<string | null>(null);
  const activeStageTooltipTimeoutRef = useRef<number | undefined>(undefined);
  const [editingIndex, setEditingIndex] = useState<number | null>(null);
  const [editingStageColor, setEditingStageColor] = useState(DEFAULT_STAGE_COLOR);
  const [editingLimitMaxParticipants, setEditingLimitMaxParticipants] = useState<number | ''>('');
  const [editingLimitEnabled, setEditingLimitEnabled] = useState(false);
  const [savingParticipantLimit, setSavingParticipantLimit] = useState(false);
  const manualDesiredParticipantsRef = useRef<Record<string, Record<string, number>>>(Object.create(null));
  const manualDesiredParticipantsWriteChainsRef = useRef<Record<string, Promise<void>>>(Object.create(null));
  const [addingNewStage, setAddingNewStage] = useState(false);
  const [newStageName, setNewStageName] = useState('');
  const [newStageColor, setNewStageColor] = useState(DEFAULT_STAGE_COLOR);
  const [newStageColorOpened, setNewStageColorOpened] = useState(false);
  const [newStageError, setNewStageError] = useState('');
  const betweenSubjectsFactors = getBetweenSubjectsFactors(studyConfig);
  const betweenSubjectsCombinations = getBetweenSubjectsCombinations(betweenSubjectsFactors);

  useEffect(() => () => {
    window.clearTimeout(activeStageTooltipTimeoutRef.current);
  }, []);

  const refreshStageData = useCallback(async () => {
    if (!storageEngine) {
      return;
    }

    const [stageData, allParticipants] = await Promise.all([
      storageEngine.getStageData(studyId),
      storageEngine.getAllParticipantsData(studyId),
    ]);
    setCurrentStage(stageData.currentStage);
    setAllStages(stageData.allStages);
    const selectedStage = stageData.allStages.find((stage) => (
      stage.stageName === stageData.currentStage.stageName
    ));
    setEditingLimitMaxParticipants(selectedStage?.maxParticipants ?? '');
    setEditingLimitEnabled(selectedStage ? isStageParticipantLimitEnabled(selectedStage) : false);
    manualDesiredParticipantsRef.current = Object.fromEntries(stageData.allStages.map((stage) => [
      stage.stageName,
      getManualDesiredParticipants(stage) ?? {},
    ]));
    setParticipants(allParticipants);
    setStageParticipantStatusCounts(getStageParticipantStatusCounts(allParticipants));
  }, [storageEngine, studyId]);

  const persistStageChange = useCallback(async (operation: () => Promise<void>, reloadOnFailure = true) => {
    try {
      await operation();
      return true;
    } catch (error) {
      console.error('Failed to save stage settings:', error);
      showNotification({
        title: 'Stage settings not saved',
        message: error instanceof Error ? error.message : 'The latest stage change could not be saved. Please try again.',
        color: 'red',
      });
      if (reloadOnFailure) {
        await refreshStageData().catch((refreshError) => {
          console.error('Failed to restore stage settings:', refreshError);
        });
      }
      return false;
    }
  }, [refreshStageData]);

  useEffect(() => {
    const fetchData = async () => {
      try {
        await refreshStageData();
      } catch (error) {
        console.error('Failed to load stage data:', error);
        // Set defaults on error
        setCurrentStage({ stageName: 'DEFAULT', color: DEFAULT_STAGE_COLOR });
        setAllStages([{ stageName: 'DEFAULT', color: DEFAULT_STAGE_COLOR }]);
        setStageParticipantStatusCounts({});
        setParticipants([]);
      } finally {
        setAsyncStatus(true);
      }
    };
    fetchData();
  }, [refreshStageData]);

  const handleSetCurrentStage = async (stageName: string, color: string) => {
    if (storageEngine) {
      const saved = await persistStageChange(
        () => storageEngine.setCurrentStage(studyId, stageName, color),
      );
      if (!saved) return;
      setCurrentStage({ stageName, color });
      const selectedStage = allStages.find((stage) => stage.stageName === stageName);
      setEditingLimitMaxParticipants(selectedStage?.maxParticipants ?? '');
      setEditingLimitEnabled(selectedStage ? isStageParticipantLimitEnabled(selectedStage) : false);
    }
  };

  const handleRequestSetCurrentStage = (stage: StageInfo) => {
    if (stage.stageName !== currentStage.stageName) {
      setPendingStageChange(stage);
    }
  };

  const handleStageStatusButtonClick = (stage: StageInfo) => {
    if (stage.stageName !== currentStage.stageName) {
      handleRequestSetCurrentStage(stage);
      return;
    }

    setActiveStageTooltipName(stage.stageName);
    window.clearTimeout(activeStageTooltipTimeoutRef.current);
    activeStageTooltipTimeoutRef.current = window.setTimeout(() => {
      setActiveStageTooltipName((stageName) => (
        stageName === stage.stageName ? null : stageName
      ));
    }, 1500);
  };

  const handleConfirmStageChange = async () => {
    if (!pendingStageChange) {
      return;
    }

    await handleSetCurrentStage(pendingStageChange.stageName, pendingStageChange.color);
    setPendingStageChange(null);
  };

  const handleEditStage = (index: number) => {
    setEditingIndex(index);
    setEditingStageColor(allStages[index].color);
  };

  const handleSaveEdit = async (originalName: string) => {
    if (storageEngine) {
      const saved = await persistStageChange(() => storageEngine.updateStage(
        studyId,
        originalName,
        { color: editingStageColor },
      ));
      if (!saved) return;

      // Refresh data
      await refreshStageData();
      setEditingIndex(null);
    }
  };

  const handleCancelEdit = () => {
    setEditingIndex(null);
    setEditingStageColor(DEFAULT_STAGE_COLOR);
  };

  const saveParticipantLimit = async (
    stage: StageInfo,
    updates: Pick<StageInfo, 'maxParticipants' | 'participantLimitEnabled'>,
  ) => {
    if (!storageEngine || savingParticipantLimit) {
      return false;
    }

    setSavingParticipantLimit(true);
    try {
      // Keep the confirmed stage separate from the draft. A failed write must
      // remain retryable even when an offline backend cannot be read again.
      const saved = await persistStageChange(
        () => storageEngine.updateStage(studyId, stage.stageName, updates),
        false,
      );
      if (!saved) return false;
      setAllStages((stages) => stages.map((existingStage) => (
        existingStage.stageName === stage.stageName ? { ...existingStage, ...updates } : existingStage
      )));
      return true;
    } finally {
      setSavingParticipantLimit(false);
    }
  };

  const handleSetParticipantLimitEnabled = async (stage: StageInfo, enabled: boolean) => {
    if (enabled) {
      const manualDesiredParticipants = getManualDesiredParticipants(stage);
      const defaultMaximumParticipants = betweenSubjectsCombinations.length > 0
        && getParticipantAssignmentMode(stage) === 'manual'
        && manualDesiredParticipants
        ? Object.values(manualDesiredParticipants).reduce((total, count) => total + count, 0)
        : stage.maxParticipants ?? Math.max(betweenSubjectsCombinations.length, 1) * 10;
      // The maximum cannot start below the participants already holding a slot.
      const counts = stageParticipantStatusCounts[stage.stageName];
      const initialMaximumParticipants = Math.max(defaultMaximumParticipants, (counts?.completed || 0) + (counts?.inProgress || 0));
      const saved = await saveParticipantLimit(stage, {
        maxParticipants: initialMaximumParticipants, participantLimitEnabled: true,
      });
      if (!saved) return;
      setEditingLimitMaxParticipants(initialMaximumParticipants);
      setEditingLimitEnabled(true);
      return;
    }

    const saved = await saveParticipantLimit(stage, { participantLimitEnabled: false });
    if (!saved) return;
    setEditingLimitEnabled(false);
  };

  const handleCommitParticipantLimit = async (stage: StageInfo) => {
    if (!storageEngine || editingLimitMaxParticipants === '' || editingLimitMaxParticipants === stage.maxParticipants) {
      return;
    }

    await saveParticipantLimit(stage, { maxParticipants: editingLimitMaxParticipants });
  };

  const handleAddNewStage = () => {
    setAddingNewStage(true);
    setNewStageName('');
    setNewStageColor(getNextStageColor(allStages));
    setNewStageColorOpened(false);
    setNewStageError('');
  };

  const handleSaveNewStage = async () => {
    const normalizedStageName = newStageName.trim();
    const stageNameError = validateStageName(normalizedStageName, allStages);
    if (stageNameError) {
      setNewStageError(stageNameError);
      return;
    }

    setNewStageError('');

    if (storageEngine) {
      // Add the new stage by setting it as current (which adds it to allStages).
      const saved = await persistStageChange(
        () => storageEngine.setCurrentStage(studyId, normalizedStageName, newStageColor),
      );
      if (!saved) return;

      // Refresh data
      await refreshStageData();
      setAddingNewStage(false);
      setNewStageName('');
      setNewStageColor(DEFAULT_STAGE_COLOR);
    }
  };

  const handleCancelAddNewStage = () => {
    setAddingNewStage(false);
    setNewStageName('');
    setNewStageColor(DEFAULT_STAGE_COLOR);
    setNewStageError('');
  };

  const handleToggleBetweenSubjectsCombination = async (
    stage: StageInfo,
    combinationKey: string,
    enabled: boolean,
  ) => {
    if (!storageEngine) {
      return;
    }

    const saved = await persistStageChange(
      () => storageEngine.setStageCombinationEnabled(
        studyId,
        stage.stageName,
        combinationKey,
        enabled,
      ),
    );
    if (!saved) return;
    await refreshStageData();
  };

  const handleRequestConditionToggle = async (
    stage: StageInfo,
    combinationKey: string,
    enabled: boolean,
  ) => {
    setPendingConditionToggle({ stage, combinationKey, enabled });
  };

  const handleConfirmConditionToggle = async () => {
    if (!pendingConditionToggle) {
      return;
    }

    await handleToggleBetweenSubjectsCombination(
      pendingConditionToggle.stage,
      pendingConditionToggle.combinationKey,
      pendingConditionToggle.enabled,
    );
    setPendingConditionToggle(null);
  };

  const handleSetDesiredParticipants = async (
    stage: StageInfo,
    combinationKey: string,
    desiredParticipants: number,
  ) => {
    if (!storageEngine) {
      return;
    }

    const currentDesiredParticipantCounts = manualDesiredParticipantsRef.current[stage.stageName]
      ?? getDesiredParticipantCounts(
        stage.maxParticipants,
        betweenSubjectsCombinations,
        getManualDesiredParticipants(stage),
      );
    const nextDesiredParticipantsByCombination = {
      ...currentDesiredParticipantCounts,
      [combinationKey]: desiredParticipants,
    };
    manualDesiredParticipantsRef.current[stage.stageName] = nextDesiredParticipantsByCombination;

    const previousWrite = manualDesiredParticipantsWriteChainsRef.current[stage.stageName]
      ?? Promise.resolve();
    const write = previousWrite.catch(() => undefined).then(async () => {
      const saved = await persistStageChange(
        () => storageEngine.setStageDesiredParticipants(
          studyId,
          stage.stageName,
          combinationKey,
          desiredParticipants,
          currentDesiredParticipantCounts,
        ),
      );
      if (!saved) return;
      await refreshStageData();
    });
    manualDesiredParticipantsWriteChainsRef.current[stage.stageName] = write;
    await write;
  };

  const handleSetParticipantAssignmentMode = async (stage: StageInfo, mode: string) => {
    if (!storageEngine || stage.maxParticipants === undefined) {
      return;
    }

    const saved = await persistStageChange(() => storageEngine.setStageParticipantAssignmentMode(
      studyId,
      stage.stageName,
      mode as 'even' | 'manual',
      betweenSubjectsCombinations.map((combination) => combination.key),
    ));
    if (!saved) return;
    await refreshStageData();
  };

  const handleReviewInProgress = useCallback((selectedParticipants: ParticipantDataWithStatus[], description: string) => {
    setTimeoutParticipantSelection({
      participantIds: selectedParticipants.map((participant) => participant.participantId),
      description,
    });
  }, []);

  const selectedStage = allStages.find((stage) => stage.stageName === currentStage.stageName)
    ?? allStages[0];
  const participantAssignmentMode = selectedStage && betweenSubjectsCombinations.length > 0
    ? getParticipantAssignmentMode(selectedStage)
    : 'even';
  const selectedStageDesiredParticipantCounts = selectedStage
    ? getDesiredParticipantCounts(
      selectedStage.maxParticipants,
      betweenSubjectsCombinations,
      getActiveDesiredParticipants(selectedStage),
      selectedStage.disabledBetweenSubjectsCombinations,
    )
    : {};
  const manuallyAssignedParticipantTotal = Object.values(selectedStageDesiredParticipantCounts)
    .reduce<number>((total, count) => total + (typeof count === 'number' ? count : 0), 0);
  if (!asyncStatus) {
    return (
      <Stack align="center" p="md">
        <Loader size="sm" />
        <Text size="sm" c="dimmed">Loading stage data...</Text>
      </Stack>
    );
  }

  return (
    <Stack>
      <Group align="flex-start" justify="space-between">
        <Stack gap={0} style={{ flex: 1, minWidth: 0 }}>
          <Title order={4}>Stage Management</Title>
          <Text size="sm">
            Stages let you manage the phases of your study. For example, an experiment might have stages for &quot;testing&quot;, &quot;pilots&quot; and &quot;main experiment&quot;.
          </Text>
          <Text size="sm">
            Stage labels are added to the data so you can easily filter them during data analysis. You can control desired numbers of participants in between subject studies for each stage.
          </Text>
        </Stack>
        {!addingNewStage && (
          <Button size="sm" disabled={savingParticipantLimit} onClick={handleAddNewStage}>
            Add New Stage
          </Button>
        )}
      </Group>

      <ParticipantTimeoutModal
        description={timeoutParticipantSelection?.description}
        hideReviewButton
        onClose={() => setTimeoutParticipantSelection(null)}
        opened={timeoutParticipantSelection !== null}
        participants={timeoutParticipantSelection === null
          ? []
          : participants.filter((participant) => timeoutParticipantSelection.participantIds.includes(participant.participantId))}
        refresh={refreshStageData}
      />

      <Modal
        centered
        onClose={() => setPendingStageChange(null)}
        opened={pendingStageChange !== null}
        title="Activate stage?"
      >
        <Stack gap="md">
          <Text>
            {`New participants will enter ${pendingStageChange?.stageName ?? 'this'} stage. Existing participant records will remain in their current stages.`}
          </Text>
          <Group justify="flex-end">
            <Button onClick={() => setPendingStageChange(null)} variant="default">Cancel</Button>
            <Button onClick={handleConfirmStageChange}>Yes, activate stage</Button>
          </Group>
        </Stack>
      </Modal>

      <Modal
        centered
        onClose={() => setPendingConditionToggle(null)}
        opened={pendingConditionToggle !== null}
        title={pendingConditionToggle?.enabled ? 'Enable condition?' : 'Disable condition?'}
      >
        <Stack gap="md">
          <Text>
            {pendingConditionToggle?.enabled
              ? 'This condition will be available for future participant assignments. Existing participant data will not change.'
              : 'This condition will no longer receive future participant assignments. Existing participant data will not change.'}
          </Text>
          <Group justify="flex-end">
            <Button onClick={() => setPendingConditionToggle(null)} variant="default">Cancel</Button>
            <Button onClick={handleConfirmConditionToggle}>
              {pendingConditionToggle?.enabled ? 'Yes, enable condition' : 'Yes, disable condition'}
            </Button>
          </Group>
        </Stack>
      </Modal>
      <Table striped highlightOnHover withTableBorder style={{ tableLayout: 'fixed', width: '100%' }}>
        <colgroup>
          <col style={{ width: 80 }} />
          <col />
          <col style={{ width: 90 }} />
          <col style={{ width: 90 }} />
          <col style={{ width: 150 }} />
        </colgroup>
        <Table.Thead>
          <Table.Tr>
            <Table.Th aria-label="Stage status" style={{ width: '80px' }} />
            <Table.Th>Stage Name</Table.Th>
            <Table.Th style={{ width: '90px', whiteSpace: 'nowrap' }}>Current</Table.Th>
            <Table.Th style={{ width: '90px', whiteSpace: 'nowrap' }}>Completed</Table.Th>
            <Table.Th style={{ width: '150px', whiteSpace: 'nowrap' }}>Total / Maximum</Table.Th>
          </Table.Tr>
        </Table.Thead>
        <Table.Tbody>
          {allStages.map((stage, index) => {
            const participantCounts = stageParticipantStatusCounts[stage.stageName] || {
              completed: 0,
              inProgress: 0,
            };
            const totalParticipants = participantCounts.completed + participantCounts.inProgress;

            return (
              <Table.Tr key={stage.stageName}>
                <Table.Td>
                  <Tooltip
                    label="This stage is already active"
                    opened={activeStageTooltipName === stage.stageName}
                    withArrow
                  >
                    <Button
                      aria-label={`${currentStage.stageName === stage.stageName ? 'Active' : 'Inactive'} stage ${stage.stageName}`}
                      color={currentStage.stageName === stage.stageName ? 'green' : 'gray'}
                      disabled={savingParticipantLimit}
                      onClick={() => handleStageStatusButtonClick(stage)}
                      size="compact-xs"
                      variant={currentStage.stageName === stage.stageName ? 'filled' : 'default'}
                      w={72}
                    >
                      {currentStage.stageName === stage.stageName ? 'Active' : 'Inactive'}
                    </Button>
                  </Tooltip>
                </Table.Td>
                <Table.Td>
                  <Group gap="xs" wrap="nowrap">
                    <StageColorPopover
                      color={stage.color}
                      label={`Change color for stage ${stage.stageName}`}
                      onChange={(opened) => {
                        if (!opened && editingIndex === index) {
                          handleCancelEdit();
                        }
                      }}
                      onClick={() => handleEditStage(index)}
                      opened={editingIndex === index}
                    >
                      <Stack gap="xs">
                        <StageColorPicker
                          label={`stage ${stage.stageName}`}
                          onChange={setEditingStageColor}
                          value={editingStageColor}
                        />
                        <Group justify="flex-end">
                          <Button
                            color="green"
                            onClick={() => handleSaveEdit(stage.stageName)}
                            size="xs"
                          >
                            Save
                          </Button>
                          <Button color="gray" onClick={handleCancelEdit} size="xs" variant="default">
                            Cancel
                          </Button>
                        </Group>
                      </Stack>
                    </StageColorPopover>
                    <Text size="sm">{stage.stageName}</Text>
                  </Group>
                </Table.Td>
                <Table.Td>
                  {participantCounts.inProgress > 0 ? (
                    <Button
                      aria-label={`Review ${participantCounts.inProgress} in-progress participant${participantCounts.inProgress === 1 ? '' : 's'}`}
                      color="dark"
                      onClick={() => handleReviewInProgress(participants.filter((participant) => (
                        participant.stage === stage.stageName
                          && getParticipantDataStatus(participant) === 'inProgress'
                      )), `Showing only in-progress participants in the ${stage.stageName} stage — not all in-progress participants in the study.`)}
                      p={0}
                      size="compact-xs"
                      variant="transparent"
                    >
                      {participantCounts.inProgress}
                    </Button>
                  ) : (
                    <Text size="sm">0</Text>
                  )}
                </Table.Td>
                <Table.Td>
                  <Text size="sm">{participantCounts.completed}</Text>
                </Table.Td>
                <Table.Td>
                  <Text size="sm">{`${totalParticipants} / ${isStageParticipantLimitEnabled(stage) ? stage.maxParticipants : 'Unlimited'}`}</Text>
                </Table.Td>
              </Table.Tr>
            );
          })}

          {addingNewStage && (
            <Table.Tr style={{ backgroundColor: 'light-dark(var(--mantine-color-gray-0), var(--mantine-color-dark-5))' }}>
              <Table.Td />
              <Table.Td>
                <Group gap="xs" wrap="nowrap">
                  <TextInput
                    placeholder="Enter stage name"
                    value={newStageName}
                    onChange={(e) => setNewStageName(e.currentTarget.value)}
                    error={newStageError}
                    size="xs"
                    style={{ flex: 1, minWidth: 0 }}
                  />
                  <StageColorPopover
                    color={newStageColor}
                    label="Choose color for new stage"
                    onChange={setNewStageColorOpened}
                    onClick={() => setNewStageColorOpened((opened) => !opened)}
                    opened={newStageColorOpened}
                  >
                    <StageColorPicker label="new stage" onChange={setNewStageColor} value={newStageColor} />
                  </StageColorPopover>
                  <ActionIcon
                    size="sm"
                    aria-label="Save new stage"
                    color="green"
                    onClick={handleSaveNewStage}
                  >
                    <IconCheck size={16} />
                  </ActionIcon>
                  <ActionIcon
                    size="sm"
                    aria-label="Cancel new stage"
                    color="gray"
                    onClick={handleCancelAddNewStage}
                  >
                    <IconX size={16} />
                  </ActionIcon>
                </Group>
              </Table.Td>
              <Table.Td>
                <Text size="sm">0</Text>
              </Table.Td>
              <Table.Td>
                <Text size="sm">0</Text>
              </Table.Td>
              <Table.Td>
                <Text size="sm" c="dimmed">0 / Set after creating</Text>
              </Table.Td>
            </Table.Tr>
          )}
        </Table.Tbody>
      </Table>

      <Divider my="sm" />

      {selectedStage ? (
        <Paper p="sm" radius="sm" withBorder style={{ minWidth: 0 }}>
          <Stack gap="sm">
            <Group align="center" justify="space-between" wrap="nowrap">
              <Group align="center" gap="xs" style={{ minWidth: 0 }} wrap="wrap">
                <Title order={5}>
                  Participant limits for
                  {' '}
                  <span style={{ whiteSpace: 'nowrap' }}>
                    <span
                      aria-hidden
                      style={{
                        width: 14,
                        height: 14,
                        display: 'inline-block',
                        marginRight: 4,
                        verticalAlign: '-2px',
                        backgroundColor: selectedStage.color,
                        border: '1px solid #dee2e6',
                        borderRadius: 3,
                      }}
                    />
                    {selectedStage.stageName}
                  </span>
                </Title>
              </Group>
            </Group>
            <Stack gap="xs">
              <Stack gap={2}>
                <Text fw={500} size="sm">Limit participants</Text>
                <Switch
                  aria-label="Limit participants"
                  checked={editingLimitEnabled}
                  disabled={savingParticipantLimit}
                  onChange={(event) => handleSetParticipantLimitEnabled(
                    selectedStage,
                    event.currentTarget.checked,
                  )}
                  size="sm"
                />
                <Text c="dimmed" size="xs">
                  Set a maximum number of participants who can enter this stage.
                </Text>
              </Stack>
              {betweenSubjectsCombinations.length > 0 && (
                <Stack align="flex-start" gap={2}>
                  <Text fw={500} size="sm">Assign participants</Text>
                  <SegmentedControl
                    aria-label={`Participant assignment mode for ${selectedStage.stageName}`}
                    data={[
                      { label: 'Evenly', value: 'even' },
                      { label: 'Manually', value: 'manual' },
                    ]}
                    disabled={savingParticipantLimit || !editingLimitEnabled || selectedStage.maxParticipants === undefined}
                    onChange={(mode) => handleSetParticipantAssignmentMode(selectedStage, mode)}
                    size="sm"
                    value={participantAssignmentMode}
                  />
                  <Text c="dimmed" size="xs">
                    Choose whether that maximum is divided evenly or set for each condition.
                  </Text>
                </Stack>
              )}
              <Stack gap={2}>
                <Group align="flex-end" gap="xs">
                  <NumberInput
                    aria-label={`Maximum participants for ${selectedStage.stageName}`}
                    disabled={savingParticipantLimit || !editingLimitEnabled || (
                      participantAssignmentMode === 'manual'
                      && selectedStage.maxParticipants !== undefined
                    )}
                    label={<Text fw={500} size="sm">Maximum participants</Text>}
                    min={(stageParticipantStatusCounts[selectedStage.stageName]?.completed || 0) + (stageParticipantStatusCounts[selectedStage.stageName]?.inProgress || 0)}
                    allowDecimal={false}
                    hideControls
                    onChange={(value) => setEditingLimitMaxParticipants(typeof value === 'number' ? value : '')}
                    size="sm"
                    value={participantAssignmentMode === 'manual' && selectedStage.maxParticipants !== undefined
                      ? manuallyAssignedParticipantTotal
                      : editingLimitMaxParticipants}
                    w={160}
                  />
                  <Button
                    aria-label={`Save maximum participants for ${selectedStage.stageName}`}
                    disabled={savingParticipantLimit || !editingLimitEnabled
                      || editingLimitMaxParticipants === ''
                      || editingLimitMaxParticipants === selectedStage.maxParticipants
                      || (
                        participantAssignmentMode === 'manual'
                        && selectedStage.maxParticipants !== undefined
                      )}
                    onClick={() => handleCommitParticipantLimit(selectedStage)}
                    size="sm"
                  >
                    Save
                  </Button>
                </Group>
                <Text c="dimmed" size="xs">
                  {participantAssignmentMode === 'manual'
                    ? 'In manual mode, this total follows the condition maximums below.'
                    : 'Enter the maximum number of participants for this stage.'}
                </Text>
              </Stack>
            </Stack>

            {betweenSubjectsFactors.length === 0 ? (
              <Text size="sm" c="dimmed">This study has no between-subjects factors to allocate.</Text>
            ) : (
              <ScrollArea h={360} type="auto">
                <BetweenSubjectsCombinationTable
                  stage={selectedStage}
                  participants={participants}
                  betweenSubjectsFactors={betweenSubjectsFactors}
                  combinations={betweenSubjectsCombinations}
                  desiredParticipantsDisabled={savingParticipantLimit || !editingLimitEnabled || participantAssignmentMode === 'even'}
                  onReviewInProgress={handleReviewInProgress}
                  onSetDesiredParticipants={handleSetDesiredParticipants}
                  onToggle={handleRequestConditionToggle}
                  showParticipantCounts
                  showParticipantLimits
                />
              </ScrollArea>
            )}
          </Stack>
        </Paper>
      ) : null}
    </Stack>
  );
}
