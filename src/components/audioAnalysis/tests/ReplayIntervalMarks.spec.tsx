import { render, cleanup } from '@testing-library/react';
import type { ReactNode } from 'react';
import {
  afterEach, describe, expect, test, vi,
} from 'vitest';
import * as d3 from 'd3';
import { DEFAULT_THEME } from '@mantine/core';
import { ReplayIntervalLegend, ReplayIntervalMarks } from '../ReplayIntervalMarks';
import type { ReplayInterval } from '../replayIntervals';

vi.mock('@mantine/core', async () => ({
  DEFAULT_THEME: (await vi.importActual<{ DEFAULT_THEME: typeof DEFAULT_THEME }>('@mantine/core')).DEFAULT_THEME,
  useMantineTheme: () => DEFAULT_THEME,
  useComputedColorScheme: () => 'light',
  Group: ({ children, 'data-testid': testId }: { children?: ReactNode; 'data-testid'?: string }) => <div data-testid={testId}>{children}</div>,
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

  test('draws pauses under page marks and mutes on top', () => {
    const { getAllByRole } = renderMarks([
      { kind: 'mute', start: 0, end: 1000 },
      { kind: 'pause', start: 1000, end: 2000 },
      { kind: 'browsedAway', start: 1500, end: 2500 },
      { kind: 'outOfFocus', start: 1800, end: 2800 },
    ]);

    expect(getAllByRole('img').map((mark) => mark.getAttribute('aria-label')?.split(' from')[0])).toEqual([
      'Recordings paused',
      'Browsed away',
      'Study out of focus',
      'Microphone muted',
    ]);
  });

  test('hatches pauses and keeps their label in a strip at the top', () => {
    const { container, getByRole } = renderMarks([{ kind: 'pause', start: 1000, end: 3000 }]);

    const patternId = container.querySelector('pattern')?.id;
    expect(patternId).toBeTruthy();
    const hatch = container.querySelector(`rect[fill="url(#${patternId})"]`);
    expect(hatch?.getAttribute('y')).toBe('16');
    expect(hatch?.getAttribute('height')).toBe('59');
    expect(getByRole('img', { name: /Recordings paused/ }).getAttribute('stroke-width')).toBe('2');
  });

  test('leaves the pause label to the legend when the trial has no audio row', () => {
    const { container, queryByText, getByRole } = renderMarks([{ kind: 'pause', start: 1000, end: 3000 }], 0);

    expect(getByRole('img', { name: /Recordings paused/ }).getAttribute('height')).toBe('25');
    expect(container.querySelector('.tabler-icon-player-pause-filled')).toBeNull();
    expect(queryByText('Paused')).toBeNull();
  });

  test('splits the provenance row into lanes when a trial has both page marks', () => {
    const { getByRole } = renderMarks([
      { kind: 'browsedAway', start: 1000, end: 3000 },
      {
        kind: 'outOfFocus', start: 2000, end: 4000, estimated: false,
      },
    ]);

    const away = getByRole('img', { name: /Browsed away/ });
    const focus = getByRole('img', { name: /Study out of focus/ });
    expect([away.getAttribute('y'), away.getAttribute('height')]).toEqual(['50', '12.5']);
    expect([focus.getAttribute('y'), focus.getAttribute('height')]).toEqual(['62.5', '12.5']);
  });

  test('outlines page marks and keeps very short ones visible', () => {
    const { getByRole } = renderMarks([{ kind: 'browsedAway', start: 1000, end: 1001 }]);

    const away = getByRole('img', { name: /Browsed away/ });
    expect(away.getAttribute('width')).toBe('2');
    expect(away.getAttribute('stroke')).toBe(DEFAULT_THEME.colors.gray[7]);
  });

  test('skips intervals with no width', () => {
    const { queryByRole } = renderMarks([{ kind: 'browsedAway', start: 2000, end: 2000 }]);

    expect(queryByRole('img')).toBeNull();
  });
});

describe('ReplayIntervalLegend', () => {
  test('names each kind of mark the trial has, with estimated stretches called out', () => {
    const { getByTestId } = render(
      <ReplayIntervalLegend
        hasAudio
        intervals={[
          {
            kind: 'outOfFocus', start: 0, end: 1000, estimated: true,
          },
          { kind: 'pause', start: 0, end: 1000 },
          { kind: 'mute', start: 0, end: 1000 },
        ]}
      />,
    );

    expect(getByTestId('replay-interval-legend').textContent).toBe('Recordings pausedMicrophone mutedStudy out of focusEstimated');
  });

  test('leaves out mutes without audio and renders nothing without marks', () => {
    const { getByTestId, rerender, queryByTestId } = render(
      <ReplayIntervalLegend hasAudio={false} intervals={[{ kind: 'mute', start: 0, end: 1000 }, { kind: 'browsedAway', start: 0, end: 1000 }]} />,
    );
    expect(getByTestId('replay-interval-legend').textContent).toBe('Browsed away');

    rerender(<ReplayIntervalLegend hasAudio={false} intervals={[{ kind: 'mute', start: 0, end: 1000 }]} />);
    expect(queryByTestId('replay-interval-legend')).toBeNull();
  });
});
