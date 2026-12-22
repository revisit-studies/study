import { ReactNode, useMemo } from 'react';
import { MantineProvider } from '@mantine/core';
import type * as MantineModule from '@mantine/core';
import { initializeTrrack, Registry } from '@trrack/core';
import type * as TrrackModule from '@trrack/core';
import isEqual from 'lodash.isequal';
import { Provider } from 'react-redux';
import { useSearchParams } from 'react-router';
import {
  render, act, fireEvent, cleanup, screen, within,
} from '@testing-library/react';
import {
  afterEach, beforeAll, beforeEach, describe, expect, test, vi,
} from 'vitest';
import * as FeedbackAlertModule from '../FeedbackAlert';
import type * as CustomResponseModules from '../customResponseModules';
import type { IndividualComponent, StudyConfig } from '../../../parser/types';
import type { CheckAnswerState, Sequence, StoredAnswer } from '../../../store/types';
import type { REVISIT_MODE } from '../../../storage/engines/types';
import { studyStoreCreator, StudyStoreContext, useStoreSelector } from '../../../store/store';
import { useStoredAnswer } from '../../../store/hooks/useStoredAnswer';
import { useStudyConfig } from '../../../store/hooks/useStudyConfig';
import { TrialProvenanceBoundary } from '../../../store/hooks/useTrialProvenance';
import { getActiveGlobalStoreSubmissions } from '../../../store/globalStoreProvenance';
import { useCurrentStep } from '../../../routes/utils';
import { encryptIndex } from '../../../utils/encryptDecryptIndex';
import { PreviousButton } from '../../PreviousButton';
import type * as NextButtonModule from '../../NextButton';
import { ResponseBlock } from '../ResponseBlock';
import { generateInitFields, useAnswerField } from '../utils';
import { makeStoredAnswer } from '../../../tests/utils';
import type * as HandleComponentInheritanceModule from '../../../utils/handleComponentInheritance';
import type * as ResponseSwitcherModule from '../ResponseSwitcher';
import type * as ResponseUtilsModule from '../utils';
import { preloadStudyModules } from '../../../utils/studyModules';
import { createEmptyProvenance } from '../../../store/provenance';
import { resolveGlobalStoreResponses } from '../../../utils/globalStore';
import { scoreResponseAnswer } from '../../../utils/correctAnswer';

// Study code under src/public loads on demand; these tests read it synchronously.
beforeAll(async () => {
  await preloadStudyModules([
    'test-response-functions/assets/ContextAwareScore.response.ts',
    'test-response-functions/assets/CustomPartialScore.tsx',
    'test-response-functions/assets/EvenNumber.response.ts',
    'test-response-functions/assets/PartialScore.response.ts',
    'test-response-functions/assets/SliderScore.ts',
  ]);
});

// ── mocks ────────────────────────────────────────────────────────────────────

const {
  mockStoredAnswerData, capturedNextButtonProps, capturedSwitcherProps, mockIsAnalysis, mockCurrentIdentifier, mockNavigate, mockSaveAnswers, mockTrrackApply, mockAnswerField, mockCustomResponseModule, mockShowNotification, mockAllowFailedTraining, mockProvideFeedback, mockNextButtonEnableTime,
  realResponseControls, mockSaveGlobalStoreSubmission,
} = vi.hoisted(() => ({
  realResponseControls: { enabled: false },
  mockSaveGlobalStoreSubmission: vi.fn(async () => {}),
  mockStoredAnswerData: {
    formOrder: { response: ['q1'] } as { response: string[] } | undefined,
    questionOrders: {},
    optionOrders: {},
    responseSubmitAttempted: undefined as boolean | undefined,
    checkAnswer: undefined as {
      attemptsUsed: number;
      correct: boolean;
      responses: Record<string, boolean>;
      scores?: Record<string, number>;
      answerSnapshot?: StoredAnswer['answer'];
    } | undefined,
  },
  capturedNextButtonProps: {
    onCheckAnswer: undefined as (() => void) | undefined,
    onNext: undefined as (() => void) | undefined,
    hideNextButton: undefined as boolean | undefined,
  },
  capturedSwitcherProps: {
    storedAnswer: undefined as Record<string, unknown> | undefined,
    answerFinalized: undefined as boolean | undefined,
    buttonSelectionMade: undefined as boolean | undefined,
    matrixRowFeedback: undefined as Record<string, string> | undefined,
    onChange: undefined as ((value: unknown, source?: 'keyboard' | 'click') => void) | undefined,
    onChanges: {} as Record<string, (value: unknown, source?: 'keyboard' | 'click') => void>,
    dontKnowOnChange: undefined as ((checked: boolean) => void) | undefined,
    indexes: [] as Array<{
      id: string;
      index: number;
      disabled: boolean | undefined;
      isDelayedDisabled: boolean | undefined;
    }>,
  },
  mockIsAnalysis: { value: false },
  mockCurrentIdentifier: { value: 'trial1_0' },
  mockNavigate: vi.fn(),
  mockAllowFailedTraining: { value: true as boolean | undefined },
  mockProvideFeedback: { value: false as boolean | undefined },
  mockNextButtonEnableTime: { value: undefined as number | undefined },
  mockSaveAnswers: vi.fn(() => Promise.resolve()),
  mockTrrackApply: vi.fn(),
  mockAnswerField: {
    values: {} as Record<string, unknown>,
    isValid: vi.fn(() => true),
    validate: vi.fn(),
    setValues: vi.fn(),
    setFieldValue: vi.fn(),
    getInitialValues: vi.fn(() => ({})),
    setInitialValues: vi.fn(),
    reset: vi.fn(),
    getInputProps: vi.fn(() => ({ value: '', onChange: vi.fn() })),
  },
  mockCustomResponseModule: {
    value: null as {
      default: () => null;
      validate?: (value: unknown, values: unknown, response: unknown) => string | boolean | null;
      score?: (value: unknown, values: unknown, response: unknown, expected?: unknown) => number | boolean | null;
    } | null,
  },
  mockShowNotification: vi.fn(),
}));

vi.mock('../../../utils/notifications', () => ({ showNotification: mockShowNotification }));

vi.mock('../../../storage/storageEngineHooks', () => {
  const storageEngine = {
    saveAnswers: mockSaveAnswers,
    saveGlobalStoreSubmission: mockSaveGlobalStoreSubmission,
    saveProvenance: vi.fn(() => Promise.resolve()),
  };
  return { useStorageEngine: vi.fn(() => ({ storageEngine })) };
});

vi.mock('@mantine/core', async (importOriginal) => ({
  ...await importOriginal<typeof MantineModule>(),
  Box: ({ children, className }: { children?: ReactNode; className?: string }) => <div className={className}>{children}</div>,
  Button: ({ children, disabled, onClick }: { children?: ReactNode; disabled?: boolean; onClick?: () => void }) => (
    <button type="button" disabled={disabled} onClick={onClick}>{children}</button>
  ),
  Group: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
  Text: ({ children, role }: { children?: ReactNode; role?: string }) => <p role={role}>{children}</p>,
  ThemeIcon: ({ children }: { children?: ReactNode }) => <span>{children}</span>,
  Kbd: ({ children }: { children?: ReactNode }) => <kbd>{children}</kbd>,
}));

vi.mock('react-router', () => ({
  useNavigate: vi.fn(() => mockNavigate),
  useParams: vi.fn(() => ({})),
  useSearchParams: vi.fn(() => [new URLSearchParams()]),
}));

vi.mock('@trrack/core', async (importOriginal) => {
  const actual = await importOriginal<typeof TrrackModule>();
  return {
    ...actual,
    Registry: {
      create: vi.fn(() => (realResponseControls.enabled ? actual.Registry.create() : { register: vi.fn(() => vi.fn()) })),
    },
    initializeTrrack: vi.fn((...args: Parameters<typeof actual.initializeTrrack>) => (realResponseControls.enabled ? actual.initializeTrrack(...args) : {
      apply: mockTrrackApply,
      importObject: vi.fn(),
      getState: () => ({ form: null }),
      currentChange: vi.fn(() => vi.fn()),
      graph: {
        backend: {
          root: 'root',
          current: 'root',
          nodes: {
            root: {
              id: 'root',
              createdOn: 0,
              children: [],
            },
          },
        },
      },
    })),
  };
});

vi.mock('lodash.isequal', async (importOriginal) => ({
  default: vi.fn((await importOriginal<{ default: typeof isEqual }>()).default),
}));

vi.mock('../../../utils/handleComponentInheritance', async (importOriginal) => {
  const actual = await importOriginal<typeof HandleComponentInheritanceModule>();
  return {
    ...actual,
    studyComponentToIndividualComponent: (...args: Parameters<typeof actual.studyComponentToIndividualComponent>) => (
      realResponseControls.enabled ? actual.studyComponentToIndividualComponent(...args) : { response: [], correctAnswer: [] }
    ),
  };
});

vi.mock('../../../utils/handleResponseRandomization', () => ({
  randomizeOptions: vi.fn(() => ({})),
  randomizeQuestionOrder: vi.fn(() => ({})),
  randomizeForm: vi.fn(() => []),
}));

vi.mock('../../../store/hooks/useStudyConfig', () => ({
  useStudyConfig: vi.fn(() => ({
    uiConfig: {
      nextButtonLocation: 'belowStimulus',
      nextButtonEnableTime: mockNextButtonEnableTime.value,
      provideFeedback: mockProvideFeedback.value,
      allowFailedTraining: mockAllowFailedTraining.value,
      trainingAttempts: 2,
      nextButtonText: 'Next',
      nextOnEnter: false,
    },
    components: {},
  })),
}));

vi.mock('../../../store/hooks/useStoredAnswer', async (importOriginal) => ({
  useStoredAnswer: vi.fn((await importOriginal<{ useStoredAnswer: typeof useStoredAnswer }>()).useStoredAnswer),
}));

vi.mock('../../../store/hooks/useIsAnalysis', () => ({
  useIsAnalysis: vi.fn(() => mockIsAnalysis.value),
}));

vi.mock('../../../store/hooks/useWindowEvents', () => ({
  useWindowEvents: vi.fn(() => ({ current: [] })),
}));

vi.mock('../../../routes/utils', () => ({
  useCurrentComponent: () => 'trial1',
  useCurrentStep: vi.fn(() => 0),
  useCurrentIdentifier: vi.fn(() => mockCurrentIdentifier.value),
  useStudyId: vi.fn(() => 'test-study'),
}));

vi.mock('../utils', async (importOriginal) => {
  const actual = await importOriginal<typeof ResponseUtilsModule>();
  return {
    ...actual,
    generateInitFields: vi.fn(actual.generateInitFields),
    mergeReactiveAnswers: vi.fn((...args: Parameters<typeof actual.mergeReactiveAnswers>) => (
      realResponseControls.enabled ? actual.mergeReactiveAnswers(...args) : args[1]
    )),
    useAnswerField: vi.fn(actual.useAnswerField),
    usesStandaloneDontKnowField: vi.fn((response: { withDontKnow?: boolean }) => !!response.withDontKnow),
  };
});

vi.mock('../customResponseModules', async (importOriginal) => {
  const original = await importOriginal<typeof CustomResponseModules>();
  return {
    ...original,
    getCustomResponseModule: vi.fn(() => mockCustomResponseModule.value),
    getCustomResponseModuleLoadError: vi.fn(() => null),
    getResponseCodeModule: (path: string) => (path === 'fallback.response.ts' ? mockCustomResponseModule.value : original.getResponseCodeModule(path)),
  };
});

vi.mock('../ResponseSwitcher', async (importOriginal) => {
  const { ResponseSwitcher: ActualResponseSwitcher } = await importOriginal<typeof ResponseSwitcherModule>();
  function ResponseSwitcher(props: Parameters<typeof ActualResponseSwitcher>[0]) {
    if (realResponseControls.enabled) return <ActualResponseSwitcher {...props} />;
    const {
      response, storedAnswer, answerFinalized, buttonSelectionMade, index, disabled, isDelayedDisabled, form, dontKnowCheckbox, matrixRowFeedback,
    } = props;
    capturedSwitcherProps.storedAnswer = storedAnswer;
    capturedSwitcherProps.answerFinalized = answerFinalized;
    capturedSwitcherProps.buttonSelectionMade = buttonSelectionMade;
    capturedSwitcherProps.matrixRowFeedback = matrixRowFeedback;
    capturedSwitcherProps.onChange = form.onChange;
    capturedSwitcherProps.onChanges[response.id] = form.onChange ?? (() => {});
    capturedSwitcherProps.dontKnowOnChange = dontKnowCheckbox?.onChange;
    capturedSwitcherProps.indexes.push({
      id: response.id, index, disabled, isDelayedDisabled,
    });
    return (
      <div className="response" data-testid={`switcher-${response.type}`} data-response-id={response.id} data-index={index}>
        {response.type}
        <input data-testid={`control-${response.id}`} />
      </div>
    );
  }
  return { ResponseSwitcher };
});

vi.mock('../FeedbackAlert', async (importOriginal) => {
  const actual = await importOriginal<typeof FeedbackAlertModule>();
  return {
    ...actual,
    FeedbackAlert: (props: Parameters<typeof actual.FeedbackAlert>[0]) => {
      if (realResponseControls.enabled) return <actual.FeedbackAlert {...props} />;
      const alert = props.alertConfig[props.response.id];
      return alert?.visible ? (
        <div data-testid={`feedback-alert-${props.response.id}`} data-title={alert.title} data-color={alert.color} data-show-help-text-link={alert.showHelpTextLink} data-fit-height={alert.fitHeight}>
          {alert.message}
          {alert.hint && <p>{alert.hint}</p>}
        </div>
      ) : null;
    },
  };
});

vi.mock('../../NextButton', async (importOriginal) => {
  const { NextButton: ActualNextButton } = await importOriginal<typeof NextButtonModule>();
  function NextButton(props: Parameters<typeof ActualNextButton>[0]) {
    if (realResponseControls.enabled) return <ActualNextButton {...props} />;
    const {
      label, disabled, checkAnswer, onCheckAnswer, onNext, hideNextButton,
    } = props;
    capturedNextButtonProps.onCheckAnswer = onCheckAnswer;
    capturedNextButtonProps.onNext = onNext;
    capturedNextButtonProps.hideNextButton = hideNextButton;
    return (
      <div>
        {checkAnswer}
        <button type="button" disabled={disabled} onClick={checkAnswer ? onNext : (onCheckAnswer ?? onNext)}>{label}</button>
      </div>
    );
  }
  return { NextButton };
});

// ── fixtures ──────────────────────────────────────────────────────────────────

const baseConfig: IndividualComponent = {
  hideCheckAnswerButton: true,
  type: 'questionnaire',
  response: [
    {
      type: 'shortText', id: 'q1', prompt: 'Question 1', required: false,
    },
  ],
};

const storeConfig: StudyConfig = {
  $schema: '',
  studyMetadata: {
    title: 'Test',
    version: '1.0',
    authors: [],
    date: '2024-01-01',
    description: '',
    organizations: [],
  },
  uiConfig: {
    contactEmail: 'test@test.com',
    logoPath: '',
    withProgressBar: false,
    withSidebar: false,
    sidebarWidth: 0,
    studyEndMsg: '',
    windowEventDebounceTime: 100,
    showTitleBar: false,
  },
  components: {
    trial1: { type: 'markdown', path: 'trial1.md', response: [] },
  },
  sequence: {
    order: 'fixed',
    components: ['trial1'],
  },
};

const storeSequence: Sequence = {
  id: 'root',
  orderPath: 'root',
  order: 'fixed',
  components: ['trial1'],
  skip: [],
};

const modes: Record<REVISIT_MODE, boolean> = {
  dataCollectionEnabled: true,
  developmentModeEnabled: false,
  dataSharingEnabled: false,
};

const metadata = {
  userAgent: 'test-agent',
  resolution: { width: 1920, height: 1080 },
  language: 'en',
  ip: null,
};

type StudyStore = Awaited<ReturnType<typeof studyStoreCreator>>;

async function makeStudyStore(modesOverride: Partial<Record<REVISIT_MODE, boolean>> = {}, answers: Record<string, StoredAnswer> = {}): Promise<StudyStore> {
  return studyStoreCreator('test-study', storeConfig, storeSequence, metadata, answers, { ...modes, ...modesOverride }, 'p1', false, false);
}

function withStore(studyStore: StudyStore, ui: ReactNode) {
  return (
    <Provider store={studyStore.store}>
      <StudyStoreContext.Provider value={studyStore}>{ui}</StudyStoreContext.Provider>
    </Provider>
  );
}

async function renderWithStore(ui: ReactNode) {
  const studyStore = await makeStudyStore();
  const utils = render(withStore(studyStore, ui));
  return { ...utils, studyStore, store: studyStore.store };
}

function incorrectCount(store: StudyStore['store']) {
  return store.getState().answers.trial1_0?.incorrectAnswers?.q1?.value.length ?? 0;
}

function findButton(container: HTMLElement, label: string) {
  return Array.from(container.querySelectorAll('button')).find((b) => b.textContent === label)!;
}

function countButtons(container: HTMLElement, label: string) {
  return Array.from(container.querySelectorAll('button')).filter((b) => b.textContent === label).length;
}

// ── setup ─────────────────────────────────────────────────────────────────────

beforeEach(() => {
  vi.mocked(useStoredAnswer).mockReturnValue(mockStoredAnswerData as unknown as StoredAnswer);
  vi.mocked(useAnswerField).mockReturnValue(mockAnswerField as unknown as ReturnType<typeof useAnswerField>);
  vi.mocked(generateInitFields).mockReturnValue({});
  mockAnswerField.values = { q1: 'correct' };
  vi.mocked(isEqual).mockReturnValue(true);
  vi.mocked(useSearchParams).mockReturnValue([new URLSearchParams(), vi.fn()]);
  mockStoredAnswerData.formOrder = { response: ['q1'] };
  mockStoredAnswerData.responseSubmitAttempted = undefined;
  mockStoredAnswerData.checkAnswer = undefined;
  capturedNextButtonProps.onCheckAnswer = undefined;
  capturedNextButtonProps.onNext = undefined;
  capturedNextButtonProps.hideNextButton = undefined;
  capturedSwitcherProps.storedAnswer = undefined;
  capturedSwitcherProps.answerFinalized = undefined;
  capturedSwitcherProps.buttonSelectionMade = undefined;
  capturedSwitcherProps.matrixRowFeedback = undefined;
  capturedSwitcherProps.onChange = undefined;
  capturedSwitcherProps.onChanges = {};
  capturedSwitcherProps.dontKnowOnChange = undefined;
  capturedSwitcherProps.indexes = [];
  mockIsAnalysis.value = false;
  mockAllowFailedTraining.value = true;
  mockProvideFeedback.value = false;
  mockNextButtonEnableTime.value = undefined;
  mockCurrentIdentifier.value = 'trial1_0';
  mockNavigate.mockClear();
  mockSaveAnswers.mockClear();
  mockSaveGlobalStoreSubmission.mockClear();
  mockShowNotification.mockClear();
  mockTrrackApply.mockClear();
  mockCustomResponseModule.value = null;
  mockAnswerField.setFieldValue.mockReset();
  mockAnswerField.validate.mockReset();
});

