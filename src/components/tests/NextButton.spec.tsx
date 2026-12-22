import { ContextType, ReactNode } from 'react';
import * as Mantine from '@mantine/core';
import * as ReactRouter from 'react-router';
import { Provider } from 'react-redux';
import {
  render, act, cleanup, screen, fireEvent,
} from '@testing-library/react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  afterEach, beforeEach, describe, expect, test, vi,
} from 'vitest';
import type { ImageComponent, IndividualComponent } from '../../parser/types';
import { NextButton } from '../NextButton';
import { ImageController } from '../../controllers/ImageController';
import { useNextStep } from '../../store/hooks/useNextStep';
import { RecordingContext } from '../../store/hooks/useRecording';
import { useStudyConfig } from '../../store/hooks/useStudyConfig';
import { WindowEventsContext } from '../../store/hooks/useWindowEvents';
import { StudyStoreContext, studyStoreCreator } from '../../store/store';
import { makeStorageEngine, makeStudyConfig } from '../../tests/utils';
import { encryptIndex } from '../../utils/encryptDecryptIndex';
import { StartupInteractionProvider } from '../StartupContext';

// ── mutable state ─────────────────────────────────────────────────────────────

let mockIsNextDisabled = false;
let mockIdentifier = 'intro_0';
let mockVisitStartedAt: number | undefined;
const mockGoToNextStep = vi.fn();
const mockNavigate = vi.fn();
const mockStorageEngine = makeStorageEngine();
let mockStudyConfig: {
  uiConfig: {
    nextButtonDisableTime: number | undefined;
    nextButtonEnableTime: number | undefined;
    nextButtonAlignment?: 'left' | 'center' | 'right';
    nextOnEnter: boolean;
    previousButtonText: string;
    timeoutReject: boolean;
  };
} = {
  uiConfig: {
    nextButtonDisableTime: undefined,
    nextButtonEnableTime: undefined,
    nextOnEnter: false,
    previousButtonText: 'Previous',
    timeoutReject: false,
  },
};

// ── mocks ─────────────────────────────────────────────────────────────────────

vi.mock('../../store/hooks/useNextStep', async () => {
  const actual = await vi.importActual<{ useNextStep: typeof useNextStep }>('../../store/hooks/useNextStep');
  return { useNextStep: vi.fn(actual.useNextStep) };
});

vi.mock('../../store/hooks/useStudyConfig', async () => {
  const actual = await vi.importActual<{ useStudyConfig: typeof useStudyConfig }>('../../store/hooks/useStudyConfig');
  return { useStudyConfig: vi.fn(actual.useStudyConfig) };
});

vi.mock('react-router', async () => {
  const actual = await vi.importActual<typeof ReactRouter>('react-router');
  return { ...actual, useNavigate: vi.fn(actual.useNavigate) };
});

vi.mock('../../routes/utils', () => ({
  useCurrentIdentifier: () => mockIdentifier,
  useCurrentComponent: () => 'image',
  useCurrentStep: () => 0,
  useStudyId: () => 'study',
}));

vi.mock('../../storage/storageEngineHooks', () => ({
  useStorageEngine: () => ({ storageEngine: mockStorageEngine }),
}));

vi.mock('../PreviousButton', () => ({
  PreviousButton: ({ label }: { label?: string }) => (
    <button type="button" data-testid="prev-btn">{label ?? 'Previous'}</button>
  ),
}));

vi.mock('@mantine/core', async () => ({
  ...await vi.importActual<typeof Mantine>('@mantine/core'),
  Alert: ({ children, title, color }: { children: ReactNode; title?: ReactNode; color?: string }) => (
    <div role="alert" data-color={color}>
      <div>{title}</div>
      {children}
    </div>
  ),
  Button: ({
    children, disabled, onClick, type, rightSection, 'aria-label': ariaLabel,
  }: { children: ReactNode; disabled?: boolean; onClick?: () => void; type?: string; rightSection?: ReactNode; 'aria-label'?: string }) => (
    <button type={type === 'submit' ? 'submit' : 'button'} disabled={disabled} onClick={onClick} aria-label={ariaLabel}>
      {children}
      {rightSection}
    </button>
  ),
  Group: ({ children, justify }: { children: ReactNode; justify?: string }) => (
    <div data-justify={justify}>{children}</div>
  ),
  Kbd: ({ children }: { children: ReactNode }) => <kbd>{children}</kbd>,
  Flex: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  ActionIcon: ({ children, onClick }: { children: ReactNode; onClick?: () => void }) => (
    <button type="button" onClick={onClick}>{children}</button>
  ),
}));

