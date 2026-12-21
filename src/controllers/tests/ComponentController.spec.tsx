import React, { ReactNode } from 'react';
import {
  render, waitFor, act, fireEvent, cleanup,
} from '@testing-library/react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  afterEach, beforeEach, describe, expect, test, vi,
} from 'vitest';
import { useSearchParams } from 'react-router';
import { View } from 'react-vega';
import { usePlyr } from 'plyr-react';
import type {
  ImageComponent,
  MarkdownComponent,
  ReactComponent,
  VegaComponent,
  VideoComponent,
} from '../../parser/types';
import type { StoreState } from '../../store/types';
import { StartupInteractionProvider } from '../../components/StartupContext';
import { ComponentController } from '../ComponentController';
import { ErrorBoundary } from '../ErrorBoundary';
import { ImageController } from '../ImageController';
import { MarkdownController } from '../MarkdownController';
import { ReactComponentController } from '../ReactComponentController';
import { VegaController } from '../VegaController';
import { VideoController } from '../VideoController';
import { useCurrentComponent, useCurrentIdentifier, useCurrentStep } from '../../routes/utils';
import { useStorageEngine } from '../../storage/storageEngineHooks';
import { getStaticAssetByPath, getJsonAssetByPath } from '../../utils/getStaticAsset';
import { useStoreDispatch, useStoreSelector } from '../../store/store';
import { findBlockForStep } from '../../utils/getSequenceFlatMap';
import { useIsAnalysis } from '../../store/hooks/useIsAnalysis';
import { useRecordingConfig } from '../../store/hooks/useRecordingConfig';
import { RecordingContext } from '../../store/hooks/useRecording';
import { makeStorageEngine } from '../../tests/utils';
import * as templateHelpers from '../../utils/handlebars';

// ── mutable state ────────────────────────────────────────────────────────────

let mockVegaImpl: React.FC = () => React.createElement('div', null, 'Vega');
const mockTrrackApply = vi.fn();

let mockStoreActions = {
  setAssetStatus: vi.fn(),
  setReactiveAnswers: vi.fn(),
  updateProvenance: vi.fn(),
  updateResponseBlockValidation: vi.fn(),
  setAlertModal: vi.fn(),
  setAnalysisCanPlayScreenRecording: vi.fn(),
};

vi.mock('../../components/interface/RestorationError', () => ({ RestorationError: () => <div>Restoration error</div> }));

// ── mocks ────────────────────────────────────────────────────────────────────

// Stimulus discovery imports every editor; these host tests do not exercise the drawing engine.
vi.mock('../../public/libraries/drawing/assets/DrawingEditor', () => ({ default: () => null }));

vi.mock('@mantine/core', () => ({
  Image: ({ src, onLoad, onError }: { src?: string; onLoad?: () => void; onError?: () => void }) => (
    <img src={src} onLoad={onLoad} onError={onError} alt="img" />
  ),
  Text: ({ children }: { children: ReactNode }) => <p>{children}</p>,
  Alert: ({ children, role }: { children: ReactNode; role: string }) => <div role={role}>{children}</div>,
  Box: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  Center: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  Title: ({ children }: { children: ReactNode }) => <h1>{children}</h1>,
  Loader: () => <div>Loader</div>,
  LoadingOverlay: () => <div>LoadingOverlay</div>,
}));

vi.mock('@tabler/icons-react', () => ({
  IconPlugConnectedX: ({ color }: { color?: string }) => <span data-color={color}>icon-plug-x</span>,
}));

vi.mock('../../ResourceNotFound', () => ({
  ResourceNotFound: ({ path, email }: { path?: string; email?: string }) => (
    <div>
      ResourceNotFound:
      {path}
      {email}
    </div>
  ),
}));

vi.mock('../../components/StudyEnd', () => ({
  StudyEnd: () => <div>StudyEnd</div>,
}));

vi.mock('../../components/TrainingFailed', () => ({
  TrainingFailed: () => <div>TrainingFailed</div>,
}));

vi.mock('../../components/TimedOut', () => ({
  TimedOut: () => <div>TimedOut</div>,
}));

vi.mock('../../components/ReactMarkdownWrapper', () => ({
  ReactMarkdownWrapper: ({ text }: { text: string }) => (
    <div data-testid="markdown">{text}</div>
  ),
}));

vi.mock('../../components/response/ResponseBlock', () => ({
  ResponseBlock: () => <div>ResponseBlock</div>,
}));

vi.mock('../../components/screenRecording/ScreenRecordingReplay', () => ({
  ScreenRecordingReplay: ({ webcamOnly, onScreenRecordingPending }: {
    webcamOnly?: boolean;
    onScreenRecordingPending?: (pending: boolean) => void;
  }) => (
    <div>
      {webcamOnly ? 'WebcamOnlyReplay' : 'ScreenRecordingReplay'}
      <button type="button" onClick={() => onScreenRecordingPending?.(true)}>Report pending upload</button>
    </div>
  ),
}));

vi.mock('../../utils/getStaticAsset', () => ({
  getStaticAssetByPath: vi.fn(),
  getJsonAssetByPath: vi.fn(),
  peekStartupAsset: vi.fn(),
}));

vi.mock('../../utils/Prefix', () => ({
  PREFIX: '/test/',
}));

vi.mock('../../store/store', () => ({
  useStoreDispatch: vi.fn(() => vi.fn()),
  useStoreActions: vi.fn(() => mockStoreActions),
  useFlatSequence: vi.fn(() => []),
  useStoreSelector: vi.fn((selector: (s: StoreState) => StoreState[keyof StoreState]) => selector({
    answers: {},
    analysisCanPlayScreenRecording: false,
    analysisProvState: {
      sidebar: { form: {} }, aboveStimulus: { form: {} }, belowStimulus: { form: {} }, stimulus: null,
    },
    trialValidation: {
      trial1_0: {
        aboveStimulus: { valid: true, values: {} },
        belowStimulus: { valid: true, values: {} },
        sidebar: { valid: true, values: {} },
        stimulus: { valid: true, values: {} },
        provenanceGraph: {
          aboveStimulus: undefined,
          belowStimulus: undefined,
          sidebar: undefined,
          stimulus: undefined,
        },
      },
    },
    stimulusSubmitAttempted: {
      trial1_0: false,
    },
    sequence: {
      order: 'fixed', orderPath: '', components: [], skip: [],
    },
    modes: { dataCollectionEnabled: true, developmentModeEnabled: false, dataSharingEnabled: false },
    participantId: 'pid-1',
  } as Partial<StoreState> as StoreState)),
}));

