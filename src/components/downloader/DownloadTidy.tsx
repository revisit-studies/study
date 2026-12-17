import {
  ActionIcon,
  Alert,
  Box,
  Button,
  Flex,
  Group,
  LoadingOverlay,
  Modal,
  Progress,
  Space,
  Table,
  Text,
  Tooltip,
} from '@mantine/core';
import {
  IconAlertTriangle,
  IconBrandPython, IconLayoutColumns, IconTableExport, IconX,
} from '@tabler/icons-react';
import { useCallback, useMemo, useState } from 'react';
import type { GlobalStoreGraph } from '../../store/globalStoreProvenance';
import { GLOBAL_STORE_TASK } from '../../store/globalStoreProvenance';
import { getGlobalStoreHistory } from '../../store/globalStoreHistory';
import { ParticipantDataWithStatus } from '../../storage/types';
import { ParticipantStatus, getParticipantDataStatus } from '../../storage/participantStatus';
import { Prettify, StudyConfig } from '../../parser/types';
import { StorageEngine } from '../../storage/engines/types';
import { useStorageEngine } from '../../storage/storageEngineHooks';
import { FirebaseStorageEngine } from '../../storage/engines/FirebaseStorageEngine';
import { useAsync } from '../../store/hooks/useAsync';
import { useAuth } from '../../store/hooks/useAuth';
import { getCleanedDuration } from '../../utils/getCleanedDuration';
import { getOutOfFocusDuration, hasTabCapture } from '../../utils/windowFocus';
import { getCorrectAnswerDisplayValue, getSavedScoresForAnswer } from '../../utils/correctAnswer';
import { showNotification } from '../../utils/notifications';
import { studyComponentToIndividualComponent } from '../../utils/handleComponentInheritance';
import { parseConditionParam } from '../../utils/handleConditionLogic';
import { getAnswerIdentifier, getParticipantQualitativeCodes } from './qualitativeCodes';
import type { DownloadedQualitativeCodes } from './qualitativeCodes';
import { ensureStudyConfigModules } from '../../utils/studyModules';

const OPTIONAL_COMMON_PROPS = [
  'globalStoreBefore',
  'globalStoreAfter',
  'globalStoreOperations',
  'condition',
  'stage',
  'status',
  'rejectReason',
  'rejectTime',
  'percentComplete',
  'description',
  'instruction',
  'responsePrompt',
  'answer',
  'score',
  'correctAnswer',
  'duration',
  'cleanedDuration',
  'cleanedDurationStatus',
  'outOfFocusDuration',
  'outOfFocusDurationStatus',
  'meta',
  'transcript',
  'startTime',
  'endTime',
  'responseMin',
  'responseMax',
  'configHash',
  'metaData',
  'participantTags',
  'taskTags',
  'windowEvents',
] as const;

const REQUIRED_PROPS = [
  'participantId',
  'trialId',
  'trialOrder',
  'responseId',
] as const;