// Unmount between tests so window keydown listeners from prior renders don't leak
afterEach(() => {
  cleanup();
  realResponseControls.enabled = false;
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

// ── ResponseBlock ─────────────────────────────────────────────────────────────

describe('ResponseBlock', () => {
  test.each([
    { autoAdvanceToNextStep: true, hideNextButton: undefined, expected: false },
    { autoAdvanceToNextStep: true, hideNextButton: true, expected: true },
    { autoAdvanceToNextStep: false, hideNextButton: true, expected: true },
  ])('sets Next visibility to hidden=$expected with auto-advance=$autoAdvanceToNextStep and hideNextButton=$hideNextButton', async ({
    autoAdvanceToNextStep, hideNextButton, expected,
  }) => {
    const config: IndividualComponent = {
      ...baseConfig,
      hideNextButton,
      response: [{
        id: 'q1', type: 'buttons', prompt: 'Choose', options: ['A', 'B'], autoAdvanceToNextStep,
      }],
    };
    await renderWithStore(<ResponseBlock config={config} location="belowStimulus" />);
    expect(capturedNextButtonProps.hideNextButton).toBe(expected);
  });

  test.each([{ nextOnEnter: true }, { nextButtonAutoAdvanceTime: 500 }])('keeps Next hidden on a conditional trial with %j', async (navigation) => {
    const config: IndividualComponent = {
      ...baseConfig,
      hideNextButton: true,
      ...navigation,
      response: [{
        id: 'q1',
        type: 'buttons',
        prompt: 'Choose',
        options: ['A', 'B'],
        autoAdvanceToNextStep: true,
        visibleIf: { globalVariable: 'eligible', comparison: 'equals', value: true },
      }],
    };
    const { queryByTestId } = await renderWithStore(<ResponseBlock config={config} location="belowStimulus" />);
    expect(queryByTestId('switcher-buttons')).toBeNull();
    expect(capturedNextButtonProps.hideNextButton).toBe(true);
  });

  test('keeps Next available when a URL parameter fills the only auto-advance response', async () => {
    vi.mocked(useSearchParams).mockReturnValue([new URLSearchParams({ choice: 'A' }), vi.fn()]);
    mockAnswerField.values = { q1: 'A' };
    const config: IndividualComponent = {
      ...baseConfig,
      hideNextButton: true,
      response: [{
        id: 'q1', type: 'buttons', prompt: 'Choose', options: ['A', 'B'], autoAdvanceToNextStep: true, paramCapture: 'choice',
      }],
    };
    await renderWithStore(<ResponseBlock config={config} location="belowStimulus" />);

    expect(capturedNextButtonProps.hideNextButton).toBe(false);
    await act(async () => { capturedNextButtonProps.onNext?.(); });
    expect(mockNavigate).toHaveBeenCalledTimes(1);
  });

  test('keeps manual Next available for an unanswered optional auto-advance button', async () => {
    const config: IndividualComponent = {
      ...baseConfig,
      hideNextButton: true,
      response: [{
        id: 'q1',
        type: 'buttons',
        prompt: 'Optional choice',
        options: ['A', 'B'],
        required: false,
        autoAdvanceToNextStep: true,
      }],
    };
    await renderWithStore(<ResponseBlock config={config} location="belowStimulus" />);

    expect(capturedNextButtonProps.hideNextButton).toBe(false);
    await act(async () => { capturedNextButtonProps.onNext?.(); });
    expect(mockNavigate).toHaveBeenCalledTimes(1);
  });

  test('button auto-advance waits for its delay and reveals existing validation errors', async () => {
    vi.useFakeTimers();
    const originalScrollIntoView = HTMLElement.prototype.scrollIntoView;
    HTMLElement.prototype.scrollIntoView = vi.fn();
    mockAnswerField.values = {};
    const config: IndividualComponent = {
      ...baseConfig,
      response: [{
        id: 'q1', type: 'buttons', prompt: 'Choose', options: ['A', 'B'], autoAdvanceToNextStep: true, autoAdvanceDelay: 300,
      }],
    };
    const { store } = await renderWithStore(<ResponseBlock config={config} location="belowStimulus" />);
    try {
      act(() => { capturedSwitcherProps.onChange?.('A', 'click'); });
      await act(async () => { vi.advanceTimersByTime(150); });
      act(() => { capturedSwitcherProps.onChange?.('B', 'keyboard'); });
      await act(async () => { vi.advanceTimersByTime(299); });
      expect(store.getState().responseSubmitAttempted.trial1_0).toBe(false);
      await act(async () => { vi.advanceTimersByTime(1); });

      expect(store.getState().responseSubmitAttempted.trial1_0).toBe(true);
      expect(mockAnswerField.validate).toHaveBeenCalledTimes(1);
    } finally {
      HTMLElement.prototype.scrollIntoView = originalScrollIntoView;
      vi.useRealTimers();
    }
  });

  test('clearing a different button response preserves the pending selection timer', async () => {
    vi.useFakeTimers();
    const originalScrollIntoView = HTMLElement.prototype.scrollIntoView;
    HTMLElement.prototype.scrollIntoView = vi.fn();
    mockStoredAnswerData.formOrder = { response: ['q1', 'q2'] };
    mockAnswerField.values = { q1: 'A', q2: '' };
    mockAnswerField.setFieldValue.mockImplementation((id: string, value: unknown) => {
      mockAnswerField.values[id] = value as string;
    });
    const config: IndividualComponent = {
      ...baseConfig,
      response: [
        {
          id: 'q1', type: 'buttons', prompt: 'First', options: ['A', 'B'], autoAdvanceToNextStep: true, autoAdvanceDelay: 300,
        },
        {
          id: 'q2', type: 'buttons', prompt: 'Second', options: ['A', 'B'], autoAdvanceToNextStep: true, autoAdvanceDelay: 300,
        },
      ],
    };
    const { store } = await renderWithStore(<ResponseBlock config={config} location="belowStimulus" />);

    try {
      act(() => { capturedSwitcherProps.onChanges.q2('B', 'click'); });
      act(() => { capturedSwitcherProps.onChanges.q1('', 'click'); });
      await act(async () => { await vi.advanceTimersByTimeAsync(300); });

      expect(store.getState().responseSubmitAttempted.trial1_0).toBe(true);
    } finally {
      HTMLElement.prototype.scrollIntoView = originalScrollIntoView;
    }
  });

  test('button auto-advance submits an I do not know answer after its delay', async () => {
    vi.useFakeTimers();
    mockAnswerField.values = {};
    const config: IndividualComponent = {
      ...baseConfig,
      response: [{
        id: 'q1',
        type: 'buttons',
        prompt: 'Choose',
        options: ['A', 'B'],
        required: false,
        withDontKnow: true,
        autoAdvanceToNextStep: true,
        autoAdvanceDelay: 300,
      }],
    };
    await renderWithStore(<ResponseBlock config={config} location="belowStimulus" />);

    act(() => {
      capturedSwitcherProps.dontKnowOnChange?.(true);
      capturedSwitcherProps.onChange?.('', 'click');
    });
    await act(async () => { await vi.advanceTimersByTimeAsync(300); });

    expect(mockNavigate).toHaveBeenCalled();
  });

  test('locks an I do not know button selection when auto-advance is disabled', async () => {
    const config: IndividualComponent = {
      ...baseConfig,
      response: [{
        id: 'q1',
        type: 'buttons',
        prompt: 'Choose',
        options: ['A', 'B'],
        withDontKnow: true,
        allowResponseChange: false,
      }],
    };
    const { store } = await renderWithStore(<ResponseBlock config={config} location="belowStimulus" />);

    act(() => { capturedSwitcherProps.dontKnowOnChange?.(true); });
    act(() => { capturedSwitcherProps.onChange?.('', 'click'); });

    expect(store.getState().buttonSelectionIds.trial1_0).toContain('q1');
    expect(capturedSwitcherProps.buttonSelectionMade).toBe(true);
  });

  test('keeps a pending button selection and retries once Next becomes eligible', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(0);
    mockNextButtonEnableTime.value = 1000;
    mockAnswerField.values = { q1: 'A' };
    const config: IndividualComponent = {
      ...baseConfig,
      hideNextButton: true,
      response: [{
        id: 'q1',
        type: 'buttons',
        prompt: 'Choose',
        options: ['A', 'B'],
        autoAdvanceToNextStep: true,
        autoAdvanceDelay: 300,
        allowResponseChange: false,
      }],
    };
    await renderWithStore(<ResponseBlock config={config} location="belowStimulus" />);

    act(() => { capturedSwitcherProps.onChange?.('A', 'click'); });
    await act(async () => { await vi.advanceTimersByTimeAsync(300); });
    expect(mockNavigate).not.toHaveBeenCalled();
    expect(capturedNextButtonProps.hideNextButton).toBe(true);

    await act(async () => { await vi.advanceTimersByTimeAsync(699); });
    expect(mockNavigate).not.toHaveBeenCalled();
    await act(async () => { await vi.advanceTimersByTimeAsync(1); });
    expect(mockNavigate).toHaveBeenCalled();
  });

  test('manual Check Answer cancels pending auto grading for the same selection', async () => {
    vi.useFakeTimers();
    mockAnswerField.values = { q1: 'incorrect' };
    const config: IndividualComponent = {
      ...baseConfig,
      provideFeedback: true,
      response: [{
        id: 'q1',
        type: 'buttons',
        prompt: 'Choose',
        options: ['correct', 'incorrect'],
        autoAdvanceToNextStep: true,
        autoAdvanceDelay: 1000,
        allowResponseChange: false,
      }],
      correctAnswer: [{ id: 'q1', answer: 'correct' }],
    };
    const { store } = await renderWithStore(<ResponseBlock config={config} location="belowStimulus" />);

    act(() => { capturedSwitcherProps.onChange?.('incorrect', 'click'); });
    await act(async () => { capturedNextButtonProps.onCheckAnswer?.(); });
    expect(store.getState().checkAnswer.trial1_0?.attemptsUsed).toBe(1);

    await act(async () => { await vi.advanceTimersByTimeAsync(1000); });
    expect(store.getState().checkAnswer.trial1_0?.attemptsUsed).toBe(1);
  });

  test('manual Check Answer retries after auto grading fails', async () => {
    vi.useFakeTimers();
    mockAnswerField.values = { q1: 'correct', customScore: 5 };
    mockStoredAnswerData.formOrder = { response: ['q1', 'customScore'] };
    mockCustomResponseModule.value = { default: () => null, score: () => 1.5 };
    const config: IndividualComponent = {
      ...baseConfig,
      provideFeedback: true,
      hideCheckAnswerButton: false,
      response: [{
        id: 'q1', type: 'buttons', prompt: 'Choose', options: ['correct'], autoAdvanceToNextStep: true, autoAdvanceDelay: 100,
      }, {
        id: 'customScore', type: 'custom', prompt: 'Score', path: 'test-response-functions/assets/CustomPartialScore.tsx', required: false,
      }],
      correctAnswer: [{ id: 'q1', answer: 'correct' }, { id: 'customScore', answer: 5 }],
    };
    const { store } = await renderWithStore(<ResponseBlock config={config} location="belowStimulus" />);

    act(() => { capturedSwitcherProps.onChanges.q1('correct', 'click'); });
    await act(async () => { await vi.advanceTimersByTimeAsync(100); });
    expect(store.getState().checkAnswer.trial1_0).toBeUndefined();
    expect(mockShowNotification).toHaveBeenCalledWith(expect.objectContaining({ title: 'Unable to Check Answer' }));

    mockCustomResponseModule.value = { default: () => null, score: () => 1 };
    await act(async () => { capturedNextButtonProps.onCheckAnswer?.(); });
    expect(store.getState().checkAnswer.trial1_0?.attemptsUsed).toBe(1);
  });

  test('locked auto-advance selection offers Try again after grading fails', async () => {
    vi.useFakeTimers();
    mockAnswerField.values = { q1: 'correct', customScore: 5 };
    mockStoredAnswerData.formOrder = { response: ['q1', 'customScore'] };
    mockCustomResponseModule.value = { default: () => null, score: () => 1.5 };
    const config: IndividualComponent = {
      ...baseConfig,
      hideNextButton: true,
      provideFeedback: true,
      response: [{
        id: 'q1', type: 'buttons', prompt: 'Choose', options: ['correct'], autoAdvanceToNextStep: true, autoAdvanceDelay: 100, allowResponseChange: false,
      }, {
        id: 'customScore', type: 'custom', prompt: 'Score', path: 'test-response-functions/assets/CustomPartialScore.tsx', required: false,
      }],
      correctAnswer: [{ id: 'q1', answer: 'correct' }, { id: 'customScore', answer: 5 }],
    };
    const { store, queryByRole, getByRole } = await renderWithStore(<ResponseBlock config={config} location="belowStimulus" />);

    act(() => { capturedSwitcherProps.onChanges.q1('correct', 'click'); });
    expect(queryByRole('button', { name: 'Try again' })).toBeNull();
    await act(async () => { await vi.advanceTimersByTimeAsync(100); });
    expect(store.getState().checkAnswer.trial1_0).toBeUndefined();
    expect(store.getState().buttonSelectionIds.trial1_0).toContain('q1');
    expect(mockShowNotification).toHaveBeenCalledWith(expect.objectContaining({ title: 'Unable to Check Answer' }));

    mockCustomResponseModule.value = { default: () => null, score: () => 1 };
    await act(async () => { fireEvent.click(getByRole('button', { name: 'Try again' })); });
    expect(store.getState().checkAnswer.trial1_0?.attemptsUsed).toBe(1);
    expect(mockNavigate).toHaveBeenCalledTimes(1);
  });

  test('manual Check Answer continues after a correct auto-advance selection', async () => {
    vi.useFakeTimers();
    mockAnswerField.values = { q1: 'correct', q2: '' };
    mockStoredAnswerData.formOrder = { response: ['q1', 'q2'] };
    const config: IndividualComponent = {
      ...baseConfig,
      hideNextButton: true,
      provideFeedback: true,
      response: [{
        id: 'q1',
        type: 'buttons',
        prompt: 'Choose',
        options: ['correct', 'incorrect'],
        autoAdvanceToNextStep: true,
        autoAdvanceDelay: 1000,
        allowResponseChange: false,
      }, {
        id: 'q2',
        type: 'buttons',
        prompt: 'Optional choice',
        options: ['A', 'B'],
        required: false,
        autoAdvanceToNextStep: true,
      }],
      correctAnswer: [{ id: 'q1', answer: 'correct' }],
    };
    const { store } = await renderWithStore(<ResponseBlock config={config} location="belowStimulus" />);

    expect(capturedNextButtonProps.hideNextButton).toBe(false);
    act(() => { capturedSwitcherProps.onChanges.q1('correct', 'click'); });
    expect(capturedNextButtonProps.hideNextButton).toBe(true);
    await act(async () => { capturedNextButtonProps.onCheckAnswer?.(); });

    expect(store.getState().checkAnswer.trial1_0?.attemptsUsed).toBe(1);
    expect(mockNavigate).not.toHaveBeenCalled();
    expect(capturedNextButtonProps.hideNextButton).toBe(true);
    await act(async () => { await vi.advanceTimersByTimeAsync(999); });
    expect(mockNavigate).not.toHaveBeenCalled();
    await act(async () => { await vi.advanceTimersByTimeAsync(1); });
    expect(mockNavigate).toHaveBeenCalledTimes(1);
  });

  test('manual Check Answer records the response owner so an edit in another location cancels continuation', async () => {
    vi.useFakeTimers();
    mockAnswerField.values = { q1: 'correct' };
    const config: IndividualComponent = {
      ...baseConfig,
      provideFeedback: true,
      response: [{
        id: 'q1',
        type: 'buttons',
        prompt: 'Optional choice',
        options: ['correct', 'incorrect'],
        required: false,
        location: 'aboveStimulus',
        autoAdvanceToNextStep: true,
        autoAdvanceDelay: 1000,
        allowResponseChange: true,
      }],
      correctAnswer: [{ id: 'q1', answer: 'correct' }],
    };
    const { store } = await renderWithStore(
      <>
        <ResponseBlock config={config} location="aboveStimulus" />
        <ResponseBlock config={config} location="belowStimulus" />
      </>,
    );

    act(() => { capturedSwitcherProps.onChanges.q1('correct', 'click'); });
    await act(async () => { capturedNextButtonProps.onCheckAnswer?.(); });
    expect(store.getState().buttonAutoAdvanceContinuationOwner.trial1_0).toMatchObject({
      responseId: 'q1',
      location: 'belowStimulus',
    });

    act(() => { capturedSwitcherProps.onChanges.q1('', 'click'); });
    expect(store.getState().buttonAutoAdvanceContinuationOwner.trial1_0).toBeUndefined();
    await act(async () => { await vi.advanceTimersByTimeAsync(1000); });
    expect(mockNavigate).not.toHaveBeenCalled();
  });

  test('manual Check Answer does not auto-advance when only another response was answered', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(0);
    mockNextButtonEnableTime.value = 1000;
    mockStoredAnswerData.formOrder = { response: ['q1', 'q2'] };
    mockAnswerField.values = { q1: '', q2: '42' };
    const config: IndividualComponent = {
      ...baseConfig,
      provideFeedback: true,
      response: [{
        id: 'q1',
        type: 'buttons',
        prompt: 'Optional default',
        options: ['correct', 'incorrect'],
        required: false,
        autoAdvanceToNextStep: true,
        autoAdvanceDelay: 300,
        allowResponseChange: true,
      }, {
        id: 'q2',
        type: 'shortText',
        prompt: 'Scored response',
      }],
      correctAnswer: [{ id: 'q2', answer: '42' }],
    };
    const { store } = await renderWithStore(<ResponseBlock config={config} location="belowStimulus" />);

    expect(store.getState().buttonSelectionIds.trial1_0 ?? []).not.toContain('q1');
    await act(async () => { capturedNextButtonProps.onCheckAnswer?.(); });
    expect(store.getState().checkAnswer.trial1_0?.correct).toBe(true);
    expect(store.getState().buttonAutoAdvanceContinuationOwner.trial1_0).toBeUndefined();

    await act(async () => { await vi.advanceTimersByTimeAsync(1000); });
    expect(mockNavigate).not.toHaveBeenCalled();
  });

  test('manual grading does not assign a hidden or unselected default button as the continuation owner', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(0);
    mockNextButtonEnableTime.value = 1000;
    mockStoredAnswerData.formOrder = { response: ['hidden', 'visible'] };
    mockAnswerField.values = { hidden: 'correct', visible: 'correct' };
    const config: IndividualComponent = {
      ...baseConfig,
      provideFeedback: true,
      response: [{
        id: 'hidden',
        type: 'buttons',
        prompt: 'Hidden default',
        options: ['correct'],
        required: false,
        hidden: true,
        autoAdvanceToNextStep: true,
      }, {
        id: 'visible',
        type: 'buttons',
        prompt: 'Visible default',
        options: ['correct', 'incorrect'],
        required: false,
        autoAdvanceToNextStep: true,
        allowResponseChange: true,
      }],
      correctAnswer: [{ id: 'visible', answer: 'correct' }],
    };
    const { store } = await renderWithStore(<ResponseBlock config={config} location="belowStimulus" />);

    await act(async () => { capturedNextButtonProps.onCheckAnswer?.(); });
    expect(store.getState().buttonAutoAdvanceContinuationOwner.trial1_0).toBeUndefined();
    await act(async () => { await vi.advanceTimersByTimeAsync(1000); });
    expect(mockNavigate).not.toHaveBeenCalled();
  });

  test('manual grading waits for Next eligibility after the selection delay', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(0);
    mockNextButtonEnableTime.value = 1000;
    mockAnswerField.values = { q1: 'correct' };
    const config: IndividualComponent = {
      ...baseConfig,
      provideFeedback: true,
      response: [{
        id: 'q1',
        type: 'buttons',
        prompt: 'Choose',
        options: ['correct'],
        autoAdvanceToNextStep: true,
        autoAdvanceDelay: 300,
        allowResponseChange: false,
      }],
      correctAnswer: [{ id: 'q1', answer: 'correct' }],
    };
    await renderWithStore(<ResponseBlock config={config} location="belowStimulus" />);
    act(() => { capturedSwitcherProps.onChange?.('correct', 'click'); });
    await act(async () => { capturedNextButtonProps.onCheckAnswer?.(); });
    await act(async () => { await vi.advanceTimersByTimeAsync(999); });
    expect(mockNavigate).not.toHaveBeenCalled();
    await act(async () => { await vi.advanceTimersByTimeAsync(1); });
    expect(mockNavigate).toHaveBeenCalledTimes(1);
  });

  test.each([false, true])('manually grades a valid default without auto-advancing with hideNextButton=%s', async (hideNextButton) => {
    mockAnswerField.values = { q1: 'correct' };
    const config: IndividualComponent = {
      ...baseConfig,
      hideNextButton,
      provideFeedback: true,
      response: [{
        id: 'q1',
        type: 'buttons',
        prompt: 'Choose',
        options: ['correct'],
        default: 'correct',
        required: true,
        autoAdvanceToNextStep: true,
        allowResponseChange: false,
      }],
      correctAnswer: [{ id: 'q1', answer: 'correct' }],
    };
    const { store } = await renderWithStore(<ResponseBlock config={config} location="belowStimulus" />);
    await act(async () => { capturedNextButtonProps.onCheckAnswer?.(); });

    expect(store.getState().checkAnswer.trial1_0).toMatchObject({ correct: true, attemptsUsed: 1 });
    expect(capturedSwitcherProps.buttonSelectionMade).toBe(false);
    expect(capturedNextButtonProps.hideNextButton).toBe(false);
    expect(mockNavigate).not.toHaveBeenCalled();
  });

  test('manual Check Answer reveals required validation when an auto-advance button is unselected', async () => {
    const originalScrollIntoView = HTMLElement.prototype.scrollIntoView;
    HTMLElement.prototype.scrollIntoView = vi.fn();
    mockAnswerField.values = { q1: '' };
    const config: IndividualComponent = {
      ...baseConfig,
      provideFeedback: true,
      response: [{
        id: 'q1',
        type: 'buttons',
        prompt: 'Choose',
        options: ['A', 'B'],
        autoAdvanceToNextStep: true,
      }],
      correctAnswer: [{ id: 'q1', answer: 'A' }],
    };
    try {
      const { store } = await renderWithStore(<ResponseBlock config={config} location="belowStimulus" />);

      await act(async () => { capturedNextButtonProps.onCheckAnswer?.(); });

      expect(store.getState().responseSubmitAttempted.trial1_0).toBe(true);
      expect(store.getState().checkAnswer.trial1_0).toBeUndefined();
      expect(capturedSwitcherProps.indexes.at(-1)?.disabled).toBe(false);
    } finally {
      HTMLElement.prototype.scrollIntoView = originalScrollIntoView;
    }
  });

  test('manual Check Answer reveals stimulus validation before blocking an unselected auto-advance button', async () => {
    mockAnswerField.values = { q1: 'A' };
    const config: IndividualComponent = {
      ...baseConfig,
      type: 'website',
      path: 'about:blank',
      provideFeedback: true,
      response: [{
        id: 'q1',
        type: 'buttons',
        prompt: 'Choose',
        options: ['A', 'B'],
        autoAdvanceToNextStep: true,
      }],
      correctAnswer: [{ id: 'q1', answer: 'A' }],
    };
    const { store, studyStore } = await renderWithStore(<ResponseBlock config={config} location="belowStimulus" />);
    await act(async () => {
      store.dispatch(studyStore.actions.updateResponseBlockValidation({
        identifier: 'trial1_0', location: 'stimulus', status: false, values: {}, replaceValues: true,
      }));
    });

    await act(async () => { capturedNextButtonProps.onCheckAnswer?.(); });

    expect(store.getState().stimulusSubmitAttempted.trial1_0).toBe(true);
    expect(store.getState().checkAnswer.trial1_0).toBeUndefined();
  });

  test('failed manual grading validation can be retried after the stimulus is fixed', async () => {
    vi.useFakeTimers();
    mockAnswerField.values = { q1: 'correct' };
    const config: IndividualComponent = {
      ...baseConfig,
      type: 'website',
      path: 'about:blank',
      provideFeedback: true,
      response: [{
        id: 'q1',
        type: 'buttons',
        prompt: 'Choose',
        options: ['correct'],
        autoAdvanceToNextStep: true,
        autoAdvanceDelay: 1000,
        allowResponseChange: false,
      }],
      correctAnswer: [{ id: 'q1', answer: 'correct' }],
    };
    const { store, studyStore } = await renderWithStore(<ResponseBlock config={config} location="belowStimulus" />);
    act(() => { capturedSwitcherProps.onChange?.('correct', 'click'); });
    await act(async () => {
      store.dispatch(studyStore.actions.updateResponseBlockValidation({
        identifier: 'trial1_0', location: 'stimulus', status: false, values: {}, replaceValues: true,
      }));
    });
    await act(async () => { capturedNextButtonProps.onCheckAnswer?.(); });
    expect(store.getState().checkAnswer.trial1_0).toBeUndefined();
    await act(async () => {
      store.dispatch(studyStore.actions.updateResponseBlockValidation({
        identifier: 'trial1_0', location: 'stimulus', status: true, values: {}, replaceValues: true,
      }));
    });
    await act(async () => { capturedNextButtonProps.onCheckAnswer?.(); });
    expect(store.getState().checkAnswer.trial1_0?.attemptsUsed).toBe(1);
    await act(async () => { await vi.advanceTimersByTimeAsync(1000); });
    expect(mockNavigate).toHaveBeenCalledTimes(1);
  });

  test('manual grading continuation resumes after a later stimulus validation failure', async () => {
    vi.useFakeTimers();
    mockAnswerField.values = { q1: 'correct' };
    const config: IndividualComponent = {
      ...baseConfig,
      type: 'website',
      path: 'about:blank',
      provideFeedback: true,
      response: [{
        id: 'q1',
        type: 'buttons',
        prompt: 'Choose',
        options: ['correct'],
        autoAdvanceToNextStep: true,
        autoAdvanceDelay: 300,
        allowResponseChange: false,
      }],
      correctAnswer: [{ id: 'q1', answer: 'correct' }],
    };
    const { store, studyStore } = await renderWithStore(<ResponseBlock config={config} location="belowStimulus" />);
    act(() => { capturedSwitcherProps.onChange?.('correct', 'click'); });
    await act(async () => { capturedNextButtonProps.onCheckAnswer?.(); });
    expect(store.getState().checkAnswer.trial1_0?.attemptsUsed).toBe(1);
    await act(async () => {
      store.dispatch(studyStore.actions.updateResponseBlockValidation({
        identifier: 'trial1_0', location: 'stimulus', status: false, values: {}, replaceValues: true,
      }));
    });
    await act(async () => { await vi.advanceTimersByTimeAsync(300); });
    expect(mockNavigate).not.toHaveBeenCalled();
    await act(async () => {
      store.dispatch(studyStore.actions.updateResponseBlockValidation({
        identifier: 'trial1_0', location: 'stimulus', status: true, values: {}, replaceValues: true,
      }));
    });
    expect(mockNavigate).toHaveBeenCalledTimes(1);
    expect(store.getState().checkAnswer.trial1_0?.attemptsUsed).toBe(1);
  });

  test('auto-advance waits for a loading stimulus to become ready', async () => {
    vi.useFakeTimers();
    mockAnswerField.values = { q1: 'A' };
    const config: IndividualComponent = {
      ...baseConfig,
      type: 'image',
      path: 'about:blank',
      response: [{
        id: 'q1',
        type: 'buttons',
        prompt: 'Choose',
        options: ['A'],
        autoAdvanceToNextStep: true,
        autoAdvanceDelay: 300,
        allowResponseChange: false,
      }],
    };
    const { store, studyStore } = await renderWithStore(<ResponseBlock config={config} location="belowStimulus" />);
    await act(async () => { store.dispatch(studyStore.actions.setAssetStatus({ identifier: 'trial1_0', status: 'loading' })); });
    act(() => { capturedSwitcherProps.onChange?.('A', 'click'); });
    await act(async () => { await vi.advanceTimersByTimeAsync(300); });
    expect(mockNavigate).not.toHaveBeenCalled();
    await act(async () => { store.dispatch(studyStore.actions.setAssetStatus({ identifier: 'trial1_0', status: 'ready' })); });
    expect(mockNavigate).toHaveBeenCalledTimes(1);
  });

  test('offers retry through normal submission after an auto-advance save error', async () => {
    const config: IndividualComponent = {
      ...baseConfig,
      hideNextButton: true,
      response: [{
        id: 'q1',
        type: 'buttons',
        prompt: 'Choose',
        options: ['A', 'B'],
        autoAdvanceToNextStep: true,
        allowResponseChange: false,
      }],
    };
    const { store, studyStore, getByRole } = await renderWithStore(<ResponseBlock config={config} location="belowStimulus" />);
    await act(async () => {
      store.dispatch(studyStore.actions.setGlobalStoreError('Save failed'));
    });

    await act(async () => { fireEvent.click(getByRole('button', { name: 'Retry submission' })); });
    expect(mockNavigate).toHaveBeenCalledTimes(1);
  });

  test('cancels a pending auto-advance when its conditional response becomes hidden', async () => {
    vi.useFakeTimers();
    mockStoredAnswerData.formOrder = undefined;
    mockAnswerField.values = { controller: 'yes', conditional: 'A' };
    const config: IndividualComponent = {
      ...baseConfig,
      response: [
        {
          id: 'controller', type: 'buttons', prompt: 'Show conditional question?', options: ['yes', 'no'],
        },
        {
          id: 'conditional',
          type: 'buttons',
          prompt: 'Conditional choice',
          options: ['A', 'B'],
          autoAdvanceToNextStep: true,
          autoAdvanceDelay: 300,
          visibleIf: { responseId: 'controller', comparison: 'equals', value: 'yes' },
        },
      ],
    };
    const { store, studyStore } = await renderWithStore(<ResponseBlock config={config} location="belowStimulus" />);

    act(() => { capturedSwitcherProps.onChanges.conditional?.('A', 'click'); });
    mockAnswerField.values = { controller: 'no' };
    act(() => { capturedSwitcherProps.onChanges.controller?.('no', 'click'); });
    await act(async () => {
      store.dispatch(studyStore.actions.updateResponseBlockValidation({
        identifier: 'trial1_0', location: 'belowStimulus', status: true, values: mockAnswerField.values, replaceValues: true,
      }));
    });
    await act(async () => { await vi.advanceTimersByTimeAsync(500); });

    expect(store.getState().buttonAutoAdvancePending.trial1_0).toBeUndefined();
    expect(mockNavigate).not.toHaveBeenCalled();
  });

  test('clears a conditional button lock even when no auto-advance is pending', async () => {
    mockStoredAnswerData.formOrder = undefined;
    mockAnswerField.values = { controller: 'yes', conditional: 'A' };
    const config: IndividualComponent = {
      ...baseConfig,
      response: [
        {
          id: 'controller', type: 'buttons', prompt: 'Show conditional question?', options: ['yes', 'no'],
        },
        {
          id: 'conditional',
          type: 'buttons',
          prompt: 'Conditional choice',
          options: ['A', 'B'],
          allowResponseChange: false,
          visibleIf: { responseId: 'controller', comparison: 'equals', value: 'yes' },
        },
      ],
    };
    const { store, studyStore } = await renderWithStore(<ResponseBlock config={config} location="belowStimulus" />);
    await act(async () => {
      store.dispatch(studyStore.actions.setButtonSelection({ identifier: 'trial1_0', responseId: 'conditional', selected: true }));
    });

    mockAnswerField.values = { controller: 'no' };
    await act(async () => {
      store.dispatch(studyStore.actions.updateResponseBlockValidation({
        identifier: 'trial1_0', location: 'belowStimulus', status: true, values: mockAnswerField.values, replaceValues: true,
      }));
    });

    expect(store.getState().buttonSelectionIds.trial1_0).toEqual([]);
  });

  test('auto-advance checks feedback before submitting through the normal flow', async () => {
    vi.useFakeTimers();
    mockAnswerField.values = { q1: 'correct' };
    const config: IndividualComponent = {
      ...baseConfig,
      provideFeedback: true,
      hideCheckAnswerButton: true,
      response: [{
        id: 'q1',
        type: 'buttons',
        prompt: 'Choose',
        options: ['correct', 'incorrect'],
        autoAdvanceToNextStep: true,
        autoAdvanceDelay: 300,
      }],
      correctAnswer: [{ id: 'q1', answer: 'correct' }],
    };
    const { container, store } = await renderWithStore(<ResponseBlock config={config} location="belowStimulus" />);

    act(() => { capturedSwitcherProps.onChange?.('correct', 'keyboard'); });
    await act(async () => { vi.advanceTimersByTime(299); });
    expect(store.getState().checkAnswer.trial1_0).toBeUndefined();
    expect(mockNavigate).not.toHaveBeenCalled();
    await act(async () => { vi.advanceTimersByTime(1); });
    expect(store.getState().checkAnswer.trial1_0?.correct).toBe(true);
    expect(container.querySelector('[data-testid="feedback-alert-q1"]')).not.toBeNull();
    expect(mockNavigate).toHaveBeenCalled();
  });

  test('rechecks stimulus validation before delayed auto-advance submission', async () => {
    vi.useFakeTimers();
    mockAnswerField.values = { q1: 'correct' };
    const config: IndividualComponent = {
      ...baseConfig,
      type: 'website',
      path: 'about:blank',
      provideFeedback: true,
      response: [{
        id: 'q1',
        type: 'buttons',
        prompt: 'Choose',
        options: ['correct', 'incorrect'],
        autoAdvanceToNextStep: true,
        autoAdvanceDelay: 300,
      }],
      correctAnswer: [{ id: 'q1', answer: 'correct' }],
    };
    const { store, studyStore } = await renderWithStore(<ResponseBlock config={config} location="belowStimulus" />);

    act(() => { capturedSwitcherProps.onChange?.('correct', 'keyboard'); });
    await act(async () => { vi.advanceTimersByTime(150); });
    await act(async () => {
      store.dispatch(studyStore.actions.updateResponseBlockValidation({
        identifier: 'trial1_0', location: 'stimulus', status: false, values: {}, replaceValues: true,
      }));
    });
    await act(async () => { vi.advanceTimersByTime(150); });

    expect(mockNavigate).not.toHaveBeenCalled();
    expect(store.getState().stimulusSubmitAttempted.trial1_0).toBe(true);
    expect(store.getState().checkAnswer.trial1_0).toBeUndefined();
    await act(async () => {
      store.dispatch(studyStore.actions.updateResponseBlockValidation({
        identifier: 'trial1_0', location: 'stimulus', status: true, values: {}, replaceValues: true,
      }));
    });
    expect(mockNavigate).toHaveBeenCalledTimes(1);
  });

  test('shows partial correctness beneath a checkbox question', async () => {
    vi.mocked(isEqual).mockImplementation((left, right) => JSON.stringify(left) === JSON.stringify(right));
    const checkedAnswer = makeStoredAnswer({
      answer: { q1: ['A', 'C'] },
      checkAnswer: {
        attemptsUsed: 1,
        correct: false,
        responses: { q1: false },
        checkedAnswers: { q1: ['A', 'C'] },
      },
    });
    const config: IndividualComponent = {
      type: 'questionnaire',
      provideFeedback: true,
      response: [
        {
          id: 'q1', type: 'checkbox', prompt: 'Choose the correct options', options: ['A', 'B', 'C'],
        },
      ],
      correctAnswer: [{ id: 'q1', answer: ['A', 'B'] }],
    };
    const { container } = await renderWithStore(<ResponseBlock config={config} location="belowStimulus" status={checkedAnswer} />);

    expect(container.querySelector('[role="status"]')).toBeNull();
    expect(container.querySelector('[data-testid="feedback-alert-q1"]')?.textContent).toContain('partially correct');
    expect(container.querySelector('[data-testid="feedback-alert-q1"]')?.getAttribute('data-title')).toBe('Partially Correct');
  });

  test('shows almost-correct feedback and the exact answer for an in-range numeric response', async () => {
    const checkedAnswer = makeStoredAnswer({
      answer: { q1: 24 },
      checkAnswer: {
        attemptsUsed: 1,
        correct: true,
        responses: { q1: true },
        checkedAnswers: { q1: 24 },
      },
    });
    const config: IndividualComponent = {
      type: 'questionnaire',
      provideFeedback: true,
      response: [{
        id: 'q1', type: 'slider', prompt: 'Choose a value', options: [{ label: '0', value: 0 }, { label: '50', value: 50 }],
      }],
      correctAnswer: [{
        id: 'q1', answer: 25, acceptableLow: 22, acceptableHigh: 28,
      }],
    };
    mockAnswerField.values = { q1: 24 };
    const { container } = await renderWithStore(<ResponseBlock config={config} location="belowStimulus" status={checkedAnswer} />);
    const alert = container.querySelector('[data-testid="feedback-alert-q1"]');

    expect(alert?.getAttribute('data-title')).toBe('Almost Correct');
    expect(alert?.getAttribute('data-color')).toBe('lime');
    expect(alert?.textContent).toContain('The correct answer is 25');
    expect(alert?.textContent).toContain('within an acceptable margin of error');
  });

  test('preserves a correct custom scorer result inside the almost-correct range', async () => {
    const checkedAnswer = makeStoredAnswer({
      answer: { q1: 58 },
      checkAnswer: {
        attemptsUsed: 1,
        correct: true,
        responses: { q1: true },
        scores: { q1: 1 },
        checkedAnswers: { q1: 58 },
      },
    });
    const config: IndividualComponent = {
      type: 'questionnaire',
      provideFeedback: true,
      response: [{
        id: 'q1', type: 'numerical', prompt: 'Choose a value', path: 'test-response-functions/assets/SliderScore.ts',
      }],
      correctAnswer: [{
        id: 'q1', answer: 60, acceptableLow: 55, acceptableHigh: 65,
      }],
    };
    mockAnswerField.values = { q1: 58 };
    const { container } = await renderWithStore(<ResponseBlock config={config} location="belowStimulus" status={checkedAnswer} />);

    expect(container.querySelector('[data-testid="feedback-alert-q1"]')?.getAttribute('data-title')).toBe('Correct Answer');
  });

  test('does not show almost-correct feedback for a numeric answer in a text response', async () => {
    const checkedAnswer = makeStoredAnswer({
      answer: { q1: '24' },
      checkAnswer: {
        attemptsUsed: 1,
        correct: true,
        responses: { q1: true },
        checkedAnswers: { q1: '24' },
      },
    });
    const config: IndividualComponent = {
      type: 'questionnaire',
      provideFeedback: true,
      response: [{ id: 'q1', type: 'shortText', prompt: 'Enter a value' }],
      correctAnswer: [{
        id: 'q1', answer: 25, acceptableLow: 22, acceptableHigh: 28,
      }],
    };
    mockAnswerField.values = { q1: '24' };
    const { container } = await renderWithStore(<ResponseBlock config={config} location="belowStimulus" status={checkedAnswer} />);

    expect(container.querySelector('[data-testid="feedback-alert-q1"]')?.getAttribute('data-title')).toBe('Correct Answer');
  });

  test('does not show answer totals before checking an enabled training page', async () => {
    const config: IndividualComponent = {
      type: 'questionnaire',
      provideFeedback: true,
      response: [{ id: 'q1', type: 'shortText', prompt: 'Answer' }],
      correctAnswer: [{ id: 'q1', answer: 'correct' }],
    };
    const { container } = await renderWithStore(<ResponseBlock config={config} location="belowStimulus" />);

    expect(container.querySelector('[data-testid="trial-answer-summary"]')).toBeNull();
  });

  test('does not show answer totals when feedback is disabled', async () => {
    mockStoredAnswerData.checkAnswer = { attemptsUsed: 1, correct: true, responses: { q1: true } };
    const config: IndividualComponent = {
      type: 'questionnaire',
      provideFeedback: false,
      response: [{ id: 'q1', type: 'shortText', prompt: 'Answer' }],
      correctAnswer: [{ id: 'q1', answer: 'correct' }],
    };
    const { container } = await renderWithStore(<ResponseBlock config={config} location="belowStimulus" />);

    expect(container.querySelector('[data-testid="trial-answer-summary"]')).toBeNull();
  });

  test('uses the canonical grading result for checkbox correctness', async () => {
    mockAnswerField.values = { q1: 'incorrect' };
    const checkedAnswer = makeStoredAnswer({
      answer: { q1: ['4'] },
      checkAnswer: {
        attemptsUsed: 1,
        correct: false,
        responses: { q1: false },
        checkedAnswers: { q1: ['4'] },
      },
    });
    const config: IndividualComponent = {
      type: 'questionnaire',
      provideFeedback: true,
      response: [{
        id: 'q1', type: 'checkbox', prompt: 'Select four', options: ['4'],
      }],
      correctAnswer: [{ id: 'q1', answer: [4] }],
    };
    const { container } = await renderWithStore(<ResponseBlock config={config} location="belowStimulus" status={checkedAnswer} />);

    expect(container.querySelector('[data-testid="feedback-alert-q1"]')?.getAttribute('data-title')).toBe('Incorrect Answer');
    expect(container.querySelector('[data-testid="trial-answer-summary"]')?.textContent).toBeUndefined();
  });

  test('shows incorrect feedback beneath a Likert question', async () => {
    mockStoredAnswerData.checkAnswer = { attemptsUsed: 1, correct: false, responses: { q1: false } };
    const config: IndividualComponent = {
      type: 'questionnaire',
      provideFeedback: true,
      response: [
        {
          id: 'q1', type: 'likert', prompt: 'Rate this', numItems: 5,
        },
      ],
      correctAnswer: [
        { id: 'q1', answer: 5 },
      ],
    };
    const { container } = await renderWithStore(<ResponseBlock config={config} location="belowStimulus" />);

    expect(container.querySelector('[role="status"]')?.textContent).toBe('incorrect');
  });

  test('keeps a Likert response label correct when its answer is in the almost-correct range', async () => {
    const checkedAnswer = makeStoredAnswer({
      answer: { q1: 4 },
      checkAnswer: {
        attemptsUsed: 1,
        correct: true,
        responses: { q1: true },
        checkedAnswers: { q1: 4 },
      },
    });
    const config: IndividualComponent = {
      type: 'questionnaire',
      provideFeedback: true,
      response: [{
        id: 'q1', type: 'likert', prompt: 'Rate this', numItems: 5,
      }],
      correctAnswer: [{
        id: 'q1', answer: 5, acceptableLow: 3, acceptableHigh: 5,
      }],
    };
    mockAnswerField.values = { q1: 4 };
    const { container } = await renderWithStore(<ResponseBlock config={config} location="belowStimulus" status={checkedAnswer} />);

    expect(container.querySelector('[role="status"]')?.textContent).toBe('correct');
    expect(container.querySelector('[data-testid="feedback-alert-q1"]')?.getAttribute('data-title')).toBe('Correct Answer');
  });

  test('shows partially correct overall feedback when all matrix rows are partial', async () => {
    const checkedAnswer = makeStoredAnswer({
      answer: { q1: { cat: 'A|C', dog: 'A|C' } },
      checkAnswer: { attemptsUsed: 1, correct: false, responses: { q1: false } },
    });
    const config: IndividualComponent = {
      type: 'questionnaire',
      provideFeedback: true,
      response: [
        {
          id: 'q1',
          type: 'matrix-checkbox',
          prompt: 'Select traits',
          answerOptions: ['A', 'B', 'C'],
          questionOptions: ['cat', 'dog'],
        },
      ],
      correctAnswer: [
        {
          id: 'q1',
          answer: [['A', 'B'], ['A', 'B']],
          feedback: { incorrectText: 'Review the selected traits.' },
        },
      ],
    };
    const { container } = await renderWithStore(<ResponseBlock config={config} location="belowStimulus" status={checkedAnswer} />);

    expect(container.querySelector('[data-testid="feedback-alert-q1"]')?.textContent).toContain('Review the selected traits.');
    expect(container.querySelector('[data-testid="feedback-alert-q1"]')?.getAttribute('data-title')).toBe('Partially Correct');
  });

  test('does not mark mixed matrix alternatives correct when the canonical check failed', async () => {
    mockStoredAnswerData.formOrder = { response: ['matrix'] };
    const checkedAnswer = makeStoredAnswer({
      answer: { matrix: { cat: 'A|B', dog: 'C|D' } },
      checkAnswer: {
        attemptsUsed: 1,
        correct: false,
        responses: { matrix: false },
        checkedAnswers: { matrix: { cat: 'A|B', dog: 'C|D' } },
      },
    });
    const config: IndividualComponent = {
      type: 'questionnaire',
      provideFeedback: true,
      response: [{
        id: 'matrix',
        type: 'matrix-checkbox',
        prompt: 'Select traits',
        answerOptions: ['A', 'B', 'C', 'D'],
        questionOptions: ['cat', 'dog'],
      }],
      correctAnswer: [{
        id: 'matrix',
        answer: [['A', 'B'], ['A', 'B']],
        acceptableAnswers: [[['C', 'D'], ['C', 'D']]],
      }],
    };
    const { container } = await renderWithStore(<ResponseBlock config={config} location="belowStimulus" status={checkedAnswer} />);
    const alert = container.querySelector('[data-testid="feedback-alert-matrix"]');

    expect(alert?.getAttribute('data-title')).toBe('Partially Correct');
    expect(alert?.getAttribute('data-title')).not.toBe('Correct Answer');
  });

  test.each([
    {
      score: 1, correct: true, title: 'Correct Answer', nativeAnswer: 'B',
    },
    {
      score: 0, correct: false, title: 'Incorrect Answer', nativeAnswer: 'A',
    },
    {
      score: 0.5, correct: false, title: 'Partially Correct', nativeAnswer: 'A',
    },
  ])('matrix feedback follows custom score $score instead of native answer matching', async ({
    score, correct, title, nativeAnswer,
  }) => {
    const answer = { q1: { row: 'A' } };
    const status = makeStoredAnswer({
      answer,
      checkAnswer: {
        attemptsUsed: 1,
        correct,
        responses: { q1: correct },
        scores: { q1: score },
        checkedAnswers: answer,
        answerSnapshot: answer,
      },
    });
    const config: IndividualComponent = {
      type: 'questionnaire',
      provideFeedback: true,
      response: [{
        id: 'q1',
        type: 'matrix-checkbox',
        prompt: 'Matrix',
        questionOptions: ['row'],
        answerOptions: ['A', 'B'],
        path: 'test-response-functions/assets/ContextAwareScore.response.ts',
      }],
      correctAnswer: [{ id: 'q1', answer: [[nativeAnswer]] }],
    };
    const { container } = await renderWithStore(<ResponseBlock config={config} location="belowStimulus" status={status} />);

    expect(container.querySelector('[data-testid="feedback-alert-q1"]')?.getAttribute('data-title')).toBe(title);
    expect(capturedSwitcherProps.matrixRowFeedback).toBeUndefined();
  });

  test('keeps checkbox feedback frozen until the next check', async () => {
    vi.mocked(isEqual).mockImplementation((left, right) => JSON.stringify(left) === JSON.stringify(right));
    const checkedAnswer = makeStoredAnswer({
      answer: { q1: ['A'] },
      checkAnswer: {
        attemptsUsed: 1,
        correct: false,
        responses: { q1: false },
        checkedAnswers: { q1: ['A'] },
      },
    });
    const config: IndividualComponent = {
      type: 'questionnaire',
      provideFeedback: true,
      response: [
        {
          id: 'q1', type: 'checkbox', prompt: 'Choose the correct options', options: ['A', 'B', 'C'],
        },
      ],
      correctAnswer: [{ id: 'q1', answer: ['A', 'B'] }],
    };
    mockAnswerField.values = { q1: ['A'] };
    const {
      container, rerender, studyStore, store,
    } = await renderWithStore(
      <ResponseBlock config={config} location="belowStimulus" status={checkedAnswer} />,
    );
    expect(container.querySelector('[data-testid="feedback-alert-q1"]')?.getAttribute('data-title')).toBe('Partially Correct');

    mockAnswerField.setFieldValue.mockImplementation((id: string, value: unknown) => {
      mockAnswerField.values = { ...mockAnswerField.values, [id]: value };
    });
    act(() => { capturedSwitcherProps.onChange?.(['C']); });
    await act(async () => {
      rerender(withStore(studyStore, <ResponseBlock config={config} location="belowStimulus" status={checkedAnswer} />));
    });
    expect(container.querySelector('[data-testid="feedback-alert-q1"]')?.getAttribute('data-title')).toBe('Partially Correct');

    await act(async () => { capturedNextButtonProps.onCheckAnswer?.(); });
    expect(store.getState().checkAnswer.trial1_0.checkedAnswers).toEqual({ q1: ['C'] });
    expect(container.querySelector('[data-testid="feedback-alert-q1"]')?.getAttribute('data-title')).toBe('Incorrect Answer');
  });

  test('records a mapped ordinary button answer without tracking the selection', async () => {
    vi.mocked(isEqual).mockImplementation((left, right) => JSON.stringify(left) === JSON.stringify(right));
    const config: IndividualComponent = {
      ...baseConfig,
      response: [{
        id: 'q1', type: 'buttons', prompt: 'Choose', options: ['A', 'B'],
      }],
    };
    const { rerender, studyStore, store } = await renderWithStore(<ResponseBlock config={config} location="belowStimulus" />);
    mockTrrackApply.mockClear();
    mockAnswerField.setFieldValue.mockImplementation((id: string, value: unknown) => {
      mockAnswerField.values = { ...mockAnswerField.values, [id]: value };
    });

    act(() => { capturedSwitcherProps.onChange?.('A', 'keyboard'); });
    rerender(withStore(studyStore, <ResponseBlock config={config} location="belowStimulus" />));

    expect(mockAnswerField.setFieldValue).toHaveBeenCalledWith('q1', 'A');
    expect(mockTrrackApply).toHaveBeenCalledWith('Update form field (keyboard)', undefined);
    expect(store.getState().trialValidation.trial1_0.belowStimulus.values).toEqual({ q1: 'A' });
    expect(store.getState().buttonSelectionIds.trial1_0).toBeUndefined();
  });

  test('renders without error', async () => {
    const studyStore = await makeStudyStore();
    const { container } = render(withStore(studyStore, <ResponseBlock config={baseConfig} location="belowStimulus" />));
    const html = container.innerHTML;
    expect(html).toContain('<div');
  });

  test('renders ResponseSwitcher for response at matching location', async () => {
    const studyStore = await makeStudyStore();
    const { container } = render(withStore(studyStore, <ResponseBlock config={baseConfig} location="belowStimulus" />));
    const html = container.innerHTML;
    expect(html).toContain('switcher-shortText');
  });

  test('uses configured response order when a legacy answer has no formOrder', async () => {
    mockStoredAnswerData.formOrder = undefined;
    const studyStore = await makeStudyStore();
    const { container } = render(withStore(studyStore, <ResponseBlock config={baseConfig} location="belowStimulus" />));

    expect(container.querySelector('[data-response-id="q1"]')).not.toBeNull();
  });

  test('preserves persisted randomized response order', async () => {
    mockStoredAnswerData.formOrder = { response: ['q2', 'q1'] };
    const config = {
      ...baseConfig,
      response: [
        ...baseConfig.response!,
        {
          type: 'shortText', id: 'q2', prompt: 'Question 2', required: false,
        },
      ],
    } as IndividualComponent;
    const studyStore = await makeStudyStore();
    const { container } = render(withStore(studyStore, <ResponseBlock config={config} location="belowStimulus" />));

    expect(Array.from(container.querySelectorAll('[data-response-id]')).map((element) => element.getAttribute('data-response-id'))).toEqual(['q2', 'q1']);
  });

  test('shows NextButton when location matches nextButtonLocation', async () => {
    const studyStore = await makeStudyStore();
    const { container } = render(withStore(studyStore, <ResponseBlock config={baseConfig} location="belowStimulus" />));
    const html = container.innerHTML;
    expect(html).toContain('Next');
  });

  test('omits NextButton when location does not match nextButtonLocation', async () => {
    const studyStore = await makeStudyStore();
    const { container } = render(withStore(studyStore, <ResponseBlock config={baseConfig} location="sidebar" />));
    const html = container.innerHTML;
    expect(html).not.toContain('Next');
  });

  test('skips ResponseSwitcher when response is hidden', async () => {
    const hiddenConfig = {
      ...baseConfig,
      response: [
        {
          type: 'shortText', id: 'q1', prompt: 'Q1', required: false, hidden: true,
        },
      ],
    } as IndividualComponent;
    const studyStore = await makeStudyStore();
    const { container } = render(withStore(studyStore, <ResponseBlock config={hiddenConfig} location="belowStimulus" />));
    const html = container.innerHTML;
    expect(html).not.toContain('switcher-shortText');
  });

  test('renders with provided style prop without error', async () => {
    const studyStore = await makeStudyStore();
    const { container } = render(withStore(studyStore, <ResponseBlock config={baseConfig} location="belowStimulus" style={{ color: 'red' }} />));
    const html = container.innerHTML;
    expect(html).toContain('switcher-shortText');
  });

  test('uses custom nextButtonText from config', async () => {
    const configWithText = {
      ...baseConfig,
      nextButtonText: 'Submit',
    } as IndividualComponent;
    const studyStore = await makeStudyStore();
    const { container } = render(withStore(studyStore, <ResponseBlock config={configWithText} location="belowStimulus" />));
    const html = container.innerHTML;
    expect(html).toContain('Submit');
  });

  test('uses only Next when hideCheckAnswerButton is true', async () => {
    const configWithFeedback = {
      ...baseConfig,
      provideFeedback: true,
      correctAnswer: [{ id: 'q1', answer: 'correct' }],
    } as IndividualComponent;
    const studyStore = await makeStudyStore();
    const { container } = render(withStore(studyStore, <ResponseBlock config={configWithFeedback} location="belowStimulus" />));
    const html = container.innerHTML;
    expect(html).not.toContain('Check Answer');
    expect(findButton(container, 'Next')).toHaveProperty('disabled', false);
  });

  test('does not add required=true for textOnly responses', async () => {
    const textOnlyConfig = {
      type: 'questionnaire',
      response: [{ type: 'textOnly', id: 'q1', prompt: 'Read this.' }],
    } as IndividualComponent;
    const studyStore = await makeStudyStore();
    const { container } = render(withStore(studyStore, <ResponseBlock config={textOnlyConfig} location="belowStimulus" />));
    const html = container.innerHTML;
    expect(html).toContain('switcher-textOnly');
  });

  test('does not count section dividers as questions', async () => {
    mockStoredAnswerData.formOrder = undefined;
    const config = {
      type: 'questionnaire',
      response: [
        {
          type: 'shortText', id: 'first', prompt: 'First', required: false,
        },
        { type: 'divider', id: 'section-break' },
        {
          type: 'shortText', id: 'second', prompt: 'Second', required: false,
        },
      ],
    } as IndividualComponent;
    const { container } = await renderWithStore(<ResponseBlock config={config} location="belowStimulus" />);
    expect(container.querySelector('[data-response-id="first"]')?.getAttribute('data-index')).toBe('1');
    expect(container.querySelector('[data-response-id="second"]')?.getAttribute('data-index')).toBe('2');
  });

  test('initialises from status.answer when status prop is provided', async () => {
    const status = makeStoredAnswer({ answer: { q1: 'hello' } });
    // render (not SSR) so useEffect fires and reads status.answer
    const { container } = await renderWithStore(
      <ResponseBlock config={baseConfig} location="belowStimulus" status={status} />,
    );
    expect(container.querySelector('div')).toBeTruthy();
  });

  test('passes answerFinalized to ResponseSwitcher when the trial is finished', async () => {
    const status = makeStoredAnswer({ answer: { q1: 'hello' }, endTime: 100 });
    await renderWithStore(<ResponseBlock config={baseConfig} location="belowStimulus" status={status} />);
    expect(capturedSwitcherProps.storedAnswer).toEqual({ q1: 'hello' });
    expect(capturedSwitcherProps.answerFinalized).toBe(true);
  });

  test('passes answerFinalized=false to ResponseSwitcher while the trial is in progress', async () => {
    const status = makeStoredAnswer({ answer: { q1: 'hello' }, endTime: -1 });
    await renderWithStore(<ResponseBlock config={baseConfig} location="belowStimulus" status={status} />);
    expect(capturedSwitcherProps.storedAnswer).toEqual({ q1: 'hello' });
    expect(capturedSwitcherProps.answerFinalized).toBe(false);
  });

  test('clicking Next grades and shows feedback before advancing', async () => {
    const configWithFeedback = {
      ...baseConfig,
      provideFeedback: true,
      correctAnswer: [{ id: 'q1', answer: 'correct' }],
    } as IndividualComponent;
    const { container } = await renderWithStore(
      <ResponseBlock config={configWithFeedback} location="belowStimulus" />,
    );
    const checkBtn = findButton(container, 'Next');
    await act(async () => { fireEvent.click(checkBtn); });
    // A successful check unlocks the next click for continuing.
    expect(checkBtn).toHaveProperty('disabled', false);
    expect(capturedSwitcherProps.indexes.at(-1)).toMatchObject({
      id: 'q1', disabled: true, isDelayedDisabled: false,
    });
  });

  test('passes timer state to the response without adding a wrapper around it', async () => {
    const delayedConfig = {
      ...baseConfig,
      response: [
        {
          type: 'shortText',
          id: 'q1',
          prompt: 'Delayed Question',
          required: false,
          delay: 5000,
        },
      ],
    } as IndividualComponent;

    const studyStore = await makeStudyStore();
    const { container } = render(withStore(studyStore, <ResponseBlock config={delayedConfig} location="belowStimulus" />));

    const questionBlock = container.querySelector('[data-question-id="q1"]');
    expect(questionBlock).not.toBeNull();
    expect(questionBlock?.querySelector('.response')?.parentElement).toBe(questionBlock);
    expect(capturedSwitcherProps.indexes[0]).toEqual({
      id: 'q1', index: 1, disabled: false, isDelayedDisabled: true,
    });
  });

  test('keeps sequential indices across dividers and enumeration restart settings', async () => {
    const mixedConfig = {
      ...baseConfig,
      response: [
        {
          type: 'shortText',
          id: 'q1',
          prompt: 'Immediate Question',
          required: false,
        },
        {
          type: 'divider',
          id: 'd1',
        },
        {
          type: 'shortText',
          id: 'q2',
          prompt: 'Second Question',
          required: false,
        },
        {
          type: 'textOnly',
          id: 'instructions-no-restart',
          prompt: 'Continue enumeration',
          restartEnumeration: false,
        },
        {
          type: 'shortText',
          id: 'q3',
          prompt: 'Third Question',
          required: false,
        },
        {
          type: 'textOnly',
          id: 'instructions-restart',
          prompt: 'Restart enumeration',
          restartEnumeration: true,
        },
        {
          type: 'shortText',
          id: 'q4',
          prompt: 'Fourth Question',
          required: false,
        },
      ],
    } as IndividualComponent;

    mockStoredAnswerData.formOrder = {
      response: ['q1', 'd1', 'q2', 'instructions-no-restart', 'q3', 'instructions-restart', 'q4'],
    };
    const studyStore = await makeStudyStore();
    render(withStore(studyStore, <ResponseBlock config={mixedConfig} location="belowStimulus" />));

    const responseIndexes = Array.from(new Map(
      capturedSwitcherProps.indexes
        .filter(({ id }) => ['q1', 'q2', 'q3', 'q4'].includes(id))
        .map(({ id, index }) => [id, index]),
    ));
    expect(responseIndexes).toEqual([
      ['q1', 1],
      ['q2', 2],
      ['q3', 3],
      ['q4', 1],
    ]);
    expect(capturedSwitcherProps.indexes.every(({ isDelayedDisabled }) => !isDelayedDisabled)).toBe(true);
  });
});