vi.mock('../../routes/utils', () => ({
  useCurrentStep: vi.fn(() => 0),
  useCurrentComponent: vi.fn(() => 'end'),
  useCurrentIdentifier: vi.fn(() => 'trial1_0'),
  useStudyId: vi.fn(() => 'test-study'),
}));

vi.mock('react-router', () => ({
  useNavigate: vi.fn(() => vi.fn()),
  useParams: vi.fn(() => ({})),
  useSearchParams: vi.fn(() => [new URLSearchParams()]),
}));

vi.mock('react-redux', () => ({
  useDispatch: vi.fn(() => vi.fn()),
}));

vi.mock('../../store/hooks/useStudyConfig', () => ({
  useStudyConfig: vi.fn(() => ({
    components: {},
    uiConfig: { contactEmail: 'test@test.com', instructionLocation: 'sidebar' },
    sequence: { order: 'fixed', components: [] },
  })),
}));

vi.mock('../../storage/storageEngineHooks', () => ({
  useStorageEngine: vi.fn(() => ({
    storageEngine: {
      isConnected: () => true,
      getEngine: () => 'localStorage',
      addParticipantTags: vi.fn(),
    },
  })),
}));

vi.mock('../../store/hooks/useStoredAnswer', () => ({
  useStoredAnswer: vi.fn(() => null),
}));

vi.mock('../../store/hooks/useIsAnalysis', () => ({
  useIsAnalysis: vi.fn(() => false),
}));

vi.mock('../../store/hooks/useRecordingConfig', () => ({
  useRecordingConfig: vi.fn(() => ({ studyHasScreenRecording: false })),
}));

vi.mock('../../utils/useDisableBrowserBack', () => ({
  useDisableBrowserBack: vi.fn(),
}));

vi.mock('../../utils/fetchStylesheet', () => ({
  useFetchStylesheet: vi.fn(),
}));

vi.mock('../../utils/getSequenceFlatMap', () => ({
  findBlockForStep: vi.fn(() => []),
}));

vi.mock('../../utils/handleComponentInheritance', () => ({
  studyComponentToIndividualComponent: vi.fn(() => ({
    type: 'markdown',
    path: '/test.md',
    response: [],
    instructionLocation: 'sidebar',
  })),
}));

vi.mock('../../utils/encryptDecryptIndex', () => ({
  decryptIndex: vi.fn((v: string) => v),
  encryptIndex: vi.fn((v: number) => String(v)),
}));

vi.mock('../../utils/componentStyle', () => ({
  getComponentContainerStyle: vi.fn(() => ({})),
}));

vi.mock('../../store/hooks/useEvent', () => ({
  useEvent: <T extends (...args: Parameters<T>) => ReturnType<T>>(fn: T): T => fn,
}));

vi.mock('@trrack/core', () => ({
  Registry: {
    create: vi.fn(() => ({
      register: vi.fn(() => vi.fn()),
    })),
  },
  initializeTrrack: vi.fn(() => ({
    apply: mockTrrackApply,
    currentChange: vi.fn(() => vi.fn()),
    graph: { backend: {} },
  })),
}));

vi.mock('react-vega', () => ({
  Vega: vi.fn((props: Record<string, unknown>) => mockVegaImpl(props)),
}));

vi.mock('react-vega/lib/Vega', () => ({}));

vi.mock('plyr-react', () => ({
  usePlyr: vi.fn(() => ({ current: null })),
}));

vi.mock('plyr-react/plyr.css', () => ({}));

vi.mock('@visdesignlab/upset2-react', () => ({
  Upset: () => null,
}));

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

// ── typed fixtures ────────────────────────────────────────────────────────────

const imageConfig: ImageComponent = { type: 'image', path: '/test.png', response: [] };
const markdownConfig: MarkdownComponent = { type: 'markdown', path: '/test.md', response: [] };
// A path that does not match any file in src/public/ — always produces ResourceNotFound.
const missingReactConfig: ReactComponent = { type: 'react-component', path: 'nonexistent/component.tsx', response: [] };
const vegaPathConfig: VegaComponent = { type: 'vega', path: '/test.json', response: [] };
const vegaInlineConfig: VegaComponent = { type: 'vega', config: {}, response: [] };
const videoConfig: VideoComponent = { type: 'video', path: '/test.mp4', response: [] };

// ── ErrorBoundary ─────────────────────────────────────────────────────────────

describe('ErrorBoundary', () => {
  test('renders children when there is no error', () => {
    const html = renderToStaticMarkup(
      <ErrorBoundary><span>hello</span></ErrorBoundary>,
    );
    expect(html).toContain('hello');
  });

  test('getDerivedStateFromError returns hasError true with the error object', () => {
    const err = new Error('Test error');
    const state = ErrorBoundary.getDerivedStateFromError(err);
    expect(state.hasError).toBe(true);
    expect(state.error).toBe(err);
  });

  test('renders error message when a child throws', () => {
    function ThrowingChild(): ReactNode {
      throw new Error('test error');
    }
    const spy = vi.spyOn(console, 'error').mockImplementation(() => { });
    const { container } = render(
      <ErrorBoundary><ThrowingChild /></ErrorBoundary>,
    );
    spy.mockRestore();
    expect(container.textContent).toContain('Error: test error');
  });
});

// ── ImageController ───────────────────────────────────────────────────────────

describe('ImageController', () => {
  test('renders an img element while loading for a relative path', () => {
    const html = renderToStaticMarkup(<ImageController currentConfig={imageConfig} />);
    expect(html).toContain('<img');
  });

  test('renders an img element with the full http src for an absolute path', () => {
    const absoluteConfig: ImageComponent = { type: 'image', path: 'https://example.com/img.png', response: [] };
    const html = renderToStaticMarkup(<ImageController currentConfig={absoluteConfig} />);
    expect(html).toContain('<img');
    expect(html).toContain('https://example.com/img.png');
  });

  test('renders ResourceNotFound after an image load error', () => {
    const { container } = render(<ImageController currentConfig={{ type: 'image', path: '/missing.png', response: [] }} />);
    fireEvent.error(container.querySelector('img')!);
    expect(container.textContent).toContain('ResourceNotFound');
    expect(container.textContent).toContain('test@test.com');
    expect(mockStoreActions.setAssetStatus).toHaveBeenLastCalledWith({ identifier: 'trial1_0', status: 'error' });
  });

  test('starts loading and becomes ready after the image loads', () => {
    const { container } = render(<ImageController currentConfig={{ type: 'image', path: '/found.png', response: [] }} />);
    expect(mockStoreActions.setAssetStatus).toHaveBeenLastCalledWith({ identifier: 'trial1_0', status: 'loading' });
    fireEvent.load(container.querySelector('img')!);
    expect(mockStoreActions.setAssetStatus).toHaveBeenLastCalledWith({ identifier: 'trial1_0', status: 'ready' });
    expect(container.querySelector('img')).toBeTruthy();
  });

  test('waits for the new image when its path changes after an error', () => {
    const { container, rerender } = render(<ImageController currentConfig={{ type: 'image', path: '/missing.png', response: [] }} />);
    fireEvent.error(container.querySelector('img')!);
    rerender(<ImageController currentConfig={imageConfig} />);
    expect(mockStoreActions.setAssetStatus).toHaveBeenLastCalledWith({ identifier: 'trial1_0', status: 'loading' });
    fireEvent.load(container.querySelector('img')!);
    expect(mockStoreActions.setAssetStatus).toHaveBeenLastCalledWith({ identifier: 'trial1_0', status: 'ready' });
  });

  test('uses absolute image URLs without prefixing them', () => {
    const remotePath = 'https://raw.githubusercontent.com/revisit-studies/library-assets/v1/vlat/VLAT1.png';
    const { container } = render(<ImageController currentConfig={{ type: 'image', path: remotePath, response: [] }} />);
    expect(container.querySelector('img')?.getAttribute('src')).toBe(remotePath);
  });
});

