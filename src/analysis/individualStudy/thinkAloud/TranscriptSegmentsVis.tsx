import { useMemo } from 'react';
import { ColorSwatch, Tooltip } from '@mantine/core';
import { useResizeObserver } from '@mantine/hooks';
import * as d3 from 'd3';
import { TranscriptLinesWithTimes } from './types';
import { timelineMargin } from '../../../components/audioAnalysis/AudioProvenanceVis';
import { useReplayContext } from '../../../store/hooks/useReplay';

const marginTop = 5;

export function TranscriptSegmentsVis({
  transcriptLines, currentShownTranscription,
} : {
  transcriptLines: TranscriptLinesWithTimes[]; currentShownTranscription: number
}) {
  // Same scale as the timeline above (AudioProvenanceVis), so segments line up with the waveform.
  const { duration } = useReplayContext();
  const [ref, { width }] = useResizeObserver<HTMLDivElement>();
  const xScale = useMemo(
    () => d3.scaleLinear([timelineMargin.left, width - timelineMargin.right]).domain([0, duration]).clamp(true),
    [duration, width],
  );

  const lines = useMemo(() => (duration > 0 ? transcriptLines : []).map((line) => (
    <g key={line.start}>
      <line
        stroke={currentShownTranscription >= line.lineStart && currentShownTranscription <= line.lineEnd ? 'var(--mantine-color-blue-text)' : 'var(--mantine-color-default-border)'}
        strokeWidth={5}
        y1={marginTop}
        y2={marginTop}
        x1={xScale(line.start) + 2}
        x2={xScale(line.end) - 2}
      />
      {line.tags.map((topTags, i) => (
        <g key={i}>
          {topTags.map((tag, tagIndex) => {
            const startLoc = xScale(line.start);
            const endLoc = xScale(line.end);

            if (!tag) {
              return null;
            }

            return (
              <foreignObject key={tag.name} x={startLoc + ((endLoc - startLoc) / line.tags.length) * (i + 0.5) - 6 + (((-(topTags.length - 1) * 15) / 2) + (tagIndex) * 15)} y={15} height="20px" width="20px">
                <Tooltip label={tag.name} withArrow arrowSize={6}>
                  <ColorSwatch size={12} color={tag.color} />
                </Tooltip>
              </foreignObject>
            );
          })}
        </g>
      ))}
    </g>
  )), [currentShownTranscription, duration, transcriptLines, xScale]);

  return (
    <div ref={ref}>
      <svg style={{ display: 'block', width: '100%', height: '30px' }}>
        {lines}
      </svg>
    </div>
  );
}