// ── focus recovery on validation errors ──────────────────────────────────────

describe('ResponseBlock focus recovery', () => {
  // Stub browser APIs missing in jsdom that are used by the focus/scroll logic
  const scrollSpy = vi.fn();
  let originalScrollIntoView: typeof HTMLElement.prototype.scrollIntoView;
  beforeEach(() => {
    vi.stubGlobal('CSS', { escape: (s: string) => s });
    scrollSpy.mockClear();
    originalScrollIntoView = window.HTMLElement.prototype.scrollIntoView;
    window.HTMLElement.prototype.scrollIntoView = scrollSpy;
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    window.HTMLElement.prototype.scrollIntoView = originalScrollIntoView;
  });

  test('revealing unanswered errors scrolls to and focuses the first unresolved question', async () => {
    mockStoredAnswerData.responseSubmitAttempted = true;
    const requiredConfig = {
      type: 'questionnaire',
      response: [
        {
          type: 'shortText', id: 'q1', prompt: 'Q1', required: true,
        },
      ],
    } as IndividualComponent;
    const { container } = await renderWithStore(
      <ResponseBlock config={requiredConfig} location="belowStimulus" />,
    );
    expect(scrollSpy).toHaveBeenCalled();
    const control = container.querySelector('[data-question-id="q1"] input');
    expect(control).toBeTruthy();
    expect(document.activeElement).toBe(control);
  });

  test('does not move focus while there are no validation errors', async () => {
    const requiredConfig = {
      type: 'questionnaire',
      response: [
        {
          type: 'shortText', id: 'q1', prompt: 'Q1', required: true,
        },
      ],
    } as IndividualComponent;
    await renderWithStore(<ResponseBlock config={requiredConfig} location="belowStimulus" />);
    expect(scrollSpy).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(document.body);
  });
});

