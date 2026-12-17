import { Group, useComputedColorScheme, useMantineTheme } from '@mantine/core';
import {
  IconBrowserOff, IconEyeOff, IconMicrophoneOff, IconPlayerPauseFilled,
} from '@tabler/icons-react';
import type * as d3 from 'd3';
import { memo, useId } from 'react';
import { youtubeReadableDuration } from '../../utils/humanReadableDuration';
import { REPLAY_INTERVAL_LABELS, type ReplayInterval, type ReplayIntervalKind } from './replayIntervals';

const ICON_SIZE = 12;
const MUTE_BAR_HEIGHT = 4;
const PAUSE_LABEL_HEIGHT = 16;
// Keeps very short stretches visible.
const MIN_MARK_WIDTH = 2;
// Pauses sit underneath so the page lanes and mutes drawn over them stay readable and hoverable.
const DRAW_ORDER: Record<ReplayIntervalKind, number> = {
  pause: 0, browsedAway: 1, outOfFocus: 2, mute: 3,
};
const LEGEND_ORDER: ReplayIntervalKind[] = ['pause', 'mute', 'browsedAway', 'outOfFocus'];

/** Ink colors keep at least 3:1 contrast with the timeline background, so every mark has a visible edge. */
function useIntervalColors() {
  const theme = useMantineTheme();
  const isDark = useComputedColorScheme('light') === 'dark';
  return {
    pauseFill: theme.colors.orange[isDark ? 5 : 6],
    pauseInk: isDark ? theme.colors.orange[2] : '#92350d',
    pauseLabelOpacity: isDark ? 0.20 : 0.36,
    pauseTint: isDark ? 0.10 : 0.12,
    awayFill: theme.colors.gray[isDark ? 4 : 6],
    awayInk: theme.colors.gray[isDark ? 3 : 7],
    focusFill: theme.colors.blue[isDark ? 4 : 6],
    focusInk: theme.colors.blue[isDark ? 3 : 8],
    muteInk: theme.colors.gray[isDark ? 4 : 7],
  };
}

type IntervalColors = ReturnType<typeof useIntervalColors>;

function usePatternId() {
  // React ids contain colons, which do not work inside url(#...).
  return `pause-hatch-${useId().replace(/:/g, '')}`;
}

/** Hatching marks pauses without relying on color. */
function PauseHatch({ id, colors }: { id: string; colors: IntervalColors }) {
  return (
    <defs>
      <pattern id={id} width={6} height={6} patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
        <rect width={6} height={6} fill={colors.pauseFill} fillOpacity={colors.pauseTint} />
        <line x1={0} y1={0} x2={0} y2={6} stroke={colors.pauseInk} strokeWidth={1.5} strokeOpacity={0.4} />
      </pattern>
    </defs>
  );
}

function pageMarkStyle(kind: 'browsedAway' | 'outOfFocus', colors: IntervalColors, estimated?: boolean) {
  const away = kind === 'browsedAway';
  return {
    fill: away ? colors.awayFill : colors.focusFill,
    fillOpacity: away ? 0.3 : 0.25,
    stroke: away ? colors.awayInk : colors.focusInk,
    strokeWidth: 1,
    strokeDasharray: estimated ? '4 3' : undefined,
  };
}

/**
 * Draws paused, muted, browsed-away and out-of-focus intervals on the replay timer.
 * A pause stops every recording, so it covers the whole timeline. Muting only affects the microphone,
 * so it sits on the audio row. Browsing away and losing focus are about the page, so they sit on the provenance row,
 * in separate lanes when a trial has both.
 */