// ── MarkdownController ────────────────────────────────────────────────────────

describe('MarkdownController', () => {
  test('renders ReactMarkdownWrapper while loading', () => {
    const html = renderToStaticMarkup(<MarkdownController currentConfig={markdownConfig} />);
    expect(html).toContain('data-testid="markdown"');
  });

  test('renders ResourceNotFound after fetch returns undefined', async () => {
    vi.mocked(getStaticAssetByPath).mockResolvedValueOnce(undefined);
    const { container } = render(<MarkdownController currentConfig={{ type: 'markdown', path: '/missing.md', response: [] }} />);
    await waitFor(() => expect(container.textContent).toContain('ResourceNotFound'));
    expect(container.textContent).toContain('test@test.com');
  });

  test('renders markdown text after fetch resolves with content', async () => {
    vi.mocked(getStaticAssetByPath).mockResolvedValueOnce('# Hello World');
    const { container } = render(<MarkdownController currentConfig={{ type: 'markdown', path: '/found.md', response: [] }} />);
    await waitFor(() => expect(container.textContent).toContain('# Hello World'));
  });
});

// ── ReactComponentController ──────────────────────────────────────────────────

describe('ReactComponentController', () => {
  test.each(['render', 'effect'])('renders ResourceNotFound and marks the asset failed after a %s exception', async (failure) => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const path = 'libraries/test/assets/ThrowingStimulus.tsx';
    const { container } = render(
      <ReactComponentController
        currentConfig={{
          type: 'react-component', path, parameters: { failure }, response: [],
        }}
        answers={{}}
      />,
    );

    await waitFor(() => expect(container.textContent).toContain(`ResourceNotFound:${path}`));
    expect(container.textContent).not.toContain('Stimulus initialization failed');
    expect(mockStoreActions.setAssetStatus).toHaveBeenLastCalledWith({ identifier: 'trial1_0', status: 'error' });
  });

  test('renders ResourceNotFound when the module path is not in import.meta.glob', () => {
    const html = renderToStaticMarkup(
      <ReactComponentController currentConfig={missingReactConfig} answers={{}} />,
    );
    expect(html).toContain('ResourceNotFound');
    expect(html).toContain('test@test.com');
  });
});

// ── VegaController ────────────────────────────────────────────────────────────

describe('VegaController', () => {
  test('shows loading state initially for a path-based config', () => {
    const html = renderToStaticMarkup(<VegaController currentConfig={vegaPathConfig} />);
    expect(html).toContain('Loading...');
  });

  test('shows loading state initially for an inline config', () => {
    const html = renderToStaticMarkup(<VegaController currentConfig={vegaInlineConfig} />);
    expect(html).toContain('Loading...');
  });

  test('renders Vega after path-based config fetches successfully', async () => {
    vi.mocked(getJsonAssetByPath).mockResolvedValueOnce({ $schema: 'vega', marks: [] });
    const { container } = render(<VegaController currentConfig={{ type: 'vega', path: '/chart.json', response: [] }} />);
    await waitFor(() => expect(container.textContent).toContain('Vega'));
  });

  test('renders ResourceNotFound when path-based fetch returns undefined', async () => {
    vi.mocked(getJsonAssetByPath).mockResolvedValueOnce(undefined);
    const { container } = render(<VegaController currentConfig={{ type: 'vega', path: '/missing.json', response: [] }} />);
    await waitFor(() => expect(container.textContent).toContain('ResourceNotFound'));
    expect(container.textContent).toContain('test@test.com');
  });

  test('resets validation while a changed path is loading after a previous failure', async () => {
    vi.clearAllMocks();
    mockStoreActions.updateResponseBlockValidation.mockClear();
    let resolveNextConfig!: (config: Record<string, unknown>) => void;
    const nextConfig = new Promise<Record<string, unknown>>((resolve) => {
      resolveNextConfig = resolve;
    });
    vi.mocked(getJsonAssetByPath)
      .mockResolvedValueOnce(undefined)
      .mockReturnValueOnce(nextConfig);

    const response = [{
      id: 'r', type: 'reactive', prompt: 'Complete', required: true,
    }];
    const firstConfig = { type: 'vega', path: '/first.json', response } as unknown as VegaComponent;
    const secondConfig = { type: 'vega', path: '/second.json', response } as unknown as VegaComponent;
    const { container, rerender } = render(<VegaController currentConfig={firstConfig} />);

    await waitFor(() => expect(container.textContent).toContain('ResourceNotFound'));
    expect(container.textContent).toContain('test@test.com');
    expect(mockStoreActions.updateResponseBlockValidation).toHaveBeenLastCalledWith(expect.objectContaining({ status: false }));
    expect(mockStoreActions.setAssetStatus).toHaveBeenLastCalledWith(expect.objectContaining({ status: 'error' }));

    rerender(<VegaController currentConfig={secondConfig} />);
    await waitFor(() => expect(mockStoreActions.updateResponseBlockValidation).toHaveBeenLastCalledWith(expect.objectContaining({ status: false })));

    await act(async () => {
      resolveNextConfig({ $schema: 'vega', marks: [] });
    });
    await waitFor(() => expect(container.textContent).toContain('Vega'));
    expect(mockStoreActions.updateResponseBlockValidation).toHaveBeenLastCalledWith(expect.objectContaining({ status: false }));
  });

  test('renders Vega for an inline config object', async () => {
    const { container } = render(<VegaController currentConfig={{ type: 'vega', config: { $schema: 'vega' }, response: [] }} />);
    await waitFor(() => expect(container.textContent).toContain('Vega'));
  });
});

