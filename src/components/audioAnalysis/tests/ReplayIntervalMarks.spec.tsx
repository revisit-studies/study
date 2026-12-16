import { render, cleanup } from '@testing-library/react';
import {
  afterEach, describe, expect, test, vi,
} from 'vitest';
import * as d3 from 'd3';
import { DEFAULT_THEME } from '@mantine/core';
import { ReplayIntervalMarks } from '../ReplayIntervalMarks';
import type { ReplayInterval } from '../replayIntervals';

vi.mock('@mantine/core', async () => ({
  DEFAULT_THEME: (await vi.importActual<{ DEFAULT_THEME: typeof DEFAULT_THEME }>('@mantine/core')).DEFAULT_THEME,
  useMantineTheme: () => DEFAULT_THEME,
  useComputedColorScheme: () => 'light',
}));

// One second per 100 px, starting at x = 0.
const xScale = d3.scaleLinear([0, 500]).domain([0, 5]);

function renderMarks(intervals: ReplayInterval[], audioHeight = 50) {
  return render(
    <svg>
      <ReplayIntervalMarks intervals={intervals} xScale={xScale} height={audioHeight + 25} audioHeight={audioHeight} provenanceHeight={25} />
    </svg>,
  );
}

afterEach(() => { cleanup(); });

describe('ReplayIntervalMarks', () => {
  test('covers the whole timeline with a pause and labels it with an icon and text', () => {
    const { getByRole, getByText, container } = renderMarks([{ kind: 'pause', start: 1000, end: 3000 }]);

    const pause = getByRole('img', { name: 'Recordings paused from 00:01 to 00:03' });
    expect(pause.getAttribute('x')).toBe('100');
    expect(pause.getAttribute('width')).toBe('200');
    expect(pause.getAttribute('y')).toBe('0');
    expect(pause.getAttribute('height')).toBe('75');
    expect(pause.querySelector('title')?.textContent).toBe('Recordings paused from 00:01 to 00:03');
    expect(container.querySelector('.tabler-icon-player-pause-filled')).not.toBeNull();
    expect(getByText('Paused')).toBeDefined();
  });

  test('keeps the pause icon but drops the text when a pause is too narrow for it', () => {
    const { queryByText, container } = renderMarks([{ kind: 'pause', start: 1000, end: 1300 }]);

    expect(container.querySelector('.tabler-icon-player-pause-filled')).not.toBeNull();
    expect(queryByText('Paused')).toBeNull();
  });

  test('drops the pause icon too when the pause is only a sliver', () => {
    const { container, getByRole } = renderMarks([{ kind: 'pause', start: 1000, end: 1100 }]);

    expect(getByRole('img', { name: /Recordings paused/ })).toBeDefined();
    expect(container.querySelector('.tabler-icon-player-pause-filled')).toBeNull();
  });

  test('draws a mute as a bar along the bottom of the audio row with a microphone icon', () => {
    const { getByRole, container } = renderMarks([{ kind: 'mute', start: 0, end: 2000 }]);

    const mute = getByRole('img', { name: 'Microphone muted from 0s to 00:02' });
    expect(mute.getAttribute('y')).toBe('46');
    expect(mute.getAttribute('height')).toBe('4');
    expect(container.querySelector('.tabler-icon-microphone-off')).not.toBeNull();
  });

  test('skips mutes when the trial has no audio row', () => {
    const { queryByRole } = renderMarks([{ kind: 'mute', start: 0, end: 2000 }], 0);

    expect(queryByRole('img')).toBeNull();
  });

  test('draws browsed-away stretches on the provenance row with an eye icon', () => {
    const { getByRole, container } = renderMarks([{ kind: 'browsedAway', start: 2000, end: 4000 }]);

    const away = getByRole('img', { name: 'Browsed away from 00:02 to 00:04' });
    expect(away.getAttribute('y')).toBe('50');
    expect(away.getAttribute('height')).toBe('25');
    expect(container.querySelector('.tabler-icon-eye-off')).not.toBeNull();
  });

  test('draws out-of-focus stretches on the provenance row, dashed when estimated', () => {
    const { getByRole, container } = renderMarks([
      {
        kind: 'outOfFocus', start: 0, end: 1000, estimated: false,
      },
      {
        kind: 'outOfFocus', start: 2000, end: 4000, estimated: true,
      },
    ]);

    const observed = getByRole('img', { name: 'Study out of focus from 0s to 00:01' });
    expect(observed.getAttribute('y')).toBe('50');
    expect(observed.getAttribute('stroke-dasharray')).toBeNull();
    const estimated = getByRole('img', { name: 'Study out of focus (estimated) from 00:02 to 00:04' });
    expect(estimated.getAttribute('stroke-dasharray')).toBe('4 3');
    expect(container.querySelectorAll('.tabler-icon-browser-off')).toHaveLength(2);
  });

  test('draws page marks under pauses and pauses under mutes', () => {
    const { getAllByRole } = renderMarks([
      { kind: 'mute', start: 0, end: 1000 },
      { kind: 'pause', start: 1000, end: 2000 },
      { kind: 'browsedAway', start: 1500, end: 2500 },
      { kind: 'outOfFocus', start: 1800, end: 2800 },
    ]);

    expect(getAllByRole('img').map((mark) => mark.getAttribute('aria-label')?.split(' from')[0])).toEqual([
      'Browsed away',
      'Study out of focus',
      'Recordings paused',
      'Microphone muted',
    ]);
  });

  test('skips intervals with no width', () => {
    const { queryByRole } = renderMarks([{ kind: 'browsedAway', start: 2000, end: 2000 }]);

    expect(queryByRole('img')).toBeNull();
  });
});