function IntervalMarks({
  intervals,
  xScale,
  height,
  audioHeight,
  provenanceHeight,
}: {
  intervals: ReplayInterval[];
  xScale: d3.ScaleLinear<number, number>;
  /** Height of the whole timer. */
  height: number;
  /** Height of the audio row at the top, or 0 when the trial has no audio. */
  audioHeight: number;
  /** Height of the provenance row at the bottom. */
  provenanceHeight: number;
}) {
  const colors = useIntervalColors();
  const hatchId = usePatternId();
  const provenanceTop = height - provenanceHeight;
  const splitLanes = intervals.some(({ kind }) => kind === 'browsedAway') && intervals.some(({ kind }) => kind === 'outOfFocus');
  const laneHeight = splitLanes ? provenanceHeight / 2 : provenanceHeight;
  // Without an audio row there is no room for a pause label, so the hatching and legend identify pauses.
  const pauseLabelHeight = audioHeight > 0 ? PAUSE_LABEL_HEIGHT : 0;

  const sorted = [...intervals].sort((a, b) => DRAW_ORDER[a.kind] - DRAW_ORDER[b.kind]);

  return (
    <>
      {intervals.some(({ kind }) => kind === 'pause') && <PauseHatch id={hatchId} colors={colors} />}
      {sorted.map(({
        kind, start, end, estimated,
      }) => {
        if (kind === 'mute' && audioHeight === 0) return null;

        const x = xScale(start / 1000);
        const scaledWidth = xScale(end / 1000) - x;
        if (scaledWidth <= 0) return null;
        const width = Math.max(scaledWidth, MIN_MARK_WIDTH);

        const label = `${REPLAY_INTERVAL_LABELS[kind]}${estimated ? ' (estimated)' : ''} from ${youtubeReadableDuration(start)} to ${youtubeReadableDuration(end)}`;
        const key = `${kind}-${start}-${end}`;

        if (kind === 'pause') {
          return (
            <g key={key}>
              <rect aria-hidden x={x} y={pauseLabelHeight} width={width} height={height - pauseLabelHeight} fill={`url(#${hatchId})`} pointerEvents="none" />
              {pauseLabelHeight > 0 && (
                <rect aria-hidden x={x} y={0} width={width} height={pauseLabelHeight} fill={colors.pauseFill} fillOpacity={colors.pauseLabelOpacity} pointerEvents="none" />
              )}
              <rect role="img" aria-label={label} x={x} y={0} width={width} height={height} fill="transparent" stroke={colors.pauseInk} strokeWidth={2}>
                <title>{label}</title>
              </rect>
              {pauseLabelHeight > 0 && width >= ICON_SIZE + 4 && (
                <IconPlayerPauseFilled aria-hidden x={x + 4} y={2} size={ICON_SIZE} color={colors.pauseInk} pointerEvents="none" />
              )}
              {pauseLabelHeight > 0 && width >= 64 && (
                <text aria-hidden x={x + ICON_SIZE + 8} y={ICON_SIZE + 1} fill={colors.pauseInk} fontSize={12} fontWeight={600} pointerEvents="none">
                  Paused
                </text>
              )}
            </g>
          );
        }

        if (kind === 'mute') {
          const barTop = audioHeight - MUTE_BAR_HEIGHT;
          return (
            <g key={key}>
              <rect role="img" aria-label={label} x={x} y={barTop} width={width} height={MUTE_BAR_HEIGHT} fill={colors.muteInk}>
                <title>{label}</title>
              </rect>
              {width >= ICON_SIZE + 2 && (
                <IconMicrophoneOff aria-hidden x={x + 2} y={barTop - ICON_SIZE - 2} size={ICON_SIZE} color={colors.muteInk} pointerEvents="none" />
              )}
            </g>
          );
        }

        const y = provenanceTop + (splitLanes && kind === 'outOfFocus' ? laneHeight : 0);
        const style = pageMarkStyle(kind, colors, estimated);
        const Icon = kind === 'browsedAway' ? IconEyeOff : IconBrowserOff;
        const iconSize = Math.min(ICON_SIZE - 1, laneHeight - 2);
        return (
          <g key={key}>
            <rect role="img" aria-label={label} x={x} y={y} width={width} height={laneHeight} {...style}>
              <title>{label}</title>
            </rect>
            {width >= iconSize + 6 && (
              <Icon aria-hidden x={x + 3} y={y + (laneHeight - iconSize) / 2} size={iconSize} color={style.stroke} pointerEvents="none" />
            )}
          </g>
        );
      })}
    </>
  );
}

// Memoized because the replay re-renders on every playback time update while these props stay the same.
export const ReplayIntervalMarks = memo(IntervalMarks);

/** Names each kind of mark on the timeline, so marks too narrow for an icon can still be told apart. */
export function ReplayIntervalLegend({ intervals, hasAudio }: { intervals: ReplayInterval[]; hasAudio: boolean }) {
  const colors = useIntervalColors();
  const hatchId = usePatternId();
  const kinds = LEGEND_ORDER.filter((kind) => (kind !== 'mute' || hasAudio) && intervals.some((interval) => interval.kind === kind));
  const hasEstimated = intervals.some(({ kind, estimated }) => kind === 'outOfFocus' && estimated);
  if (kinds.length === 0) return null;

  const swatch = (kind: ReplayIntervalKind, estimated?: boolean) => {
    if (kind === 'pause') {
      return (
        <>
          <PauseHatch id={hatchId} colors={colors} />
          <rect x={1} y={1} width={22} height={10} fill={`url(#${hatchId})`} stroke={colors.pauseInk} strokeWidth={2} />
        </>
      );
    }
    if (kind === 'mute') return <rect x={0} y={4} width={24} height={MUTE_BAR_HEIGHT} fill={colors.muteInk} />;
    return <rect x={0.5} y={0.5} width={23} height={11} {...pageMarkStyle(kind, colors, estimated)} />;
  };
  const item = (key: string, label: string, kind: ReplayIntervalKind, estimated?: boolean) => (
    <Group key={key} gap={4} wrap="nowrap">
      <svg aria-hidden width={24} height={12}>{swatch(kind, estimated)}</svg>
      <span style={{ fontSize: 12 }}>{label}</span>
    </Group>
  );

  return (
    <Group data-testid="replay-interval-legend" gap="md" wrap="nowrap">
      {kinds.map((kind) => item(kind, REPLAY_INTERVAL_LABELS[kind], kind))}
      {hasEstimated && item('estimated', 'Estimated', 'outOfFocus', true)}
    </Group>
  );
}