// ── VideoController ───────────────────────────────────────────────────────────

describe('VideoController', () => {
  test('renders video element when html5 asset is found', async () => {
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation(() => 0);
    vi.mocked(getStaticAssetByPath).mockResolvedValueOnce('video-data');
    const { container } = render(<VideoController currentConfig={videoConfig} />);
    await waitFor(() => expect(container.querySelector('video')).toBeTruthy());
  });

  test('renders ResourceNotFound when html5 asset is not found', async () => {
    vi.mocked(getStaticAssetByPath).mockResolvedValueOnce(undefined);
    const { container } = render(<VideoController currentConfig={{ type: 'video', path: '/missing.mp4', response: [] }} />);
    await waitFor(() => expect(container.textContent).toContain('ResourceNotFound'));
    expect(container.textContent).toContain('test@test.com');
  });

  test('renders an embed container for a valid YouTube URL', async () => {
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation(() => 0);
    const youtubeConfig: VideoComponent = { type: 'video', path: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ', response: [] };
    const { container } = render(<VideoController currentConfig={youtubeConfig} />);
    await waitFor(() => expect(container.querySelector('[data-plyr-provider="youtube"]')).toBeTruthy());
    expect(container.querySelector('[data-plyr-embed-id]')?.getAttribute('data-plyr-embed-id')).toBe(youtubeConfig.path);
  });

  test('renders an embed container for a valid Vimeo URL', async () => {
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation(() => 0);
    const vimeoConfig: VideoComponent = { type: 'video', path: 'https://vimeo.com/863362136', response: [] };
    const { container } = render(<VideoController currentConfig={vimeoConfig} />);
    await waitFor(() => expect(container.querySelector('[data-plyr-provider="vimeo"]')).toBeTruthy());
    expect(container.querySelector('[data-plyr-embed-id]')?.getAttribute('data-plyr-embed-id')).toBe(vimeoConfig.path);
  });

  test('dispatches store action when forceCompletion is true', async () => {
    const mockDispatch = vi.fn();
    vi.mocked(useStoreDispatch).mockReturnValue(mockDispatch);
    vi.mocked(getStaticAssetByPath).mockResolvedValueOnce('video-data');
    const forceConfig: VideoComponent = {
      type: 'video', path: '/test.mp4', forceCompletion: true, response: [],
    };
    render(<VideoController currentConfig={forceConfig} />);
    await waitFor(() => expect(mockDispatch).toHaveBeenCalled());
  });

  const providerPaths = [
    ['html5', '/test.mp4'],
    ['youtube', 'https://www.youtube.com/watch?v=dQw4w9WgXcQ'],
    ['vimeo', 'https://vimeo.com/863362136'],
  ];
  test.each(providerPaths)('pauses %s during microphone recovery and waits for playback before accepting completion', async (provider, path) => {
    type PlayerEventHandler = () => void;
    const handlers = new Map<string, PlayerEventHandler>();
    const player = {
      provider,
      media: { readyState: 2 },
      pause: vi.fn(),
      play: vi.fn(),
      currentTime: 12,
      on: (event: string, listener: PlayerEventHandler) => handlers.set(event, listener),
      off: (event: string) => handlers.delete(event),
    };
    const originalMock = vi.mocked(usePlyr).getMockImplementation()!;
    vi.mocked(usePlyr).mockImplementation((ref) => {
      Object.assign(ref!, { current: { plyr: player } });
      return { current: null };
    });
    try {
      if (provider === 'html5') vi.mocked(getStaticAssetByPath).mockResolvedValueOnce('video-data');
      const config: VideoComponent = {
        type: 'video', path, forceCompletion: true, response: [],
      };
      const trial = (isMicrophoneBlocked: boolean) => (
        <RecordingContext.Provider value={{ isMicrophoneBlocked } as React.ContextType<typeof RecordingContext>}>
          <VideoController currentConfig={config} />
        </RecordingContext.Provider>
      );
      const { container, rerender } = render(trial(false));
      await waitFor(() => expect(handlers.has('ended')).toBe(true));
      const video = container.querySelector('video, [data-plyr-provider]');
      const ended = () => {
        if (video instanceof HTMLVideoElement) fireEvent.ended(video);
        else act(() => { handlers.get('ended')!(); });
      };

      rerender(trial(true));
      expect(player.pause).toHaveBeenCalled();
      expect(player.currentTime).toBe(12);
      ended();
      expect(mockStoreActions.updateResponseBlockValidation).toHaveBeenLastCalledWith(expect.objectContaining({ status: false }));

      rerender(trial(false));
      expect(container.querySelector('video, [data-plyr-provider]')).toBe(video);
      expect(player.play).not.toHaveBeenCalled();
      ended();
      expect(mockStoreActions.updateResponseBlockValidation).toHaveBeenLastCalledWith(expect.objectContaining({ status: false }));

      if (video instanceof HTMLVideoElement) fireEvent.play(video);
      else act(() => { handlers.get('play')!(); });
      ended();
      expect(mockStoreActions.updateResponseBlockValidation).toHaveBeenLastCalledWith(expect.objectContaining({ status: true }));
    } finally {
      vi.mocked(usePlyr).mockImplementation(originalMock);
    }
  });

  test('clears force-completion validation when a video fails to load', async () => {
    vi.mocked(getStaticAssetByPath).mockResolvedValueOnce('video-data');
    const { container } = render(<VideoController currentConfig={{ ...videoConfig, forceCompletion: true }} />);
    // The validation effect runs after the video commits, so wait for both together.
    await waitFor(() => {
      expect(container.querySelector('video')).toBeTruthy();
      expect(mockStoreActions.updateResponseBlockValidation).toHaveBeenLastCalledWith(expect.objectContaining({ status: false }));
    });

    fireEvent.error(container.querySelector('video')!);

    await waitFor(() => {
      expect(container.textContent).toContain('ResourceNotFound');
      expect(mockStoreActions.setAssetStatus).toHaveBeenLastCalledWith({ identifier: 'trial1_0', status: 'missing' });
      expect(mockStoreActions.updateResponseBlockValidation).toHaveBeenLastCalledWith(expect.objectContaining({ status: true, values: {} }));
    });
  });

  test('clears force-completion validation when a video file is missing', async () => {
    vi.mocked(getStaticAssetByPath).mockResolvedValueOnce(undefined);
    const { container } = render(<VideoController currentConfig={{ ...videoConfig, forceCompletion: true }} />);

    await waitFor(() => {
      expect(container.textContent).toContain('ResourceNotFound');
      expect(mockStoreActions.setAssetStatus).toHaveBeenLastCalledWith({ identifier: 'trial1_0', status: 'missing' });
      expect(mockStoreActions.updateResponseBlockValidation).toHaveBeenLastCalledWith(expect.objectContaining({ status: true, values: {} }));
    });
  });

  test('renders LoadingOverlay while loading for a local path', () => {
    const html = renderToStaticMarkup(<VideoController currentConfig={videoConfig} />);
    expect(html).toContain('LoadingOverlay');
  });

  test('renders LoadingOverlay while loading for a YouTube URL', () => {
    const youtubeConfig: VideoComponent = { type: 'video', path: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ', response: [] };
    const html = renderToStaticMarkup(<VideoController currentConfig={youtubeConfig} />);
    expect(html).toContain('LoadingOverlay');
  });

  test('renders LoadingOverlay while loading for a Vimeo URL', () => {
    const vimeoConfig: VideoComponent = { type: 'video', path: 'https://vimeo.com/123456789', response: [] };
    const html = renderToStaticMarkup(<VideoController currentConfig={vimeoConfig} />);
    expect(html).toContain('LoadingOverlay');
  });
});

// ── ComponentController ───────────────────────────────────────────────────────

describe('ComponentController', () => {
  test('instruction templates receive the globalVariables namespace', () => {
    const compile = vi.spyOn(templateHelpers, 'compileTemplate');
    renderToStaticMarkup(<ComponentController />);
    expect(compile).toHaveBeenCalledWith(expect.any(String), expect.any(Object), expect.objectContaining({
      data: expect.objectContaining({ globalVariables: {} }),
    }));
    compile.mockRestore();
  });
  beforeEach(() => {
    vi.mocked(useCurrentComponent).mockReturnValue('end');
  });

  test('renders StudyEnd when currentComponent is "end"', () => {
    const html = renderToStaticMarkup(<ComponentController />);
    expect(html).toContain('StudyEnd');
  });

  test('renders nothing when currentComponent is "__dynamicLoading"', () => {
    vi.mocked(useCurrentComponent).mockReturnValue('__dynamicLoading');
    const html = renderToStaticMarkup(<ComponentController />);
    expect(html).toBe('');
  });

  test('renders TrainingFailed when currentComponent is "__trainingFailed"', () => {
    vi.mocked(useCurrentComponent).mockReturnValue('__trainingFailed');
    const html = renderToStaticMarkup(<ComponentController />);
    expect(html).toContain('TrainingFailed');
  });

  test('renders TimedOut when currentComponent is "__timedOut"', () => {
    vi.mocked(useCurrentComponent).mockReturnValue('__timedOut');
    const html = renderToStaticMarkup(<ComponentController />);
    expect(html).toContain('TimedOut');
  });

  test('renders ResourceNotFound when currentComponent is "Notfound"', () => {
    vi.mocked(useCurrentComponent).mockReturnValue('Notfound');
    const html = renderToStaticMarkup(<ComponentController />);
    expect(html).toContain('ResourceNotFound');
    expect(html).toContain('test@test.com');
  });

  test('renders Loader when participantId in URL does not match store participantId', () => {
    vi.mocked(useCurrentComponent).mockReturnValue('testTrial');
    vi.mocked(useSearchParams).mockReturnValueOnce([
      new URLSearchParams('participantId=other-pid'),
      vi.fn(),
    ]);
    const html = renderToStaticMarkup(<ComponentController />);
    expect(html).toContain('Loader');
  });

  test('renders "Database Disconnected" when storageEngine is not connected', () => {
    vi.mocked(useCurrentComponent).mockReturnValue('testTrial');
    vi.mocked(useStorageEngine).mockReturnValueOnce({
      storageEngine: makeStorageEngine({ isConnected: vi.fn(() => false) }),
      setStorageEngine: vi.fn(),
    });
    const html = renderToStaticMarkup(<ComponentController />);
    expect(html).toContain('Database Disconnected');
    expect(html).toContain('data-color="var(--mantine-color-red-text)"');
  });
});

// ── ComponentController ────────────────────────────────────

const makeStableState = (overrides: Partial<StoreState> = {}): StoreState => ({
  answers: {},
  analysisCanPlayScreenRecording: false,
  analysisProvState: {
    sidebar: { form: {} }, aboveStimulus: { form: {} }, belowStimulus: { form: {} }, stimulus: null,
  },
  trialValidation: {
    trial1_0: {
      stimulus: { valid: true, values: {} },
    },
  },
  stimulusSubmitAttempted: {
    trial1_0: false,
  },
  sequence: {
    order: 'fixed', orderPath: '', components: [], skip: [],
  },
  modes: { dataCollectionEnabled: true, developmentModeEnabled: false, dataSharingEnabled: false },
  participantId: 'pid-1',
  ...overrides,
} as Partial<StoreState> as StoreState);

describe('ComponentController — effect coverage (render-based)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(useCurrentComponent).mockReturnValue('end');
    vi.mocked(useCurrentIdentifier).mockReturnValue('trial1_0');
    vi.mocked(useCurrentStep).mockReturnValue(0);
    vi.mocked(useIsAnalysis).mockReturnValue(false);
    vi.mocked(useRecordingConfig).mockReturnValue({
      isScreenRecordingPermission: false,
      isWebcamRecordingPermission: false,
      isBeforeScreenRecordingPermission: false,
      explicitlyRecordsAudio: false,
      explicitlyRecordsWebcam: false,
      hasRecordingPermissionStep: true,
      isAfterRecordingPermission: true,
      studyHasScreenRecording: false,
      studyHasAudioRecording: false,
      studyHasWebcamRecording: false,
      currentComponentHasAudioRecording: false,
      currentComponentHasScreenRecording: false,
      currentComponentHasWebcamRecording: false,
      currentComponentHasClickToRecord: false,
      currentComponentAllowsPauseRecording: false,
    });
    vi.mocked(findBlockForStep).mockReturnValue([]);
    vi.mocked(useStoreDispatch).mockReturnValue(vi.fn());
    mockStoreActions = {
      setAssetStatus: vi.fn(),
      setReactiveAnswers: vi.fn(),
      updateProvenance: vi.fn(),
      updateResponseBlockValidation: vi.fn(),
      setAlertModal: vi.fn(),
      setAnalysisCanPlayScreenRecording: vi.fn(),
    };
    vi.mocked(useStorageEngine).mockReturnValue({
      storageEngine: makeStorageEngine({ getEngine: vi.fn<() => 'firebase'>(() => 'firebase') }),
      setStorageEngine: vi.fn(),
    });
    // Use a stable (single) state instance per test so object refs don't change
    // between renders, preventing spurious effect re-runs.
    const stableState = makeStableState();
    vi.mocked(useStoreSelector).mockImplementation(
      (selector) => selector(stableState),
    );
  });

  test('subscribes to participant rejection only after startup is ready', async () => {
    const subscribe = vi.fn(() => vi.fn());
    vi.mocked(useStorageEngine).mockReturnValue({
      storageEngine: makeStorageEngine({ subscribeToCurrentParticipantRejection: subscribe }),
      setStorageEngine: vi.fn(),
    });
    const { rerender } = render(
      <StartupInteractionProvider value><ComponentController /></StartupInteractionProvider>,
    );
    expect(subscribe).not.toHaveBeenCalled();
    rerender(<StartupInteractionProvider value={false}><ComponentController /></StartupInteractionProvider>);
    await waitFor(() => expect(subscribe).toHaveBeenCalled());
  });

  test('loads stimulus assets during preview before the storage engine connects', async () => {
    vi.mocked(useCurrentComponent).mockReturnValue('testTrial');
    const state = makeStableState();
    vi.mocked(useStoreSelector).mockImplementation((selector) => selector(state));
    vi.mocked(useStorageEngine).mockReturnValue({ storageEngine: undefined, setStorageEngine: vi.fn() });
    vi.mocked(getStaticAssetByPath).mockResolvedValue('Preview stimulus');
    const { getByText } = render(
      <StartupInteractionProvider value><ComponentController /></StartupInteractionProvider>,
    );
    await waitFor(() => expect(getByText('Preview stimulus')).toBeDefined());
    expect(getStaticAssetByPath).toHaveBeenCalled();
  });

  test('renders preview stimuli before the URL participant has been restored', () => {
    vi.mocked(useCurrentComponent).mockReturnValue('testTrial');
    vi.mocked(useSearchParams).mockReturnValueOnce([
      new URLSearchParams('participantId=other-pid'), vi.fn(),
    ]);
    const html = renderToStaticMarkup(
      <StartupInteractionProvider value><ComponentController /></StartupInteractionProvider>,
    );
    expect(html).toContain('ResponseBlock');
    expect(html).not.toContain('Loader');
  });

  test('shows localStorage fallback warning when cloud engine falls back in development', async () => {
    vi.stubEnv('VITE_STORAGE_ENGINE', 'firebase');
    vi.stubEnv('PROD', false);
    const mockDispatch = vi.fn();
    vi.mocked(useStoreDispatch).mockReturnValue(mockDispatch);
    vi.mocked(useStorageEngine).mockReturnValue({
      storageEngine: makeStorageEngine({ getEngine: vi.fn<() => 'localStorage'>(() => 'localStorage') }),
      setStorageEngine: vi.fn(),
    });
    render(<ComponentController />);
    await waitFor(() => expect(mockDispatch).toHaveBeenCalled());
    expect(mockStoreActions.setAlertModal).toHaveBeenCalledWith({
      show: true,
      message: 'There was an issue connecting to the firebase database, so this development build is using localStorage instead. Study data will not be saved to cloud storage.',
      title: 'Using localStorage fallback',
    });
  });

  test('shows storage disconnected alert when cloud engine falls back in production', async () => {
    vi.stubEnv('VITE_STORAGE_ENGINE', 'firebase');
    vi.stubEnv('PROD', true);
    const mockDispatch = vi.fn();
    vi.mocked(useStoreDispatch).mockReturnValue(mockDispatch);
    vi.mocked(useStorageEngine).mockReturnValue({
      storageEngine: makeStorageEngine({ getEngine: vi.fn<() => 'localStorage'>(() => 'localStorage') }),
      setStorageEngine: vi.fn(),
    });
    render(<ComponentController />);
    await waitFor(() => expect(mockDispatch).toHaveBeenCalled());
    expect(mockStoreActions.setAlertModal).toHaveBeenCalledWith({
      show: true,
      message: 'There was an issue connecting to the firebase database. This could be caused by a network issue or your adblocker. If you are using an adblocker, please disable it for this website and refresh.',
      title: 'Failed to connect to the storage engine',
    });
  });

  test('does not show a connection warning for a study intentionally using local storage', async () => {
    vi.stubEnv('VITE_STORAGE_ENGINE', 'firebase');
    vi.stubEnv('PROD', true);
    const cloudEngine = makeStorageEngine({ getEngine: vi.fn<() => 'firebase'>(() => 'firebase') });
    vi.mocked(useStorageEngine).mockReturnValue({
      storageEngine: makeStorageEngine({ getEngine: vi.fn<() => 'localStorage'>(() => 'localStorage') }),
      configuredStorageEngine: cloudEngine,
      setStorageEngine: vi.fn(),
    });
    render(<ComponentController />);
    await act(async () => {});
    expect(mockStoreActions.setAlertModal).not.toHaveBeenCalled();
  });

  test('isAnalysis=true returns early from block effect', async () => {
    vi.mocked(useIsAnalysis).mockReturnValue(true);
    render(<ComponentController />);
    await act(async () => { });
    expect(vi.mocked(findBlockForStep)).not.toHaveBeenCalled();
  });

  test('findBlockForStep called inside updateBlockForStep', async () => {
    render(<ComponentController />);
    await waitFor(() => expect(vi.mocked(findBlockForStep)).toHaveBeenCalled());
  });

  test('records block tags on the first mount and after a trial remount', async () => {
    const addTagsSpy = vi.fn().mockResolvedValue(undefined);
    vi.mocked(useStorageEngine).mockReturnValue({
      storageEngine: makeStorageEngine({ addParticipantTags: addTagsSpy }),
      setStorageEngine: vi.fn(),
    });
    vi.mocked(findBlockForStep).mockReturnValue([{
      currentBlock: {
        id: 'blockA', orderPath: '', order: 'fixed', components: [], skip: [],
      },
      firstIndex: 0,
      lastIndex: 0,
    }]);

    const view = render(<ComponentController />);
    await waitFor(() => expect(addTagsSpy).toHaveBeenCalledWith(['blockA']));
    view.unmount();

    addTagsSpy.mockClear();
    vi.mocked(useCurrentStep).mockReturnValue(1);
    render(<ComponentController />);
    await waitFor(() => expect(addTagsSpy).toHaveBeenCalledWith(['blockA']));
  });

  test('regression: a completed numeric trial renders StudyEnd without adding block tags', () => {
    const state = makeStableState({ completed: true });
    vi.mocked(useStoreSelector).mockImplementation((selector) => selector(state));
    vi.mocked(useCurrentComponent).mockReturnValue('trial1');
    const addTags = vi.fn().mockResolvedValue(undefined);
    vi.mocked(useStorageEngine).mockReturnValue({
      storageEngine: makeStorageEngine({ addParticipantTags: addTags }),
      setStorageEngine: vi.fn(),
    });
    vi.mocked(findBlockForStep).mockReturnValue([{
      currentBlock: {
        id: 'blockA', orderPath: '', order: 'fixed', components: [], skip: [],
      },
      firstIndex: 0,
      lastIndex: 0,
    }]);

    const { container } = render(<ComponentController />);
    expect(container.textContent).toBe('StudyEnd');
    expect(addTags).not.toHaveBeenCalled();
  });

  test('setAnalysisCanPlayScreenRecording dispatched with true', async () => {
    const setAnalysisCanPlaySpy = vi.fn().mockReturnValue('PLAY_ACTION');
    mockStoreActions = {
      setAssetStatus: vi.fn(),
      setReactiveAnswers: vi.fn(),
      updateProvenance: vi.fn(),
      updateResponseBlockValidation: vi.fn(),
      setAlertModal: vi.fn(),
      setAnalysisCanPlayScreenRecording: setAnalysisCanPlaySpy,
    };
    render(<ComponentController />);
    await waitFor(() => expect(setAnalysisCanPlaySpy).toHaveBeenCalledWith(true));
  });

  test('resets recording replay availability for the next dynamic child', async () => {
    const setAnalysisCanPlaySpy = vi.fn();
    mockStoreActions.setAnalysisCanPlayScreenRecording = setAnalysisCanPlaySpy;
    vi.mocked(useCurrentIdentifier).mockReturnValue('block_0_first_0');
    const view = render(<ComponentController />);
    await waitFor(() => expect(setAnalysisCanPlaySpy).toHaveBeenCalledTimes(1));

    vi.mocked(useCurrentIdentifier).mockReturnValue('block_0_second_1');
    view.rerender(<ComponentController />);
    await waitFor(() => expect(setAnalysisCanPlaySpy).toHaveBeenCalledTimes(2));
  });

  test('keeps the pending replay warning after falling back to the stimulus and clears it on navigation', () => {
    vi.mocked(useCurrentComponent).mockReturnValue('testTrial');
    vi.mocked(useIsAnalysis).mockReturnValue(true);
    vi.mocked(useStorageEngine).mockReturnValue({
      storageEngine: makeStorageEngine(),
      setStorageEngine: vi.fn(),
    });
    vi.mocked(useRecordingConfig).mockReturnValue({
      isScreenRecordingPermission: false,
      isWebcamRecordingPermission: false,
      isBeforeScreenRecordingPermission: false,
      explicitlyRecordsAudio: false,
      explicitlyRecordsWebcam: false,
      hasRecordingPermissionStep: true,
      isAfterRecordingPermission: true,
      studyHasScreenRecording: true,
      studyHasAudioRecording: false,
      studyHasWebcamRecording: false,
      currentComponentHasAudioRecording: false,
      currentComponentHasScreenRecording: false,
      currentComponentHasWebcamRecording: false,
      currentComponentHasClickToRecord: false,
      currentComponentAllowsPauseRecording: false,
    });
    const stableStateCanPlay = makeStableState({ analysisCanPlayScreenRecording: true });
    vi.mocked(useStoreSelector).mockImplementation(
      (selector) => selector(stableStateCanPlay),
    );

    const view = render(<ComponentController />);
    fireEvent.click(view.getByRole('button', { name: 'Report pending upload' }));
    stableStateCanPlay.analysisCanPlayScreenRecording = false;
    view.rerender(<ComponentController />);

    expect(view.queryByText('ScreenRecordingReplay')).toBeNull();
    expect(view.getByRole('status').textContent).toMatch(/still processing.*15 minutes.*reload/i);

    vi.mocked(useCurrentIdentifier).mockReturnValue('another_trial_0');
    view.rerender(<ComponentController />);
    expect(view.queryByRole('status')).toBeNull();
  });

  test('webcam-only replay renders alongside the stimulus', async () => {
    vi.mocked(useCurrentComponent).mockReturnValue('testTrial');
    vi.mocked(useIsAnalysis).mockReturnValue(true);
    vi.mocked(useStorageEngine).mockReturnValue({
      storageEngine: makeStorageEngine(),
      setStorageEngine: vi.fn(),
    });
    vi.mocked(useRecordingConfig).mockReturnValue({
      isScreenRecordingPermission: false,
      isWebcamRecordingPermission: false,
      isBeforeScreenRecordingPermission: false,
      explicitlyRecordsAudio: false,
      explicitlyRecordsWebcam: false,
      hasRecordingPermissionStep: true,
      isAfterRecordingPermission: true,
      studyHasScreenRecording: false,
      studyHasAudioRecording: false,
      studyHasWebcamRecording: true,
      currentComponentHasAudioRecording: false,
      currentComponentHasScreenRecording: false,
      currentComponentHasWebcamRecording: true,
      currentComponentHasClickToRecord: false,
      currentComponentAllowsPauseRecording: false,
    });
    const stableStateCanPlay = makeStableState({ analysisCanPlayScreenRecording: true });
    vi.mocked(useStoreSelector).mockImplementation(
      (selector) => selector(stableStateCanPlay),
    );

    const { container } = render(<ComponentController />);
    await waitFor(() => expect(container.textContent).toContain('WebcamOnlyReplay'));
    expect(container.textContent).toContain('ResponseBlock');
  });
});

