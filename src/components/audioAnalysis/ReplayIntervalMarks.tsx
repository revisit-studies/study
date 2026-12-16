import { useComputedColorScheme, useMantineTheme } from '@mantine/core';
import {
  IconBrowserOff, IconEyeOff, IconMicrophoneOff, IconPlayerPauseFilled,
} from '@tabler/icons-react';
import type * as d3 from 'd3';
import { memo } from 'react';
import { youtubeReadableDuration } from '../../utils/humanReadableDuration';
import { REPLAY_INTERVAL_LABELS, type ReplayInterval, type ReplayIntervalKind } from './replayIntervals';

const ICON_SIZE = 12;
const MUTE_BAR_HEIGHT = 4;
// Draw the page marks first, then pauses over them, then mutes on top of the audio row.
const DRAW_ORDER: Record<ReplayIntervalKind, number> = {
  browsedAway: 0, outOfFocus: 1, pause: 2, mute: 3,
};

/**
 * Draws paused, muted, browsed-away and out-of-focus intervals on the replay timer.
 * A pause stops every recording, so it covers the whole timeline. Muting only affects the microphone,
 * so it sits on the audio row. Browsing away and losing focus are about the page, so they sit on the provenance row.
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
  const theme = useMantineTheme();
  const isDark = useComputedColorScheme('light') === 'dark';
  const pauseFill = theme.colors.orange[isDark ? 5 : 6];
  const pauseInk = isDark ? theme.colors.orange[2] : '#92350d';
  const pauseOpacity = isDark ? 0.20 : 0.36;
  const awayFill = theme.colors.gray[isDark ? 4 : 6];
  const awayInk = theme.colors.gray[isDark ? 3 : 7];
  const muteColor = theme.colors.gray[6];
  // Blue matches the out-of-focus marks on the all-tasks timeline.
  const focusFill = theme.colors.blue[isDark ? 4 : 6];
  const focusInk = theme.colors.blue[isDark ? 3 : 8];
  const provenanceTop = height - provenanceHeight;

  const sorted = [...intervals].sort((a, b) => DRAW_ORDER[a.kind] - DRAW_ORDER[b.kind]);

  return (
    <>
      {sorted.map(({
        kind, start, end, estimated,
      }) => {
        if (kind === 'mute' && audioHeight === 0) return null;

        const x = xScale(start / 1000);
        const width = xScale(end / 1000) - x;
        if (width <= 0) return null;

        const label = `${REPLAY_INTERVAL_LABELS[kind]}${estimated ? ' (estimated)' : ''} from ${youtubeReadableDuration(start)} to ${youtubeReadableDuration(end)}`;
        const key = `${kind}-${start}-${end}`;

        if (kind === 'pause') {
          return (
            <g key={key}>
              <rect role="img" aria-label={label} x={x} y={0} width={width} height={height} fill={pauseFill} fillOpacity={pauseOpacity} stroke={pauseInk} strokeWidth={2}>
                <title>{label}</title>
              </rect>
              {width >= ICON_SIZE + 4 && (
                <IconPlayerPauseFilled aria-hidden x={x + 4} y={4} size={ICON_SIZE} color={pauseInk} pointerEvents="none" />
              )}
              {width >= 64 && (
                <text aria-hidden x={x + ICON_SIZE + 8} y={ICON_SIZE + 2} fill={pauseInk} fontSize={12} fontWeight={600} pointerEvents="none">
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
              <rect role="img" aria-label={label} x={x} y={barTop} width={width} height={MUTE_BAR_HEIGHT} fill={muteColor} fillOpacity={0.65}>
                <title>{label}</title>
              </rect>
              {width >= ICON_SIZE + 2 && (
                <IconMicrophoneOff aria-hidden x={x + 2} y={barTop - ICON_SIZE - 2} size={ICON_SIZE} color={muteColor} pointerEvents="none" />
              )}
            </g>
          );
        }

        if (kind === 'outOfFocus') {
          return (
            <g key={key}>
              <rect
                role="img"
                aria-label={label}
                x={x}
                y={provenanceTop}
                width={width}
                height={provenanceHeight}
                fill={focusFill}
                fillOpacity={0.18}
                stroke={estimated ? focusInk : undefined}
                strokeDasharray={estimated ? '4 3' : undefined}
              >
                <title>{label}</title>
              </rect>
              {width >= ICON_SIZE + 4 && (
                <IconBrowserOff aria-hidden x={x + 3} y={provenanceTop + 1} size={ICON_SIZE - 1} color={focusInk} pointerEvents="none" />
              )}
            </g>
          );
        }

        return (
          <g key={key}>
            <rect role="img" aria-label={label} x={x} y={provenanceTop} width={width} height={provenanceHeight} fill={awayFill} fillOpacity={0.22}>
              <title>{label}</title>
            </rect>
            {width >= ICON_SIZE + 4 && (
              <IconEyeOff aria-hidden x={x + 3} y={provenanceTop + 1} size={ICON_SIZE - 1} color={awayInk} pointerEvents="none" />
            )}
          </g>
        );
      })}
    </>
  );
}

// Memoized because the replay re-renders on every playback time update while these props stay the same.
export const ReplayIntervalMarks = memo(IntervalMarks);
