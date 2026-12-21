import {
  Box, Group, LoadingOverlay, Stack, useComputedColorScheme, useMantineTheme,
} from '@mantine/core';
import {
  useLocation, useNavigate, useParams, useSearchParams,
} from 'react-router';
import {
  useCallback, useEffect, useMemo, useRef, useState,
} from 'react';
import { useResizeObserver } from '@mantine/hooks';
import throttle from 'lodash.throttle';
import { WaveForm, WaveSurfer } from 'wavesurfer-react';
import * as d3 from 'd3';
import {
  Registry, Trrack, initializeTrrack,
} from '@trrack/core';
import WaveSurferType from 'wavesurfer.js';
import { useStorageEngine } from '../../storage/storageEngineHooks';
import type { WaveformPeaks } from '../../storage/engines/types';
import { TaskProvenanceTimeline } from './TaskProvenanceTimeline';
import { useIsAnalysis } from '../../store/hooks/useIsAnalysis';
import { Timer } from './Timer';
import { youtubeReadableDuration } from '../../utils/humanReadableDuration';
import { StoredAnswer } from '../../parser/types';
import { useEvent } from '../../store/hooks/useEvent';
import { encryptIndex } from '../../utils/encryptDecryptIndex';
import { parseTrialOrder } from '../../utils/parseTrialOrder';
import { useUpdateProvenance } from './useUpdateProvenance';
import { useReplayContext } from '../../store/hooks/useReplay';
import { syncChannel, syncEmitter } from '../../utils/syncReplay';
import type {
  ProvenanceLocation, StoredProvenance,
} from '../../store/types';
import { getCombinedProvenance, getLegacyStoredAnswerProvenance } from '../../store/provenance';
import { getReplaySelection } from './provenanceReplay';
import { getReplayIntervals } from './replayIntervals';
import { ReplayIntervalLegend, ReplayIntervalMarks } from './ReplayIntervalMarks';

/** Horizontal inset of the timeline; rows drawn under it must use the same margins to line up. */
export const timelineMargin = {
  left: 20, top: 0, right: 20, bottom: 0,
};

const waveformHeight = 50;
const provenanceHeight = 25;

function safe<T>(p: Promise<T>): Promise<T | null> {
  return p.catch(() => null);
}