vi.mock('@tabler/icons-react', () => ({
  IconAlertTriangle: () => null,
  IconInfoCircle: () => null,
}));

// ── tests ─────────────────────────────────────────────────────────────────────

describe('NextButton', () => {
  beforeEach(() => {
    vi.mocked(useNextStep).mockImplementation(() => ({
      isNextDisabled: mockIsNextDisabled,
      goToNextStep: mockGoToNextStep,
      getNextStepTiming: () => ({ eligible: true, retryAfterMs: undefined }),
      visitStartedAt: mockVisitStartedAt,
    }));
    vi.mocked(useStudyConfig).mockImplementation(() => makeStudyConfig({ uiConfig: mockStudyConfig.uiConfig }));
    vi.mocked(ReactRouter.useNavigate).mockReturnValue(mockNavigate);
    mockIsNextDisabled = false;
    mockIdentifier = 'intro_0';
    mockVisitStartedAt = undefined;
    mockNavigate.mockReset();
    mockStudyConfig = {
      uiConfig: {
        nextButtonDisableTime: undefined,
        nextButtonEnableTime: undefined,
        nextOnEnter: false,
        previousButtonText: 'Previous',
        timeoutReject: false,
      },
    };
  });

  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
    vi.useRealTimers();
    vi.mocked(useNextStep).mockReset();
    vi.mocked(useStudyConfig).mockReset();
    vi.mocked(ReactRouter.useNavigate).mockReset();
  });

  test('renders Next button with default label', () => {
    const html = renderToStaticMarkup(<NextButton onNext={vi.fn()} />);
    expect(html).toContain('Next');
  });

  test('renders button with custom label', () => {
    const html = renderToStaticMarkup(<NextButton label="Continue" onNext={vi.fn()} />);
    expect(html).toContain('Continue');
  });

  test('allows Enter to advance when the Next button is hidden and nextOnEnter is enabled', () => {
    mockStudyConfig.uiConfig.nextOnEnter = true;
    const onNext = vi.fn();
    const { queryByRole } = render(<NextButton hideNextButton onNext={onNext} />);

    fireEvent.keyDown(window, { key: 'Enter' });

    expect(queryByRole('button', { name: 'Next' })).toBeNull();
    expect(onNext).toHaveBeenCalledTimes(1);
  });

  test('keeps Enter available for a visible Check Answer control when Next is hidden', async () => {
    const onNext = vi.fn();
    const onCheckAnswer = vi.fn();
    mockStudyConfig.uiConfig.nextOnEnter = true;
    const checkAnswer = <button type="button" onClick={onCheckAnswer}>Check Answer</button>;
    const { getByRole } = render(
      <NextButton hideNextButton checkAnswer={checkAnswer} onCheckAnswer={onCheckAnswer} onNext={onNext} />,
    );

    fireEvent.keyDown(window, { key: 'Enter' });

    expect(getByRole('button', { name: 'Check Answer' })).toBeTruthy();
    expect(onCheckAnswer).toHaveBeenCalledTimes(1);
    expect(onNext).not.toHaveBeenCalled();
  });

  test('does not trigger Check Answer from Enter when nextOnEnter is disabled', () => {
    const onCheckAnswer = vi.fn();
    mockStudyConfig.uiConfig.nextOnEnter = true;
    const checkAnswer = <button type="button" onClick={onCheckAnswer}>Check Answer</button>;
    render(
      <NextButton
        config={{ type: 'questionnaire', response: [], nextOnEnter: false }}
        hideNextButton
        checkAnswer={checkAnswer}
        onCheckAnswer={onCheckAnswer}
        onNext={vi.fn()}
      />,
    );

    fireEvent.keyDown(window, { key: 'Enter' });

    expect(onCheckAnswer).not.toHaveBeenCalled();
  });

  test('does not render PreviousButton when config.previousButton is false', () => {
    const html = renderToStaticMarkup(
      <NextButton config={{ type: 'questionnaire', response: [], previousButton: false }} onNext={vi.fn()} />,
    );
    expect(html).not.toContain('data-testid="prev-btn"');
  });

  test('renders PreviousButton when config.previousButton is true', () => {
    const html = renderToStaticMarkup(
      <NextButton
        config={{
          type: 'questionnaire', response: [], previousButton: true, previousButtonText: 'Back',
        }}
        onNext={vi.fn()}
      />,
    );
    expect(html).toContain('data-testid="prev-btn"');
    expect(html).toContain('Back');
  });

  test('button is disabled when disabled prop is true', () => {
    const html = renderToStaticMarkup(<NextButton disabled onNext={vi.fn()} />);
    expect(html).toContain('disabled');
  });

  test('button is disabled when isNextDisabled is true', () => {
    mockIsNextDisabled = true;
    const html = renderToStaticMarkup(<NextButton onNext={vi.fn()} />);
    expect(html).toContain('disabled');
  });

  test('does not start timers or handle Enter while participant startup is blocked', () => {
    vi.useFakeTimers();
    mockStudyConfig.uiConfig.nextOnEnter = true;
    mockStudyConfig.uiConfig.timeoutReject = true;
    const onNext = vi.fn();

    const { getByRole } = render(
      <StartupInteractionProvider value>
        <NextButton
          config={{
            type: 'questionnaire',
            response: [],
            nextButtonDisableTime: 100,
            nextButtonAutoAdvanceTime: 100,
          }}
          onNext={onNext}
        />
      </StartupInteractionProvider>,
    );
    act(() => {
      vi.advanceTimersByTime(500);
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
    });

    expect(getByRole('button', { name: 'Next' }).hasAttribute('disabled')).toBe(true);
    expect(onNext).not.toHaveBeenCalled();
    expect(mockGoToNextStep).not.toHaveBeenCalled();
    expect(mockNavigate).not.toHaveBeenCalled();
  });

  test('right-aligns the action group by default', () => {
    const html = renderToStaticMarkup(<NextButton onNext={vi.fn()} />);
    expect(html).toContain('data-justify="flex-end"');
  });

  test.each([
    ['left', 'flex-start'],
    ['center', 'center'],
    ['right', 'flex-end'],
  ] as const)('uses the global %s alignment', (alignment, justify) => {
    mockStudyConfig = {
      uiConfig: {
        ...mockStudyConfig.uiConfig,
        nextButtonAlignment: alignment,
      },
    };

    const html = renderToStaticMarkup(<NextButton onNext={vi.fn()} />);
    expect(html).toContain(`data-justify="${justify}"`);
  });

  test('component alignment overrides the global alignment', () => {
    mockStudyConfig = {
      uiConfig: {
        ...mockStudyConfig.uiConfig,
        nextButtonAlignment: 'left',
      },
    };

    const html = renderToStaticMarkup(
      <NextButton
        config={{
          type: 'questionnaire', response: [], nextButtonAlignment: 'center',
        }}
        onNext={vi.fn()}
      />,
    );
    expect(html).toContain('data-justify="center"');
  });

  test.each(['sidebar', 'aboveStimulus', 'belowStimulus'] as const)(
    'keeps Previous before Next at %s',
    (location) => {
      const html = renderToStaticMarkup(
        <NextButton
          config={{ type: 'questionnaire', response: [], previousButton: true }}
          location={location}
          onNext={vi.fn()}
        />,
      );

      expect(html.indexOf('Previous')).toBeLessThan(html.indexOf('Next'));
      expect(html).not.toContain('Check Answer');
    },
  );

  test('shows "Please wait" alert after render when nextButtonEnableTime is set', async () => {
    mockStudyConfig = {
      uiConfig: {
        ...mockStudyConfig.uiConfig,
        nextButtonEnableTime: 5000,
      },
    };
    await act(async () => {
      render(<NextButton onNext={vi.fn()} />);
    });
    expect(screen.getByRole('alert')).toBeDefined();
    expect(screen.getByText('Please wait')).toBeDefined();
  });

  test('counts the enable time from when the startup preview appeared', async () => {
    mockStudyConfig = {
      uiConfig: {
        ...mockStudyConfig.uiConfig,
        nextButtonEnableTime: 5000,
      },
    };
    mockVisitStartedAt = Date.now() - 6000;
    await act(async () => {
      render(<NextButton onNext={vi.fn()} />);
    });
    expect(screen.queryByText('Please wait')).toBeNull();
  });

  test('does not show "Please wait" alert when no enable time is configured', async () => {
    await act(async () => {
      render(<NextButton onNext={vi.fn()} />);
    });
    expect(screen.queryByRole('alert')).toBeNull();
  });

  test('shows "Next button disables soon" alert when timer is approaching disableTime', async () => {
    // timer starts at 0; disableTime=5000 means (5000 - 0) = 5000ms < 10000ms and > 0
    mockStudyConfig = {
      uiConfig: {
        ...mockStudyConfig.uiConfig,
        nextButtonDisableTime: 5000,
      },
    };
    await act(async () => {
      render(<NextButton onNext={vi.fn()} />);
    });
    expect(screen.getByText('Next button disables soon')).toBeDefined();
    expect(screen.getByRole('alert').getAttribute('data-color')).toBe('orange');
  });

  test('shows "Next button disabled" alert when timer has passed disableTime', async () => {
    vi.useFakeTimers();
    mockStudyConfig = {
      uiConfig: {
        ...mockStudyConfig.uiConfig,
        nextButtonDisableTime: 100,
        timeoutReject: false,
      },
    };
    await act(async () => {
      render(<NextButton onNext={vi.fn()} />);
    });
    // Advance past disableTime (100ms) and into the <10000ms window
    await act(async () => {
      vi.advanceTimersByTime(9500);
    });
    vi.useRealTimers();
    expect(screen.getByText('Next button disabled')).toBeDefined();
    expect(screen.getByRole('button', { name: 'Proceed' }).hasAttribute('data-html2canvas-ignore'))
      .toBe(false);
  });

  test('does not show "Next button disabled" alert when timeoutReject is true', async () => {
    vi.useFakeTimers();
    mockStudyConfig = {
      uiConfig: {
        ...mockStudyConfig.uiConfig,
        nextButtonDisableTime: 100,
        timeoutReject: true,
      },
    };
    await act(async () => {
      render(<NextButton onNext={vi.fn()} />);
    });
    await act(async () => {
      vi.advanceTimersByTime(9500);
    });
    vi.useRealTimers();
    expect(screen.queryByText('Next button disabled')).toBeNull();
  });

  test('nextOnEnter: pressing Enter calls goToNextStep', async () => {
    const onNext = vi.fn();
    mockStudyConfig = {
      uiConfig: {
        ...mockStudyConfig.uiConfig,
        nextOnEnter: true,
      },
    };
    await act(async () => {
      render(<NextButton onNext={onNext} />);
    });
    await act(async () => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
    });
    expect(onNext).toHaveBeenCalled();
  });

  test('nextOnEnter: Enter inside a textarea does not call onNext', async () => {
    const onNext = vi.fn();
    mockStudyConfig = { uiConfig: { ...mockStudyConfig.uiConfig, nextOnEnter: true } };
    await act(async () => {
      render(<NextButton onNext={onNext} />);
    });
    const textarea = document.createElement('textarea');
    document.body.appendChild(textarea);
    try {
      await act(async () => { fireEvent.keyDown(textarea, { key: 'Enter' }); });
      expect(onNext).not.toHaveBeenCalled();
    } finally {
      document.body.removeChild(textarea);
    }
  });

  test('nextOnEnter: defaultPrevented Enter events are ignored', async () => {
    const onNext = vi.fn();
    mockStudyConfig = { uiConfig: { ...mockStudyConfig.uiConfig, nextOnEnter: true } };
    await act(async () => {
      render(<NextButton onNext={onNext} />);
    });
    const event = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true });
    event.preventDefault();
    await act(async () => { window.dispatchEvent(event); });
    expect(onNext).not.toHaveBeenCalled();
  });

  test('nextOnEnter: preserves the accessible name while showing the visual hint', async () => {
    mockStudyConfig = { uiConfig: { ...mockStudyConfig.uiConfig, nextOnEnter: true } };
    await act(async () => {
      render(<NextButton onNext={vi.fn()} />);
    });
    const button = screen.getByRole('button', { name: 'Next' });
    expect(button.getAttribute('aria-label')).toBe('Next');
    expect(screen.getByText('↵')).toBeTruthy();
  });

  test('nextOnEnter: Enter on a focused button is left to its synthesized click', async () => {
    const onNext = vi.fn();
    mockStudyConfig = { uiConfig: { ...mockStudyConfig.uiConfig, nextOnEnter: true } };
    let container!: HTMLElement;
    await act(async () => {
      ({ container } = render(<NextButton onNext={onNext} />));
    });
    const button = container.querySelector('button')!;
    await act(async () => { fireEvent.keyDown(button, { key: 'Enter' }); });
    expect(onNext).not.toHaveBeenCalled();
  });

  test('nextOnEnter: Enter runs onCheckAnswer instead of onNext while it is provided', async () => {
    const onNext = vi.fn();
    const onCheckAnswer = vi.fn();
    mockStudyConfig = { uiConfig: { ...mockStudyConfig.uiConfig, nextOnEnter: true } };
    await act(async () => {
      render(<NextButton onCheckAnswer={onCheckAnswer} onNext={onNext} />);
    });
    await act(async () => { fireEvent.keyDown(window, { key: 'Enter' }); });
    expect(onCheckAnswer).toHaveBeenCalledTimes(1);
    expect(onNext).not.toHaveBeenCalled();
  });

  test('clicking Next checks answers before navigating', async () => {
    const onNext = vi.fn();
    const onCheckAnswer = vi.fn();
    const { container, rerender } = render(<NextButton onCheckAnswer={onCheckAnswer} onNext={onNext} />);
    await act(async () => { fireEvent.click(container.querySelector('button')!); });
    expect(onCheckAnswer).toHaveBeenCalledTimes(1);
    expect(onNext).not.toHaveBeenCalled();
    rerender(<NextButton onNext={onNext} />);
    await act(async () => { fireEvent.click(container.querySelector('button')!); });
    expect(onNext).toHaveBeenCalledTimes(1);
  });

  test('a separate Check Answer button grades while Next waits', async () => {
    const onNext = vi.fn();
    const onCheckAnswer = vi.fn();
    mockStudyConfig = { uiConfig: { ...mockStudyConfig.uiConfig, nextOnEnter: true } };
    const checkAnswer = <button type="button" onClick={onCheckAnswer}>Check Answer</button>;
    const { container, rerender } = render(<NextButton disabled checkAnswer={checkAnswer} onCheckAnswer={onCheckAnswer} onNext={onNext} />);
    await act(async () => { fireEvent.click(container.querySelector('button')!); });
    await act(async () => { fireEvent.keyDown(window, { key: 'Enter' }); });
    expect(onCheckAnswer).toHaveBeenCalledTimes(2);
    expect(onNext).not.toHaveBeenCalled();
    rerender(<NextButton checkAnswer={checkAnswer} onNext={onNext} />);
    await act(async () => { fireEvent.click(container.querySelectorAll('button')[1]); });
    expect(onNext).toHaveBeenCalledTimes(1);
    expect(onCheckAnswer).toHaveBeenCalledTimes(2);
  });

  test('nextOnEnter: disabled Next prevents grading', async () => {
    const onNext = vi.fn();
    const onCheckAnswer = vi.fn();
    mockStudyConfig = { uiConfig: { ...mockStudyConfig.uiConfig, nextOnEnter: true } };
    await act(async () => {
      render(<NextButton onCheckAnswer={onCheckAnswer} onNext={onNext} disabled />);
    });
    await act(async () => { fireEvent.keyDown(window, { key: 'Enter' }); });
    expect(onCheckAnswer).not.toHaveBeenCalled();
    expect(onNext).not.toHaveBeenCalled();
  });

  test('nextOnEnter: the enable timer gates both grading and navigation', async () => {
    const onNext = vi.fn();
    const onCheckAnswer = vi.fn();
    mockStudyConfig = {
      uiConfig: { ...mockStudyConfig.uiConfig, nextOnEnter: true, nextButtonEnableTime: 5000 },
    };
    let rerender!: ReturnType<typeof render>['rerender'];
    await act(async () => {
      ({ rerender } = render(<NextButton onCheckAnswer={onCheckAnswer} onNext={onNext} />));
    });
    await act(async () => { fireEvent.keyDown(window, { key: 'Enter' }); });
    expect(onCheckAnswer).not.toHaveBeenCalled();
    expect(onNext).not.toHaveBeenCalled();
    await act(async () => {
      rerender(<NextButton onNext={onNext} />);
    });
    await act(async () => { fireEvent.keyDown(window, { key: 'Enter' }); });
    expect(onNext).not.toHaveBeenCalled();
  });

  test.each(['reject', 'auto-advance'])('defers %s until the active task deadline after microphone recovery', (deadline) => {
    vi.useFakeTimers();
    mockStudyConfig.uiConfig.timeoutReject = deadline === 'reject';
    const config: IndividualComponent = {
      type: 'questionnaire',
      response: [],
      nextButtonDisableTime: deadline === 'reject' ? 1000 : undefined,
      nextButtonAutoAdvanceTime: deadline === 'auto-advance' ? 1000 : undefined,
    };
    let pausedAt: number | undefined;
    let pausedMs = 0;
    const getTaskTime = () => (pausedAt ?? Date.now()) - pausedMs;
    const trial = (waiting: boolean) => (
      <RecordingContext.Provider value={{ isWaitingForAudioRecording: waiting, getTaskTime } as ContextType<typeof RecordingContext>}>
        <NextButton config={config} onNext={vi.fn()} />
      </RecordingContext.Provider>
    );
    const { rerender } = render(trial(false));
    act(() => { vi.advanceTimersByTime(400); });

    pausedAt = Date.now();
    mockIsNextDisabled = true;
    rerender(trial(true));
    act(() => { vi.advanceTimersByTime(2000); });
    expect(mockNavigate).not.toHaveBeenCalled();
    expect(mockGoToNextStep).not.toHaveBeenCalled();

    pausedMs += Date.now() - pausedAt;
    pausedAt = undefined;
    mockIsNextDisabled = false;
    rerender(trial(false));
    act(() => { vi.advanceTimersByTime(500); });
    expect(mockNavigate).not.toHaveBeenCalled();
    expect(mockGoToNextStep).not.toHaveBeenCalled();

    act(() => { vi.advanceTimersByTime(100); });
    if (deadline === 'reject') {
      expect(mockNavigate).toHaveBeenCalledExactlyOnceWith('./../__timedOut');
    } else {
      expect(mockGoToNextStep).toHaveBeenCalledExactlyOnceWith(false);
    }
  });

  test('resets auto-advance state when the current identifier changes', async () => {
    const config = {
      type: 'questionnaire',
      response: [],
      nextButtonAutoAdvanceTime: 1000,
    } as unknown as IndividualComponent;

    vi.useFakeTimers();
    let rerender!: ReturnType<typeof render>['rerender'];

    await act(async () => {
      ({ rerender } = render(
        <NextButton
          config={config}
          onNext={vi.fn()}
        />,
      ));
    });

    act(() => {
      vi.advanceTimersByTime(1100);
    });

    expect(mockGoToNextStep).toHaveBeenCalledTimes(1);
    expect(mockGoToNextStep).toHaveBeenLastCalledWith(false);

    mockIdentifier = 'intro_0_followup_1';

    await act(async () => {
      rerender(
        <NextButton
          config={config}
          onNext={vi.fn()}
        />,
      );
    });

    act(() => {
      vi.advanceTimersByTime(1100);
    });

    expect(mockGoToNextStep).toHaveBeenCalledTimes(2);
    expect(mockGoToNextStep).toHaveBeenLastCalledWith(false);
    vi.useRealTimers();
  });
});