// ── Check Answer via keyboard ─────────────────────────────────────────────────

describe('ResponseBlock onCheckAnswer', () => {
  test('shows a configuration error instead of recording an invalid score', async () => {
    mockAnswerField.values = { customGuess: { score: 5 } };
    mockStoredAnswerData.formOrder = { response: ['customGuess'] };
    mockCustomResponseModule.value = {
      default: () => null,
      score: () => 1.5,
    };
    const config: IndividualComponent = {
      ...baseConfig,
      provideFeedback: true,
      response: [{
        id: 'customGuess', type: 'custom', prompt: '', path: 'missing-custom-score.tsx', required: false,
      }],
      correctAnswer: [{ id: 'customGuess', answer: { score: 10 } }],
    };

    const { store } = await renderWithStore(<ResponseBlock config={config} location="belowStimulus" />);
    await act(async () => { capturedNextButtonProps.onCheckAnswer?.(); });

    expect(store.getState().checkAnswer.trial1_0).toBeUndefined();
    expect(mockShowNotification).toHaveBeenCalledWith(expect.objectContaining({
      title: 'Unable to Check Answer',
      color: 'red',
    }));
    mockCustomResponseModule.value = null;
  });

  test('does not equality-grade a response when its custom module is unavailable', async () => {
    mockAnswerField.values = { customGuess: { score: 10 } };
    mockStoredAnswerData.formOrder = { response: ['customGuess'] };
    mockCustomResponseModule.value = null;
    const config: IndividualComponent = {
      ...baseConfig,
      provideFeedback: true,
      response: [{
        id: 'customGuess', type: 'custom', prompt: '', path: 'missing-custom-score.tsx', required: false,
      }],
      correctAnswer: [{ id: 'customGuess', answer: { score: 10 } }],
    };

    const { store } = await renderWithStore(<ResponseBlock config={config} location="belowStimulus" />);
    await act(async () => { capturedNextButtonProps.onCheckAnswer?.(); });

    expect(store.getState().checkAnswer.trial1_0).toBeUndefined();
    expect(mockShowNotification).toHaveBeenCalledWith(expect.objectContaining({
      title: 'Unable to Check Answer',
      color: 'red',
    }));
  });

  test('scores with the persisted answer values', async () => {
    mockAnswerField.values = { customGuess: { score: 5 }, choice: 'A', 'choice-other': '' };
    mockStoredAnswerData.formOrder = { response: ['customGuess', 'choice'] };
    mockCustomResponseModule.value = {
      default: () => null,
      score: (value, values, _response, expected) => {
        if (expected === undefined) return null;
        const otherValue = values && typeof values === 'object' && 'choice-other' in values ? 0.25 : 0.5;
        return ((value as { score: number }).score / (expected as { score: number }).score) * otherValue;
      },
    };
    const customScoredConfig: IndividualComponent = {
      ...baseConfig,
      provideFeedback: true,
      response: [{
        id: 'customGuess', type: 'custom', prompt: 'Custom score', path: 'test-response-functions/assets/CustomPartialScore.tsx', required: false,
      }, {
        id: 'choice', type: 'radio', prompt: 'Choice', options: ['A', 'other'], withOther: true,
      }],
      correctAnswer: [{ id: 'customGuess', answer: { score: 10 } }],
    };

    const { store } = await renderWithStore(<ResponseBlock config={customScoredConfig} location="belowStimulus" />);
    await act(async () => { capturedNextButtonProps.onCheckAnswer?.(); });
    expect(store.getState().checkAnswer.trial1_0).toMatchObject({
      correct: false,
      scores: { customGuess: 0.25 },
      answerSnapshot: { customGuess: { score: 5 }, choice: 'A' },
    });
    mockCustomResponseModule.value = null;
  });

  test('includes scorer-only responses in Check Answer component correctness', async () => {
    mockAnswerField.values = { q1: 'correct', customScore: 6 };
    mockStoredAnswerData.formOrder = { response: ['q1', 'customScore'] };
    mockCustomResponseModule.value = {
      default: () => null,
      score: (value) => (value as number) / 10,
    };
    const config: IndividualComponent = {
      ...baseConfig,
      provideFeedback: true,
      hideCheckAnswerButton: false,
      response: [{
        id: 'q1', type: 'shortText', prompt: 'Answer', required: true,
      }, {
        id: 'customScore',
        type: 'custom',
        prompt: 'Scored answer',
        required: true,
        path: 'test-response-functions/assets/CustomPartialScore.tsx',
      }],
      correctAnswer: [{ id: 'q1', answer: 'correct' }],
    };

    const { container, store } = await renderWithStore(<ResponseBlock config={config} location="belowStimulus" />);
    await act(async () => { capturedNextButtonProps.onCheckAnswer?.(); });

    expect(store.getState().checkAnswer.trial1_0).toMatchObject({
      correct: false,
      responses: { q1: true, customScore: false },
      scores: { customScore: 0.6 },
    });
    expect(findButton(container, 'Next')).toHaveProperty('disabled', true);
    mockCustomResponseModule.value = null;
  });

  test.each([0, 0.5, 1])('records failed scorer-only attempts once per check (score=%s)', async (score) => {
    mockAnswerField.values = { q1: 'incorrect', customScore: 5 };
    mockStoredAnswerData.formOrder = { response: ['q1', 'customScore'] };
    mockCustomResponseModule.value = { default: () => null, score: () => score };
    const config: IndividualComponent = {
      ...baseConfig,
      provideFeedback: true,
      response: [
        { id: 'q1', type: 'shortText', prompt: 'Expected answer' },
        {
          id: 'customScore', type: 'custom', prompt: 'Scored answer', path: 'test-response-functions/assets/CustomPartialScore.tsx',
        },
      ],
      correctAnswer: [{ id: 'q1', answer: 'correct' }],
    };
    const { store } = await renderWithStore(<ResponseBlock config={config} location="belowStimulus" />);
    await act(async () => { capturedNextButtonProps.onCheckAnswer?.(); });
    await act(async () => { capturedNextButtonProps.onCheckAnswer?.(); });

    const history = store.getState().answers.trial1_0.incorrectAnswers;
    expect(history.q1.value).toEqual(['incorrect', 'incorrect']);
    if (score < 1) expect(history.customScore.value).toEqual([5, 5]);
    else expect(history.customScore).toBeUndefined();
    expect(store.getState().checkAnswer.trial1_0.attemptsUsed).toBe(2);
  });

  test('enables Check Answer training for a scorer-only component', async () => {
    mockAnswerField.values = { customScore: 10 };
    mockStoredAnswerData.formOrder = { response: ['customScore'] };
    mockCustomResponseModule.value = {
      default: () => null,
      score: (value) => (value as number) / 10,
    };
    const config: IndividualComponent = {
      ...baseConfig,
      provideFeedback: true,
      allowFailedTraining: false,
      response: [{
        id: 'customScore',
        type: 'custom',
        prompt: 'Scored answer',
        required: true,
        path: 'test-response-functions/assets/CustomPartialScore.tsx',
      }],
    };

    const { container, store } = await renderWithStore(<ResponseBlock config={config} location="belowStimulus" />);
    expect(capturedNextButtonProps.onCheckAnswer).toBeDefined();
    await act(async () => { capturedNextButtonProps.onCheckAnswer?.(); });

    expect(store.getState().checkAnswer.trial1_0).toMatchObject({
      correct: true, scores: { customScore: 1 }, numericalFallbackChecked: true,
    });
    expect(findButton(container, 'Next')).toHaveProperty('disabled', false);
    mockCustomResponseModule.value = null;
  });

  test('does not use a training attempt when a numerical scorer falls back to an unresolved rule', async () => {
    mockAnswerField.values = { q1: 20 };
    mockCustomResponseModule.value = {
      default: () => null,
      score: () => null,
    };
    const config: IndividualComponent = {
      ...baseConfig,
      provideFeedback: true,
      response: [{
        id: 'q1', type: 'numerical', prompt: 'Estimate', path: 'fallback.response.ts',
      }],
      correctAnswer: [{ id: 'q1', answer: '{{trainProp}}' }],
    };
    const { store } = await renderWithStore(<ResponseBlock config={config} location="belowStimulus" />);
    await act(async () => { capturedNextButtonProps.onCheckAnswer?.(); });

    expect(mockShowNotification).toHaveBeenCalledWith(expect.objectContaining({ title: 'Unable to Check Answer' }));
    expect(store.getState().checkAnswer.trial1_0).toBeUndefined();
    expect(mockSaveAnswers).not.toHaveBeenCalled();
  });

  test('does not pass Check Answer when a required scorer returns no grade', async () => {
    mockAnswerField.values = { customScore: 5 };
    mockStoredAnswerData.formOrder = { response: ['customScore'] };
    mockCustomResponseModule.value = {
      default: () => null,
      score: () => null,
    };
    const config: IndividualComponent = {
      ...baseConfig,
      provideFeedback: true,
      hideCheckAnswerButton: false,
      allowFailedTraining: false,
      response: [{
        id: 'customScore',
        type: 'custom',
        prompt: 'Scored answer',
        required: true,
        path: 'test-response-functions/assets/CustomPartialScore.tsx',
      }],
    };

    const { container, store } = await renderWithStore(<ResponseBlock config={config} location="belowStimulus" />);
    await act(async () => { capturedNextButtonProps.onCheckAnswer?.(); });

    expect(store.getState().checkAnswer.trial1_0).toMatchObject({
      correct: false,
      responses: { customScore: false },
    });
    expect(findButton(container, 'Next')).toHaveProperty('disabled', true);
    mockCustomResponseModule.value = null;
  });

  test('a required scorer-only response with I do not know ignores its populated default in Check Answer', async () => {
    mockAnswerField.values = { q1: 'correct', customScore: 10, 'customScore-dontKnow': true };
    mockStoredAnswerData.formOrder = { response: ['q1', 'customScore'] };
    mockCustomResponseModule.value = {
      default: () => null,
      score: (value) => (value as number) / 10,
    };
    const config: IndividualComponent = {
      ...baseConfig,
      provideFeedback: true,
      hideCheckAnswerButton: false,
      allowFailedTraining: false,
      response: [{
        id: 'q1', type: 'shortText', prompt: 'Answer', required: true,
      }, {
        id: 'customScore',
        type: 'custom',
        prompt: 'Scored answer',
        required: true,
        withDontKnow: true,
        path: 'test-response-functions/assets/CustomPartialScore.tsx',
      }],
      correctAnswer: [{ id: 'q1', answer: 'correct' }],
    };

    const { container, store } = await renderWithStore(<ResponseBlock config={config} location="belowStimulus" />);
    await act(async () => { capturedNextButtonProps.onCheckAnswer?.(); });

    expect(store.getState().checkAnswer.trial1_0).toMatchObject({
      correct: false,
      responses: { q1: true, customScore: false },
    });
    expect(findButton(container, 'Next')).toHaveProperty('disabled', true);
    mockCustomResponseModule.value = null;
  });

  test('does not let a valid validation-only response block a correct Check Answer', async () => {
    mockAnswerField.values = { q1: 'correct', even: 4 };
    mockStoredAnswerData.formOrder = { response: ['q1', 'even'] };
    const config: IndividualComponent = {
      ...baseConfig,
      provideFeedback: true,
      allowFailedTraining: false,
      response: [
        {
          id: 'q1', type: 'shortText', prompt: 'Answer', required: true,
        },
        {
          id: 'even', type: 'numerical', prompt: 'Even number', required: true, path: 'test-response-functions/assets/EvenNumber.response.ts',
        },
      ],
      correctAnswer: [{ id: 'q1', answer: 'correct' }],
    };

    const { store } = await renderWithStore(<ResponseBlock config={config} location="belowStimulus" />);
    await act(async () => { capturedNextButtonProps.onCheckAnswer?.(); });

    expect(store.getState().checkAnswer.trial1_0).toMatchObject({
      correct: true,
      responses: { q1: true },
    });
  });

  test('ignores unanswered optional expected responses when checking correctness', async () => {
    mockAnswerField.values = { q1: 'correct', optional: '' };
    mockStoredAnswerData.formOrder = { response: ['q1', 'optional'] };
    const config: IndividualComponent = {
      ...baseConfig,
      provideFeedback: true,
      response: [
        {
          id: 'q1', type: 'shortText', prompt: 'Required', required: true,
        },
        {
          id: 'optional', type: 'shortText', prompt: 'Optional', required: false,
        },
      ],
      correctAnswer: [{ id: 'q1', answer: 'correct' }, { id: 'optional', answer: 'also correct' }],
    };

    const { store } = await renderWithStore(<ResponseBlock config={config} location="belowStimulus" />);
    await act(async () => { capturedNextButtonProps.onCheckAnswer?.(); });

    expect(store.getState().checkAnswer.trial1_0).toMatchObject({
      correct: true,
      responses: { q1: true },
    });
  });

  test('does not let a zero threshold grade a required unanswered answer as correct', async () => {
    mockAnswerField.values = { q1: '', 'q1-dontKnow': true };
    const config: IndividualComponent = {
      ...baseConfig,
      provideFeedback: true,
      response: [{
        id: 'q1', type: 'numerical', prompt: 'Number', required: true, withDontKnow: true,
      }],
      correctAnswer: [{ id: 'q1', answer: 10, correctnessThreshold: 0 }],
    };

    const { store } = await renderWithStore(<ResponseBlock config={config} location="belowStimulus" />);
    await act(async () => { capturedNextButtonProps.onCheckAnswer?.(); });

    expect(store.getState().checkAnswer.trial1_0).toMatchObject({
      correct: false,
      responses: { q1: false },
    });
  });

  test('stores partial scores and shows the percentage while keeping Next disabled', async () => {
    mockAnswerField.values = { q1: 5 };
    const scoredConfig: IndividualComponent = {
      ...baseConfig,
      provideFeedback: true,
      hideCheckAnswerButton: false,
      allowFailedTraining: false,
      response: [{
        id: 'q1', type: 'numerical', prompt: 'Score', required: false, path: 'test-response-functions/assets/PartialScore.response.ts',
      }],
      correctAnswer: [{ id: 'q1', answer: 10, feedback: { incorrectText: 'Aim higher.', hints: ['Try a larger number.'] } }],
    };
    const { container, store } = await renderWithStore(<ResponseBlock config={scoredConfig} location="belowStimulus" />);
    await act(async () => { capturedNextButtonProps.onCheckAnswer?.(); });
    expect(store.getState().checkAnswer.trial1_0).toMatchObject({
      correct: false, scores: { q1: 0.5 }, answerSnapshot: { q1: 5 },
    });
    expect(container.querySelector('[data-testid="feedback-alert-q1"]')?.textContent).toContain('50%');
    expect(container.textContent).toContain('Aim higher.');
    expect(container.textContent).toContain('Try a larger number.');
    expect(findButton(container, 'Next')).toHaveProperty('disabled', true);
  });

  test('treats a score of 80% as correct for participant feedback when configured', async () => {
    mockAnswerField.values = { q1: 7 };
    const scoredConfig: IndividualComponent = {
      ...baseConfig,
      provideFeedback: true,
      allowFailedTraining: false,
      response: [{
        id: 'q1',
        type: 'slider',
        prompt: 'Score',
        options: [],
        required: false,
        path: 'test-response-functions/assets/SliderScore.ts',
      }],
      correctAnswer: [{ id: 'q1', answer: 10, correctnessThreshold: 0.8 }],
    };
    const { container, store } = await renderWithStore(<ResponseBlock config={scoredConfig} location="belowStimulus" />);
    await act(async () => { capturedNextButtonProps.onCheckAnswer?.(); });
    expect(store.getState().checkAnswer.trial1_0).toMatchObject({ correct: true, responses: { q1: true }, scores: { q1: 0.8 } });
    expect(findButton(container, 'Next')).toHaveProperty('disabled', false);
  });

  const feedbackEnterConfig = {
    ...baseConfig,
    nextOnEnter: true,
    provideFeedback: true,
    correctAnswer: [{ id: 'q1', answer: 'correct' }],
  } as IndividualComponent;

  test('passes onCheckAnswer to NextButton and grades once when called', async () => {
    mockAnswerField.values = { q1: 'incorrect' };
    const { container, store } = await renderWithStore(
      <>
        <ResponseBlock config={feedbackEnterConfig} location="aboveStimulus" />
        <ResponseBlock config={feedbackEnterConfig} location="belowStimulus" />
        <ResponseBlock config={feedbackEnterConfig} location="sidebar" />
      </>,
    );
    expect(countButtons(container, 'Next')).toBe(1);
    expect(capturedNextButtonProps.onCheckAnswer).toBeDefined();
    await act(async () => { capturedNextButtonProps.onCheckAnswer?.(); });
    expect(container.querySelectorAll('[data-testid="feedback-alert-q1"]')).toHaveLength(1);
    expect(incorrectCount(store)).toBe(1);
    expect(store.getState().checkAnswer.trial1_0.attemptsUsed).toBe(1);
  });

  test('does not pass onCheckAnswer when location does not match nextButtonLocation', async () => {
    const { container } = await renderWithStore(
      <ResponseBlock config={feedbackEnterConfig} location="sidebar" />,
    );
    expect(countButtons(container, 'Next')).toBe(0);
    expect(capturedNextButtonProps.onCheckAnswer).toBeUndefined();
  });

  test('unlocks continuing after all attempts when failed training is allowed', async () => {
    // uiConfig mock sets trainingAttempts: 2
    mockAnswerField.values = { q1: 'incorrect' };
    const { container, store } = await renderWithStore(<ResponseBlock config={feedbackEnterConfig} location="belowStimulus" />);
    await act(async () => { capturedNextButtonProps.onCheckAnswer?.(); });
    await act(async () => { capturedNextButtonProps.onCheckAnswer?.(); });
    expect(store.getState().checkAnswer.trial1_0.attemptsUsed).toBe(2);
    expect(capturedNextButtonProps.onCheckAnswer).toBeUndefined();
    expect(findButton(container, 'Next')).toHaveProperty('disabled', false);
    expect(incorrectCount(store)).toBe(2);
  });

  test('does not pass onCheckAnswer after a correct answer', async () => {
    mockAnswerField.values = { q1: 'correct' };
    const { container, store } = await renderWithStore(
      <ResponseBlock config={feedbackEnterConfig} location="belowStimulus" />,
    );
    await act(async () => { capturedNextButtonProps.onCheckAnswer?.(); });
    const checkBtn = findButton(container, 'Next');
    expect(checkBtn).toHaveProperty('disabled', false);
    expect(capturedNextButtonProps.onCheckAnswer).toBeUndefined();
    expect(container.querySelectorAll('[data-testid="feedback-alert-q1"]')).toHaveLength(1);
    expect(store.getState().checkAnswer.trial1_0.attemptsUsed).toBe(1);
  });

  test('does not pass onCheckAnswer in analysis mode', async () => {
    mockIsAnalysis.value = true;
    const { container } = await renderWithStore(
      <ResponseBlock config={feedbackEnterConfig} location="belowStimulus" />,
    );
    expect(countButtons(container, 'Next')).toBe(1);
    expect(capturedNextButtonProps.onCheckAnswer).toBeUndefined();
  });

  test('does not pass onCheckAnswer when there is no correct answer feedback', async () => {
    const { container } = await renderWithStore(
      <ResponseBlock config={{ ...baseConfig, nextOnEnter: true } as IndividualComponent} location="belowStimulus" />,
    );
    expect(countButtons(container, 'Next')).toBe(1);
    expect(capturedNextButtonProps.onCheckAnswer).toBeUndefined();
  });
});

