import { useState } from 'react';
import * as d3 from 'd3';
import { StimulusParams } from '../../../store/types';

// 1. React stimuli live in src/public/. The config's "path" is relative to that folder, so this
// file, src/public/demo-react/assets/BarChart.tsx, is "demo-react/assets/BarChart.tsx" there.

// The shape of this component's "parameters" in the study config.
interface BarChartParams {
  barData: number[];
}

// Must match the id of a response with "type": "reactive" in the study config.
const RESPONSE_ID = 'selected-bar';

const width = 750;
const height = 400;
const padding = 25;

function BarChart({ parameters, setAnswer }: StimulusParams<BarChartParams>) {
  // 2. Receive the component's "parameters" from the study config. That is how one
  // component serves several trials with different data.
  const { barData } = parameters;
  const [selected, setSelected] = useState<number | null>(null);

  const extent = d3.max(barData, Math.abs) ?? 1;
  const xScale = d3.scaleLinear()
    .domain([Math.min(0, d3.min(barData) ?? 0), Math.max(0, d3.max(barData) ?? 0)])
    .range([0, width])
    .nice();
  const yScale = d3.scaleBand<number>()
    .domain(d3.range(barData.length))
    .range([0, height])
    .padding(0.15);
  const formatTick = xScale.tickFormat();
  const color = d3.scaleLinear<string>()
    .domain([-extent, 0, extent])
    .range(['darkred', 'lightgray', 'steelblue']);

  const selectBar = (index: number) => {
    setSelected(index);
    // 3. Send the clicked value to reVISit as the answer. Call it as often as you like:
    // the last value counts, reVISit shows it below the chart, and Next unlocks.
    setAnswer({ status: true, answers: { [RESPONSE_ID]: barData[index] } });
  };

  return (
    <svg
      viewBox={`0 0 ${width + 2 * padding} ${height + 2 * padding}`}
      style={{ display: 'block', width: '100%', maxWidth: width + 2 * padding }}
    >
      <g transform={`translate(${padding},${padding})`}>
        {barData.map((value, index) => (
          <rect
            key={index}
            className="bar"
            x={xScale(Math.min(0, value))}
            y={yScale(index)}
            width={Math.abs(xScale(value) - xScale(0))}
            height={yScale.bandwidth()}
            fill={color(value)}
            stroke={selected === index ? 'currentColor' : 'none'}
            strokeWidth={2}
            style={{ cursor: 'pointer' }}
            onClick={() => selectBar(index)}
          />
        ))}
        <g transform={`translate(0,${height})`}>
          <line x1={0} x2={width} stroke="currentColor" />
          {xScale.ticks().map((tick) => (
            <g key={tick} transform={`translate(${xScale(tick)},0)`}>
              <line y2={6} stroke="currentColor" />
              <text y={20} textAnchor="middle" fontSize={10} fill="currentColor">{formatTick(tick)}</text>
            </g>
          ))}
        </g>
      </g>
    </svg>
  );
}

export default BarChart;