type OptionalProperty = (typeof OPTIONAL_COMMON_PROPS)[number];
const OPTIONAL_PROPERTY_DESCRIPTIONS: Record<OptionalProperty, string> = {
  globalStoreBefore: 'Adds the values of shared study variables just before each task was submitted, such as a running score or remaining budget.',
  globalStoreAfter: 'Adds the values of shared study variables just after each task was submitted, such as a running score or remaining budget.',
  globalStoreOperations: 'Adds the recorded changes to shared study variables for each task submission, such as points added to a running score.',
  condition: 'Adds the study conditions assigned to each participant. Multiple conditions are separated by commas; “default” means none were assigned.',
  stage: 'Adds the study stage recorded for each participant, such as a stage used to group participants into separate rounds of data collection.',
  status: 'Adds each participant’s current progress status: completed, in progress, rejected, timed out, or completed late.',
  rejectReason: 'Adds the reason a participant was rejected. This is blank for participants who were not rejected.',
  rejectTime: 'Adds the date and time a participant was rejected, in UTC (the same time zone for everyone). This is blank if they were not rejected.',
  percentComplete: 'Adds the percentage of each participant’s recorded tasks that have an end time. This measures task completion, not answer correctness.',
  description: 'Adds the task description written by the Study Designer in the study configuration.',
  instruction: 'Adds the task instructions written by the Study Designer in the study configuration.',
  responsePrompt: 'Adds the question or prompt associated with each answer.',
  answer: 'Adds the participant’s answer to each question. Answers with several parts are kept together in the same cell.',
  score: 'Adds the saved score for each answer as a percentage, rounded to the nearest whole number. This is blank if no score is saved for the current answer.',
  correctAnswer: 'Adds the expected answer, list of accepted answers, or allowed number range used to check each answer, when provided.',
  duration: 'Adds the time from the start to the end of each task, in milliseconds (1,000 milliseconds = 1 second).',
  cleanedDuration: 'Adds task time after subtracting recorded periods when the study page was hidden, for example when another tab was open. Values are in milliseconds; -1 means the time is unavailable or invalid.',
  cleanedDurationStatus: 'Explains why cleaned duration is unavailable. Tab capture can keep the study marked visible when a participant switches tabs.',
  outOfFocusDuration: 'Adds the time in milliseconds that the study window lacked focus during a trial with tab capture. This can include clicks in the address bar.',
  outOfFocusDurationStatus: 'Marks out-of-focus time as estimated when the study sampled focus because events from an embedded page were unavailable or incomplete. Brief switches can be missed.',
  meta: 'Adds extra information the Study Designer attached to each task, such as a category or difficulty label.',
  transcript: 'Adds a written transcript of the audio recorded for each task, when available.',
  startTime: 'Adds the date and time each task started, in UTC (the same time zone for everyone).',
  endTime: 'Adds the date and time each task ended, in UTC (the same time zone for everyone).',
  responseMin: 'Adds the lowest number a participant was allowed to enter for each numerical question, when a minimum was set.',
  responseMax: 'Adds the highest number a participant was allowed to enter for each numerical question, when a maximum was set.',
  configHash: 'Adds an identifier for the version of the study configuration assigned to each participant. Matching identifiers mean the participants were assigned the same version.',
  metaData: 'Adds a separate row for each participant containing recorded browser and device details, such as browser type, screen size, and language. These details appear only when the answer column is selected.',
  participantTags: 'Adds a separate row for each participant containing the analysis labels assigned to that participant. These labels appear only when the answer column is selected.',
  taskTags: 'Adds the analysis labels assigned to each participant’s individual task, such as labels used to categorize their response.',
  windowEvents: 'Adds a separate row for each task containing counts of recorded activity, such as mouse movements, key presses, and times the page became hidden or visible. These counts appear only when the answer column is selected.',
};

type RequiredProperty = (typeof REQUIRED_PROPS)[number];
type MetaProperty = `meta-${string}`;

type Property = OptionalProperty | RequiredProperty | MetaProperty;
// Cap in-flight transcript requests to avoid flooding browser/network/Firebase on large studies.
const TRANSCRIPTION_CONCURRENCY_LIMIT = 50;

// Downstream analysis scripts read these strings, so they stay lowercase and
// keep the historical spelling of the three original statuses.
const TIDY_STATUS_LABELS: Record<ParticipantStatus, string> = {
  completed: 'completed',
  inProgress: 'in progress',
  rejected: 'rejected',
  timedOut: 'timed out',
  completedLate: 'completed late',
};

