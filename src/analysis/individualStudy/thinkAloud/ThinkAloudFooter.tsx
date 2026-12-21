import {
  ActionIcon,
  Alert,
  AppShell,
  Button,
  Center,
  ColorSwatch,
  Group, HoverCard, Popover, SegmentedControl, Select, Stack, Text,
  Tooltip,
} from '@mantine/core';
import { useLocation, useNavigate, useSearchParams } from 'react-router';
import {
  Ref, useCallback, useEffect, useMemo, useState,
} from 'react';
import * as d3 from 'd3';

import {
  IconArrowLeft, IconArrowRight, IconDeviceDesktopDown, IconInfoCircle, IconMusicDown, IconPalette, IconPlayerPauseFilled, IconPlayerPlayFilled, IconRestore,
} from '@tabler/icons-react';
import type { ParticipantData } from '../../../storage/types';
import { useAsync } from '../../../store/hooks/useAsync';
import { useAuth } from '../../../store/hooks/useAuth';
import {
  EditedText, ParticipantTags, Tag, TranscribedAudio, TranscriptLinesWithTimes,
} from './types';
import { AudioProvenanceVis } from '../../../components/audioAnalysis/AudioProvenanceVis';
import { TranscriptSegmentsVis } from './TranscriptSegmentsVis';
import { TagSelector } from './tags/TagSelector';
import { encryptIndex } from '../../../utils/encryptDecryptIndex';
import { parseTrialOrder } from '../../../utils/parseTrialOrder';
import { PREFIX } from '../../../utils/Prefix';
import { handleTaskAudio, handleTaskRecordings } from '../../../utils/handleDownloadFiles';
import { ParticipantRejectModal } from '../ParticipantRejectModal';
import { StorageEngine } from '../../../storage/engines/types';
import { useReplayContext } from '../../../store/hooks/useReplay';
import {
  buildProvenanceLegendEntries,
} from '../../../components/audioAnalysis/provenanceColors';
import { revisitPageId, syncChannel } from '../../../utils/syncReplay';
import { getCombinedProvenance, getLegacyStoredAnswerProvenance } from '../../../store/provenance';
import { buildTaskNavigationTarget } from './taskNavigation';
import { getAudioSegmentIndex } from '../../../store/audioSegments';

const margin = {
  left: 5, top: 0, right: 5, bottom: 0,
};

function getParticipantData(trrackId: string | undefined, storageEngine: StorageEngine | undefined) {
  if (storageEngine) {
    return storageEngine.getParticipantData(trrackId);
  }

  return null;
}

function getLegacyProvenance(answer: unknown) {
  return getLegacyStoredAnswerProvenance(answer);
}

async function getTaskProvenance(
  storageEngine: StorageEngine | undefined,
  participantId: string,
  currentTrial: string,
  answer: unknown,
) {
  const legacyProvenance = getLegacyProvenance(answer);

  if (!storageEngine || !participantId || !currentTrial) {
    return legacyProvenance;
  }

  try {
    return await getCombinedProvenance(storageEngine, currentTrial, participantId) ?? legacyProvenance;
  } catch {
    return legacyProvenance;
  }
}

async function getParticipantTags(authEmail: string, trrackId: string | undefined, studyId: string, storageEngine: StorageEngine | undefined) {
  if (storageEngine && trrackId) {
    return (await storageEngine.getAllParticipantAndTaskTags(authEmail, trrackId));
  }

  return null;
}

async function getTags(storageEngine: StorageEngine | undefined, type: 'participant' | 'task' | 'text') {
  if (storageEngine) {
    const tags = await storageEngine.getTags(type);
    if (Array.isArray(tags)) {
      return tags;
    }
    return [];
  }

  return [];
}