function AssetTrial({ config }: { config: ImageComponent }) {
  const { goToNextStep } = useNextStep();
  const location = ReactRouter.useLocation();
  return (
    <>
      <ImageController currentConfig={config} />
      <NextButton config={config} onNext={goToNextStep} />
      <output aria-label="Current route">{location.pathname}</output>
    </>
  );
}

async function renderTrial(overrides: Partial<ImageComponent> = {}) {
  const component: ImageComponent = {
    type: 'image', path: 'image.png', response: [], nextOnEnter: true, ...overrides,
  };
  const config = makeStudyConfig({
    components: { image: component, next: { type: 'questionnaire', response: [] } },
    sequence: { order: 'fixed', components: ['image', 'next'] },
  });
  const studyStore = await studyStoreCreator(
    'study',
    config,
    {
      order: 'fixed', orderPath: 'root', components: ['image', 'next'], skip: [],
    },
    {
      userAgent: '', resolution: {}, language: '', ip: null,
    },
    {},
    {
      dataCollectionEnabled: true, developmentModeEnabled: false, dataSharingEnabled: false,
    },
    'participant',
    false,
    false,
  );
  const view = render(
    <Provider store={studyStore.store}>
      <StudyStoreContext.Provider value={studyStore}>
        <ReactRouter.MemoryRouter initialEntries={[`/study/${encryptIndex(0)}`]}>
          <Mantine.MantineProvider env="test">
            <WindowEventsContext.Provider value={{ current: [] }}>
              <AssetTrial config={component} />
            </WindowEventsContext.Provider>
          </Mantine.MantineProvider>
        </ReactRouter.MemoryRouter>
      </StudyStoreContext.Provider>
    </Provider>,
  );
  const image = view.container.querySelector('img')!;
  return { ...studyStore, image };
}