async function runWithConcurrencyLimit(tasks: Array<() => Promise<void>>, concurrencyLimit: number) {
  const safeLimit = Math.max(1, concurrencyLimit);
  let nextIndex = 0;

  const runNext = async (): Promise<void> => {
    const currentIndex = nextIndex;
    nextIndex += 1;

    if (currentIndex >= tasks.length) {
      return;
    }

    await tasks[currentIndex]();
    await runNext();
  };

  const workers = Array.from({ length: Math.min(safeLimit, tasks.length) }, () => runNext());
  await Promise.all(workers);
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type TidyRow = Prettify<Record<RequiredProperty, any> & Partial<Record<OptionalProperty | MetaProperty, any>>> & Record<string, number | string[] | boolean | string | null>;

function formatTidyValue(value: unknown): string {
  const cell = value ?? '';
  return typeof cell === 'object' ? JSON.stringify(cell) : String(cell);
}

export function download(graph: string, filename: string) {
  const dataStr = `data:text/json;charset=utf-8,${encodeURIComponent(graph)}`;
  const downloadAnchorNode = document.createElement('a');
  downloadAnchorNode.setAttribute('href', dataStr);
  downloadAnchorNode.setAttribute('download', filename);
  document.body.appendChild(downloadAnchorNode); // required for firefox
  downloadAnchorNode.click();
  downloadAnchorNode.remove();
}

function participantDataToRows(
  participant: ParticipantDataWithStatus,
  properties: Property[],
  studyConfig?: StudyConfig,
  transcripts?: Record<string, string | null>,
  qualitativeCodes?: DownloadedQualitativeCodes,
  globalGraph?: GlobalStoreGraph,
): [TidyRow[], string[]] {
  const globalHistory = globalGraph ? getGlobalStoreHistory(globalGraph).filter((entry) => entry.active) : [];
  const percentComplete = ((Object.entries(participant.answers).filter(([_, entry]) => entry.endTime !== -1).length / (Object.entries(participant.answers).length)) * 100).toFixed(2);
  const newHeaders = new Set<string>();
  const participantConditions = parseConditionParam(participant.conditions ?? participant.searchParams?.condition);
  const conditionValue = participantConditions.length > 0 ? participantConditions.join(',') : 'default';
  const metaData = JSON.stringify(participant.metadata);
  const participantQualitativeTags = JSON.stringify(qualitativeCodes?.participantTags ?? []);

  return [[
    ...(properties.includes('participantTags') ? [{
      participantId: participant.participantId,
      trialId: 'participantTags',
      trialOrder: null,
      responseId: 'participantTags',
      answer: participantQualitativeTags,
      ...(properties.includes('condition') ? { condition: conditionValue } : {}),
      ...(properties.includes('stage') ? { stage: participant.stage } : {}),
    }] : []),
    ...(properties.includes('metaData') ? [{
      participantId: participant.participantId,
      trialId: 'metaData',
      trialOrder: null,
      responseId: 'metaData',
      answer: metaData,
      ...(properties.includes('condition') ? { condition: conditionValue } : {}),
      ...(properties.includes('stage') ? { stage: participant.stage } : {}),
    }] : []),
    ...Object.values(participant.answers).map((trialAnswer) => {
      // Get the whole component, including the base component if there is inheritance
      const trialId = trialAnswer.componentName;
      const { trialOrder } = trialAnswer;
      const trialConfig = studyConfig?.components?.[trialId];
      const completeComponent = trialConfig && studyConfig ? studyComponentToIndividualComponent(trialConfig, studyConfig) : undefined;
      const identifier = getAnswerIdentifier(trialAnswer);
      const taskQualitativeTags = JSON.stringify(qualitativeCodes?.taskTags[identifier] ?? []);
      const savedScores = getSavedScoresForAnswer(trialAnswer.checkAnswer, trialAnswer.answer);

      const duration = trialAnswer.endTime === -1 ? undefined : trialAnswer.endTime - trialAnswer.startTime;
      const cleanedDuration = getCleanedDuration(trialAnswer);
      const outOfFocusDuration = properties.includes('outOfFocusDuration')
        ? getOutOfFocusDuration(trialAnswer.windowEvents)
        : undefined;
      const focusWasSampled = properties.includes('outOfFocusDurationStatus')
        && trialAnswer.windowEvents?.some((event) => event?.[1] === 'windowfocus' && event[2] === 'sampling');
      const cleanedDurationStatus = hasTabCapture(trialAnswer.windowEvents) ? 'tab capture' : 'unavailable';

      const answersToLoopOver = Object.keys(trialAnswer.answer).length === 0 ? { '': undefined } : trialAnswer.answer;
      const rows = Object.entries(answersToLoopOver).map(([key, value]) => {
        const tidyRow: TidyRow = {
          participantId: participant.participantId,
          trialId,
          trialOrder,
          responseId: key,
        };

        const submission = globalHistory.find((entry) => entry.submission.answer.identifier === identifier);
        if (properties.includes('globalStoreBefore')) tidyRow.globalStoreBefore = submission ? JSON.stringify(submission.before) : null;
        if (properties.includes('globalStoreAfter')) tidyRow.globalStoreAfter = submission ? JSON.stringify(submission.after) : null;
        if (properties.includes('globalStoreOperations')) tidyRow.globalStoreOperations = submission ? JSON.stringify(submission.submission.operations) : null;
        Object.entries(trialAnswer.parameters).forEach(([_key, _value]) => {
          tidyRow[`parameters_${_key}`] = _value;
          newHeaders.add(`parameters_${_key}`);
        });

        const response = completeComponent?.response.find((resp) => resp.id === key);
        if (properties.includes('condition')) {
          tidyRow.condition = conditionValue;
        }
        if (properties.includes('stage')) {
          tidyRow.stage = participant.stage;
        }
        if (properties.includes('status')) {
          tidyRow.status = TIDY_STATUS_LABELS[getParticipantDataStatus(participant)];
        }
        if (properties.includes('rejectReason')) {
          tidyRow.rejectReason = participant.rejected ? participant.rejected.reason : undefined;
        }
        if (properties.includes('rejectTime')) {
          tidyRow.rejectTime = participant.rejected ? new Date(participant.rejected.timestamp).toISOString() : undefined;
        }
        if (properties.includes('configHash')) {
          tidyRow.configHash = participant.participantConfigHash;
        }
        if (properties.includes('percentComplete')) {
          tidyRow.percentComplete = percentComplete;
        }
        if (properties.includes('description')) {
          tidyRow.description = completeComponent?.description;
        }
        if (properties.includes('instruction')) {
          tidyRow.instruction = completeComponent?.instruction;
        }
        if (properties.includes('responsePrompt')) {
          tidyRow.responsePrompt = response?.prompt;
        }
        if (properties.includes('answer')) {
          tidyRow.answer = typeof value === 'object' ? JSON.stringify(value) : value;
        }
        if (properties.includes('score')) {
          const score = savedScores?.[key];
          tidyRow.score = score === undefined ? undefined : `${Math.round(score * 100)}%`;
        }
        if (properties.includes('taskTags')) {
          tidyRow.taskTags = taskQualitativeTags;
        }
        if (properties.includes('transcript')) {
          tidyRow.transcript = transcripts?.[`${participant.participantId}_${identifier}`] ?? undefined;
        }
        if (properties.includes('correctAnswer')) {
          const configCorrectAnswer = completeComponent?.correctAnswer?.find((ans) => ans.id === key);
          const answerCorrectAnswer = trialAnswer.correctAnswer?.find((ans) => ans.id === key);
          const correctAnswer = getCorrectAnswerDisplayValue(answerCorrectAnswer ?? configCorrectAnswer);
          tidyRow.correctAnswer = typeof correctAnswer === 'object' ? JSON.stringify(correctAnswer) : correctAnswer;
        }
        if (properties.includes('startTime')) {
          tidyRow.startTime = new Date(trialAnswer.startTime).toISOString();
        }
        if (properties.includes('endTime')) {
          tidyRow.endTime = new Date(trialAnswer.endTime).toISOString();
        }
        if (properties.includes('duration')) {
          tidyRow.duration = duration;
        }
        if (properties.includes('cleanedDuration')) {
          tidyRow.cleanedDuration = cleanedDuration;
        }
        if (properties.includes('cleanedDurationStatus') && cleanedDuration === -1) {
          tidyRow.cleanedDurationStatus = cleanedDurationStatus;
        }
        if (outOfFocusDuration !== undefined) {
          tidyRow.outOfFocusDuration = outOfFocusDuration;
        }
        if (focusWasSampled) {
          tidyRow.outOfFocusDurationStatus = 'estimated';
        }
        if (properties.includes('meta')) {
          tidyRow.meta = completeComponent?.meta ? JSON.stringify(completeComponent.meta, null, 2) : undefined;
        }
        if (properties.includes('responseMin')) {
          tidyRow.responseMin = response?.type === 'numerical' ? response.min : undefined;
        }
        if (properties.includes('responseMax')) {
          tidyRow.responseMax = response?.type === 'numerical' ? response.max : undefined;
        }
        return tidyRow;
      }).flat();

      if (properties.includes('windowEvents')) {
        const windowEventsCount = {
          focus: trialAnswer.windowEvents.filter((event) => event[1] === 'focus').length,
          input: trialAnswer.windowEvents.filter((event) => event[1] === 'input').length,
          keydown: trialAnswer.windowEvents.filter((event) => event[1] === 'keydown').length,
          keyup: trialAnswer.windowEvents.filter((event) => event[1] === 'keyup').length,
          mousemove: trialAnswer.windowEvents.filter((event) => event[1] === 'mousemove').length,
          mousedown: trialAnswer.windowEvents.filter((event) => event[1] === 'mousedown').length,
          mouseup: trialAnswer.windowEvents.filter((event) => event[1] === 'mouseup').length,
          resize: trialAnswer.windowEvents.filter((event) => event[1] === 'resize').length,
          scroll: trialAnswer.windowEvents.filter((event) => event[1] === 'scroll').length,
          visibility: trialAnswer.windowEvents.filter((event) => event[1] === 'visibility').length,
          gamepadconnection: trialAnswer.windowEvents.filter((event) => event[1] === 'gamepadconnection').length,
          gamepadbuttondown: trialAnswer.windowEvents.filter((event) => event[1] === 'gamepadbuttondown').length,
          gamepadbuttonup: trialAnswer.windowEvents.filter((event) => event[1] === 'gamepadbuttonup').length,
          gamepadaxis: trialAnswer.windowEvents.filter((event) => event[1] === 'gamepadaxis').length,
          recording: trialAnswer.windowEvents.filter((event) => event[1] === 'recording').length,
        };

        // Add a window events count row for each component
        rows.push({
          participantId: participant.participantId,
          trialId,
          trialOrder,
          responseId: 'windowEvents',
          answer: JSON.stringify(windowEventsCount),
          ...(properties.includes('condition') ? { condition: conditionValue } : {}),
          ...(properties.includes('stage') ? { stage: participant.stage } : {}),
        } as TidyRow);
      }

      return rows;
    }).flat()], Array.from(newHeaders)];
}

function hasStoredStudyConfig(config: StudyConfig | null | undefined): config is StudyConfig {
  return config ? Object.keys(config).length > 0 : false;
}

export async function getTableData(
  selectedProperties: Property[],
  data: ParticipantDataWithStatus[],
  storageEngine: StorageEngine | undefined,
  studyId: string,
  hasAudio?: boolean,
  authEmail = 'temp',
) {
  if (!storageEngine) {
    return { header: [], rows: [], missingConfigCount: 0 };
  }

  const combinedProperties = [...REQUIRED_PROPS, ...selectedProperties];

  const allConfigHashes = [...new Set(data.map((part) => part.participantConfigHash))];
  const allConfigs = await storageEngine.getAllConfigsFromHash(allConfigHashes, studyId);
  // Scoring answers needs the scorers each participant's config names. Without
  // them, scores would be missing or wrong, so a failed download stops the table.
  await ensureStudyConfigModules(Object.values(allConfigs), { requireDynamicFunctions: false });
  const participantsMissingConfig = data.filter((participant) => !hasStoredStudyConfig(allConfigs[participant.participantConfigHash]));

  const transcripts: Record<string, string | null> = {};
  const transcriptAvailable = storageEngine.getEngine() === 'firebase' && !!hasAudio;
  if (selectedProperties.includes('transcript') && transcriptAvailable) {
    const allAnswers = data.flatMap((p) => Object.values(p.answers)
      // Only fetch transcripts for trials that were actually started or completed.
      .filter((answer) => ((answer?.endTime ?? -1) > 0) || ((answer?.startTime ?? -1) > 0))
      .map((answer) => ({ answer, participantId: p.participantId })));
    const tasks = allAnswers.map(({ answer, participantId }) => async () => {
      const identifier = getAnswerIdentifier(answer);
      const key = `${participantId}_${identifier}`;

      try {
        const t = await (storageEngine as FirebaseStorageEngine).getTranscription(answer.assetIdentifier ?? identifier, participantId);
        const text = t?.results?.map((r) => r.alternatives?.[0]?.transcript).join(' ');
        transcripts[key] = text || null;
      } catch {
        transcripts[key] = null;
      }
    });
    await runWithConcurrencyLimit(tasks, TRANSCRIPTION_CONCURRENCY_LIMIT);
  }

  const hasCondition = data.some((p) => {
    const legacyStudyCondition = (p as { studyCondition?: string | string[] }).studyCondition;
    return parseConditionParam(p.conditions ?? legacyStudyCondition ?? p.searchParams?.condition).length > 0;
  });
  const header = combinedProperties
    .filter((p) => p !== 'condition' || hasCondition)
    .filter((p) => p !== 'metaData')
    .filter((p) => p !== 'participantTags')
    .filter((p) => p !== 'windowEvents');
  const allData = await Promise.all(data.map(async (participant) => {
    const participantConfig = allConfigs[participant.participantConfigHash];
    const qualitativeCodes = selectedProperties.includes('participantTags') || selectedProperties.includes('taskTags')
      ? await getParticipantQualitativeCodes(storageEngine, authEmail, participant)
      : undefined;
    const globalProvenance = selectedProperties.some((property) => ['globalStoreBefore', 'globalStoreAfter', 'globalStoreOperations'].includes(property)) && participant.globalStoreHead
      ? await storageEngine.getProvenance(GLOBAL_STORE_TASK, participant.participantId) : null;
    const partDataToRows = await participantDataToRows(
      participant,
      combinedProperties,
      hasStoredStudyConfig(participantConfig) ? participantConfig : undefined,
      transcripts,
      qualitativeCodes,
      globalProvenance?.globalStore && participant.globalStoreHead
        ? { ...globalProvenance.globalStore, current: participant.globalStoreHead as GlobalStoreGraph['current'] } : undefined,
    );

    return partDataToRows;
  }));

  const rows = allData.map((partData) => partData[0]);
  const newHeaders = new Set(allData.map((partData) => partData[1]).flat());

  // Sort rows by participantId and trialOrder
  const flatRows = rows.flat().sort((a, b) => {
    const participantIdCompare = a.participantId.localeCompare(b.participantId);
    if (participantIdCompare) {
      return participantIdCompare;
    }

    return Number(a.trialOrder ?? -1) - Number(b.trialOrder ?? -1);
  });

  return {
    header: [...header, ...newHeaders],
    rows: flatRows,
    missingConfigCount: participantsMissingConfig.length,
  };
}

export function DownloadTidy({
  opened,
  close,
  filename,
  data,
  studyId,
  hasAudio,
}: {
  opened: boolean;
  close: () => void;
  filename: string;
  data: ParticipantDataWithStatus[];
  studyId: string;
  hasAudio?: boolean;
}) {
  const [isDownloading, setIsDownloading] = useState(false);
  const [downloadProgress, setDownloadProgress] = useState(0);
  const [showTranscriptWarning, setShowTranscriptWarning] = useState(false);
  const auth = useAuth();

  const [selectedProperties, setSelectedProperties] = useState<Array<OptionalProperty>>([
    'condition',
    'stage',
    'status',
    'rejectReason',
    'description',
    'rejectTime',
    'percentComplete',
    'instruction',
    'responsePrompt',
    'answer',
    'score',
    'correctAnswer',
    'duration',
    'cleanedDuration',
    'cleanedDurationStatus',
    'outOfFocusDuration',
    'outOfFocusDurationStatus',
  ]);

  const { storageEngine } = useStorageEngine();
  const { value: tableData, status: tableDataStatus, error: tableError } = useAsync(getTableData, [selectedProperties, data, storageEngine, studyId, hasAudio, auth.user.user?.email || 'temp']);
  const isFirebase = storageEngine?.getEngine() === 'firebase';
  const transcriptAvailable = isFirebase && !!hasAudio;
  const selectedParticipantCount = data.length;
  const warnLargeTranscriptDownload = selectedProperties.includes('transcript') && selectedParticipantCount > 50;
  const missingConfigCount = tableData?.missingConfigCount ?? 0;

  const downloadTidy = useCallback(async (skipWarning = false) => {
    if (!tableData) {
      return;
    }

    if (warnLargeTranscriptDownload && !skipWarning) {
      setShowTranscriptWarning(true);
      return;
    }

    setShowTranscriptWarning(false);

    setIsDownloading(true);
    setDownloadProgress(0);

    try {
      const lines: string[] = [tableData.header.join(',')];
      const totalRows = tableData.rows.length;

      const chunkSize = 100;
      const buildCsv = async (): Promise<void> => {
        let startIndex = 0;

        while (startIndex < totalRows) {
          const endIndex = Math.min(startIndex + chunkSize, totalRows);

          for (let index = startIndex; index < endIndex; index += 1) {
            const row = tableData.rows[index];
            const serializedRow = tableData.header.map((header) => {
              const fieldValue = formatTidyValue(row[header]);
              // Escape double quotes by replacing them with two double quotes
              const escapedValue = fieldValue.replace(/"/g, '""');
              return `"${escapedValue}"`; // Double-quote the field value
            }).join(',');
            lines.push(serializedRow);
          }

          setDownloadProgress(totalRows === 0 ? 100 : Math.round((endIndex / totalRows) * 100));
          startIndex = endIndex;

          if (startIndex < totalRows) {
            // eslint-disable-next-line no-await-in-loop
            await new Promise<void>((resolve) => {
              setTimeout(resolve, 0);
            });
          }
        }
      };

      await buildCsv();

      download(lines.join('\n'), filename);
    } finally {
      setDownloadProgress(100);
      setTimeout(() => {
        setIsDownloading(false);
        setDownloadProgress(0);
      }, 250);
    }
  }, [filename, tableData, warnLargeTranscriptDownload]);

  const handlePythonExportTIDY = useCallback(() => {
    if (!tableData) {
      return;
    }

    window.parent.postMessage({ type: 'revisitWidget/PYTHON_EXPORT_TIDY', payload: tableData }, '*');
    showNotification({ title: 'Success', message: 'Data sent to python notebook', color: 'green' });
  }, [tableData]);

  const caption = useMemo(() => {
    if (!tableData) {
      return '';
    }

    const numRowsShown = tableData.rows.length > 5 ? 5 : tableData.rows.length;
    const plural = numRowsShown === 1 ? '' : 's';
    return `This is a preview of the first ${plural ? numRowsShown : ''} row${plural} of the CSV. The full CSV contains ${tableData.rows.length} row${plural}.`;
  }, [tableData]);

  return (
    <Modal
      opened={opened}
      size="90%"
      onClose={close}
      title="Tidy CSV Exporter"
      centered
      withCloseButton={false}
      closeOnClickOutside={!(isDownloading || (showTranscriptWarning && warnLargeTranscriptDownload))}
      closeOnEscape={!(isDownloading || (showTranscriptWarning && warnLargeTranscriptDownload))}
    >
      {showTranscriptWarning && warnLargeTranscriptDownload && (
        <Alert color="orange" icon={<IconAlertTriangle />} mb="sm">
          This export includes transcripts for
          {' '}
          {selectedParticipantCount}
          {' '}
          selected participants, so it may take a while.
        </Alert>
      )}
      {missingConfigCount > 0 && (
        <Alert
          color="orange"
          icon={<IconAlertTriangle />}
          mb="sm"
          styles={{
            icon: {
              alignSelf: 'center',
            },
          }}
        >
          <Flex direction="column">
            <Text size="sm">
              Stored study configs could not be loaded for
              {' '}
              {missingConfigCount}
              {' '}
              selected
              {' '}
              {missingConfigCount === 1 ? 'participant' : 'participants'}
              {'. '}
              Config-derived columns, such as description and instruction, may be blank for those rows.
            </Text>
            <Text size="sm">
              To restore the current config, reload the study page. However, historical configs that differ from the current config must be restored from a storage snapshot or backup.
            </Text>
          </Flex>
        </Alert>
      )}
      {isDownloading && (
        <Progress value={downloadProgress} animated />
      )}
      <Box>
        <Flex align="center" gap="xs" mb="xs">
          <IconLayoutColumns size={16} />
          <Text size="sm" fw={500}>Optional columns:</Text>
        </Flex>
        <Tooltip.Group openDelay={0} closeDelay={0}>
          <Flex wrap="wrap" gap="4px">
            {OPTIONAL_COMMON_PROPS.filter((prop) => prop !== 'transcript' || transcriptAvailable).map((prop) => {
              const isSelected = selectedProperties.includes(prop);

              const button = (
                <Button
                  key={prop}
                  variant={isSelected ? 'light' : 'subtle'}
                  color={isSelected ? 'blue' : 'gray'}
                  size="xs"
                  onClick={() => {
                    if (isSelected) {
                      setSelectedProperties(selectedProperties.filter((p) => p !== prop));
                    } else {
                      setSelectedProperties([...selectedProperties, prop]);
                    }
                  }}
                  styles={{
                    root: {
                      fontSize: '14px',
                      height: 'auto',
                      padding: '4px 8px',
                      borderRadius: '6px',
                    },
                  }}
                >
                  {prop}
                </Button>
              );

              return (
                <Tooltip key={prop} label={OPTIONAL_PROPERTY_DESCRIPTIONS[prop]} multiline w={320} withArrow styles={{ tooltip: { pointerEvents: 'none' } }} transitionProps={{ duration: 0 }} events={{ hover: true, focus: true, touch: true }}>
                  {button}
                </Tooltip>
              );
            })}
          </Flex>
        </Tooltip.Group>
      </Box>

      <Space h="md" />

      <Box h={400} style={{ width: '100%', overflow: 'scroll' }}>
        {tableDataStatus === 'success' && tableData
          ? (
            <Table striped captionSide="bottom" withTableBorder>
              <Table.Thead>
                <Table.Tr>
                  {tableData.header.map((header) => (
                    <Table.Th
                      key={header}
                      style={{
                        whiteSpace: 'nowrap',
                        minWidth: ['description', 'instruction', 'participantId'].includes(header) ? 200 : undefined,
                      }}
                    >
                      <Flex direction="row" justify="space-between" align="center">
                        {header}
                        {!REQUIRED_PROPS.includes(header as never) && (
                          <ActionIcon onClick={() => setSelectedProperties(selectedProperties.filter((prop) => prop !== header))} style={{ marginBottom: -3, marginLeft: 8 }} variant="subtle" color="gray">
                            <IconX size={16} />
                          </ActionIcon>
                        )}
                      </Flex>
                    </Table.Th>
                  ))}
                </Table.Tr>
              </Table.Thead>
              <Table.Tbody>
                {tableData.rows.slice(0, 5).map((row, index) => (
                  <Table.Tr key={index}>
                    {tableData.header.map((header) => (
                      <Table.Td
                        key={`${index} - ${header}`}
                        style={{
                          whiteSpace: ['description', 'instruction', 'participantId'].includes(header) ? 'normal' : 'nowrap',
                        }}
                      >
                        {formatTidyValue(row[header])}
                      </Table.Td>
                    ))}
                  </Table.Tr>
                ))}
              </Table.Tbody>
            </Table>
          ) : tableDataStatus === 'error' && tableError ? <Alert variant="light" color="red">{tableError.message}</Alert> : null}
        <LoadingOverlay visible={tableDataStatus === 'pending' || tableDataStatus === 'idle'} />
      </Box>

      <Space h="sm" />

      <Flex justify="center" fz="sm" c="dimmed">
        <Text>{caption}</Text>
      </Flex>

      <Space h="md" />

      <Group justify="right">
        {!(showTranscriptWarning && warnLargeTranscriptDownload) && (
          <Button onClick={close} color="dark" variant="subtle" disabled={isDownloading}>
            Close
          </Button>
        )}

        {showTranscriptWarning && warnLargeTranscriptDownload && (
          <Button
            variant="subtle"
            color="gray"
            onClick={() => setShowTranscriptWarning(false)}
            disabled={isDownloading}
          >
            Cancel
          </Button>
        )}

        <Button
          leftSection={<IconTableExport />}
          onClick={() => { downloadTidy(showTranscriptWarning); }}
          data-autofocus
          disabled={isDownloading || !tableData}
          color={showTranscriptWarning && warnLargeTranscriptDownload ? 'orange' : undefined}
        >
          {showTranscriptWarning && warnLargeTranscriptDownload ? 'Continue Download' : 'Download'}
        </Button>

        {
          studyId === '__revisit-widget' && (
            <Button
              onClick={handlePythonExportTIDY}
              disabled={isDownloading}
            >
              <IconBrandPython />
            </Button>
          )
        }
      </Group>
    </Modal>
  );
}
