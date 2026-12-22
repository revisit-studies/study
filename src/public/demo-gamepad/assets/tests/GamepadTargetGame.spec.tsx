import { MantineProvider } from '@mantine/core';
import { initializeTrrack, Registry } from '@trrack/core';
import { act, render, cleanup } from '@testing-library/react';
import { test, expect, vi, afterEach } from 'vitest';
import GamepadTargetGame from '../GamepadTargetGame';
import { RevisitProvenanceProvider } from '../../../../store/hooks/useRevisitTrrack';
import { StudyStateContext } from '../../../../store/hooks/useStudyState';
import type { UseGamepadOptions } from '../../../../store/hooks/useGamepad';
import type { TrrackedProvenance } from '../../../../store/types';
import { GAMEPAD_MOVE_ACTION_TYPE } from '../../../../utils/gamepadButtons';

const mocks = vi.hoisted(() => ({
  onButtonDown: undefined as UseGamepadOptions['onButtonDown'],
  onFrame: undefined as UseGamepadOptions['onFrame'],
}));
vi.mock('../../../../store/hooks/useGamepad', () => ({
  useGamepad: (options: UseGamepadOptions) => {
    mocks.onButtonDown = options.onButtonDown;
    mocks.onFrame = options.onFrame;
    return { connected: true };
  },
}));
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

test('restored and subsequent targets measure their presentation without changing history', async () => {
  vi.stubGlobal('matchMedia', vi.fn(() => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() })));
  vi.spyOn(Math, 'random').mockReturnValue(0.5);
  vi.useFakeTimers();
  vi.setSystemTime(1000);
  const saved = initializeTrrack({
    registry: Registry.create(),
    initialState: {
      round: 0,
      target: { index: 0, x: 320, y: 210, button: 'A', spawnedAt: 1000 },
      reticle: { x: 320, y: 210 },
      hits: 0,
      misses: 0,
      outcome: 'Target 1',
      completed: false,
    },
  }).graph.backend;
  const history = JSON.stringify(saved);
  vi.setSystemTime(61000);
  const setAnswer = vi.fn();
  render(
    <MantineProvider>
      <RevisitProvenanceProvider provenance={saved} onProvenanceChange={vi.fn()}>
        {(useTrrack) => <GamepadTargetGame globalVariables={{}} registerGlobalStoreUpdater={vi.fn()} parameters={{ targetCount: 2 }} answers={{}} setAnswer={setAnswer} useTrrack={useTrrack} />}
      </RevisitProvenanceProvider>
    </MantineProvider>,
  );
  await act(async () => {
    vi.setSystemTime(61100);
    mocks.onButtonDown?.('A', 0, Date.now());
  });
  expect(setAnswer.mock.lastCall?.[0].answers).toMatchObject({ hits: 1, meanReactionTime: 100 });
  await act(async () => {
    vi.setSystemTime(61600);
    mocks.onButtonDown?.('X', 2, Date.now());
  });
  expect(setAnswer.mock.lastCall?.[0].answers).toMatchObject({ hits: 2, completed: true, meanReactionTime: 300 });
  expect(JSON.stringify(saved)).toBe(history);
});

test('answer-only restoration completes only the remaining targets', async () => {
  vi.stubGlobal('matchMedia', vi.fn(() => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() })));
  vi.spyOn(Math, 'random').mockReturnValue(0.5);
  const setAnswer = vi.fn();
  render(
    <MantineProvider>
      <StudyStateContext.Provider
        value={{ answers: { hits: 4, misses: 2, completed: false } }}
      >
        <RevisitProvenanceProvider onProvenanceChange={vi.fn()}>
          {(useTrrack) => <GamepadTargetGame globalVariables={{}} registerGlobalStoreUpdater={vi.fn()} parameters={{ targetCount: 6 }} answers={{}} setAnswer={setAnswer} useTrrack={useTrrack} />}
        </RevisitProvenanceProvider>
      </StudyStateContext.Provider>
    </MantineProvider>,
  );
  await act(async () => mocks.onButtonDown?.('X', 2, Date.now()));
  expect(setAnswer.mock.lastCall?.[0].answers).toMatchObject({ hits: 5, misses: 2, completed: false });
  await act(async () => mocks.onButtonDown?.('X', 2, Date.now()));
  expect(setAnswer.mock.lastCall?.[0].answers).toMatchObject({ hits: 6, misses: 2, completed: true });
});

function renderGame(targetCount: number, reticleSpeed: number) {
  vi.stubGlobal('matchMedia', vi.fn(() => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() })));
  vi.spyOn(Math, 'random').mockReturnValue(0.5);
  vi.useFakeTimers();
  vi.setSystemTime(1000);
  let provenance: TrrackedProvenance | undefined;
  render(
    <MantineProvider>
      <RevisitProvenanceProvider onProvenanceChange={(next) => { provenance = next; }}>
        {(useTrrack) => <GamepadTargetGame globalVariables={{}} registerGlobalStoreUpdater={vi.fn()} parameters={{ targetCount, reticleSpeed }} answers={{}} setAnswer={vi.fn()} useTrrack={useTrrack} />}
      </RevisitProvenanceProvider>
    </MantineProvider>,
  );
  return {
    moves: () => Object.values(provenance?.nodes ?? {})
      .filter((node) => 'event' in node && node.event === GAMEPAD_MOVE_ACTION_TYPE),
    frame: async (stickX: number) => act(async () => {
      vi.advanceTimersByTime(16);
      mocks.onFrame?.({ axes: [stickX, 0], pressed: [] } as never, 16);
    }),
  };
}

test('saves the moving reticle at most every 100 ms and once more where it stops', async () => {
  const { moves, frame } = renderGame(2, 100);

  // Six frames of movement span 96 ms after the first save, so only the first frame is saved.
  // eslint-disable-next-line no-await-in-loop
  for (let i = 0; i < 7; i += 1) await frame(1);
  expect(moves()).toHaveLength(1);
  // The seventh frame since the first save is past 100 ms.
  await frame(1);
  expect(moves()).toHaveLength(2);
  // This frame moves the reticle again, too soon after the last save.
  await frame(1);
  expect(moves()).toHaveLength(2);
  // Releasing the stick saves where the reticle stopped, and holding still saves nothing more.
  await frame(0);
  await frame(0);
  expect(moves()).toHaveLength(3);
});

test('saves nothing more while the stick holds the reticle against the edge of the field', async () => {
  // Fast enough that the first frame reaches the edge.
  const { moves, frame } = renderGame(2, 100000);

  // eslint-disable-next-line no-await-in-loop
  for (let i = 0; i < 20; i += 1) await frame(1);
  expect(moves()).toHaveLength(1);
  // Leaving the edge is movement again.
  await frame(-0.1);
  expect(moves()).toHaveLength(2);
});

test('saves no moves after the last target is hit', async () => {
  const { moves, frame } = renderGame(1, 100);

  // The target spawns under the reticle, so the matching button completes the task.
  await act(async () => mocks.onButtonDown?.('X', 2, Date.now()));
  // eslint-disable-next-line no-await-in-loop
  for (let i = 0; i < 20; i += 1) await frame(1);
  expect(moves()).toHaveLength(0);
});
