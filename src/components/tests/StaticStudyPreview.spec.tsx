import { MantineProvider } from '@mantine/core';
import {
  act, cleanup, fireEvent, render, waitFor,
} from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router';
import {
  afterEach, beforeEach, expect, test, vi,
} from 'vitest';
import { StaticStudyPreview } from '../StaticStudyPreview';
import { makeStudyConfig } from '../../tests/utils';
import { getStaticAssetByPath } from '../../utils/getStaticAsset';
import { encryptIndex } from '../../utils/encryptDecryptIndex';
import type { StudyConfig } from '../../parser/types';

vi.mock('../../utils/getStaticAsset', () => ({ getStaticAssetByPath: vi.fn() }));

function config() {
  return makeStudyConfig({
    components: { intro: { type: 'markdown', path: 'intro.md', response: [] } },
    sequence: { order: 'fixed', components: ['intro'] },
  });
}

function mount(studyConfig = config(), route = '/') {
  const onReady = vi.fn();
  const view = render(
    <MantineProvider>
      <MemoryRouter initialEntries={[route]}>
        <Routes>
          <Route path="/:index?/:funcIndex?" element={<StaticStudyPreview config={studyConfig} onReady={onReady} />} />
        </Routes>
      </MemoryRouter>
    </MantineProvider>,
  );
  return { ...view, onReady };
}

beforeEach(() => {
  vi.stubGlobal('matchMedia', vi.fn(() => ({
    matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn(),
  })));
  vi.mocked(getStaticAssetByPath).mockResolvedValue('# Welcome');
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  vi.unstubAllGlobals();
});

test('loads the static first page without a participant store and clears readiness on unmount', async () => {
  const view = mount();
  expect(await view.findByRole('heading', { name: 'Welcome' })).toBeDefined();
  expect(getStaticAssetByPath).toHaveBeenCalledWith('/intro.md');
  await waitFor(() => expect(view.onReady).toHaveBeenLastCalledWith(true));
  view.unmount();
  expect(view.onReady).toHaveBeenLastCalledWith(false);
});

test('previews a fixed prefix even when later blocks are randomized', async () => {
  const view = mount({
    ...config(),
    sequence: {
      order: 'fixed',
      components: [{ order: 'fixed', components: ['intro'] }, { order: 'random', components: ['intro'] }],
    },
  });
  expect(await view.findByRole('heading', { name: 'Welcome' })).toBeDefined();
  await waitFor(() => expect(view.onReady).toHaveBeenLastCalledWith(true));
});

test('previews shared static content for recruitment URLs too', async () => {
  const view = mount({
    ...config(), uiConfig: { ...config().uiConfig, urlParticipantIdParam: 'PROLIFIC_PID' },
  }, '/?PROLIFIC_PID=participant');
  expect(await view.findByRole('heading', { name: 'Welcome' })).toBeDefined();
  await waitFor(() => expect(view.onReady).toHaveBeenLastCalledWith(true));
});

test.each([
  ['randomized start', () => ({ ...config(), sequence: { order: 'random' as const, components: ['intro'] } }), '/'],
  ['conditional start', () => ({ ...config(), sequence: { order: 'fixed' as const, conditional: true, components: ['intro'] } }), '/'],
  ['templated path', () => ({ ...config(), components: { intro: { type: 'markdown' as const, path: '{{file}}.md', response: [] } } }), '/'],
  ['later task', config, `/${encryptIndex(1)}`],
  ['saved participant', config, '/?participantId=saved'],
] as const)('does not request a preview for a %s', async (_name, createConfig, route) => {
  let view!: ReturnType<typeof mount>;
  await act(async () => { view = mount(createConfig() as StudyConfig, route); });
  expect(getStaticAssetByPath).not.toHaveBeenCalled();
  expect(view.queryByRole('heading')).toBeNull();
  expect(view.onReady).toHaveBeenLastCalledWith(false);
});

test.each([undefined, '# Hello {{participant}}'])('keeps the loading fallback for missing or participant-dependent text', async (text) => {
  vi.mocked(getStaticAssetByPath).mockResolvedValue(text);
  let view!: ReturnType<typeof mount>;
  await act(async () => { view = mount(); });
  expect(getStaticAssetByPath).toHaveBeenCalled();
  expect(view.queryByRole('heading')).toBeNull();
  expect(view.onReady).toHaveBeenLastCalledWith(false);
});

test('reveals an image only after its load event', async () => {
  const view = mount({
    ...config(), components: { intro: { type: 'image', path: 'intro.png', response: [] } },
  });
  expect(view.onReady).toHaveBeenLastCalledWith(false);
  fireEvent.load(view.getByRole('img'));
  await waitFor(() => expect(view.onReady).toHaveBeenLastCalledWith(true));
  expect(getStaticAssetByPath).not.toHaveBeenCalled();
});
