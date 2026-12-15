import * as d3 from 'd3';
import {
  useCallback, useEffect, useRef, type ReactNode,
} from 'react';
import { useReplayContext } from '../../store/hooks/useReplay';
import { getSeekTimeFromSvgPosition } from './timerPosition';

export function Timer({
  width,
  height,
  debounceUpdateTimer,
  xScale,
  children,
}: {
  width: number;
  height: number;
  debounceUpdateTimer: (time: number, percent: number | undefined) => void;
  xScale: d3.ScaleLinear<number, number>;
  children?: ReactNode;
}) {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const timerRef = useRef<SVGLineElement | null>(null);

  const { setSeekTime, replayEvent, forceEmitTimeUpdate } = useReplayContext();

  useEffect(() => {
    const onTimeUpdate = (t: number) => {
      if (timerRef.current) {
        const x = xScale(t);
        const d3Line = d3.select(timerRef.current);
        d3Line.attr('x1', x).attr('x2', x);
      }
      svgRef.current?.setAttribute('data-replay-time', String(t));
      debounceUpdateTimer(t * 1000, undefined);
    };
    replayEvent.on('timeupdate', onTimeUpdate);
    forceEmitTimeUpdate();
    return () => {
      replayEvent.off('timeupdate', onTimeUpdate);
    };
  }, [replayEvent, xScale, debounceUpdateTimer, forceEmitTimeUpdate]);

  useEffect(() => {
    forceEmitTimeUpdate();
  }, [forceEmitTimeUpdate]);

  const clickOnSvg = useCallback(
    (e: React.MouseEvent<SVGSVGElement, MouseEvent>) => {
      const svgLeftOffset = e.currentTarget.getBoundingClientRect().left;
      setSeekTime(getSeekTimeFromSvgPosition(e.clientX, svgLeftOffset, xScale));
    },
    [xScale, setSeekTime],
  );

  return (
    <svg
      ref={svgRef}
      data-testid="replay-timer"
      data-replay-time="0"
      onClick={clickOnSvg}
      style={{
        width, height, position: 'absolute', zIndex: 10000,
      }}
    >
      {children}
      <line ref={timerRef} stroke="var(--mantine-color-red-text)" strokeWidth={3} y1={0} y2={height} />
    </svg>
  );
}