async function expectNoAdvancement() {
  await act(async () => {});
  expect(screen.getByLabelText('Current route').textContent).toBe(`/study/${encryptIndex(0)}`);
  expect(mockStorageEngine.saveAnswers).not.toHaveBeenCalled();
}

describe('NextButton asset validation integration', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockIdentifier = 'image_0';
    vi.mocked(useNextStep).mockReset();
    vi.mocked(useStudyConfig).mockReset();
    vi.mocked(ReactRouter.useNavigate).mockReset();
    vi.useFakeTimers();
    vi.stubGlobal('matchMedia', vi.fn(() => ({
      matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn(),
    })));
  });

  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  test('blocks Enter while loading and allows it after the image loads', async () => {
    const { image, store } = await renderTrial();
    expect(screen.getByRole('button', { name: 'Next' }).hasAttribute('disabled')).toBe(true);
    fireEvent.keyDown(window, { key: 'Enter' });
    await expectNoAdvancement();

    fireEvent.load(image);
    expect(store.getState().trialValidation.image_0.assetStatus).toBe('ready');
    await act(async () => { fireEvent.keyDown(window, { key: 'Enter' }); });
    expect(screen.getByLabelText('Current route').textContent).toBe(`/study/${encryptIndex(1)}`);
    expect(mockStorageEngine.saveAnswers).toHaveBeenCalledTimes(1);
  });

  test('keeps Enter blocked after the image fails', async () => {
    const { image, store } = await renderTrial();
    fireEvent.error(image);
    expect(store.getState().trialValidation.image_0.assetStatus).toBe('error');
    expect(screen.getByRole('button', { name: 'Next' }).hasAttribute('disabled')).toBe(true);
    fireEvent.keyDown(window, { key: 'Enter' });
    await expectNoAdvancement();
  });

  test('defers auto-advance until the image loads even after the deadline', async () => {
    const { image } = await renderTrial({ nextButtonAutoAdvanceTime: 1000 });
    act(() => vi.advanceTimersByTime(1500));
    await expectNoAdvancement();

    await act(async () => { fireEvent.load(image); });
    expect(screen.getByLabelText('Current route').textContent).toBe(`/study/${encryptIndex(1)}`);
    expect(mockStorageEngine.saveAnswers).toHaveBeenCalledTimes(1);
  });

  test('does not auto-advance a failed image', async () => {
    const { image } = await renderTrial({ nextButtonAutoAdvanceTime: 1000 });
    fireEvent.error(image);
    act(() => vi.advanceTimersByTime(1500));
    await expectNoAdvancement();
  });

  test('keeps timeout Proceed disabled until the image loads', async () => {
    const { image } = await renderTrial({ nextButtonDisableTime: 1000 });
    act(() => vi.advanceTimersByTime(1500));
    const proceed = screen.getByRole('button', { name: 'Proceed' });
    expect(proceed.hasAttribute('disabled')).toBe(true);
    fireEvent.click(proceed);
    await expectNoAdvancement();

    fireEvent.load(image);
    expect(proceed.hasAttribute('disabled')).toBe(false);
    await act(async () => { fireEvent.click(proceed); });
    expect(screen.getByLabelText('Current route').textContent).toBe(`/study/${encryptIndex(1)}`);
    expect(mockStorageEngine.saveAnswers).toHaveBeenCalledTimes(1);
  });

  test('keeps timeout Proceed disabled after the image fails', async () => {
    const { image } = await renderTrial({ nextButtonDisableTime: 1000 });
    fireEvent.error(image);
    act(() => vi.advanceTimersByTime(1500));
    const proceed = screen.getByRole('button', { name: 'Proceed' });
    expect(proceed.hasAttribute('disabled')).toBe(true);
    fireEvent.click(proceed);
    await expectNoAdvancement();
  });
});