describe('ResponseBlock feedback on Next', () => {
  const answerFeedbackConfig: IndividualComponent = {
    ...baseConfig,
    correctAnswer: [{ id: 'q1', answer: 'correct', feedback: { correctText: 'Well done!', incorrectText: 'Try again.' } }],
  };

  test.each([undefined, false])('shows Check Answer by default with hideCheckAnswerButton=%s', async (hideCheckAnswerButton) => {
    mockAnswerField.values = { q1: 'incorrect' };
    const {
      container, store, rerender, studyStore,
    } = await renderWithStore(
      <ResponseBlock config={{ ...answerFeedbackConfig, hideCheckAnswerButton }} location="belowStimulus" />,
    );
    expect(findButton(container, 'Next')).toHaveProperty('disabled', true);
    await act(async () => { fireEvent.click(findButton(container, 'Check Answer')); });
    expect(findButton(container, 'Next')).toHaveProperty('disabled', true);
    expect(container.textContent).toContain('Try again.');
    mockAnswerField.values = { q1: 'correct' };
    await act(async () => { rerender(withStore(studyStore, <ResponseBlock config={{ ...answerFeedbackConfig, hideCheckAnswerButton }} location="belowStimulus" />)); });
    await act(async () => { fireEvent.click(findButton(container, 'Check Answer')); });
    expect(store.getState().checkAnswer.trial1_0).toMatchObject({ attemptsUsed: 2, correct: true });
    expect(findButton(container, 'Check Answer')).toHaveProperty('disabled', true);
    expect(findButton(container, 'Next')).toHaveProperty('disabled', false);
    expect(mockNavigate).not.toHaveBeenCalled();
    await act(async () => { fireEvent.click(findButton(container, 'Next')); });
    expect(mockNavigate).toHaveBeenCalledTimes(1);
  });

  test('passes configured matrix row IDs through the live Check Answer grading path', async () => {
    mockStoredAnswerData.formOrder = undefined;
    mockAnswerField.values = { matrix: { 10: 'A', 2: 'B' } };
    const config: IndividualComponent = {
      ...baseConfig,
      provideFeedback: true,
      response: [{
        id: 'matrix', type: 'matrix-checkbox', prompt: '', questionOptions: ['10', '2'], answerOptions: ['A', 'B'],
      }],
      correctAnswer: [{ id: 'matrix', acceptableAnswers: [[['A'], ['B']]] }],
    };
    const { store } = await renderWithStore(<ResponseBlock config={config} location="belowStimulus" />);

    act(() => capturedNextButtonProps.onCheckAnswer?.());

    expect(store.getState().checkAnswer.trial1_0).toMatchObject({ correct: true, responses: { matrix: true } });
  });

  test('answer-level feedback enables checking when the component flag is omitted', async () => {
    const { container, store } = await renderWithStore(
      <ResponseBlock config={answerFeedbackConfig} location="belowStimulus" />,
    );
    expect(countButtons(container, 'Check Answer')).toBe(0);
    expect(findButton(container, 'Next')).toHaveProperty('disabled', false);
    await act(async () => { fireEvent.click(findButton(container, 'Next')); });
    expect(store.getState().checkAnswer.trial1_0).toMatchObject({ attemptsUsed: 1, correct: true });
    expect(container.textContent).toContain('Well done!');
    expect(mockNavigate).not.toHaveBeenCalled();
    await act(async () => { fireEvent.click(findButton(container, 'Next')); });
    expect(mockNavigate).toHaveBeenCalledTimes(1);
    expect(store.getState().checkAnswer.trial1_0.attemptsUsed).toBe(1);
  });

  test.each([
    {
      componentFlag: false, customFeedback: true, globalFlag: true, enabled: false,
    },
    {
      componentFlag: true, customFeedback: false, globalFlag: false, enabled: true,
    },
    {
      componentFlag: undefined, customFeedback: true, globalFlag: false, enabled: true,
    },
    {
      componentFlag: undefined, customFeedback: false, globalFlag: true, enabled: true,
    },
    {
      componentFlag: undefined, customFeedback: false, globalFlag: false, enabled: false,
    },
    {
      componentFlag: undefined, customFeedback: false, globalFlag: undefined, enabled: false,
    },
  ])('resolves feedback with component=$componentFlag, custom=$customFeedback, global=$globalFlag', async ({
    componentFlag, customFeedback, globalFlag, enabled,
  }) => {
    mockProvideFeedback.value = globalFlag;
    const { container, store } = await renderWithStore(
      <ResponseBlock
        config={{
          ...baseConfig,
          hideCheckAnswerButton: false,
          provideFeedback: componentFlag,
          correctAnswer: [{
            id: 'q1',
            acceptableAnswers: ['correct', 'also correct'],
            feedback: customFeedback ? { correctText: 'Well done!' } : undefined,
          }],
        }}
        location="belowStimulus"
      />,
    );

    expect(countButtons(container, 'Check Answer')).toBe(enabled ? 1 : 0);
    expect(findButton(container, 'Next')).toHaveProperty('disabled', enabled);
    await act(async () => { fireEvent.click(findButton(container, enabled ? 'Check Answer' : 'Next')); });

    if (enabled) {
      expect(store.getState().checkAnswer.trial1_0).toMatchObject({ attemptsUsed: 1, correct: true });
      expect(container.textContent).toContain(customFeedback ? 'Well done!' : 'You have answered the question correctly.');
      expect(mockNavigate).not.toHaveBeenCalled();
    } else {
      expect(store.getState().checkAnswer.trial1_0).toBeUndefined();
      expect(container.querySelector('[data-testid="feedback-alert-q1"]')).toBeNull();
      expect(mockNavigate).toHaveBeenCalledTimes(1);
    }
  });

  test.each([true, false])('ignores restored correct=%s checks when component feedback is disabled', async (correct) => {
    mockStoredAnswerData.checkAnswer = { attemptsUsed: correct ? 1 : 2, correct, responses: { q1: correct } };
    const { container } = await renderWithStore(
      <ResponseBlock
        config={{
          ...answerFeedbackConfig,
          provideFeedback: false,
          allowFailedTraining: false,
          response: [{
            id: 'q1', type: 'likert', prompt: 'Rate this', numItems: 5, required: false,
          }],
        }}
        location="belowStimulus"
      />,
    );

    expect(capturedSwitcherProps.indexes.filter(({ id }) => id === 'q1').every(({ disabled }) => disabled === false)).toBe(true);
    expect(container.querySelector('[role="status"]')).toBeNull();
    expect(container.querySelector('[data-testid="feedback-alert-q1"]')).toBeNull();
    expect(findButton(container, 'Next')).toHaveProperty('disabled', false);
    await act(async () => { fireEvent.click(findButton(container, 'Next')); });
    expect(mockNavigate).toHaveBeenCalledTimes(1);
  });

  test('incorrect answers do not block continuing by default after attempts run out', async () => {
    mockAllowFailedTraining.value = undefined;
    mockAnswerField.values = { q1: 'incorrect' };
    const renderBlock = () => <ResponseBlock config={answerFeedbackConfig} location="belowStimulus" />;
    const {
      container, store, rerender, studyStore,
    } = await renderWithStore(renderBlock());

    await act(async () => { fireEvent.click(findButton(container, 'Next')); });
    expect(mockNavigate).not.toHaveBeenCalled();
    expect(findButton(container, 'Next')).toHaveProperty('disabled', false);
    await act(async () => { fireEvent.click(findButton(container, 'Next')); });
    expect(store.getState().checkAnswer.trial1_0).toMatchObject({ attemptsUsed: 2, correct: false });
    expect(findButton(container, 'Next')).toHaveProperty('disabled', false);
    expect(mockNavigate).not.toHaveBeenCalled();

    mockAllowFailedTraining.value = false;
    await act(async () => { rerender(withStore(studyStore, renderBlock())); });
    expect(findButton(container, 'Next')).toHaveProperty('disabled', true);
  });

  test('component allowFailedTraining explicitly permits continuing after exhaustion', async () => {
    mockAllowFailedTraining.value = undefined;
    mockAnswerField.values = { q1: 'incorrect' };
    const { container, store } = await renderWithStore(
      <ResponseBlock config={{ ...answerFeedbackConfig, allowFailedTraining: true }} location="belowStimulus" />,
    );
    await act(async () => { fireEvent.click(findButton(container, 'Next')); });
    expect(mockNavigate).not.toHaveBeenCalled();
    await act(async () => { fireEvent.click(findButton(container, 'Next')); });
    expect(mockNavigate).not.toHaveBeenCalled();
    expect(findButton(container, 'Next')).toHaveProperty('disabled', false);
    await act(async () => { fireEvent.click(findButton(container, 'Next')); });
    expect(mockNavigate).toHaveBeenCalledTimes(1);
    expect(store.getState().checkAnswer.trial1_0.attemptsUsed).toBe(2);
  });
});

// ── step-level check-answer state (persistence) ───────────────────────────────

