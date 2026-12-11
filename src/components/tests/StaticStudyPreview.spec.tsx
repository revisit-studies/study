import { MantineProvider } from '@mantine/core';
import {
  act, cleanup, fireEvent, render, waitFor,
} from '@testing-library/react';
import {
  afterEach, beforeEach, describe, expect, test, vi,
} from 'vitest';
import { StaticStudyPreview, getStartupPreview, type StartupPreview } from '../StaticStudyPreview';
import { makeStudyConfig } from '../../tests/utils';
import * as staticAsset from '../../utils/getStaticAsset';
import type { MarkdownComponent, StudyConfig } from '../../parser/types';

const { getStaticAssetByPath, peekStartupAsset } = staticAsset;

vi.mock('../../utils/getStaticAsset', async (importOriginal) => ({
  ...await importOriginal<typeof staticAsset>(),
  getStaticAssetByPath: vi.fn(),
}));

function config(overrides: Partial<StudyConfig> = {}): StudyConfig {
  return {
    ...makeStudyConfig({
      components: { intro: { type: 'markdown', path: 'intro.md', response: [] } },
      sequence: { order: 'fixed', components: ['intro'] },
    }),
    ...overrides,
  };
}

function mount(preview: StartupPreview, visible = true, studyConfig = config()) {
  const onReady = vi.fn();
  const props = {
    preview, uiConfig: studyConfig.uiConfig, onReady,
  };
  const view = render(
    <MantineProvider>
      <StaticStudyPreview {...props} visible={visible} />
    </MantineProvider>,
  );
  const show = () => view.rerender(
    <MantineProvider>
      <StaticStudyPreview {...props} visible />
    </MantineProvider>,
  );
  return { ...view, onReady, show };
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

describe('getStartupPreview', () => {
  test('selects a static first step, including the fixed prefix of a randomized study', () => {
    expect(getStartupPreview(config())?.name).toBe('intro');
    expect(getStartupPreview(config({
      sequence: {
        order: 'fixed',
        components: [{ order: 'fixed', components: ['intro'] }, { order: 'random', components: ['intro'] }],
      },
    }))?.name).toBe('intro');
  });

  test.each([
    ['randomized start', { sequence: { order: 'random', components: ['intro'] } }],
    ['conditional start', { sequence: { order: 'fixed', conditional: true, components: ['intro'] } }],
    ['templated path', { components: { intro: { type: 'markdown', path: '{{file}}.md', response: [] } } }],
    ['response', { components: { intro: { type: 'markdown', path: 'intro.md', response: [{ id: 'q', prompt: 'Q', type: 'shortText' }] } } }],
    ['instruction', {
      components: {
        intro: {
          type: 'markdown', path: 'intro.md', response: [], instruction: 'Read this',
        },
      },
    }],
    ['sidebar Next button', {
      components: {
        intro: {
          type: 'markdown', path: 'intro.md', response: [], nextButtonLocation: 'sidebar',
        },
      },
    }],
    ['react component', { components: { intro: { type: 'react-component', path: 'intro.tsx', response: [] } } }],
  ] as const)('does not preview a %s', (_name, overrides) => {
    expect(getStartupPreview(config(overrides as unknown as Partial<StudyConfig>))).toBeNull();
  });

  test.each(['recordScreen', 'recordAudio', 'recordWebcam'] as const)('does not preview a step behind the %s gate', (setting) => {
    const base = config();
    expect(getStartupPreview({ ...base, uiConfig: { ...base.uiConfig, [setting]: true } })).toBeNull();
    expect(getStartupPreview(config({
      components: {
        intro: {
          type: 'markdown', path: 'intro.md', response: [], [setting]: true,
        },
      },
    }))).toBeNull();
  });

  test('does not preview a step with a time limit, but does with a minimum time', () => {
    const intro: MarkdownComponent = { type: 'markdown', path: 'intro.md', response: [] };
    expect(getStartupPreview(config({ components: { intro: { ...intro, nextButtonAutoAdvanceTime: 5000 } } }))).toBeNull();
    expect(getStartupPreview(config({ components: { intro: { ...intro, nextButtonDisableTime: 5000 } } }))).toBeNull();
    const base = config();
    expect(getStartupPreview({ ...base, uiConfig: { ...base.uiConfig, nextButtonDisableTime: 5000 } })).toBeNull();
    expect(getStartupPreview(config({ components: { intro: { ...intro, nextButtonEnableTime: 5000 } } }))?.name).toBe('intro');
  });

  test('does not preview a step some between-subjects groups never see', () => {
    const betweenSubjects = config({
      factors: { treatment: ['a', 'b'] },
      betweenSubjects: ['treatment'],
      components: {
        introA: {
          type: 'markdown', path: 'a.md', response: [], parameters: { treatment: 'a' },
        },
        introB: {
          type: 'markdown', path: 'b.md', response: [], parameters: { treatment: 'b' },
        },
        shared: { type: 'markdown', path: 'shared.md', response: [] },
      },
      sequence: { order: 'fixed', components: ['introA', 'introB', 'shared'] },
    });
    expect(getStartupPreview(betweenSubjects)).toBeNull();
    expect(getStartupPreview({
      ...betweenSubjects,
      sequence: { order: 'fixed', components: ['shared', 'introA', 'introB'] },
    })?.name).toBe('shared');
  });
});

describe('StaticStudyPreview', () => {
  const markdown = () => getStartupPreview(config())!;

  test('loads while hidden, then shows the stimulus and a loading Next button once visible', async () => {
    const view = mount(markdown(), false);
    await waitFor(() => expect(getStaticAssetByPath).toHaveBeenCalledWith('/intro.md'));
    expect(view.queryByRole('heading', { name: 'Welcome' })).toBeNull();
    expect(view.onReady).toHaveBeenLastCalledWith(false);

    view.show();
    expect(await view.findByRole('heading', { name: 'Welcome' })).toBeDefined();
    expect(view.container.querySelector('#intro.stimulus.markdown')).not.toBeNull();
    const next = view.getByRole('button', { name: 'Next (loading)' });
    expect(next.hasAttribute('disabled') || next.getAttribute('data-loading') !== null).toBe(true);
    await waitFor(() => expect(view.onReady).toHaveBeenLastCalledWith(true));
    expect(peekStartupAsset('/intro.md')).toBe('# Welcome');

    view.unmount();
    expect(view.onReady).toHaveBeenLastCalledWith(false);
  });

  test('keeps the shown text when an abandoned preview request finishes late', async () => {
    let finishAbandoned!: (text: string) => void;
    vi.mocked(getStaticAssetByPath).mockImplementation((path) => (path === '/old.md'
      ? new Promise((resolve) => { finishAbandoned = resolve; })
      : Promise.resolve('# Current')));
    const oldConfig = config({ components: { intro: { type: 'markdown', path: 'old.md', response: [] } } });
    const view = mount(getStartupPreview(oldConfig)!);
    await waitFor(() => expect(getStaticAssetByPath).toHaveBeenCalledWith('/old.md'));

    view.rerender(
      <MantineProvider>
        <StaticStudyPreview preview={markdown()} uiConfig={config().uiConfig} visible onReady={view.onReady} />
      </MantineProvider>,
    );
    expect(await view.findByRole('heading', { name: 'Current' })).toBeDefined();
    await act(async () => finishAbandoned('# Old'));
    expect(peekStartupAsset('/intro.md')).toBe('# Current');
    expect(peekStartupAsset('/old.md')).toBeUndefined();
  });

  test.each([undefined, '# Hello {{participant}}'])('stays hidden for missing or participant-dependent text', async (text) => {
    vi.mocked(getStaticAssetByPath).mockResolvedValue(text);
    let view!: ReturnType<typeof mount>;
    await act(async () => { view = mount(markdown()); });
    expect(view.queryByRole('heading')).toBeNull();
    expect(view.onReady).toHaveBeenLastCalledWith(false);
  });

  test('reveals an image only after its load event', async () => {
    const imageConfig = config({ components: { intro: { type: 'image', path: 'intro.png', response: [] } } });
    const view = mount(getStartupPreview(imageConfig)!, true, imageConfig);
    expect(view.onReady).toHaveBeenLastCalledWith(false);
    fireEvent.load(view.getByRole('img', { hidden: true }));
    await waitFor(() => expect(view.onReady).toHaveBeenLastCalledWith(true));
    expect(getStaticAssetByPath).not.toHaveBeenCalled();
  });
});