function getBrowser(ua: string) {
  if (/Edg\//.test(ua)) return 'Edge';
  if (/Chrome\//.test(ua)) return 'Chrome';
  if (/Firefox\//.test(ua)) return 'Firefox';
  if (/Safari\//.test(ua)) return 'Safari';
  return 'Unknown';
}

function AudioCoverageWarning({
  storageEngine, participantId, assetIdentifier, isReplay,
}: {
  storageEngine: StorageEngine; participantId: string; assetIdentifier: string; isReplay: boolean;
}) {
  const { value: index, status } = useAsync(getAudioSegmentIndex, [storageEngine, participantId, assetIdentifier]);
  if (status !== 'success') return null;
  const message = !index
    ? 'Recording coverage could not be verified. Playback and transcription may be incomplete.'
    : index.segments.length === 0
      ? 'No audio clips were captured for this visit.'
      : index.interrupted || index.segments.length > 1
        ? 'Recording was interrupted. Playback and transcription cover only the first clip, when available. Download the audio ZIP for all available clips.'
        : null;
  if (!message) return null;
  return (
    <div style={isReplay ? {
      position: 'absolute', top: -5, left: 5, transform: 'translateY(-100%)',
    } : { padding: 5 }}
    >
      <Alert color="orange" icon={<IconInfoCircle />}>{message}</Alert>
    </div>
  );
}

export function ThinkAloudFooter({
  replayAnswers, visibleParticipants, rawTranscript, currentShownTranscription, width, onTimeUpdate, isReplay, editedTranscript, currentTrial, saveProvenance, jumpedToLine = 0, studyId, setHasAudio, storageEngine, footerRef,
}: {
  replayAnswers?: ParticipantData['answers'],
  visibleParticipants: string[], rawTranscript: TranscribedAudio | null, currentShownTranscription: number | null, width: number, onTimeUpdate: (n: number) => void, isReplay: boolean, editedTranscript?: EditedText[], currentTrial: string, saveProvenance: (prov: unknown) => void, jumpedToLine?: number, studyId: string, setHasAudio: (b: boolean) => void, storageEngine: StorageEngine | undefined, footerRef?: Ref<HTMLElement>,
}) {
  const auth = useAuth();

  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();
  const location = useLocation();

  const participantId = useMemo(() => searchParams.get('participantId') || '', [searchParams]);

  const { value: storedParticipant } = useAsync(getParticipantData, [participantId, storageEngine]);
  const participant = useMemo(() => (storedParticipant && replayAnswers ? { ...storedParticipant, answers: replayAnswers } : storedParticipant), [storedParticipant, replayAnswers]);
  const { value: provenanceGraph } = useAsync(getTaskProvenance, [storageEngine, participantId, currentTrial, participant?.answers[currentTrial]]);

  const { value: taskTags, execute: pullTags } = useAsync(getTags, [storageEngine, 'task']);

  const { value: allParticipantTags, execute: pullAllParticipantTags } = useAsync(getTags, [storageEngine, 'participant']);

  const {
    isPlaying, setIsPlaying, speed, setSpeed, setSeekTime, hasEnded,
  } = useReplayContext();

  const assetIdentifier = participant?.answers[currentTrial]?.assetIdentifier ?? currentTrial;
  const assetKey = `${participantId}\u0000${assetIdentifier}`;
  const [audio, setAudio] = useState<{ key: string; url: string | null }>({ key: '', url: null });
  const [screenRecording, setScreenRecording] = useState<{ key: string; url: string | null }>({ key: '', url: null });
  const [webcamRecording, setWebcamRecording] = useState<{ key: string; url: string | null }>({ key: '', url: null });
  const audioUrl = audio.key === assetKey ? audio.url : null;
  const screenRecordingUrl = screenRecording.key === assetKey ? screenRecording.url : null;
  const entireScreenVerification = participant?.answers[currentTrial]?.entireScreenVerification;
  const webcamRecordingUrl = webcamRecording.key === assetKey ? webcamRecording.url : null;

  useEffect(() => {
    let cancelled = false;
    const loadedUrls: string[] = [];
    const releaseUrl = (url: string | null) => {
      if (url?.startsWith('blob:')) {
        URL.revokeObjectURL(url);
      }
    };
    const setLoadedAsset = (
      setter: (value: { key: string; url: string | null }) => void,
      url: string | null,
    ) => {
      if (cancelled) {
        releaseUrl(url);
        return;
      }
      if (url) loadedUrls.push(url);
      setter({ key: assetKey, url });
    };

    async function fetchAssetsUrl() {
      setAudio({ key: assetKey, url: null });
      setScreenRecording({ key: assetKey, url: null });
      setWebcamRecording({ key: assetKey, url: null });

      if (!storageEngine || !participantId || !currentTrial) {
        return;
      }

      try {
        const url = await storageEngine.getAudioUrl(assetIdentifier, participantId);
        setLoadedAsset(setAudio, url);
      } catch {
        if (!cancelled) {
          setAudio({ key: assetKey, url: null });
        }
      }

      try {
        const url = await storageEngine.getScreenRecordingUrl(assetIdentifier, participantId);
        setLoadedAsset(setScreenRecording, url);
      } catch {
        if (!cancelled) {
          setScreenRecording({ key: assetKey, url: null });
        }
      }

      try {
        const url = await storageEngine.getWebcamRecordingUrl(assetIdentifier, participantId);
        setLoadedAsset(setWebcamRecording, url);
      } catch {
        if (!cancelled) {
          setWebcamRecording({ key: assetKey, url: null });
        }
      }
    }

    fetchAssetsUrl();

    return () => {
      cancelled = true;
      loadedUrls.forEach(releaseUrl);
    };
  }, [assetKey, assetIdentifier, currentTrial, participantId, storageEngine]);

  const handleDownloadAudio = useCallback(async () => {
    if (!storageEngine || !participantId || !currentTrial) {
      return;
    }

    await handleTaskAudio({
      storageEngine,
      participantId,
      identifier: assetIdentifier,
      audioUrl,
    });
  }, [assetIdentifier, storageEngine, participantId, currentTrial, audioUrl]);

  const handleDownloadRecordings = useCallback(async () => {
    if (!storageEngine || !participantId || !currentTrial) {
      return;
    }

    await handleTaskRecordings({
      storageEngine,
      participantId,
      identifier: assetIdentifier,
      includeScreen: !!screenRecordingUrl,
      includeWebcam: !!webcamRecordingUrl,
      screenRecordingUrl,
      webcamRecordingUrl,
    });
  }, [assetIdentifier, storageEngine, participantId, currentTrial, screenRecordingUrl, webcamRecordingUrl]);

  const [transcriptLines, setTranscriptLines] = useState<TranscriptLinesWithTimes[] | null>(null);

  const { value: participantTags, execute: pullParticipantTags } = useAsync(getParticipantTags, [auth.user.user?.email || 'temp', participantId, studyId, storageEngine]);

  const [localParticipantTags, setLocalParticipantTags] = useState<ParticipantTags>();

  useEffect(() => {
    if (participantTags) {
      setLocalParticipantTags(participantTags);
    }
  }, [participantTags]);

  const currentTrialClean = useMemo(() => {
    if (currentTrial.includes('__dynamicLoading')) {
      return '';
    }

    return participant?.answers[currentTrial]?.componentName ?? '';
  }, [currentTrial, participant]);

  const xScale = useMemo(() => {
    if (!participant || !participant.answers[currentTrial]) {
      return null;
    }

    const allStartTimes = Object.values(participant.answers || {}).map((answer) => [answer.startTime, answer.endTime]).flat();

    const extent = d3.extent(allStartTimes) as [number, number];

    const scale = d3.scaleLinear([margin.left, width + margin.left + margin.right]).domain(currentTrial ? [participant.answers[currentTrial].startTime, participant.answers[currentTrial].endTime] : extent).clamp(true);

    return scale;
  }, [participant, currentTrial, width]);

  useEffect(() => {
    const lines: TranscriptLinesWithTimes[] = [];

    if (!editedTranscript || editedTranscript.length === 0) {
      setTranscriptLines(null);

      return;
    }

    editedTranscript.forEach((l, i) => {
      if (rawTranscript && (i === 0 || l.transcriptMappingStart !== editedTranscript[i - 1].transcriptMappingStart)) {
        lines.push({
          start: i === 0 ? 0 : rawTranscript.results[l.transcriptMappingStart - 1].resultEndTime as number,
          end: i === editedTranscript.length - 1 ? rawTranscript.results[l.transcriptMappingEnd].resultEndTime as number + 500 : rawTranscript.results[l.transcriptMappingEnd].resultEndTime as number,
          lineStart: l.transcriptMappingStart,
          lineEnd: l.transcriptMappingEnd,
          tags: editedTranscript.filter((t) => t.transcriptMappingStart === l.transcriptMappingStart && t.transcriptMappingEnd === l.transcriptMappingEnd).map((t) => t.selectedTags),
        });
      }
    });

    setTranscriptLines(lines);
  }, [editedTranscript, setTranscriptLines, rawTranscript]);

  const nextParticipantCallback = useCallback((indexChange: number) => {
    let index = visibleParticipants.findIndex((part) => part === participantId) + indexChange;

    if (index >= visibleParticipants.length) {
      index = 0;
    } else if (index < 0) {
      index = visibleParticipants.length - 1;
    }

    syncChannel.postMessage({
      key: 'participantId',
      value: visibleParticipants[index],
    });

    setSearchParams((params) => {
      params.set('participantId', visibleParticipants[index] || '');
      params.delete('globalStoreNode');
      return params;
    });
  }, [participantId, setSearchParams, visibleParticipants]);

  const orderedAnswers = useMemo(() => {
    if (!participant) {
      return [];
    }

    const answers = Object.values(participant.answers);
    answers.sort((answerA, answerB) => {
      const a = parseTrialOrder(answerA.trialOrder);
      const b = parseTrialOrder(answerB.trialOrder);

      if (a.step !== b.step) {
        return (a.step ?? Number.MAX_SAFE_INTEGER) - (b.step ?? Number.MAX_SAFE_INTEGER);
      }

      if (a.funcIndex !== b.funcIndex) {
        return (a.funcIndex ?? -1) - (b.funcIndex ?? -1);
      }

      return answerA.identifier.localeCompare(answerB.identifier);
    });

    return answers;
  }, [participant]);

  const navigateToTask = useCallback((answerIdentifier: string) => {
    if (!participant) {
      return;
    }

    const answer = participant.answers[answerIdentifier];
    if (!answer) {
      return;
    }

    const navigationTarget = buildTaskNavigationTarget({
      answerIdentifier,
      trialOrder: answer.trialOrder,
      isReplay,
      studyId,
      search: location.search,
    });

    if (!navigationTarget) {
      return;
    }

    navigate(navigationTarget);

    if (answer.trialOrder) {
      syncChannel.postMessage({
        key: 'trialOrder',
        value: answer.trialOrder,
      });
    }
  }, [isReplay, location.search, navigate, participant, studyId]);

  const nextTaskCallback = useCallback((indexChange: number) => {
    if (!currentTrial || orderedAnswers.length === 0) {
      return;
    }

    const currentIndex = orderedAnswers.findIndex((answer) => answer.identifier === currentTrial);
    if (currentIndex === -1) {
      const fallbackIndex = indexChange >= 0 ? 0 : orderedAnswers.length - 1;
      navigateToTask(orderedAnswers[fallbackIndex].identifier);
      return;
    }

    let nextIndex = currentIndex + indexChange;
    if (nextIndex >= orderedAnswers.length) {
      nextIndex = 0;
    } else if (nextIndex < 0) {
      nextIndex = orderedAnswers.length - 1;
    }

    navigateToTask(orderedAnswers[nextIndex].identifier);
  }, [currentTrial, navigateToTask, orderedAnswers]);

  const setTags = useCallback(async (_tags: Tag[], type: 'task' | 'participant') => {
    if (!storageEngine) {
      return;
    }

    await storageEngine.saveTags(_tags, type);
    if (type === 'task') {
      await pullTags(storageEngine, type);
    } else {
      await pullAllParticipantTags(storageEngine, type);
    }
  }, [pullAllParticipantTags, pullTags, storageEngine]);

  const editTaskTagCallback = useCallback(async (oldTag: Tag, newTag: Tag) => {
    if (!taskTags) {
      return;
    }

    const tagIndex = taskTags.findIndex((t) => t.id === oldTag.id);
    const tagsCopy = Array.from(taskTags);
    tagsCopy[tagIndex] = newTag;

    await setTags(tagsCopy, 'task');
  }, [setTags, taskTags]);

  const editParticipantTagCallback = useCallback(async (oldTag: Tag, newTag: Tag) => {
    if (!allParticipantTags) {
      return;
    }

    const tagIndex = allParticipantTags.findIndex((t) => t.id === oldTag.id);
    const tagsCopy = Array.from(allParticipantTags);
    tagsCopy[tagIndex] = newTag;

    await setTags(tagsCopy, 'participant');
  }, [setTags, allParticipantTags]);

  const createTaskTagCallback = useCallback((t: Tag) => setTags([...(taskTags || []), t], 'task'), [setTags, taskTags]);

  const createParticipantTagCallback = useCallback((t: Tag) => setTags([...(allParticipantTags || []), t], 'participant'), [allParticipantTags, setTags]);

  useEffect(() => {
    const t = transcriptLines ? transcriptLines[jumpedToLine]?.start || 0 : 0;
    setSeekTime(t + 0.001);
  }, [jumpedToLine, transcriptLines, setSeekTime]);

  const [timeString, setTimeString] = useState<string>('');

  const provenanceLegendEntries = useMemo(() => {
    if (!provenanceGraph) {
      return new Map<string, { label: string; color: string }>();
    }

    return buildProvenanceLegendEntries(Object.values(provenanceGraph));
  }, [provenanceGraph]);

  const tasksList = useMemo(() => orderedAnswers
    .filter((answer) => answer.identifier && answer.componentName)
    .map((answer) => ({
      label: answer.componentName,
      value: answer.identifier,
    })), [orderedAnswers]);

  const transcriptHref = useMemo(() => `${PREFIX}analysis/stats/${studyId}/tagging${currentTrial ? `/${encodeURIComponent(currentTrial)}` : ''}?participantId=${participantId}&revisitPageId=${revisitPageId}`, [currentTrial, participantId, studyId]);

  const replayHref = useMemo(() => {
    const { step, funcIndex } = parseTrialOrder(participant?.answers[currentTrial]?.trialOrder);
    const currentStep = step ?? 0;
    const funcPath = funcIndex === null ? '' : `/${encryptIndex(funcIndex)}`;

    return `${PREFIX}${studyId}/${encryptIndex(currentStep)}${funcPath}?participantId=${participantId}&revisitPageId=${revisitPageId}`;
  }, [currentTrial, participant, participantId, studyId]);

  const participantMatchesSelection = participant?.participantId === participantId;
  const participantUsedSameBrowser = useMemo(() => getBrowser(participant?.metadata?.userAgent ?? '') === getBrowser(navigator.userAgent), [participant]);

  const [browserWarningDismissed, setBrowserWarningDismissed] = useState(false);
  useEffect(() => {
    setBrowserWarningDismissed(false);
  }, [participantId, screenRecordingUrl, webcamRecordingUrl]);

  return (
    <AppShell.Footer ref={footerRef} zIndex={101} withBorder={false}>
      {participantMatchesSelection && participant?.answers[currentTrial]?.hasAudioSegmentIndex && storageEngine && (
        <AudioCoverageWarning key={assetKey} storageEngine={storageEngine} participantId={participantId} assetIdentifier={assetIdentifier} isReplay={isReplay} />
      )}
      {currentTrial && participant && currentTrialClean === '' && (
        <div style={isReplay ? {
          position: 'absolute', top: -5, left: 5, transform: 'translateY(-100%)',
        } : { padding: 5 }}
        >
          <Alert variant="filled" color="red" title="Participant hasn&apos;t completed any tasks." icon={<IconInfoCircle />} />
        </div>
      )}
      {participantMatchesSelection && (screenRecordingUrl || webcamRecordingUrl) && !participantUsedSameBrowser && !browserWarningDismissed && (
        <div style={isReplay ? {
          position: 'absolute', top: -5, left: 5, transform: 'translateY(-100%)',
        } : { padding: 5 }}
        >
          <Alert withCloseButton onClose={() => setBrowserWarningDismissed(true)} variant="filled" color="orange.6" autoContrast title={`Participant used ${getBrowser(participant.metadata?.userAgent ?? '')} — you are using ${getBrowser(navigator.userAgent)}. Video playback may not work properly.`} icon={<IconInfoCircle />} />
        </div>
      )}
      <Stack style={{ backgroundColor: 'light-dark(var(--mantine-color-blue-1), var(--mantine-color-dark-7))', height: '100%' }} gap={5} justify="center">

        {participant && currentTrial && (!participant.answers[currentTrial] || participant.answers[currentTrial].endTime === -1) ? <Center><Text c="light-dark(var(--mantine-color-gray-7), var(--mantine-color-dark-1))">{`Participant ${participant.participantId} has not completed this task`}</Text></Center> : null}
        <AudioProvenanceVis setHasAudio={setHasAudio} saveProvenance={saveProvenance} setTime={onTimeUpdate} setTimeString={(_t) => setTimeString(_t)} answers={participant ? participant.answers : {}} taskName={currentTrial} context={isReplay ? 'provenanceVis' : 'audioAnalysis'} />
        {xScale && transcriptLines ? <TranscriptSegmentsVis startTime={xScale.domain()[0]} xScale={xScale} transcriptLines={transcriptLines} currentShownTranscription={currentShownTranscription || 0} /> : null}

        {screenRecordingUrl && entireScreenVerification && (
          <Text size="sm" ta="center">
            {entireScreenVerification === 'browser-verified'
              ? 'Entire monitor verified by browser'
              : 'Entire monitor confirmed by participant'}
          </Text>
        )}
        <Group gap="xs" style={{ width: '100%' }} justify="center" wrap="nowrap" mb={isReplay ? 0 : 'md'}>
          <Group wrap="nowrap">
            <Text ff="monospace" style={{ textAlign: 'right' }} mt="lg" c="light-dark(var(--mantine-color-gray-7), var(--mantine-color-dark-1))">{timeString}</Text>

            <Tooltip label={hasEnded ? 'Restart' : isPlaying ? 'Pause' : 'Play'}>
              <ActionIcon aria-label={hasEnded ? 'Restart' : isPlaying ? 'Pause' : 'Play'} mt={25} size="lg" variant="light" onClick={() => { setIsPlaying(!isPlaying); }}>
                {hasEnded ? <IconRestore /> : isPlaying ? <IconPlayerPauseFilled /> : <IconPlayerPlayFilled />}
              </ActionIcon>
            </Tooltip>

            <Popover styles={{ dropdown: { padding: 0 } }} position="bottom" withArrow shadow="md">
              <Popover.Target>
                <Tooltip label="Speed">
                  <ActionIcon style={{ width: '50px' }} mt={25} variant="light">
                    {`${speed}x`}
                  </ActionIcon>
                </Tooltip>
              </Popover.Target>
              <Popover.Dropdown>
                <SegmentedControl
                  value={speed.toString()}
                  onChange={(s) => {
                    setSpeed(+s);
                    syncChannel.postMessage({
                      key: 'currentSpeed',
                      value: s,
                    });
                  }}
                  orientation="vertical"
                  data={[
                    { label: '0.5x', value: '0.5' },
                    { label: '1x', value: '1' },
                    { label: '1.5x', value: '1.5' },
                    { label: '2x', value: '2' },
                    { label: '4x', value: '4' },
                    { label: '8x', value: '8' },
                  ]}
                />
                <Stack gap="xs" />
              </Popover.Dropdown>
            </Popover>

          </Group>

          <Group wrap="nowrap" gap="lg">

            <Select
              leftSection={(
                <Tooltip label="Previous Participant">
                  <ActionIcon size="sm" variant="light" onClick={() => nextParticipantCallback(-1)}>
                    <IconArrowLeft />
                  </ActionIcon>
                </Tooltip>
              )}
              rightSection={(
                <Tooltip label="Next Participant">
                  <ActionIcon size="sm" variant="light" onClick={() => nextParticipantCallback(1)} style={{ pointerEvents: 'all' }}>
                    <IconArrowRight />
                  </ActionIcon>
                </Tooltip>
              )}
              label="Participant Id"
              style={{ width: '200px' }}
              value={participantId}
              onChange={(e: string | null) => {
                setSearchParams((params) => {
                  params.set('participantId', e || '');
                  params.delete('globalStoreNode');
                  return params;
                });
                syncChannel.postMessage({
                  key: 'participantId',
                  value: e || '',
                });
              }}
              data={visibleParticipants.map((part) => part).sort()}
              searchable
            />

            <Stack gap="4">
              <Group gap="xs" align="center">
                <Text size="sm" fw={500}>Participant Tags</Text>
                <Tooltip w={300} multiline label="Participant tags allow you to categorize or label the participant. Click in the box to add, create, or edit tags.">
                  <IconInfoCircle size={16} />
                </Tooltip>
              </Group>
              <TagSelector
                width={200}
                tags={allParticipantTags || []}
                editTagCallback={editParticipantTagCallback}
                createTagCallback={createParticipantTagCallback}
                tagsEmptyText="Add Participant Tags"
                onSelectTags={(tempTags) => {
                  if (storageEngine && participantTags) {
                    let copy = structuredClone(participantTags);
                    if (copy) {
                      copy.participantTags = tempTags;
                    } else {
                      copy = { participantTags: [], taskTags: {} };
                      copy.participantTags = tempTags;
                    }
                    setLocalParticipantTags(copy);
                    storageEngine.saveAllParticipantAndTaskTags(auth.user.user?.email || 'temp', participantId, copy).then(() => {
                      pullParticipantTags(auth.user.user?.email || 'temp', participantId, studyId, storageEngine);
                    });
                  }
                }}
                selectedTags={localParticipantTags ? localParticipantTags.participantTags : []}
              />
            </Stack>

            <Select
              leftSection={(
                <Tooltip label="Previous Task">
                  <ActionIcon size="sm" variant="light" onClick={() => nextTaskCallback(-1)}>
                    <IconArrowLeft />
                  </ActionIcon>
                </Tooltip>
              )}
              rightSection={(
                <Tooltip label="Next Task">
                  <ActionIcon size="sm" variant="light" onClick={() => nextTaskCallback(1)} style={{ pointerEvents: 'all' }}>
                    <IconArrowRight />
                  </ActionIcon>
                </Tooltip>
              )}
              label="Task"
              style={{ width: '200px' }}
              value={currentTrial}
              // this needs to be in a helper or two which we dont currently have
              onChange={(e: string | null) => {
                if (e) {
                  navigateToTask(e);
                }
              }}
              data={tasksList}
              searchable
            />
            <Stack gap="4">
              <Group gap="xs" align="center">
                <Text size="sm" fw={500}>Task Tags</Text>
                <Tooltip w={300} multiline label="Task tags allow you to categorize or label the current task. Click in the box to add, create, or edit tags.">
                  <IconInfoCircle size={16} />
                </Tooltip>
              </Group>
              <TagSelector
                width={200}
                tags={taskTags || []}
                editTagCallback={editTaskTagCallback}
                createTagCallback={createTaskTagCallback}
                tagsEmptyText="Add Task Tags"
                onSelectTags={(tempTag) => {
                  if (storageEngine && participantTags) {
                    let copy = structuredClone(participantTags);
                    if (copy) {
                      copy.taskTags[currentTrial] = tempTag;
                    } else {
                      copy = { participantTags: [], taskTags: {} };
                      copy.taskTags[currentTrial] = tempTag;
                    }
                    setLocalParticipantTags(copy);

                    storageEngine.saveAllParticipantAndTaskTags(auth.user.user?.email || 'temp', participantId, copy).then(() => {
                      pullParticipantTags(auth.user.user?.email || 'temp', participantId, studyId, storageEngine);
                    });
                  }
                }}
                selectedTags={localParticipantTags ? localParticipantTags.taskTags[currentTrial] || [] : []}
              />
            </Stack>
          </Group>
          <Button
            mt="lg"
            variant="light"
            component="a"
            href={isReplay ? transcriptHref : replayHref}
            target="_blank"
          >
            {isReplay ? 'Transcript' : 'Replay'}
          </Button>
          <Group mt="lg">
            {audioUrl && (
              <Tooltip label="Download audio">
                <ActionIcon variant="light" size={30} onClick={handleDownloadAudio}>
                  <IconMusicDown />
                </ActionIcon>
              </Tooltip>
            )}
            {(screenRecordingUrl || webcamRecordingUrl) && (
              <Tooltip label="Download recordings">
                <ActionIcon variant="light" size={30} onClick={handleDownloadRecordings}>
                  <IconDeviceDesktopDown />
                </ActionIcon>
              </Tooltip>
            )}
            <ParticipantRejectModal selectedParticipants={[]} footer />
          </Group>
          {provenanceLegendEntries.size > 1 && (
            <HoverCard width={160} position="top" withArrow shadow="md">
              <HoverCard.Target>
                <ActionIcon size="lg" variant="light" mt="lg" style={{ cursor: 'default' }}><IconPalette /></ActionIcon>
              </HoverCard.Target>
              <HoverCard.Dropdown>
                <Stack gap={6}>
                  {Array.from(provenanceLegendEntries.entries()).map(([key, value]) => (
                    <Group key={key} gap={8}>
                      <ColorSwatch color={value.color} size={12} />
                      <span style={{ fontSize: 12 }}>{value.label}</span>
                    </Group>
                  ))}
                </Stack>
              </HoverCard.Dropdown>
            </HoverCard>
          )}
        </Group>
      </Stack>
    </AppShell.Footer>
  );
}