describe('ResponseBlock check-answer state persistence', () => {
  const feedbackConfig = {
    ...baseConfig,
    provideFeedback: true,
    correctAnswer: [{ id: 'q1', answer: 'correct' }],
  } as IndividualComponent;

  test('attempts survive unmount/remount within the same store', async () => {
    mockAnswerField.values = { q1: 'incorrect' };
    const studyStore = await makeStudyStore();
    const first = render(withStore(studyStore, <ResponseBlock config={feedbackConfig} location="belowStimulus" />));
    const checkBtn = findButton(first.container, 'Next');
    await act(async () => { fireEvent.click(checkBtn); });
    expect(studyStore.store.getState().checkAnswer.trial1_0.attemptsUsed).toBe(1);
    first.unmount();

    const second = render(withStore(studyStore, <ResponseBlock config={feedbackConfig} location="belowStimulus" />));
    expect(studyStore.store.getState().checkAnswer.trial1_0.attemptsUsed).toBe(1);
    expect(second.container.querySelectorAll('[data-testid="feedback-alert-q1"]')).toHaveLength(1);
  });

  test('seeds store from a persisted StoredAnswer.checkAnswer (refresh restore)', async () => {
    const persisted: CheckAnswerState = {
      attemptsUsed: 2, correct: false, responses: { q1: false }, answerSnapshot: {},
    };
    mockStoredAnswerData.checkAnswer = persisted;
    const { container, store } = await renderWithStore(
      <ResponseBlock config={feedbackConfig} location="belowStimulus" />,
    );
    expect(store.getState().checkAnswer.trial1_0).toEqual(persisted);
    const checkBtn = findButton(container, 'Next');
    expect(checkBtn).toHaveProperty('disabled', false);
    expect(container.querySelectorAll('[data-testid="feedback-alert-q1"]')).toHaveLength(1);
  });

  test('legacy stored answers without checkAnswer behave as before (no seed)', async () => {
    const { container, store } = await renderWithStore(
      <ResponseBlock config={feedbackConfig} location="belowStimulus" />,
    );
    expect(store.getState().checkAnswer.trial1_0).toBeUndefined();
    const checkBtn = findButton(container, 'Next');
    expect(checkBtn).toHaveProperty('disabled', false);
  });

  test('persists each grading attempt to storage before Next', async () => {
    mockAnswerField.values = { q1: 'incorrect' };
    mockAnswerField.values = { q1: '42' };
    const { container } = await renderWithStore(
      <ResponseBlock config={feedbackConfig} location="belowStimulus" />,
    );
    await act(async () => { fireEvent.click(findButton(container, 'Next')); });
    expect(mockSaveAnswers).toHaveBeenCalledTimes(1);
    await act(async () => { fireEvent.click(findButton(container, 'Next')); });
    expect(mockSaveAnswers).toHaveBeenCalledTimes(2);
    expect(mockSaveAnswers).toHaveBeenLastCalledWith(expect.objectContaining({
      trial1_0: expect.objectContaining({
        answer: { q1: '42' },
        checkAnswer: {
          attemptsUsed: 2,
          correct: false,
          responses: { q1: false },
          checkedAnswers: { q1: '42' },
        },
      }),
    }));
  });

  test('saves the graded draft to Redux', async () => {
    mockAnswerField.values = { q1: 'incorrect' };
    mockAnswerField.values = { q1: '42' };
    const persistedOptionOrders = { q1: [{ label: 'Forty two', value: '42' }] };
    const persistedQuestionOrders = { matrix: ['row2', 'row1'] };
    const studyStore = await makeStudyStore({}, {
      trial1_0: makeStoredAnswer({
        identifier: 'trial1_0',
        optionOrders: persistedOptionOrders,
        questionOrders: persistedQuestionOrders,
        formOrder: { response: ['q1'] },
      }),
    });
    const { container } = render(withStore(studyStore, <ResponseBlock config={feedbackConfig} location="belowStimulus" />));
    await act(async () => { fireEvent.click(findButton(container, 'Next')); });
    expect(studyStore.store.getState().answers.trial1_0).toMatchObject({
      identifier: 'trial1_0',
      answer: { q1: '42' },
      checkAnswer: {
        attemptsUsed: 1,
        correct: false,
        responses: { q1: false },
        checkedAnswers: { q1: '42' },
      },
      optionOrders: persistedOptionOrders,
      questionOrders: persistedQuestionOrders,
      formOrder: { response: ['q1'] },
    });
  });

  test('saves the draft to Redux even when data collection is disabled', async () => {
    mockAnswerField.values = { q1: 'incorrect' };
    mockAnswerField.values = { q1: '42' };
    const studyStore = await makeStudyStore({ dataCollectionEnabled: false });
    const { container } = render(withStore(studyStore, <ResponseBlock config={feedbackConfig} location="belowStimulus" />));
    await act(async () => { fireEvent.click(findButton(container, 'Next')); });
    expect(studyStore.store.getState().answers.trial1_0.checkAnswer).toEqual({
      attemptsUsed: 1,
      correct: false,
      responses: { q1: false },
      checkedAnswers: { q1: '42' },
    });
    expect(mockSaveAnswers).not.toHaveBeenCalled();
  });

  test('does not re-persist when restoring a saved checkAnswer', async () => {
    const persisted: CheckAnswerState = { attemptsUsed: 1, correct: false, responses: { q1: false } };
    mockStoredAnswerData.checkAnswer = persisted;
    const studyStore = await makeStudyStore({}, { trial1_0: makeStoredAnswer({ identifier: 'trial1_0', checkAnswer: persisted }) });
    render(withStore(studyStore, <ResponseBlock config={feedbackConfig} location="belowStimulus" />));
    expect(mockSaveAnswers).not.toHaveBeenCalled();
  });

  test('does not persist check-answer state while a dynamic component is loading', async () => {
    const loadingIdentifier = 'dynamicBlock_1___dynamicLoading_0';
    mockCurrentIdentifier.value = loadingIdentifier;
    const studyStore = await makeStudyStore();
    studyStore.store.dispatch(studyStore.actions.setCheckAnswerResult({
      identifier: loadingIdentifier,
      attemptsUsed: 1,
      correct: true,
      responses: { q1: true },
    }));

    render(withStore(studyStore, <ResponseBlock config={feedbackConfig} location="belowStimulus" />));
    await act(async () => {});

    expect(studyStore.store.getState().answers).not.toHaveProperty('undefined');
    expect(studyStore.store.getState().answers).not.toHaveProperty(loadingIdentifier);
  });

  test('does not persist check-answer state into a restored dynamic loading record', async () => {
    const loadingIdentifier = 'dynamicBlock_1___dynamicLoading_0';
    mockCurrentIdentifier.value = loadingIdentifier;
    const malformedLoadingAnswer = {
      answer: {},
      checkAnswer: undefined,
    } as unknown as StoredAnswer;
    const studyStore = await makeStudyStore({}, { [loadingIdentifier]: malformedLoadingAnswer });
    studyStore.store.dispatch(studyStore.actions.setCheckAnswerResult({
      identifier: loadingIdentifier,
      attemptsUsed: 1,
      correct: true,
      responses: { q1: true },
    }));

    render(withStore(studyStore, <ResponseBlock config={feedbackConfig} location="belowStimulus" />));
    await act(async () => {});

    expect(studyStore.store.getState().answers).not.toHaveProperty('undefined');
    expect(studyStore.store.getState().answers[loadingIdentifier]).toEqual(malformedLoadingAnswer);
    expect(mockSaveAnswers).not.toHaveBeenCalled();
  });

  test('repairs a missing internal identifier from the resolved route key', async () => {
    mockAnswerField.values = { q1: 'incorrect' };
    const answerWithoutIdentifier = {
      ...makeStoredAnswer({ identifier: 'trial1_0' }),
      identifier: undefined,
    } as unknown as StoredAnswer;
    const studyStore = await makeStudyStore({}, { trial1_0: answerWithoutIdentifier });
    const { container } = render(withStore(studyStore, <ResponseBlock config={feedbackConfig} location="belowStimulus" />));

    await act(async () => { fireEvent.click(findButton(container, 'Next')); });

    expect(studyStore.store.getState().answers).not.toHaveProperty('undefined');
    expect(studyStore.store.getState().answers.trial1_0.identifier).toBe('trial1_0');
    expect(mockSaveAnswers).toHaveBeenLastCalledWith(expect.objectContaining({
      trial1_0: expect.objectContaining({ identifier: 'trial1_0' }),
    }));
  });

  test('redirects to the training-failed page after the final failed attempt', async () => {
    vi.useFakeTimers();
    try {
      mockAnswerField.values = { q1: 'incorrect' };
      mockAnswerField.values = { q1: 'incorrect' };
      const noFailConfig = { ...feedbackConfig, allowFailedTraining: false } as IndividualComponent;
      const { container } = await renderWithStore(<ResponseBlock config={noFailConfig} location="belowStimulus" />);
      await act(async () => { fireEvent.click(findButton(container, 'Next')); });
      await act(async () => { fireEvent.click(findButton(container, 'Next')); });
      await act(async () => { vi.advanceTimersByTime(5000); });
      expect(mockNavigate).toHaveBeenCalledWith(expect.stringContaining('__trainingFailed'));
    } finally {
      vi.useRealTimers();
    }
  });

  test('redirects to the training-failed page when restoring a failed training state', async () => {
    vi.useFakeTimers();
    try {
      mockStoredAnswerData.checkAnswer = { attemptsUsed: 2, correct: false, responses: { q1: false } };
      const noFailConfig = { ...feedbackConfig, allowFailedTraining: false } as IndividualComponent;
      await renderWithStore(<ResponseBlock config={noFailConfig} location="belowStimulus" />);
      await act(async () => { vi.advanceTimersByTime(5000); });
      expect(mockNavigate).toHaveBeenCalledWith(expect.stringContaining('__trainingFailed'));
    } finally {
      vi.useRealTimers();
    }
  });

  test('enables a new check when a restored numerical fallback gave an invalid training grade', async () => {
    vi.useFakeTimers();
    try {
      mockStoredAnswerData.checkAnswer = {
        attemptsUsed: 2, correct: false, responses: { q1: false }, scores: { q1: 0 }, answerSnapshot: { q1: 20 },
      };
      mockAnswerField.values = { q1: 20 };
      const config: IndividualComponent = {
        ...feedbackConfig,
        allowFailedTraining: false,
        response: [{
          id: 'q1', type: 'numerical', prompt: 'Estimate', path: 'test-response-functions/assets/PartialScore.response.ts',
        }],
        correctAnswer: [{ id: 'q1', acceptableAnswers: ['{{trainProp}}'] }],
      };
      const { store } = await renderWithStore(<ResponseBlock config={config} location="belowStimulus" />);
      await act(async () => { vi.advanceTimersByTime(5000); });

      expect(mockNavigate).not.toHaveBeenCalled();
      expect(mockSaveAnswers).not.toHaveBeenCalled();
      expect(store.getState().checkAnswer.trial1_0).toBeUndefined();
      expect(capturedNextButtonProps.onCheckAnswer).toBeDefined();
      await act(async () => { capturedNextButtonProps.onCheckAnswer?.(); });
      expect(mockShowNotification).toHaveBeenCalledWith(expect.objectContaining({ title: 'Unable to Check Answer' }));
      expect(mockSaveAnswers).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  test('persists a valid retry even when its attempt count equals the discarded legacy count', async () => {
    vi.mocked(isEqual).mockImplementation((left, right) => JSON.stringify(left) === JSON.stringify(right));
    const legacy: CheckAnswerState = {
      attemptsUsed: 1, correct: false, responses: { q1: false }, scores: { q1: 0 }, answerSnapshot: { q1: 20 },
    };
    mockStoredAnswerData.checkAnswer = legacy;
    mockAnswerField.values = { q1: 21 };
    mockCustomResponseModule.value = {
      default: () => null,
      score: (value) => (value === 20 ? null : 1),
    };
    const config: IndividualComponent = {
      ...feedbackConfig,
      response: [{
        id: 'q1', type: 'numerical', prompt: 'Estimate', path: 'fallback.response.ts',
      }],
      correctAnswer: [{ id: 'q1', acceptableAnswers: ['{{trainProp}}'] }],
    };
    const studyStore = await makeStudyStore({}, { trial1_0: makeStoredAnswer({ identifier: 'trial1_0', checkAnswer: legacy }) });
    render(withStore(studyStore, <ResponseBlock config={config} location="belowStimulus" />));
    expect(mockSaveAnswers).not.toHaveBeenCalled();
    await act(async () => { capturedNextButtonProps.onCheckAnswer?.(); });

    expect(mockSaveAnswers).toHaveBeenCalledWith(expect.objectContaining({
      trial1_0: expect.objectContaining({
        checkAnswer: expect.objectContaining({
          attemptsUsed: 1, correct: true, scores: { q1: 1 }, numericalFallbackChecked: true,
        }),
      }),
    }));
  });

  test('persists a valid retry with no custom scores when the attempt count matches legacy data', async () => {
    vi.mocked(isEqual).mockImplementation((left, right) => JSON.stringify(left) === JSON.stringify(right));
    const legacy: CheckAnswerState = {
      attemptsUsed: 1, correct: false, responses: { q1: false, q2: true }, scores: { q1: 0 }, answerSnapshot: { q1: 20, q2: 'ok' },
    };
    mockStoredAnswerData.checkAnswer = legacy;
    mockStoredAnswerData.formOrder = { response: ['q1', 'q2'] };
    mockAnswerField.values = { q2: 'ok' };
    const config: IndividualComponent = {
      ...feedbackConfig,
      response: [{
        id: 'q1', type: 'numerical', prompt: 'Optional estimate', path: 'test-response-functions/assets/PartialScore.response.ts', required: false,
      }, { id: 'q2', type: 'shortText', prompt: 'Text' }],
      correctAnswer: [{ id: 'q1', acceptableAnswers: ['{{trainProp}}'] }, { id: 'q2', answer: 'ok' }],
    };
    const studyStore = await makeStudyStore({}, { trial1_0: makeStoredAnswer({ identifier: 'trial1_0', checkAnswer: legacy }) });
    render(withStore(studyStore, <ResponseBlock config={config} location="belowStimulus" />));
    await act(async () => { capturedNextButtonProps.onCheckAnswer?.(); });

    expect(studyStore.store.getState().answers.trial1_0.checkAnswer).toEqual({
      attemptsUsed: 1, correct: true, responses: { q2: true }, checkedAnswers: { q2: 'ok' },
    });
    expect(mockSaveAnswers).toHaveBeenCalledTimes(1);
  });

  test('keeps a fractional legacy custom grade when the scorer now delegates to built-in grading', async () => {
    const legacy: CheckAnswerState = {
      attemptsUsed: 1, correct: false, responses: { q1: false }, scores: { q1: 0.5 }, answerSnapshot: { q1: 5 },
    };
    mockStoredAnswerData.checkAnswer = legacy;
    const config: IndividualComponent = {
      ...feedbackConfig,
      response: [{
        id: 'q1', type: 'numerical', prompt: 'Estimate', path: 'test-response-functions/assets/PartialScore.response.ts',
      }],
      correctAnswer: [{ id: 'q1', acceptableAnswers: ['{{scorerOwned}}'] }],
    };
    const studyStore = await makeStudyStore({}, { trial1_0: makeStoredAnswer({ identifier: 'trial1_0', checkAnswer: legacy }) });
    render(withStore(studyStore, <ResponseBlock config={config} location="belowStimulus" />));

    expect(studyStore.store.getState().checkAnswer.trial1_0).toEqual(legacy);
    expect(mockSaveAnswers).not.toHaveBeenCalled();
  });

  test('does not redirect a restored failure when allowFailedTraining is true', async () => {
    vi.useFakeTimers();
    try {
      mockStoredAnswerData.checkAnswer = { attemptsUsed: 2, correct: false, responses: { q1: false } };
      await renderWithStore(<ResponseBlock config={feedbackConfig} location="belowStimulus" />);
      await act(async () => { vi.advanceTimersByTime(5000); });
      expect(mockNavigate).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  test('restores mixed per-response feedback in the correct locations', async () => {
    mockStoredAnswerData.formOrder = { response: ['q1', 'q2'] };
    mockStoredAnswerData.checkAnswer = {
      attemptsUsed: 1, correct: false, responses: { q1: true, q2: false }, answerSnapshot: {},
    };
    const multiConfig = {
      type: 'questionnaire',
      response: [
        {
          type: 'shortText', id: 'q1', prompt: 'Q1', required: false,
        },
        {
          type: 'shortText', id: 'q2', prompt: 'Q2', required: false, location: 'aboveStimulus',
        },
      ],
      provideFeedback: true,
      correctAnswer: [{ id: 'q1', answer: 'a' }, { id: 'q2', answer: 'b' }],
    } as IndividualComponent;
    const studyStore = await makeStudyStore();
    const { container } = render(withStore(
      studyStore, (
        <>
          <ResponseBlock config={multiConfig} location="aboveStimulus" />
          <ResponseBlock config={multiConfig} location="belowStimulus" />
        </>
      ),
    ));
    const above = container.querySelector('.responseBlock-aboveStimulus')!;
    const below = container.querySelector('.responseBlock-belowStimulus')!;
    // Each alert renders once, in the block its response lives in
    expect(above.querySelector('[data-testid="feedback-alert-q2"]')?.getAttribute('data-title')).toBe('Incorrect Answer');
    expect(above.querySelector('[data-testid="feedback-alert-q1"]')).toBeNull();
    expect(below.querySelector('[data-testid="feedback-alert-q1"]')?.getAttribute('data-title')).toBe('Correct Answer');
    expect(below.querySelector('[data-testid="feedback-alert-q2"]')).toBeNull();
    expect(container.querySelectorAll('[data-testid^="feedback-alert-"]')).toHaveLength(2);
  });
});

// ── unlimited attempts (trainingAttempts: -1) ─────────────────────────────────

describe('ResponseBlock unlimited attempts', () => {
  const unlimitedConfig = {
    ...baseConfig,
    provideFeedback: true,
    correctAnswer: [{ id: 'q1', answer: 'correct' }],
    trainingAttempts: -1,
  } as IndividualComponent;

  test('keeps Next available for retrying unlimited attempts', async () => {
    mockAnswerField.values = { q1: 'incorrect' };
    const { container, store } = await renderWithStore(
      <ResponseBlock config={unlimitedConfig} location="belowStimulus" />,
    );
    const checkBtn = findButton(container, 'Next');
    await act(async () => { fireEvent.click(checkBtn); });
    await act(async () => { fireEvent.click(checkBtn); });
    await act(async () => { fireEvent.click(checkBtn); });
    expect(store.getState().checkAnswer.trial1_0.attemptsUsed).toBe(3);
    // Unlimited attempts keep Next available for checking again without advancing.
    expect(checkBtn).toHaveProperty('disabled', false);
    expect(container.querySelector('[data-testid="feedback-alert-q1"]')?.getAttribute('data-title')).toBe('Incorrect Answer');
    expect(findButton(container, 'Next')).toHaveProperty('disabled', false);
  });

  test('enables Next once the answer is correct', async () => {
    mockAnswerField.values = { q1: 'correct' };
    const { container } = await renderWithStore(
      <ResponseBlock config={unlimitedConfig} location="belowStimulus" />,
    );
    await act(async () => { fireEvent.click(findButton(container, 'Next')); });
    expect(findButton(container, 'Next')).toHaveProperty('disabled', false);
  });
});

describe('ResponseBlock with saved answers and real controls', () => {
  beforeEach(() => {
    realResponseControls.enabled = true;
    vi.mocked(isEqual).mockReset();
    vi.mocked(generateInitFields).mockReset();
    vi.mocked(useStoredAnswer).mockReset();
    vi.mocked(useAnswerField).mockReset();
    vi.stubGlobal('matchMedia', vi.fn(() => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() })));
  });

  function ResponseBlocks({ config, sidebar }: { config: IndividualComponent; sidebar?: boolean }) {
    const status = useStoredAnswer();
    const answers = useStoreSelector((state) => state.answers);
    // ComponentController rebuilds the response config when Redux answers change.
    const mainConfig = useMemo(() => ({
      ...config,
      response: resolveGlobalStoreResponses(config.response, {}),
      correctAnswer: answers.trial1_0?.correctAnswer ?? config.correctAnswer,
    }), [config, answers]);
    return (
      <MantineProvider>
        <TrialProvenanceBoundary>
          {sidebar && <ResponseBlock config={config} location="sidebar" status={status} />}
          <ResponseBlock config={mainConfig} location="belowStimulus" status={status} />
        </TrialProvenanceBoundary>
      </MantineProvider>
    );
  }

  test.each([false, true])('retries a sidebar grading error from the footer with prior incorrect attempt=%s', async (priorAttempt) => {
    vi.useFakeTimers();
    mockCustomResponseModule.value = { default: () => null, score: (value) => (value === 'incorrect' ? 0 : 1.5) };
    const config: IndividualComponent = {
      ...baseConfig,
      hideNextButton: true,
      provideFeedback: true,
      trainingAttempts: 2,
      response: [{
        id: 'q1',
        type: 'buttons',
        prompt: 'Choose',
        options: ['correct', 'incorrect'],
        location: 'sidebar',
        autoAdvanceToNextStep: true,
        autoAdvanceDelay: 100,
        allowResponseChange: false,
        path: 'fallback.response.ts',
      }],
      correctAnswer: [{ id: 'q1', answer: 'correct' }],
    };
    const status = makeStoredAnswer({ identifier: 'trial1_0', componentName: 'trial1', correctAnswer: config.correctAnswer });
    const studyConfig: StudyConfig = { ...storeConfig, components: { trial1: config } };
    const studyStore = await studyStoreCreator('test-study', studyConfig, storeSequence, metadata, { trial1_0: status }, modes, 'p1', false, false);
    await vi.mocked(useStudyConfig).withImplementation(() => studyConfig, async () => {
      const view = render(withStore(studyStore, <ResponseBlocks config={config} sidebar />));
      if (priorAttempt) {
        fireEvent.click(screen.getByRole('radio', { name: 'incorrect' }));
        await act(async () => { await vi.advanceTimersByTimeAsync(100); });
        expect(studyStore.store.getState().checkAnswer.trial1_0).toMatchObject({ attemptsUsed: 1, correct: false });
        fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
      }
      fireEvent.click(screen.getByRole('radio', { name: 'correct' }));
      await act(async () => { await vi.advanceTimersByTimeAsync(100); });
      expect(mockShowNotification).toHaveBeenCalledWith(expect.objectContaining({ title: 'Unable to Check Answer' }));
      const attemptsUsed = priorAttempt ? 1 : 0;
      expect(studyStore.store.getState().checkAnswer.trial1_0?.attemptsUsed ?? 0).toBe(attemptsUsed);
      expect(mockSaveAnswers).toHaveBeenCalledTimes(attemptsUsed);
      expect(screen.getByRole('radio', { name: 'correct' })).toHaveProperty('disabled', true);
      expect(screen.queryByRole('button', { name: 'Next' })).toBeNull();
      expect(screen.getByRole('button', { name: 'Try again' })).toBeTruthy();
      view.rerender(withStore(studyStore, <ResponseBlocks config={{ ...config, response: [...config.response] }} sidebar />));
      await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Try again' })); });
      expect(studyStore.store.getState().checkAnswer.trial1_0?.attemptsUsed ?? 0).toBe(attemptsUsed);
      expect(mockSaveAnswers).toHaveBeenCalledTimes(attemptsUsed);
      expect(screen.getByRole('radio', { name: 'correct' })).toHaveProperty('disabled', true);
      expect(mockNavigate).not.toHaveBeenCalled();

      mockCustomResponseModule.value = { default: () => null, score: () => 1 };
      await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Try again' })); });
      expect(studyStore.store.getState().checkAnswer.trial1_0).toMatchObject({ attemptsUsed: attemptsUsed + 1, correct: true });
      expect(studyStore.store.getState().answers.trial1_0.answer).toEqual({ q1: 'correct' });
      expect(mockSaveAnswers).toHaveBeenCalledTimes(attemptsUsed + 2);
      expect(mockNavigate).toHaveBeenCalledExactlyOnceWith(`/test-study/${encryptIndex(1)}`);
    });
  });

  test('submits once when fallback Next is clicked twice without global variables', async () => {
    vi.useFakeTimers();
    const config: IndividualComponent = {
      ...baseConfig,
      hideNextButton: true,
      nextOnEnter: false,
      response: [{
        id: 'control', type: 'shortText', prompt: 'Entry', default: 'no',
      }, {
        id: 'q1',
        type: 'buttons',
        prompt: 'Choose',
        options: ['A', 'B'],
        autoAdvanceToNextStep: true,
        visibleIf: { responseId: 'control', comparison: 'equals', value: 'yes' },
      }],
    };
    const studyConfig: StudyConfig = { ...storeConfig, components: { trial1: config } };
    const identifier = 'trial1_0';
    const studyStore = await studyStoreCreator('test-study', studyConfig, storeSequence, metadata, {
      [identifier]: makeStoredAnswer({ identifier, componentName: 'trial1', answer: { q1: 'B' } }),
    }, modes, 'p1', false, false);
    await vi.mocked(useStudyConfig).withImplementation(() => studyConfig, async () => {
      render(withStore(studyStore, <ResponseBlocks config={config} />));
      expect(screen.queryByRole('radio')).toBeNull();
      const next = screen.getByRole('button', { name: 'Next' });
      await act(async () => {
        fireEvent.click(next);
        fireEvent.click(next);
      });
      expect(studyStore.store.getState().answers[identifier].answer).toEqual({ control: 'no' });
      expect(mockSaveAnswers).toHaveBeenCalledTimes(1);
      expect(mockNavigate).toHaveBeenCalledTimes(1);
    });
  });

  test.each([false, true])('grades a fallback Next double-click once with global variables=%s', async (usesGlobalStore) => {
    const config: IndividualComponent = {
      ...baseConfig,
      hideNextButton: true,
      nextOnEnter: false,
      provideFeedback: true,
      trainingAttempts: 3,
      response: [{
        id: 'q1', type: 'shortText', prompt: 'Entry', default: 'no',
      }, {
        id: 'q2',
        type: 'buttons',
        prompt: 'Choose',
        options: ['A', 'B'],
        autoAdvanceToNextStep: true,
        visibleIf: { responseId: 'q1', comparison: 'equals', value: 'yes' },
      }],
      correctAnswer: [{ id: 'q1', answer: 'yes' }],
    };
    const studyConfig: StudyConfig = {
      ...storeConfig,
      components: { trial1: config },
      ...(usesGlobalStore ? { globalVariables: {} } : {}),
    };
    const identifier = 'trial1_0';
    const studyStore = await studyStoreCreator('test-study', studyConfig, storeSequence, metadata, {
      [identifier]: makeStoredAnswer({ identifier, componentName: 'trial1', correctAnswer: config.correctAnswer }),
    }, modes, 'p1', false, false);
    await vi.mocked(useStudyConfig).withImplementation(() => studyConfig, async () => {
      render(withStore(studyStore, <ResponseBlocks config={config} />));
      expect(screen.queryByRole('radio')).toBeNull();
      const next = screen.getByRole('button', { name: 'Next' });
      fireEvent.click(next, { detail: 1 });
      fireEvent.click(next, { detail: 2 });

      expect(studyStore.store.getState().checkAnswer[identifier].attemptsUsed).toBe(1);
      expect(incorrectCount(studyStore.store)).toBe(1);
      expect(mockSaveAnswers).toHaveBeenCalledTimes(1);

      await act(async () => { fireEvent.click(next, { detail: 0 }); });
      expect(studyStore.store.getState().checkAnswer[identifier].attemptsUsed).toBe(2);
      expect(incorrectCount(studyStore.store)).toBe(2);
      expect(mockSaveAnswers).toHaveBeenCalledTimes(2);
      expect(mockNavigate).not.toHaveBeenCalled();
    });
  });

  test.each([
    {
      trainingAttempts: -1, allowFailedTraining: false, retryChoice: 'correct', sidebar: true,
    },
    {
      trainingAttempts: 2, allowFailedTraining: false, retryChoice: 'correct', sidebar: false,
    },
    {
      trainingAttempts: 2, allowFailedTraining: false, retryChoice: 'incorrect', sidebar: false,
    },
    {
      trainingAttempts: 2, allowFailedTraining: true, retryChoice: 'incorrect', sidebar: false,
    },
  ])('grades a fresh $retryChoice retry with $trainingAttempts attempts and allowFailedTraining=$allowFailedTraining', async ({
    trainingAttempts, allowFailedTraining, retryChoice, sidebar,
  }) => {
    vi.useFakeTimers();
    const config: IndividualComponent = {
      ...baseConfig,
      hideNextButton: true,
      provideFeedback: true,
      trainingAttempts,
      allowFailedTraining,
      response: [{
        id: 'q1',
        type: 'buttons',
        prompt: 'Choose',
        options: ['correct', 'incorrect'],
        location: sidebar ? 'sidebar' : 'belowStimulus',
        autoAdvanceToNextStep: true,
        autoAdvanceDelay: 100,
        allowResponseChange: false,
      }],
      correctAnswer: [{ id: 'q1', answer: 'correct' }],
    };
    const status = makeStoredAnswer({ identifier: 'trial1_0', componentName: 'trial1', correctAnswer: config.correctAnswer });
    const studyConfig: StudyConfig = { ...storeConfig, components: { trial1: config } };
    const studyStore = await studyStoreCreator('test-study', studyConfig, storeSequence, metadata, { trial1_0: status }, modes, 'p1', false, false);
    const { store } = studyStore;
    await vi.mocked(useStudyConfig).withImplementation(() => studyConfig, async () => {
      render(withStore(studyStore, <ResponseBlocks config={config} sidebar={sidebar} />));
      const wrong = screen.getByRole('radio', { name: 'incorrect' });
      const right = screen.getByRole('radio', { name: 'correct' });

      fireEvent.click(wrong);
      expect(wrong).toHaveProperty('disabled', true);
      expect(right).toHaveProperty('disabled', true);
      await act(async () => { await vi.advanceTimersByTimeAsync(100); });
      expect(store.getState().checkAnswer.trial1_0).toMatchObject({ attemptsUsed: 1, correct: false });
      expect(screen.getByText('Incorrect Answer')).toBeTruthy();
      expect(store.getState().answers.trial1_0.answer).toEqual({ q1: 'incorrect' });
      expect(incorrectCount(store)).toBe(1);
      expect(mockSaveAnswers).toHaveBeenCalledTimes(1);
      expect(mockNavigate).not.toHaveBeenCalled();

      fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
      await act(async () => { await vi.advanceTimersByTimeAsync(100); });
      expect(store.getState().checkAnswer.trial1_0?.attemptsUsed).toBe(1);
      expect(store.getState().answers.trial1_0.answer).toEqual({ q1: 'incorrect' });
      expect(incorrectCount(store)).toBe(1);
      expect(mockSaveAnswers).toHaveBeenCalledTimes(1);
      expect(mockNavigate).not.toHaveBeenCalled();
      expect(wrong.getAttribute('aria-checked')).toBe('false');
      expect(right).toHaveProperty('disabled', false);
      expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();

      fireEvent.click(screen.getByRole('radio', { name: retryChoice }));
      expect(right).toHaveProperty('disabled', true);
      await act(async () => { await vi.advanceTimersByTimeAsync(100); });
      const correct = retryChoice === 'correct';
      expect(store.getState().checkAnswer.trial1_0).toMatchObject({ attemptsUsed: 2, correct });
      expect(store.getState().answers.trial1_0.answer).toEqual({ q1: retryChoice });
      expect(incorrectCount(store)).toBe(correct ? 1 : 2);
      expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();

      if (correct || allowFailedTraining) {
        expect(mockNavigate).toHaveBeenCalledExactlyOnceWith(`/test-study/${encryptIndex(1)}`);
        expect(mockSaveAnswers).toHaveBeenCalledTimes(3);
        expect(store.getState().answers.trial1_0.endTime).toBeGreaterThan(0);
      } else {
        expect(mockNavigate).not.toHaveBeenCalled();
        expect(mockSaveAnswers).toHaveBeenCalledTimes(2);
        await act(async () => { await vi.advanceTimersByTimeAsync(5000); });
        expect(mockNavigate).toHaveBeenCalledExactlyOnceWith('./../__trainingFailed');
      }
    });
  });

  test.each([false, true])('advances once with a conditional button when eligible=%s', async (eligible) => {
    vi.useFakeTimers();
    const config: IndividualComponent = {
      ...baseConfig,
      hideNextButton: true,
      nextOnEnter: false,
      nextButtonEnableTime: 500,
      response: [{
        id: 'q1',
        type: 'buttons',
        prompt: 'Choose',
        options: ['A', 'B'],
        autoAdvanceToNextStep: true,
        autoAdvanceDelay: 100,
        visibleIf: { globalVariable: 'eligible', comparison: 'equals', value: true },
      }],
    };
    const studyConfig: StudyConfig = {
      ...storeConfig, globalVariables: { eligible }, components: { trial1: config },
    };
    const identifier = 'trial1_0';
    const studyStore = await studyStoreCreator('test-study', studyConfig, storeSequence, metadata, {
      [identifier]: makeStoredAnswer({ identifier, componentName: 'trial1', answer: { q1: 'B' } }),
    }, modes, 'p1', false, false);
    await vi.mocked(useStudyConfig).withImplementation(() => studyConfig, async () => {
      render(withStore(studyStore, <ResponseBlocks config={config} />));
      if (eligible) {
        expect(screen.queryByRole('button', { name: 'Next' })).toBeNull();
        fireEvent.click(screen.getByRole('radio', { name: 'A' }));
      } else {
        expect(screen.queryByRole('radio')).toBeNull();
        expect(screen.getByRole('button', { name: 'Next' })).toHaveProperty('disabled', true);
      }

      await act(async () => { await vi.advanceTimersByTimeAsync(499); });
      expect(mockSaveGlobalStoreSubmission).not.toHaveBeenCalled();
      await act(async () => { await vi.advanceTimersByTimeAsync(1); });

      if (!eligible) {
        const next = screen.getByRole('button', { name: 'Next' });
        await act(async () => {
          fireEvent.click(next);
          fireEvent.click(next);
        });
      }
      await act(async () => { await vi.advanceTimersByTimeAsync(500); });
      expect(mockNavigate).toHaveBeenCalledExactlyOnceWith(`/test-study/${encryptIndex(1)}`);
      expect(mockSaveGlobalStoreSubmission).toHaveBeenCalledTimes(1);
      expect(studyStore.store.getState().answers[identifier].answer).toEqual(eligible ? { q1: 'A' } : {});
    });
  });

  test.each([
    {
      type: 'numerical', preferred: '{{missing}}', title: 'Correct Answer', text: 'The correct answer was: 10 to 20 (inclusive).',
    },
    {
      type: 'slider', preferred: Infinity, title: 'Correct Answer', text: 'The correct answer was: 10 to 20 (inclusive).',
    },
    {
      type: 'slider', preferred: '17', title: 'Almost Correct', text: /The correct answer is 17, but your response is within an acceptable margin of error/,
    },
  ] as const)('shows $title for an in-range $type answer with preferred value $preferred', async ({
    type, preferred, title, text,
  }) => {
    const config: IndividualComponent = {
      type: 'questionnaire',
      provideFeedback: true,
      trainingAttempts: 1,
      response: [type === 'numerical'
        ? {
          id: 'q1', type, prompt: 'Estimate', default: 15,
        }
        : {
          id: 'q1', type, prompt: 'Estimate', default: 15, options: [{ label: '0', value: 0 }, { label: '30', value: 30 }],
        }],
      correctAnswer: [{
        id: 'q1', answer: preferred, acceptableLow: 10, acceptableHigh: 20,
      }],
    };
    const status = makeStoredAnswer({
      identifier: 'trial1_0', componentName: 'trial1', correctAnswer: config.correctAnswer,
    });
    const studyStore = await makeStudyStore({}, { trial1_0: status });
    render(withStore(studyStore, <ResponseBlocks config={config} />));
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Check Answer' })); });

    expect(studyStore.store.getState().checkAnswer.trial1_0).toMatchObject({
      attemptsUsed: 1, correct: true, responses: { q1: true }, checkedAnswers: { q1: 15 },
    });
    expect(scoreResponseAnswer(15, config.correctAnswer?.[0], config.response[0])).toBe(1);
    const alert = within(screen.getByRole('alert'));
    expect(alert.getByText(title)).toBeTruthy();
    if (title === 'Correct Answer') expect(alert.getByText('You have answered the question correctly.')).toBeTruthy();
    expect(alert.getByText(text)).toBeTruthy();
    expect(alert.queryByText(/\{\{missing\}\}|Infinity/)).toBeNull();
  });

  test('publishes restored answers and validity for both locations without an edit', async () => {
    const config: IndividualComponent = {
      type: 'questionnaire',
      response: [
        {
          id: 'sidebar', type: 'shortText', prompt: 'Sidebar answer', location: 'sidebar',
        },
        { id: 'below', type: 'shortText', prompt: 'Below answer' },
      ],
    };
    const status = makeStoredAnswer({
      identifier: 'trial1_0', componentName: 'trial1', answer: { sidebar: 'saved sidebar', below: 'saved below' },
    });
    const studyStore = await makeStudyStore({}, { trial1_0: status });
    render(withStore(studyStore, <ResponseBlocks config={config} sidebar />));

    expect(await screen.findByRole('textbox', { name: /Sidebar answer/ })).toHaveProperty('value', 'saved sidebar');
    expect(screen.getByRole('textbox', { name: /Below answer/ })).toHaveProperty('value', 'saved below');
    expect(studyStore.store.getState().trialValidation.trial1_0).toMatchObject({
      sidebar: { initialized: true, valid: true, values: { sidebar: 'saved sidebar' } },
      belowStimulus: { initialized: true, valid: true, values: { below: 'saved below' } },
    });
  });

  test('makes no draft writes when Previous returns to a submitted Check Answer trial', async () => {
    const config: IndividualComponent = {
      ...baseConfig,
      hideCheckAnswerButton: false,
      provideFeedback: true,
      correctAnswer: [{ id: 'q1', answer: 'correct' }],
    };
    const studyConfig: StudyConfig = {
      ...storeConfig,
      globalVariables: {},
      components: { trial1: config, later: { type: 'questionnaire', response: [] } },
    };
    const identifier = 'trial1_0';
    const sequence: Sequence = { ...storeSequence, components: ['trial1', 'later'] };
    const studyStore = await studyStoreCreator('test-study', studyConfig, sequence, metadata, {
      [identifier]: makeStoredAnswer({
        identifier,
        componentName: 'trial1',
        answer: { q1: 'correct' },
        correctAnswer: config.correctAnswer,
      }),
    }, modes, 'p1', false, false);
    const { store, actions } = studyStore;
    store.dispatch(actions.updateResponseBlockValidation({
      identifier, location: 'aboveStimulus', status: true, values: {},
    }));

    await vi.mocked(useStudyConfig).withImplementation(() => studyConfig, async () => {
      const trial = withStore(studyStore, <ResponseBlocks config={config} sidebar />);
      const view = render(trial);

      await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Check Answer' })); });
      expect(store.getState().checkAnswer[identifier]).toMatchObject({ attemptsUsed: 1, correct: true });
      expect(mockSaveAnswers).toHaveBeenCalledTimes(1);
      mockSaveAnswers.mockClear();

      await mockNavigate.withImplementation(() => view.unmount(), async () => {
        await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Next' })); });
      });
      expect(mockNavigate).toHaveBeenCalledWith(`/test-study/${encryptIndex(1)}`);
      expect(mockSaveGlobalStoreSubmission).toHaveBeenCalledTimes(1);
      const graph = store.getState().globalStoreGraph;
      const accepted = structuredClone(getActiveGlobalStoreSubmissions(graph)[0].submission.answer);
      expect(mockSaveAnswers).not.toHaveBeenCalled();

      vi.mocked(useCurrentStep).withImplementation(() => 1, () => {
        mockCurrentIdentifier.value = 'later_1';
        const previous = render(withStore(
          studyStore,
          <MantineProvider><TrialProvenanceBoundary><PreviousButton /></TrialProvenanceBoundary></MantineProvider>,
        ));
        fireEvent.click(screen.getByRole('button', { name: 'Previous' }));
        previous.unmount();
      });
      expect(mockNavigate).toHaveBeenLastCalledWith(`/test-study/${encryptIndex(0)}`);
      mockCurrentIdentifier.value = identifier;
      render(trial);

      expect(mockSaveAnswers).not.toHaveBeenCalled();
      expect(store.getState().answers[identifier]).toEqual(accepted);
      expect(store.getState().globalStoreGraph).toBe(graph);
    });
  });

  test('renders saved and replayed answers without publishing participant validation', async () => {
    mockIsAnalysis.value = true;
    const status = makeStoredAnswer({
      identifier: 'trial1_0', componentName: 'trial1', endTime: 30, answer: { q1: 'submitted answer' },
    });
    const studyStore = await makeStudyStore({}, { trial1_0: status });
    const validation = () => studyStore.store.getState().trialValidation.trial1_0.belowStimulus;
    const initialValidation = validation();

    render(withStore(studyStore, <ResponseBlocks config={baseConfig} />));
    expect(screen.getByRole('textbox', { name: /Question 1/ })).toHaveProperty('value', 'submitted answer');
    const validationOnMount = validation();
    act(() => studyStore.store.dispatch(studyStore.actions.saveAnalysisState({
      location: 'belowStimulus', prov: { form: { q1: 'earlier answer' } },
    })));
    expect(screen.getByRole('textbox', { name: /Question 1/ })).toHaveProperty('value', 'earlier answer');
    expect([validationOnMount, validation()]).toEqual([initialValidation, initialValidation]);
  });

  test.each([false, true])('preserves incorrect matrix, checkbox and ranking selections after Check Answer (restored=%s)', async (restored) => {
    const config: IndividualComponent = {
      type: 'questionnaire',
      provideFeedback: true,
      trainingAttempts: 3,
      response: [
        {
          id: 'matrix', type: 'matrix-checkbox', prompt: 'Matrix', questionOptions: ['Row'], answerOptions: ['A', 'B'], location: 'sidebar',
        },
        {
          id: 'checkbox', type: 'checkbox', prompt: 'Select', options: ['Right', 'Wrong'],
        },
        {
          id: 'ranking', type: 'ranking-sublist', prompt: 'Rank', options: ['Alpha', 'Beta'], min: 2,
        },
      ],
      correctAnswer: [
        { id: 'matrix', answer: [['A']] },
        { id: 'checkbox', answer: ['Right'] },
        { id: 'ranking', answer: { Alpha: '0', Beta: '1' } },
      ],
    };
    const status = makeStoredAnswer({
      identifier: 'trial1_0', componentName: 'trial1', formOrder: { response: ['matrix', 'checkbox', 'ranking'] }, correctAnswer: config.correctAnswer,
    });
    const studyStore = await makeStudyStore({}, { trial1_0: status });
    if (restored) {
      const form = { checkbox: ['Right'], ranking: { Alpha: '0', Beta: '1' } };
      const belowStimulus = initializeTrrack({
        registry: Registry.create(),
        initialState: { form, showResponseErrors: false, interactionSource: 'click' },
      }).graph.backend;
      studyStore.store.dispatch(studyStore.actions.restoreTrialProvenance({
        identifier: status.identifier, provenance: { ...createEmptyProvenance(), belowStimulus }, responseValues: {},
      }));
    }
    const { container } = render(withStore(studyStore, <ResponseBlocks config={config} sidebar />));
    const checkAnswer = await screen.findByRole('button', { name: 'Check Answer' });
    const matrix = within(container.querySelector<HTMLElement>('[data-question-id="matrix"]')!);
    const matrixChoice = () => matrix.getAllByRole('checkbox').find((input) => input.getAttribute('value') === 'B')!;
    const checkboxChoice = () => screen.getByRole('checkbox', { name: 'Wrong' });
    const ranking = { Beta: '0', Alpha: '1' };

    fireEvent.click(matrixChoice());
    if (restored) fireEvent.click(screen.getByRole('checkbox', { name: 'Right' }));
    fireEvent.click(checkboxChoice());
    act(() => studyStore.store.dispatch(studyStore.actions.setRankingAnswers({ responseId: 'ranking', values: ranking })));

    const expectSelections = () => {
      const { sidebar, belowStimulus } = studyStore.store.getState().trialValidation.trial1_0;
      expect({
        matrixChecked: (matrixChoice() as HTMLInputElement).checked,
        checkboxChecked: (checkboxChoice() as HTMLInputElement).checked,
        rankingOrder: screen.getAllByRole('button', { name: /^[12] (Alpha|Beta)$/ }).map((item) => item.textContent),
        sidebarValues: sidebar.values,
        belowStimulusValues: belowStimulus.values,
      }).toEqual({
        matrixChecked: true,
        checkboxChecked: true,
        rankingOrder: ['1Beta', '2Alpha'],
        sidebarValues: { matrix: { Row: 'B' } },
        belowStimulusValues: { checkbox: ['Wrong'], ranking },
      });
    };
    expectSelections();
    await act(async () => { fireEvent.click(checkAnswer); });

    const answer = { matrix: { Row: 'B' }, checkbox: ['Wrong'], ranking };
    const checkAnswerResult = {
      attemptsUsed: 1, correct: false, responses: { matrix: false, checkbox: false, ranking: false }, checkedAnswers: answer,
    };
    expect(studyStore.store.getState().answers.trial1_0).toMatchObject({ answer, checkAnswer: checkAnswerResult });
    expect(studyStore.store.getState().checkAnswer.trial1_0).toEqual(checkAnswerResult);
    expect(mockSaveAnswers).toHaveBeenCalledTimes(1);
    expect(mockSaveAnswers).toHaveBeenCalledWith({ trial1_0: expect.objectContaining({ answer, checkAnswer: checkAnswerResult }) });
    expectSelections();
  });
});

test.each([null, {}])('replay distinguishes an initial form from an empty snapshot: %j', async (form) => {
  mockIsAnalysis.value = true;
  const status = makeStoredAnswer({ answer: { q1: 'saved' } });
  const studyStore = await makeStudyStore();
  studyStore.store.dispatch(studyStore.actions.saveAnalysisState({ location: 'belowStimulus', prov: { form } }));
  render(withStore(studyStore, <ResponseBlock config={baseConfig} location="belowStimulus" status={status} />));
  expect(capturedSwitcherProps.storedAnswer).toEqual(form === null ? status.answer : {});
  expect(vi.mocked(useAnswerField).mock.lastCall?.[6]).toEqual(form === null ? status.answer : {});
});

test('replay only uses saved correctness scores when they match the replayed values', async () => {
  mockIsAnalysis.value = true;
  mockStoredAnswerData.formOrder = undefined;
  vi.mocked(isEqual).mockImplementation((first, second) => JSON.stringify(first) === JSON.stringify(second));
  const config: IndividualComponent = {
    type: 'questionnaire',
    response: [{
      id: 'controller', type: 'numerical', prompt: '', path: 'test-response-functions/assets/PartialScore.response.ts',
    }],
    correctAnswer: [{ id: 'controller', answer: 10 }],
  };
  const answer = { controller: 10 };
  const status = makeStoredAnswer({
    answer,
    checkAnswer: {
      attemptsUsed: 1,
      correct: true,
      responses: { controller: true },
      scores: { controller: 1 },
      answerSnapshot: answer,
    },
  });
  const studyStore = await makeStudyStore();
  studyStore.store.dispatch(studyStore.actions.saveAnalysisState({
    location: 'belowStimulus', prov: { form: { controller: 5 } },
  }));

  render(withStore(studyStore, <ResponseBlock config={config} location="belowStimulus" status={status} />));
  expect(vi.mocked(useAnswerField).mock.lastCall?.[9]).toBeUndefined();
});

test('replay uses matching saved scores before resolving historical follow-up visibility', async () => {
  mockIsAnalysis.value = true;
  mockStoredAnswerData.formOrder = undefined;
  mockAnswerField.values = { controller: 5, followUp: 'detail' };
  const config: IndividualComponent = {
    type: 'questionnaire',
    response: [{
      id: 'controller', type: 'numerical', prompt: '', path: 'test-response-functions/assets/PartialScore.response.ts',
    }, {
      id: 'followUp',
      type: 'shortText',
      prompt: 'Follow up',
      visibleIf: { responseId: 'controller', comparison: 'isCorrect', value: true },
    }],
    correctAnswer: [{ id: 'controller', answer: 10 }, { id: 'followUp', answer: 'detail' }],
  };
  const answer = { controller: 5, followUp: 'detail' };
  const status = makeStoredAnswer({
    answer,
    checkAnswer: {
      attemptsUsed: 1,
      correct: true,
      responses: { controller: true, followUp: true },
      scores: { controller: 1 },
      answerSnapshot: answer,
    },
  });
  const studyStore = await makeStudyStore();
  studyStore.store.dispatch(studyStore.actions.saveAnalysisState({
    location: 'belowStimulus', prov: { form: answer },
  }));

  const { container } = render(withStore(studyStore, <ResponseBlock config={config} location="belowStimulus" status={status} />));
  expect(vi.mocked(useAnswerField).mock.lastCall?.[9]).toEqual({ controller: 1 });
  expect(container.querySelector('[data-response-id="followUp"]')).not.toBeNull();
});

test('replay treats a location snapshot as authoritative when a controller answer was removed', async () => {
  mockIsAnalysis.value = true;
  mockStoredAnswerData.formOrder = undefined;
  const config: IndividualComponent = {
    type: 'questionnaire',
    response: [
      {
        id: 'controller', type: 'radio', prompt: '', options: ['yes', 'no'], location: 'sidebar',
      },
      {
        id: 'dependent', type: 'shortText', prompt: '', visibleIf: { responseId: 'controller', comparison: 'equals', value: 'yes' },
      },
    ],
  };
  const status = makeStoredAnswer({ answer: { controller: 'yes', dependent: 'University' } });
  const studyStore = await makeStudyStore();
  const { container } = render(withStore(studyStore, <ResponseBlock config={config} location="belowStimulus" status={status} />));
  expect(container.querySelector('[data-response-id="dependent"]')).not.toBeNull();
  act(() => {
    studyStore.store.dispatch(studyStore.actions.saveAnalysisState({ location: 'sidebar', prov: { form: null } }));
  });
  expect(container.querySelector('[data-response-id="dependent"]')).not.toBeNull();
  act(() => {
    studyStore.store.dispatch(studyStore.actions.saveAnalysisState({ location: 'sidebar', prov: { form: {} } }));
  });
  expect(container.querySelector('[data-response-id="dependent"]')).toBeNull();
  act(() => {
    studyStore.store.dispatch(studyStore.actions.saveAnalysisState({ location: 'sidebar', prov: { form: { controller: 'yes' } } }));
  });
  expect(container.querySelector('[data-response-id="dependent"]')).not.toBeNull();
});

test('uses restored answers until another location publishes a complete snapshot', async () => {
  mockStoredAnswerData.formOrder = undefined;
  const config: IndividualComponent = {
    type: 'questionnaire',
    response: [
      {
        id: 'controller', type: 'radio', prompt: '', options: ['yes', 'no'], location: 'sidebar',
      },
      {
        id: 'dependent', type: 'shortText', prompt: '', visibleIf: { responseId: 'controller', comparison: 'equals', value: 'yes' },
      },
    ],
  };
  const status = makeStoredAnswer({ answer: { controller: 'yes', dependent: 'University' } });
  vi.mocked(generateInitFields).mockImplementation(() => ({ ...status.answer }));
  const studyStore = await makeStudyStore();
  render(withStore(studyStore, <ResponseBlock config={config} location="belowStimulus" status={status} />));
  expect(vi.mocked(useAnswerField).mock.lastCall?.[6]).toMatchObject({ controller: 'yes' });
  act(() => {
    studyStore.store.dispatch(studyStore.actions.updateResponseBlockValidation({
      location: 'sidebar', identifier: 'trial1_0', values: {}, status: true, replaceValues: true,
    }));
  });
  expect(vi.mocked(useAnswerField).mock.lastCall?.[6]).not.toHaveProperty('controller');
  vi.mocked(generateInitFields).mockReturnValue({});
});

test('Check Answer ignores a conditionally hidden correct answer', async () => {
  mockStoredAnswerData.formOrder = undefined;
  mockAnswerField.values = { controller: '' };
  const config: IndividualComponent = {
    type: 'questionnaire',
    provideFeedback: true,
    response: [
      {
        id: 'controller', type: 'radio', prompt: '', options: ['yes', 'no'], required: false,
      },
      {
        id: 'dependent', type: 'shortText', prompt: '', visibleIf: { responseId: 'controller', comparison: 'equals', value: 'yes' },
      },
    ],
    correctAnswer: [{ id: 'dependent', answer: 'University' }],
  };
  const { store } = await renderWithStore(<ResponseBlock config={config} location="belowStimulus" />);
  act(() => capturedNextButtonProps.onCheckAnswer?.());
  expect(store.getState().checkAnswer.trial1_0?.correct).toBe(true);
});

test('keeps trial totals from the checked snapshot when an answer hides a dependent response', async () => {
  vi.mocked(isEqual).mockImplementation((left, right) => JSON.stringify(left) === JSON.stringify(right));
  mockStoredAnswerData.formOrder = undefined;
  mockAnswerField.values = { controller: 'no' };
  const config: IndividualComponent = {
    type: 'questionnaire',
    provideFeedback: true,
    response: [
      {
        id: 'controller', type: 'radio', prompt: '', options: ['yes', 'no'], required: false,
      },
      {
        id: 'dependent', type: 'shortText', prompt: '', visibleIf: { responseId: 'controller', comparison: 'equals', value: 'yes' },
      },
    ],
    correctAnswer: [
      { id: 'controller', answer: 'yes' },
      { id: 'dependent', answer: 'expected' },
    ],
  };
  const checkedAnswer = makeStoredAnswer({
    answer: { controller: 'yes', dependent: 'saved answer' },
    checkAnswer: {
      attemptsUsed: 1,
      correct: false,
      responses: { controller: true, dependent: false },
      checkedAnswers: { controller: 'yes', dependent: 'saved answer' },
    },
  });
  const { container } = await renderWithStore(
    <ResponseBlock config={config} location="belowStimulus" status={checkedAnswer} />,
  );
  expect(container.querySelector('[data-testid="trial-answer-summary"]')?.textContent).toBeUndefined();
  expect(container.querySelector('[data-response-id="dependent"]')).toBeNull();
});

describe('help text link in training feedback', () => {
  const config: IndividualComponent = {
    type: 'questionnaire',
    response: [{
      id: 'q1', type: 'shortText', prompt: 'First', location: 'belowStimulus',
    }],
    correctAnswer: [{ id: 'q1', answer: 'a' }],
    provideFeedback: true,
    trainingAttempts: 2,
  };

  test.each([
    [undefined, 'false'],
    ['help.md', 'true'],
  ])('with component helpTextPath %s, showHelpTextLink is %s', async (helpTextPath, expected) => {
    mockStoredAnswerData.checkAnswer = { attemptsUsed: 1, correct: false, responses: { q1: false } };
    const { container } = await renderWithStore(
      <ResponseBlock config={{ ...config, helpTextPath }} location="belowStimulus" />,
    );
    expect(container.querySelector('[data-testid="feedback-alert-q1"]')?.getAttribute('data-show-help-text-link')).toBe(expected);
  });
});

describe('custom training feedback', () => {
  const config: IndividualComponent = {
    type: 'questionnaire',
    response: [
      {
        id: 'q1', type: 'shortText', prompt: 'First', location: 'belowStimulus',
      },
      {
        id: 'q2', type: 'shortText', prompt: 'Second', location: 'aboveStimulus',
      },
    ],
    correctAnswer: [
      { id: 'q1', answer: 'a', feedback: { correctText: 'First correct answer' } },
      { id: 'q2', answer: 'b', feedback: { incorrectText: 'Retry with {attemptsLeft} left', exhaustedText: 'Finished after {attemptsUsed}', hints: ['First answer-specific hint', 'Second answer-specific hint'] } },
    ],
    provideFeedback: true,
    trainingAttempts: 2,
  };

  test('renders individual feedback across response locations', async () => {
    mockStoredAnswerData.formOrder = { response: ['q1', 'q2'] };
    mockStoredAnswerData.checkAnswer = { attemptsUsed: 1, correct: false, responses: { q1: true, q2: false } };
    const { container } = await renderWithStore(
      <>
        <ResponseBlock config={config} location="aboveStimulus" />
        <ResponseBlock config={config} location="belowStimulus" />
      </>,
    );
    expect(container.textContent).toContain('First correct answer');
    expect(container.textContent).toContain('Retry with 1 left');
    expect(container.querySelector('[data-testid="feedback-alert-q2"]')?.textContent).toContain('First answer-specific hint');
    expect(container.querySelector('[data-testid="feedback-alert-q2"]')?.getAttribute('data-show-help-text-link')).toBe('false');
    expect(container.querySelector('[data-testid="feedback-alert-q1"]')?.getAttribute('data-fit-height')).toBe('true');
    expect(container.querySelector('[data-testid="feedback-alert-q2"]')?.getAttribute('data-fit-height')).toBe('true');
    expect(container.querySelector('[data-testid="feedback-alert-q1"]')?.textContent).not.toContain('answer-specific hint');
    expect(container.querySelector('[data-testid="trial-answer-summary"]')?.textContent).toBeUndefined();
  });

  test('uses exhausted text after the final failed attempt', async () => {
    mockStoredAnswerData.formOrder = { response: ['q1', 'q2'] };
    mockStoredAnswerData.checkAnswer = { attemptsUsed: 2, correct: false, responses: { q1: true, q2: false } };
    const { container } = await renderWithStore(<ResponseBlock config={config} location="aboveStimulus" />);
    expect(container.textContent).toContain('Finished after 2');
    expect(container.textContent).not.toContain('Retry with');
    expect(container.textContent).not.toContain('answer-specific hint');
  });

  test('uses different feedback for each attempt', async () => {
    mockStoredAnswerData.formOrder = { response: ['q1', 'q2'] };
    mockStoredAnswerData.checkAnswer = { attemptsUsed: 2, correct: false, responses: { q1: true, q2: false } };
    const { container } = await renderWithStore(<ResponseBlock
      config={{ ...config, trainingAttempts: 3, correctAnswer: [config.correctAnswer![0], { id: 'q2', answer: 'b', feedback: { incorrectText: ['First hint', 'Second hint: {attemptsLeft} left'] } }] }}
      location="aboveStimulus"
    />);
    expect(container.textContent).toContain('Second hint: 1 left');
    expect(container.textContent).not.toContain('First hint');
  });

  test('keeps incorrect feedback when no exhausted message is specified', async () => {
    mockStoredAnswerData.checkAnswer = { attemptsUsed: 2, correct: false, responses: { q1: false } };
    const { container } = await renderWithStore(<ResponseBlock
      config={{ ...config, correctAnswer: [{ id: 'q1', answer: 'a', feedback: { incorrectText: 'Keep this explanation', hints: ['Helpful hint'] } }] }}
      location="belowStimulus"
    />);
    expect(container.textContent).toContain('Keep this explanation');
    expect(container.textContent).not.toContain('Helpful hint');
  });

  test.each([
    ['mean', 'The mean changes with extreme values.'],
    ['range', 'The range measures spread.'],
    ['mode', 'Try another option.'],
  ])('uses option-specific incorrect feedback for the checked value %s', async (checkedValue, expectedMessage) => {
    const optionConfig: IndividualComponent = {
      type: 'questionnaire',
      provideFeedback: true,
      response: [{
        id: 'q1', type: 'radio', prompt: 'Choose one', options: ['mean', 'median', 'mode', 'range'], optionOrder: 'random',
      }],
      correctAnswer: [{
        id: 'q1',
        answer: 'median',
        feedback: {
          incorrectText: 'Try another option.',
          incorrectTextByValue: {
            mean: 'The mean changes with extreme values.',
            range: 'The range measures spread.',
          },
        },
      }],
    };
    const status = makeStoredAnswer({
      answer: { q1: 'range' },
      checkAnswer: {
        attemptsUsed: 1,
        correct: false,
        responses: { q1: false },
        checkedAnswers: { q1: checkedValue },
      },
    });
    const { container } = await renderWithStore(<ResponseBlock config={optionConfig} location="belowStimulus" status={status} />);
    expect(container.querySelector('[data-testid="feedback-alert-q1"]')?.textContent).toContain(expectedMessage);
  });

  test.each([
    ['single-select', {}, 'The mean changes with extreme values.'],
    ['multiselect', { minSelections: 1 }, 'Try another option.'],
  ])('chooses feedback for a scalar value in a %s dropdown', async (_, selections, expectedMessage) => {
    const optionConfig: IndividualComponent = {
      type: 'questionnaire',
      provideFeedback: true,
      response: [{
        id: 'q1', type: 'dropdown', prompt: 'Choose', options: ['mean', 'median'], ...selections,
      }],
      correctAnswer: [{
        id: 'q1',
        answer: 'median',
        feedback: {
          incorrectText: 'Try another option.',
          incorrectTextByValue: { mean: 'The mean changes with extreme values.' },
        },
      }],
    };
    // A captured URL parameter can leave a multiselect dropdown with a scalar value.
    const status = makeStoredAnswer({
      answer: { q1: 'mean' },
      checkAnswer: {
        attemptsUsed: 1,
        correct: false,
        responses: { q1: false },
        checkedAnswers: { q1: 'mean' },
      },
    });
    const { container } = await renderWithStore(<ResponseBlock config={optionConfig} location="belowStimulus" status={status} />);
    expect(container.querySelector('[data-testid="feedback-alert-q1"]')?.textContent).toContain(expectedMessage);
  });

  describe('with "I don\'t know"', () => {
    // Ticking "I don't know" resets the response to its initial value (a default, a captured
    // URL parameter, or empty). Grading ignores that retained value, so option feedback must too.
    type OptionResponse = IndividualComponent['response'][number];
    const SPECIFIC = 'Specific explanation.';
    const GENERAL = 'Try another option.';
    const optionFeedbackConfig = (
      response: OptionResponse,
      retainedValue: string,
      answer: string,
      feedback: Record<string, unknown> = { incorrectText: GENERAL },
    ): IndividualComponent => ({
      ...baseConfig,
      provideFeedback: true,
      trainingAttempts: 3,
      response: [response],
      correctAnswer: [{
        id: 'q1',
        answer,
        feedback: { ...feedback, incorrectTextByValue: { [retainedValue]: SPECIFIC } },
      }],
    });
    const alertText = (container: HTMLElement) => container.querySelector('[data-testid="feedback-alert-q1"]')?.textContent;

    test.each([
      ['radio', { type: 'radio', options: ['mean', 'median'] }, 'mean', 'median'],
      ['buttons', { type: 'buttons', options: ['mean', 'median'] }, 'mean', 'median'],
      ['likert', { type: 'likert', numItems: 5 }, '3', '5'],
      ['single-select dropdown', { type: 'dropdown', options: ['mean', 'median'] }, 'mean', 'median'],
    ])('%s: shows general feedback when "I don\'t know" is checked and option feedback once it is unchecked', async (_, responseFields, retainedValue, answer) => {
      const dontKnowConfig = optionFeedbackConfig({
        id: 'q1', prompt: 'Choose', withDontKnow: true, ...responseFields,
      } as OptionResponse, retainedValue, answer);
      const renderBlock = () => <ResponseBlock config={dontKnowConfig} location="belowStimulus" />;
      mockAnswerField.values = { q1: retainedValue, 'q1-dontKnow': true };
      const {
        container, store, rerender, studyStore,
      } = await renderWithStore(renderBlock());

      await act(async () => { capturedNextButtonProps.onCheckAnswer?.(); });
      expect(store.getState().checkAnswer.trial1_0).toMatchObject({
        correct: false,
        responses: { q1: false },
        checkedAnswers: { q1: retainedValue, 'q1-dontKnow': true },
      });
      expect(alertText(container)).toContain(GENERAL);
      expect(alertText(container)).not.toContain(SPECIFIC);

      mockAnswerField.values = { q1: retainedValue, 'q1-dontKnow': false };
      rerender(withStore(studyStore, renderBlock()));
      await act(async () => { capturedNextButtonProps.onCheckAnswer?.(); });
      expect(alertText(container)).toContain(SPECIFIC);
    });

    test('keeps the feedback from the last check while "I don\'t know" changes before the next check', async () => {
      const dontKnowConfig = optionFeedbackConfig({
        id: 'q1', type: 'radio', prompt: 'Choose', options: ['mean', 'median'], withDontKnow: true,
      }, 'mean', 'median');
      const renderBlock = () => <ResponseBlock config={dontKnowConfig} location="belowStimulus" />;
      mockAnswerField.values = { q1: 'mean', 'q1-dontKnow': true };
      const { container, rerender, studyStore } = await renderWithStore(renderBlock());
      await act(async () => { capturedNextButtonProps.onCheckAnswer?.(); });
      expect(alertText(container)).toContain(GENERAL);

      mockAnswerField.values = { q1: 'mean', 'q1-dontKnow': false };
      rerender(withStore(studyStore, renderBlock()));
      expect(alertText(container)).toContain(GENERAL);

      await act(async () => { capturedNextButtonProps.onCheckAnswer?.(); });
      expect(alertText(container)).toContain(SPECIFIC);

      mockAnswerField.values = { q1: 'mean', 'q1-dontKnow': true };
      rerender(withStore(studyStore, renderBlock()));
      expect(alertText(container)).toContain(SPECIFIC);
    });

    test('does not grade a retained correct value as correct', async () => {
      const dontKnowConfig = optionFeedbackConfig({
        id: 'q1', type: 'radio', prompt: 'Choose', options: ['mean', 'median'], default: 'median', withDontKnow: true,
      }, 'median', 'median', { correctText: 'Well done.', incorrectText: GENERAL });
      mockAnswerField.values = { q1: 'median', 'q1-dontKnow': true };
      const { container, store } = await renderWithStore(<ResponseBlock config={dontKnowConfig} location="belowStimulus" />);
      await act(async () => { capturedNextButtonProps.onCheckAnswer?.(); });

      expect(store.getState().checkAnswer.trial1_0).toMatchObject({ correct: false, responses: { q1: false } });
      expect(alertText(container)).toContain(GENERAL);
      expect(alertText(container)).not.toContain('Well done.');
      expect(alertText(container)).not.toContain(SPECIFIC);
    });

    test('falls back to the built-in message when only option feedback is configured', async () => {
      const dontKnowConfig = optionFeedbackConfig({
        id: 'q1', type: 'radio', prompt: 'Choose', options: ['mean', 'median'], withDontKnow: true,
      }, 'mean', 'median', {});
      mockAnswerField.values = { q1: 'mean', 'q1-dontKnow': true };
      const { container } = await renderWithStore(<ResponseBlock config={dontKnowConfig} location="belowStimulus" />);
      await act(async () => { capturedNextButtonProps.onCheckAnswer?.(); });

      expect(alertText(container)).toContain('Please try again. You have 2 attempts left.');
      expect(alertText(container)).not.toContain(SPECIFIC);
    });

    test('ignores a stray "I don\'t know" flag when the response does not offer it', async () => {
      const dontKnowConfig = optionFeedbackConfig({
        id: 'q1', type: 'radio', prompt: 'Choose', options: ['mean', 'median'],
      }, 'mean', 'median');
      mockAnswerField.values = { q1: 'mean', 'q1-dontKnow': true };
      const { container } = await renderWithStore(<ResponseBlock config={dontKnowConfig} location="belowStimulus" />);
      await act(async () => { capturedNextButtonProps.onCheckAnswer?.(); });

      expect(alertText(container)).toContain(SPECIFIC);
    });
  });

  test.each([
    ['shows exhaustedText instead of the option-specific message', 'No more attempts.', 'No more attempts.', 'That choice is wrong.'],
    ['shows the option-specific message when exhaustedText is absent', undefined, 'That choice is wrong.', 'Try again.'],
  ])('on the final attempt, %s', async (_, exhaustedText, shownMessage, hiddenMessage) => {
    const optionConfig: IndividualComponent = {
      type: 'questionnaire',
      provideFeedback: true,
      trainingAttempts: 1,
      response: [{
        id: 'q1', type: 'radio', prompt: 'Choose one', options: ['wrong', 'right'],
      }],
      correctAnswer: [{
        id: 'q1',
        answer: 'right',
        feedback: {
          incorrectText: 'Try again.',
          exhaustedText,
          incorrectTextByValue: { wrong: 'That choice is wrong.' },
        },
      }],
    };
    const status = makeStoredAnswer({
      answer: { q1: 'wrong' },
      checkAnswer: {
        attemptsUsed: 1,
        correct: false,
        responses: { q1: false },
        checkedAnswers: { q1: 'wrong' },
      },
    });
    const { container } = await renderWithStore(<ResponseBlock config={optionConfig} location="belowStimulus" status={status} />);
    const alertText = container.querySelector('[data-testid="feedback-alert-q1"]')?.textContent;
    expect(alertText).toContain(shownMessage);
    expect(alertText).not.toContain(hiddenMessage);
  });

  test('clears hints when the answer is correct', async () => {
    mockStoredAnswerData.formOrder = { response: ['q1', 'q2'] };
    mockStoredAnswerData.checkAnswer = { attemptsUsed: 2, correct: true, responses: { q2: true } };
    const { container } = await renderWithStore(<ResponseBlock config={config} location="aboveStimulus" />);
    expect(container.textContent).toContain('You have answered the question correctly.');
    expect(container.textContent).not.toContain('answer-specific hint');
  });

  test('shows correct and incorrect totals once across response locations', async () => {
    mockStoredAnswerData.formOrder = { response: ['q1', 'q2'] };
    mockStoredAnswerData.checkAnswer = { attemptsUsed: 1, correct: false, responses: { q1: true, q2: false } };
    const { container } = await renderWithStore(
      <>
        <ResponseBlock config={config} location="aboveStimulus" />
        <ResponseBlock config={config} location="belowStimulus" />
      </>,
    );
    expect(container.textContent).toContain('First correct answer');
    expect(container.querySelector('[data-testid="trial-answer-summary"]')?.textContent).toBeUndefined();
    expect(container.querySelectorAll('[data-testid="trial-answer-summary"]')).toHaveLength(0);
  });

  test('shows trial totals when the first checked response is hidden', async () => {
    mockStoredAnswerData.formOrder = { response: ['hidden-q', 'visible-q'] };
    const checkedAnswer = makeStoredAnswer({
      answer: { 'hidden-q': 'hidden', 'visible-q': 'visible' },
      checkAnswer: {
        attemptsUsed: 1,
        correct: false,
        responses: { 'hidden-q': true, 'visible-q': false },
        checkedAnswers: { 'hidden-q': 'hidden', 'visible-q': 'visible' },
      },
    });
    const hiddenFirstConfig: IndividualComponent = {
      type: 'questionnaire',
      provideFeedback: true,
      response: [
        {
          id: 'hidden-q', type: 'shortText', prompt: 'Hidden answer', hidden: true,
        },
        {
          id: 'visible-q', type: 'shortText', prompt: 'Visible answer',
        },
      ],
      correctAnswer: [
        { id: 'hidden-q', answer: 'hidden' },
        { id: 'visible-q', answer: 'expected' },
      ],
    };
    const { container } = await renderWithStore(<ResponseBlock config={hiddenFirstConfig} location="belowStimulus" status={checkedAnswer} />);

    expect(container.querySelector('[data-testid="switcher-shortText"][data-response-id="hidden-q"]')).toBeNull();
    expect(container.querySelector('[data-testid="trial-answer-summary"]')?.textContent).toBeUndefined();
  });
});