// ── VegaController — signal and event coverage ────────────────────────────────

describe('VegaController — signal and event coverage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(useIsAnalysis).mockReturnValue(false);
    vi.mocked(useStoreDispatch).mockReturnValue(vi.fn());
    mockStoreActions = {
      setAssetStatus: vi.fn(),
      setReactiveAnswers: vi.fn(),
      updateProvenance: vi.fn(),
      updateResponseBlockValidation: vi.fn(),
      setAlertModal: vi.fn(),
      setAnalysisCanPlayScreenRecording: vi.fn(),
    };
  });

  test('renders "Failed to load vega config" when inline config is missing', async () => {
    const { container } = render(
      // @ts-expect-error intentionally passing undefined config to test error path
      <VegaController currentConfig={{ type: 'vega', config: undefined, response: [] }} />,
    );
    await waitFor(() => expect(container.textContent).toContain('Failed to load vega config'));
  });

  test('signal listeners, handleSignalEvt, handleRevisitAnswer, and provState effect all covered', async () => {
    type SignalHandler = (name: string, value: string | Record<string, string>) => void;
    let capturedSignalListeners: Record<string, SignalHandler> = {};
    let capturedOnNewView: ((v: View) => void) | undefined;

    vi.mocked(getJsonAssetByPath).mockResolvedValueOnce({
      $schema: 'vega',
      config: { signals: [{ name: 'mySignal' }, { name: 'revisitAnswer' }] },
    });

    const mockDispatch = vi.fn();
    vi.mocked(useStoreDispatch).mockReturnValue(mockDispatch);

    mockVegaImpl = (props: {
      signalListeners?: Record<string, SignalHandler>;
      onNewView?: (v: View) => void;
    }) => {
      capturedSignalListeners = props.signalListeners ?? {};
      capturedOnNewView = props.onNewView;
      return React.createElement('div', null, 'Vega');
    };

    render(
      <VegaController
        currentConfig={{ type: 'vega', path: '/chart.json', response: [] }}
        provState={{ event: { key: 'mySignal', value: 'testVal' } }}
      />,
    );

    await waitFor(() => expect(capturedOnNewView).toBeDefined());

    const signalValues: Record<string, unknown> = {
      mySignal: 'initial',
      revisitAnswer: {},
    };
    const fakeView = {
      signal: vi.fn((name: string, value?: unknown) => {
        if (value === undefined) return signalValues[name];
        signalValues[name] = value;
        return fakeView;
      }),
      run: vi.fn(),
    } as unknown as View;
    await act(async () => {
      capturedSignalListeners.mySignal?.('mySignal', 'hello');
      capturedSignalListeners.revisitAnswer?.('revisitAnswer', { responseId: 'r1', response: 'yes' });
      capturedOnNewView?.(fakeView);
    });

    expect(mockDispatch).toHaveBeenCalled();
    expect(fakeView.signal).toHaveBeenCalledWith('mySignal', 'testVal');
  });

  test('restores cumulative signals and resets them when replay seeks to the root', async () => {
    type SignalHandler = (name: string, value: string | Record<string, string>) => void;
    let capturedOnNewView: ((v: View) => void) | undefined;

    vi.mocked(getJsonAssetByPath).mockResolvedValueOnce({
      $schema: 'vega',
      config: { signals: [{ name: 'xField' }, { name: 'yField' }] },
    });

    mockVegaImpl = (props: {
      signalListeners?: Record<string, SignalHandler>;
      onNewView?: (v: View) => void;
    }) => {
      capturedOnNewView = props.onNewView;
      return React.createElement('div', null, 'Vega');
    };

    const { rerender } = render(
      <VegaController
        currentConfig={{ type: 'vega', path: '/chart.json', response: [] }}
        provState={{ signals: { xField: 'Worldwide Gross', yField: 'US Gross' } }}
      />,
    );

    await waitFor(() => expect(capturedOnNewView).toBeDefined());

    const signalValues: Record<string, unknown> = {
      xField: 'Rotten Tomatoes Rating',
      yField: 'IMDB Rating',
    };
    const fakeView = {
      signal: vi.fn((name: string, value?: unknown) => {
        if (value === undefined) return signalValues[name];
        signalValues[name] = value;
        return fakeView;
      }),
      run: vi.fn(),
    } as unknown as View;
    await act(async () => {
      capturedOnNewView?.(fakeView);
    });

    expect(signalValues).toEqual({
      xField: 'Worldwide Gross',
      yField: 'US Gross',
    });

    rerender(
      <VegaController
        currentConfig={{ type: 'vega', path: '/chart.json', response: [] }}
        provState={{ signals: {} }}
      />,
    );

    expect(signalValues).toEqual({
      xField: 'Rotten Tomatoes Rating',
      yField: 'IMDB Rating',
    });
  });

  test('does not track signal events fired while applying replay state', async () => {
    type SignalHandler = (name: string, value: string | Record<string, string>) => void;
    let capturedSignalListeners: Record<string, SignalHandler> = {};

    vi.mocked(useIsAnalysis).mockReturnValue(true);
    vi.mocked(getJsonAssetByPath).mockResolvedValueOnce({
      $schema: 'vega',
      config: { signals: [{ name: 'mySignal' }, { name: 'revisitAnswer' }] },
    });
    mockVegaImpl = (props: { signalListeners?: Record<string, SignalHandler> }) => {
      capturedSignalListeners = props.signalListeners ?? {};
      return React.createElement('div', null, 'Vega');
    };

    const { container } = render(
      <VegaController currentConfig={{ type: 'vega', path: '/chart.json', response: [] }} />,
    );
    await waitFor(() => expect(capturedSignalListeners.mySignal).toBeDefined());

    capturedSignalListeners.mySignal('mySignal', 'replayed');
    capturedSignalListeners.revisitAnswer('revisitAnswer', { responseId: 'r1', response: 'yes' });

    expect(mockTrrackApply).not.toHaveBeenCalled();
    expect(container.firstElementChild?.hasAttribute('inert')).toBe(true);
  });

  test('ignores replayed provenance for signals missing from the active vega config', async () => {
    type SignalHandler = (name: string, value: string | Record<string, string>) => void;
    let capturedOnNewView: ((v: View) => void) | undefined;

    vi.mocked(getJsonAssetByPath).mockResolvedValueOnce({
      $schema: 'vega',
      config: { signals: [{ name: 'revisitAnswer' }] },
    });

    mockVegaImpl = (props: {
      signalListeners?: Record<string, SignalHandler>;
      onNewView?: (v: View) => void;
    }) => {
      capturedOnNewView = props.onNewView;
      return React.createElement('div', null, 'Vega');
    };

    render(
      <VegaController
        currentConfig={{ type: 'vega', path: '/chart.json', response: [] }}
        provState={{ event: { key: 'tooltip', value: { category: 'A' } } }}
      />,
    );

    await waitFor(() => expect(capturedOnNewView).toBeDefined());

    const signalValues: Record<string, unknown> = { revisitAnswer: {} };
    const fakeView = {
      signal: vi.fn((name: string, value?: unknown) => {
        if (value === undefined) return signalValues[name];
        signalValues[name] = value;
        return fakeView;
      }),
      run: vi.fn(),
    } as unknown as View;
    await act(async () => {
      capturedOnNewView?.(fakeView);
    });

    expect(vi.mocked(fakeView.signal).mock.calls.some(([signalName]) => signalName === 'tooltip')).toBe(false);
  });
});

vi.mock('../../store/hooks/useGlobalStore', () => ({ useGlobalStore: () => ({}), useGlobalStoreUpdaterRegistration: () => () => () => undefined }));