export function AudioProvenanceVis({
  setTimeString,
  answers,
  setTime,
  taskName,
  context,
  saveProvenance,
  setHasAudio,
}: {
  setTimeString: (time: string) => void;
  answers: Record<string, StoredAnswer>;
  setTime: (time: number) => void;
  taskName: string;
  context: 'audioAnalysis' | 'provenanceVis';
  saveProvenance: ((state: unknown) => void);
  setHasAudio: (b: boolean) => void;
}) {
  const [searchParams, setSearchParams] = useSearchParams();
  const routerLocation = useLocation();
  const { studyId } = useParams();
  const participantId = useMemo(() => searchParams.get('participantId') || '', [searchParams]);

  const {
    audioRef, updateReplayRef, duration, setDuration, seekTime,
  } = useReplayContext();

  const { storageEngine } = useStorageEngine();
  const legacyProvenanceGraph = useMemo(
    () => getLegacyStoredAnswerProvenance(answers[taskName]),
    [answers, taskName],
  );
  const [storedProvenanceGraph, setStoredProvenanceGraph] = useState<StoredProvenance | null>(legacyProvenanceGraph);
  const provenanceGraph = storedProvenanceGraph ?? legacyProvenanceGraph;

  const [analysisHasAudio, _setAnalysisHasAudio] = useState(true);

  const setAnalysisHasAudio = useCallback((b: boolean) => {
    _setAnalysisHasAudio(b);
    setHasAudio(b);
  }, [setHasAudio]);

  const [ref, { width }] = useResizeObserver();
  const [waveSurferWidth, setWaveSurferWidth] = useState<number>(0);

  const trialAnswer = answers[taskName];
  const assetIdentifier = trialAnswer?.assetIdentifier ?? taskName;
  const startTime = trialAnswer?.startTime ?? 0;
  const trialLength = trialAnswer ? trialAnswer.endTime - trialAnswer.startTime : -1;
  const trialDuration = trialLength > -1 ? trialLength / 1000 : 0;
  const replayIntervals = useMemo(() => getReplayIntervals(trialAnswer), [trialAnswer]);
  // Mutes are drawn on the audio row, so only the other stretches need the provenance row.
  const hasProvenanceRowIntervals = replayIntervals.some(({ kind }) => kind !== 'mute');

  const [currentNode, setCurrentNode] = useState<string | null>(null);
  const [currentResponseNodes, setCurrentResponseNodes] = useState<Record<ProvenanceLocation, string | undefined>>({
    aboveStimulus: undefined,
    belowStimulus: undefined,
    sidebar: undefined,
    stimulus: undefined,
    globalStore: undefined,
  });
  const [currentGlobalNode, setCurrentGlobalNode] = useState<{name: string, time: number} | null>(null);

  // playtime in epoch ms
  const [playTime, setPlayTime] = useState<number>(0);

  const wavesurfer = useRef<WaveSurferType | null>(null);
  const loadedAnalysisUrls = useRef<string[]>([]);
  const analysisLoadGeneration = useRef(0);

  const waveSurferDiv = useRef(null);

  const navigate = useNavigate();

  const [waveSurferLoading, setWaveSurferLoading] = useState<boolean>(true);

  const trrackForTrial = useRef<Trrack<object, string> | null>(null);
  const hasLoadableTask = Boolean(participantId && taskName && answers[taskName]);

  useEffect(() => () => {
    analysisLoadGeneration.current += 1;
    loadedAnalysisUrls.current.forEach((url) => URL.revokeObjectURL(url));
    loadedAnalysisUrls.current = [];
  }, []);

  useEffect(() => {
    let canceled = false;

    async function fetchProvenance() {
      if (!taskName || !participantId || !storageEngine) {
        setStoredProvenanceGraph(legacyProvenanceGraph);
        return;
      }

      try {
        const storedProvenance = await getCombinedProvenance(storageEngine, taskName, participantId);
        if (!canceled) {
          setStoredProvenanceGraph(storedProvenance ?? legacyProvenanceGraph);
        }
      } catch {
        if (!canceled) {
          setStoredProvenanceGraph(legacyProvenanceGraph);
        }
      }
    }

    fetchProvenance();

    return () => {
      canceled = true;
    };
  }, [legacyProvenanceGraph, participantId, storageEngine, taskName]);

  const _setCurrentResponseNodes = useEvent((node: string | null, location: ProvenanceLocation, createdOn?: number) => {
    const graph = provenanceGraph?.[location];
    if (graph && node) {
      const replayEventTime = createdOn ?? graph.nodes[node].createdOn;
      if (!currentGlobalNode || replayEventTime > currentGlobalNode.time || playTime < currentGlobalNode.time) {
        setCurrentGlobalNode({ name: node || '', time: replayEventTime });
      }
    }

    setCurrentResponseNodes({ ...currentResponseNodes, [location]: node });
  });

  const updatePlayTime = useCallback((n: number) => {
    setPlayTime(startTime + n);
    if (setTime) {
      setTime(startTime + n);
    }
  }, [setTime, startTime]);
  // Not Mantine's useThrottledCallback: StrictMode's effect replay cancels its pending timer and
  // leaves it ignoring every later call. lodash's cancel() resets the throttle instead.
  const throttledUpdatePlayTime = useMemo<(
(n: number) => void) & { cancel: () => void }>(
    () => throttle(updatePlayTime, 100),
    [updatePlayTime],
    );
  useEffect(() => () => throttledUpdatePlayTime.cancel(), [throttledUpdatePlayTime]);
  // Replay seeks must reach the provenance state immediately. The throttled
  // path is useful for live audio rendering, but can drop an intermediate
  // seek while the analysis component is still applying the previous one.
  const _setPlayTime = context === 'provenanceVis' ? updatePlayTime : throttledUpdatePlayTime;

  useEffect(() => {
    _setPlayTime(seekTime * 1000);
  }, [seekTime, _setPlayTime]);

  useEffect(() => {
    if (taskName) {
      if (answers[taskName]?.trialOrder) {
        syncChannel.postMessage({
          key: 'trialOrder',
          value: answers[taskName].trialOrder,
        });
      }
    }
  }, [answers, taskName]);

  useEffect(() => {
    const participantIdListener = (newId: string) => {
      setSearchParams((params) => {
        params.set('participantId', newId || '');
        params.delete('globalStoreNode');
        return params;
      });
    };

    const trialOrderListener = (newValue: string) => {
      const { step, funcIndex } = parseTrialOrder(newValue);
      if (!studyId || step === null) {
        return;
      }

      const params = new URLSearchParams(routerLocation.search);
      params.set('participantId', participantId || '');
      const search = params.toString();

      if (context === 'provenanceVis') {
        navigate({
          pathname: funcIndex === null ? `/${studyId}/${encryptIndex(step)}` : `/${studyId}/${encryptIndex(step)}/${encryptIndex(funcIndex)}`,
          search: search ? `?${search}` : '',
        });
        return;
      }

      const matchingIdentifier = Object.entries(answers).find(([_identifier, answer]) => answer.trialOrder === newValue)?.[0];
      if (!matchingIdentifier) {
        return;
      }

      navigate({
        pathname: `/analysis/stats/${studyId}/tagging/${encodeURIComponent(matchingIdentifier)}`,
        search: search ? `?${search}` : '',
      });
    };

    syncEmitter.on('participantId', participantIdListener);
    syncEmitter.on('trialOrder', trialOrderListener);

    return () => {
      syncEmitter.off('participantId', participantIdListener);
      syncEmitter.off('trialOrder', trialOrderListener);
    };
  }, [answers, context, navigate, participantId, routerLocation.search, setSearchParams, studyId]);

  useUpdateProvenance('aboveStimulus', playTime, provenanceGraph?.aboveStimulus, currentResponseNodes.aboveStimulus, _setCurrentResponseNodes, saveProvenance);

  useUpdateProvenance('belowStimulus', playTime, provenanceGraph?.belowStimulus, currentResponseNodes.belowStimulus, _setCurrentResponseNodes, saveProvenance);

  useUpdateProvenance('globalStore', playTime, provenanceGraph?.globalStore, currentResponseNodes.globalStore, _setCurrentResponseNodes, saveProvenance);

  useUpdateProvenance('sidebar', playTime, provenanceGraph?.sidebar, currentResponseNodes.sidebar, _setCurrentResponseNodes, saveProvenance);

  // Create an instance of trrack to ensure getState works, incase the saved state is not a full state node.
  useEffect(() => {
    trrackForTrial.current = null;

    if (taskName && provenanceGraph) {
      const reg = Registry.create();

      const trrack = initializeTrrack({ registry: reg, initialState: {} });

      if (provenanceGraph.stimulus) {
        trrack.importObject(structuredClone(provenanceGraph.stimulus));

        trrackForTrial.current = trrack;
      }
    }
  }, [provenanceGraph, taskName]);

  const _setCurrentNode = useCallback((node: string | undefined, createdOn?: number) => {
    if (!node) {
      return;
    }

    if (taskName && trrackForTrial.current && context === 'provenanceVis' && saveProvenance) {
      saveProvenance({ prov: trrackForTrial.current.getState(provenanceGraph?.stimulus?.nodes[node]), location: 'stimulus' });

      trrackForTrial.current.to(node);
    }

    _setCurrentResponseNodes(node, 'stimulus', createdOn);
    setCurrentNode(node);
  }, [taskName, context, _setCurrentResponseNodes, saveProvenance, provenanceGraph]);

  // use effect to control the current provenance node based on the changing playtime.
  useEffect(() => {
    if (!taskName || !trrackForTrial.current || !provenanceGraph) {
      return;
    }
    const provGraph = provenanceGraph;

    if (!provGraph.stimulus) {
      return;
    }

    const replaySelection = getReplaySelection(provGraph.stimulus, playTime, currentNode);

    if (replaySelection.nodeId !== currentNode) {
      _setCurrentNode(
        replaySelection.nodeId,
        replaySelection.fromTraversal ? replaySelection.createdOn : undefined,
      );
    }
  }, [_setCurrentNode, currentNode, participantId, playTime, taskName, provenanceGraph]);

  useEffect(() => {
    if (duration === 0) {
      setTimeString('');
    } else if (playTime !== 0) {
      setTimeString(`${youtubeReadableDuration((playTime - startTime))}/${youtubeReadableDuration(duration * 1000)}`);
    }
  }, [taskName, playTime, setTimeString, startTime, duration]);

  useEffect(() => {
    setDuration(trialDuration);
  }, [analysisHasAudio, answers, taskName, trialDuration, setDuration]);

  const isAnalysis = useIsAnalysis();
  const theme = useMantineTheme();
  const colorScheme = useComputedColorScheme('light');
  const waveColors = useMemo(() => ({
    waveColor: colorScheme === 'dark' ? theme.colors.dark[2] : theme.colors.gray[7],
    progressColor: theme.colors.blue[colorScheme === 'dark' ? 4 : 7],
  }), [colorScheme, theme]);

  useEffect(() => {
    // WaveSurfer only reads its React options on mount; recolor without reloading audio.
    wavesurfer.current?.setOptions(waveColors);
  }, [waveColors]);

  const handleWSMount = useEvent(
    async (waveSurfer: WaveSurferType | null) => {
      const loadGeneration = analysisLoadGeneration.current + 1;
      analysisLoadGeneration.current = loadGeneration;
      loadedAnalysisUrls.current.forEach((url) => URL.revokeObjectURL(url));
      loadedAnalysisUrls.current = [];
      wavesurfer.current = waveSurfer;

      audioRef.current = null;
      updateReplayRef();

      if (waveSurfer && isAnalysis && hasLoadableTask && storageEngine) {
        try {
          if (!participantId) {
            throw new Error('Participant ID is required to load audio');
          }

          // Audio is saved as its own file. Recordings made before October 2025 kept the
          // microphone track only inside the screen recording, so fall back to it.
          const loadAudioUrl = async () => (await safe(storageEngine.getAudioUrl(assetIdentifier, participantId)))
            ?? safe(storageEngine.getScreenRecordingUrl(assetIdentifier, participantId));
          const [audioUrl, cachedPeaks] = await Promise.all([
            loadAudioUrl(),
            safe(storageEngine.getWaveformPeaks(assetIdentifier, participantId)),
          ]);
          // Local storage serves blob URLs, which must be released; cloud storage serves direct URLs.
          const loadedUrls = audioUrl?.startsWith('blob:') ? [audioUrl] : [];
          if (loadGeneration !== analysisLoadGeneration.current) {
            loadedUrls.forEach((url) => URL.revokeObjectURL(url));
            return;
          }
          loadedAnalysisUrls.current = loadedUrls;

          if (!audioUrl) {
            setAnalysisHasAudio(false);
            setWaveSurferLoading(false);
            wavesurfer.current?.empty();
            return;
          }

          const decodeAndCachePeaks = async () => {
            // The replay context duration may still be zero at mount. Supplying the
            // saved duration avoids waiting indefinitely for browser media metadata.
            await waveSurfer.load(audioUrl, undefined, trialDuration);
            if (loadGeneration !== analysisLoadGeneration.current) return;
            const peaks: WaveformPeaks = {
              peaks: waveSurfer.exportPeaks({ maxLength: 5000, precision: 100 }),
              duration: waveSurfer.getDuration(),
            };
            storageEngine.saveWaveformPeaks(peaks, assetIdentifier, participantId)
              .catch((error) => console.warn('Failed to cache waveform peaks:', error));
          };

          if (cachedPeaks) {
            try {
              // With peaks provided, WaveSurfer streams the audio instead of downloading and decoding it.
              await waveSurfer.load(audioUrl, cachedPeaks.peaks, cachedPeaks.duration);
            } catch (error) {
              console.warn('Failed to load cached waveform peaks; decoding audio instead:', error);
              await decodeAndCachePeaks();
            }
          } else {
            await decodeAndCachePeaks();
          }
          if (loadGeneration !== analysisLoadGeneration.current) {
            loadedUrls.forEach((loadedUrl) => URL.revokeObjectURL(loadedUrl));
            return;
          }
          setWaveSurferLoading(false);

          audioRef.current = waveSurfer.getMediaElement();
          updateReplayRef();

          setWaveSurferWidth(waveSurfer.getWidth());
          setAnalysisHasAudio(true);
          waveSurfer.seekTo(0);
          waveSurfer.on('redrawcomplete', () => setWaveSurferWidth(waveSurfer.getWidth()));
        } catch (error: unknown) {
          if (loadGeneration !== analysisLoadGeneration.current) {
            return;
          }
          setAnalysisHasAudio(false);
          setWaveSurferLoading(false);
          audioRef.current = null;
          updateReplayRef();
          throw new Error(error as string);
        }
      } else {
        setAnalysisHasAudio(false);
        setWaveSurferLoading(false);
        audioRef.current = null;
        updateReplayRef();
        setDuration(0);
      }
    },
  );

  const timerHeight = (analysisHasAudio ? 49 : 0) + provenanceHeight;

  const xScale = useMemo(() => {
    if (!answers[taskName]?.startTime || !answers[taskName]?.endTime) {
      return null;
    }
    const scale = d3.scaleLinear([timelineMargin.left, width - timelineMargin.right]).domain([0, duration]).clamp(true);

    return scale;
  }, [answers, taskName, duration, width]);

  return (
    <Group wrap="nowrap" gap={0} mx={0}>
      <Stack ref={ref} style={{ width: '100%' }} gap={0}>
        <LoadingOverlay visible={waveSurferLoading && hasLoadableTask} overlayProps={{ blur: 5, backgroundOpacity: 0.35 }} />

        {hasLoadableTask
          ? (
            <Box pos="relative" ml={timelineMargin.left} mr={timelineMargin.right}>
              <Box
                ref={waveSurferDiv}
                style={{
                  overflow: 'hidden', width: '100%', pointerEvents: 'none',
                }}
                display={analysisHasAudio ? 'block' : 'none'}
                id="waveformDiv"
              >
                <WaveSurfer backend="MediaElement" onMount={handleWSMount} plugins={[]} container="#waveformDiv" height={waveformHeight} {...waveColors} barHeight={0} cursorColor="rgba(0, 0, 0, 0)">
                  <WaveForm id="waveform" height={waveformHeight} />
                </WaveSurfer>
              </Box>
            </Box>
          ) : null}

        {/* Show the provenance row for paused, browsed-away and out-of-focus stretches even when the trial has no provenance. */}
        {xScale && taskName && (provenanceGraph || hasProvenanceRowIntervals)
          ? (
            <TaskProvenanceTimeline
              xScale={xScale}
              trialName={taskName}
              currentNode={currentGlobalNode?.name || ''}
              provenanceGraph={provenanceGraph}
              width={waveSurferWidth || (width - timelineMargin.left - timelineMargin.right)}
              height={provenanceHeight}
              margin={timelineMargin}
              startTime={answers[taskName]?.startTime}
            />
          ) : null}

        {xScale ? (
          <Timer height={timerHeight} width={width} xScale={xScale} debounceUpdateTimer={_setPlayTime}>
            {hasLoadableTask && duration > 0 && (
              <ReplayIntervalMarks
                intervals={replayIntervals}
                xScale={xScale}
                height={timerHeight}
                audioHeight={analysisHasAudio ? waveformHeight : 0}
                provenanceHeight={provenanceHeight}
              />
            )}
          </Timer>
        ) : null}

        {xScale && hasLoadableTask && duration > 0 ? (
          // The replay footer has a fixed height, so the legend sits in the gap above the playback controls without taking space.
          <Box pos="relative" h={0}>
            <Box pos="absolute" top={2} left={timelineMargin.left}>
              <ReplayIntervalLegend intervals={replayIntervals} hasAudio={analysisHasAudio} />
            </Box>
          </Box>
        ) : null}
      </Stack>
    </Group>
  );
}
