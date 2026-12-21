import { renderToStaticMarkup } from 'react-dom/server';
import { createContext, useLayoutEffect } from 'react';
import { act, cleanup, render } from '@testing-library/react';
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  test,
  vi,
} from 'vitest';
import { useNextStep } from '../useNextStep';
import type { WindowEventsRef } from '../useWindowEvents';
import { useWindowVisibilityTracking } from '../useWindowVisibilityTracking';
import { getOverviewStats } from '../../../analysis/individualStudy/summary/utils';
import { getReplayIntervals } from '../../../components/audioAnalysis/replayIntervals';
import { getTableData } from '../../../components/downloader/DownloadTidy';
import { StartupPreviewProvider } from '../../../components/StartupContext';
import type { StoredAnswer } from '../../types';
import {
  makeParticipant, makeStorageEngine, makeStoredAnswer, makeStudyConfig,
} from '../../../tests/utils';
import { getBrowsedAwayIntervals } from '../../../utils/browsedAway';
import { getCleanedDuration } from '../../../utils/getCleanedDuration';

const mockNavigate = vi.fn();
const mockShowNotification = vi.fn();
const mockSaveAnswers = vi.fn();
const mockSaveProvenance = vi.fn(() => Promise.resolve());
const mockSaveTrialAnswer = vi.fn((payload) => ({ type: 'saveTrialAnswer', payload }));
const mockSetReactiveAnswers = vi.fn((payload) => ({ type: 'setReactiveAnswers', payload }));
const mockSetMatrixAnswersCheckbox = vi.fn((payload) => ({ type: 'setMatrixAnswersCheckbox', payload }));
const mockSetMatrixAnswersRadio = vi.fn((payload) => ({ type: 'setMatrixAnswersRadio', payload }));
const mockSetRankingAnswers = vi.fn((payload) => ({ type: 'setRankingAnswers', payload }));
const mockSetAlertModal = vi.fn((payload) => ({ type: 'setAlertModal', payload }));
const mockWindowEvents: WindowEventsRef = { current: [] };
let mockCurrentStep = 0;
let mockClickedPrevious = false;

let mockStoredAnswer: StoredAnswer;

let mockAnswers: Record<string, StoredAnswer>;
let capturedGoToNextStep: ((collectData?: boolean) => Promise<void>) | undefined;
let mockSequence: {
  id: string;
  orderPath: string;
  order: 'fixed';
  components: string[];
  skip: unknown[];
};
let mockFlatSequence: string[];
let mockStudyConfig: {
  components: Record<string, unknown>;
};
let mockTrialValidation: Record<string, unknown>;
let capturedIsNextDisabled: boolean | undefined;
let capturedVisitStartedAt: number | undefined;

const mockDispatch = vi.fn((action) => {
  if (action.type === 'saveTrialAnswer') {
    mockStoredAnswer.endTime = action.payload.endTime;
    mockAnswers = {
      ...mockAnswers,
      [action.payload.identifier]: action.payload,
    };
  }
});

vi.mock('react-router', () => ({
  useNavigate: () => mockNavigate,
  useParams: () => ({ funcIndex: undefined }),
}));

const getMockState = () => ({
  trialValidation: mockTrialValidation,
  sequence: mockSequence,
  answers: mockAnswers,
  modes: { dataCollectionEnabled: true },
  clickedPrevious: mockClickedPrevious,
  responseSubmitAttempted: { intro_0: true },
  checkAnswer: {},
});

vi.mock('../../store', async (importOriginal) => ({
  ...(await importOriginal() as object),
  StudyStoreContext: createContext({ store: { getState: () => getMockState() } }),
  useStoreSelector: (selector: (state: Record<string, unknown>) => unknown) => selector(getMockState()),
  useStoreActions: () => ({
    saveTrialAnswer: mockSaveTrialAnswer,
    setReactiveAnswers: mockSetReactiveAnswers,
    setMatrixAnswersRadio: mockSetMatrixAnswersRadio,
    setMatrixAnswersCheckbox: mockSetMatrixAnswersCheckbox,
    setRankingAnswers: mockSetRankingAnswers,
    setAlertModal: mockSetAlertModal,
  }),
  useStoreDispatch: () => mockDispatch,
  useAreResponsesValid: () => true,
  useFlatSequence: () => mockFlatSequence,
}));

vi.mock('../../../routes/utils', () => ({
  useCurrentIdentifier: () => `intro_${mockCurrentStep}`,
  useCurrentStep: () => mockCurrentStep,
  useStudyId: () => 'study-1',
}));

vi.mock('../../../storage/storageEngineHooks', () => ({
  useStorageEngine: () => ({
    storageEngine: {
      saveAnswers: mockSaveAnswers,
      saveProvenance: mockSaveProvenance,
    },
  }),
}));

vi.mock('../useStoredAnswer', () => ({
  useStoredAnswer: () => mockStoredAnswer,
}));

vi.mock('../useWindowEvents', () => ({
  useWindowEvents: () => mockWindowEvents,
}));

vi.mock('../useGlobalStore', () => ({ useGlobalStore: () => ({}) }));

vi.mock('../useStudyConfig', () => ({
  useStudyConfig: () => mockStudyConfig,
}));

vi.mock('../useIsAnalysis', () => ({
  useIsAnalysis: () => false,
}));

vi.mock('../../../utils/encryptDecryptIndex', () => ({
  encryptIndex: (value: number) => String(value),
  decryptIndex: (value: string) => Number(value),
}));

vi.mock('../../../utils/notifications', () => ({
  showNotification: (...args: unknown[]) => mockShowNotification(...args),
}));

function HookHarness() {
  const { goToNextStep, isNextDisabled, visitStartedAt } = useNextStep();
  capturedGoToNextStep = goToNextStep;
  capturedIsNextDisabled = isNextDisabled;
  capturedVisitStartedAt = visitStartedAt;
  return null;
}

function VisibilityHarness({ beforeVisibilitySubscription }: { beforeVisibilitySubscription?: () => void } = {}) {
  useWindowVisibilityTracking(mockWindowEvents);
  useLayoutEffect(() => beforeVisibilitySubscription?.(), [beforeVisibilitySubscription]);
  return <HookHarness />;
}

describe('useNextStep', () => {
  beforeEach(() => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    mockNavigate.mockReset();
    mockShowNotification.mockReset();
    mockSaveAnswers.mockReset().mockResolvedValue(undefined);
    mockSaveProvenance.mockClear();
    mockSaveTrialAnswer.mockClear();
    mockSetReactiveAnswers.mockClear();
    mockSetMatrixAnswersCheckbox.mockClear();
    mockSetMatrixAnswersRadio.mockClear();
    mockSetRankingAnswers.mockClear();
    mockSetAlertModal.mockClear();
    mockDispatch.mockClear();
    mockWindowEvents.current = [];
    mockCurrentStep = 0;
    mockClickedPrevious = false;
    mockAnswers = {};
    mockTrialValidation = {
      intro_0: {
        aboveStimulus: { valid: false, values: {} },
        belowStimulus: { valid: false, values: { response: 'saved-answer' } },
        sidebar: { valid: false, values: {} },
        stimulus: { valid: true, values: {} },
        provenanceGraph: {
          aboveStimulus: undefined,
          belowStimulus: undefined,
          stimulus: undefined,
          sidebar: undefined,
        },
      },
    };
    mockSequence = {
      id: 'root',
      orderPath: 'root',
      order: 'fixed',
      components: ['intro'],
      skip: [],
    };
    mockFlatSequence = ['intro'];
    mockStudyConfig = {
      components: {
        intro: {},
      },
    };
    mockStoredAnswer = {
      answer: {},
      componentName: 'intro',
      identifier: 'intro_0',
      trialOrder: '0',
      incorrectAnswers: {},
      startTime: 0,
      endTime: -1,
      windowEvents: [],
      timedOut: false,
      helpButtonClickedCount: 0,
      parameters: {},
      correctAnswer: [],
      optionOrders: {},
      questionOrders: {},
      responseSubmitAttempted: false,
    };
    capturedGoToNextStep = undefined;
    capturedIsNextDisabled = undefined;
    capturedVisitStartedAt = undefined;

    vi.stubGlobal('window', {
      location: { pathname: '/', search: '' },
    });
  });

  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  test.each([
    { stateAtSubscription: 'visible', hiddenUntil: 1100, cleanedDuration: 9900 },
    { stateAtSubscription: 'hidden', hiddenUntil: 11000, cleanedDuration: 0 },
  ])('bounds a hidden mount when the listener starts $stateAtSubscription', async ({ stateAtSubscription, hiddenUntil, cleanedDuration }) => {
    vi.unstubAllGlobals();
    vi.useFakeTimers();
    vi.setSystemTime(1000);
    const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');

    const updateVisibilityBeforeSubscription = () => {
      vi.setSystemTime(1100);
      if (stateAtSubscription === 'visible') {
        visibility.mockReturnValue('visible');
        document.dispatchEvent(new Event('visibilitychange'));
      }
    };
    render(<VisibilityHarness beforeVisibilitySubscription={updateVisibilityBeforeSubscription} />);

    vi.setSystemTime(11000);
    await act(async () => capturedGoToNextStep!(false));

    const [[saved]] = mockSaveTrialAnswer.mock.calls;
    expect(getBrowsedAwayIntervals(saved)).toEqual([{ start: 1000, end: hiddenUntil }]);
    expect(getCleanedDuration(saved)).toBe(cleanedDuration);
    expect(saved.windowEvents.filter((event: [number, string]) => event[1] === 'visibility')).toEqual([]);
  });

  test('saves visibility across consecutive timed-out trials without a transition in the middle trial', async () => {
    vi.unstubAllGlobals();
    vi.useFakeTimers();
    const start = 1000;
    vi.setSystemTime(start);
    const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible');
    mockSequence.components = ['intro', 'intro', 'intro'];
    mockFlatSequence = mockSequence.components;
    const { rerender } = render(<VisibilityHarness />);

    const changeVisibility = (offset: number, state: DocumentVisibilityState) => {
      vi.setSystemTime(start + offset);
      visibility.mockReturnValue(state);
      document.dispatchEvent(new Event('visibilitychange'));
    };
    const timeOutTrial = async (trial: number) => {
      vi.setSystemTime(start + (trial + 1) * 10000);
      await act(async () => capturedGoToNextStep!(false));
      expect(mockNavigate).toHaveBeenLastCalledWith(`/study-1/${trial + 1}`);
      expect(mockWindowEvents.current).toEqual([]);
      mockCurrentStep = trial + 1;
      mockStoredAnswer = {
        ...mockStoredAnswer, identifier: `intro_${mockCurrentStep}`, trialOrder: String(mockCurrentStep), endTime: -1,
      };
      rerender(<VisibilityHarness />);
    };

    changeVisibility(6000, 'hidden');
    await timeOutTrial(0);
    await timeOutTrial(1);
    changeVisibility(22000, 'visible');
    await timeOutTrial(2);

    const saved = mockSaveTrialAnswer.mock.calls.map(([answer]) => answer);
    expect(saved.map(getCleanedDuration)).toEqual([6000, 0, 8000]);
    expect(saved.map(getBrowsedAwayIntervals)).toEqual([
      [{ start: start + 6000, end: start + 10000 }],
      [{ start: start + 10000, end: start + 20000 }],
      [{ start: start + 20000, end: start + 22000 }],
    ]);
  });

  test.each([false, true])('bounds hidden time across a visible Previous revisit (additional tab switches on B: %s)', async (switchesAgainOnB) => {
    vi.unstubAllGlobals();
    vi.useFakeTimers();
    const start = 1000;
    vi.setSystemTime(start);
    const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible');
    mockSequence.components = ['intro', 'intro'];
    mockFlatSequence = mockSequence.components;
    const { rerender } = render(<VisibilityHarness />);

    const changeVisibility = (offset: number, state: DocumentVisibilityState) => {
      vi.setSystemTime(start + offset);
      visibility.mockReturnValue(state);
      document.dispatchEvent(new Event('visibilitychange'));
    };

    changeVisibility(6000, 'hidden');
    vi.setSystemTime(start + 10000);
    await act(async () => capturedGoToNextStep!(false));
    expect(mockNavigate).toHaveBeenLastCalledWith('/study-1/1');

    mockCurrentStep = 1;
    mockStoredAnswer = makeStoredAnswer({ identifier: 'intro_1', trialOrder: '1', componentName: 'intro' });
    rerender(<VisibilityHarness />);
    changeVisibility(15000, 'visible');
    if (switchesAgainOnB) {
      changeVisibility(16000, 'hidden');
      changeVisibility(18000, 'visible');
    }

    vi.setSystemTime(start + 20000);
    mockCurrentStep = 0;
    mockClickedPrevious = true;
    mockStoredAnswer = mockAnswers.intro_0;
    rerender(<VisibilityHarness />);
    vi.setSystemTime(start + 30000);
    await act(async () => capturedGoToNextStep!());

    const saved = mockAnswers.intro_0;
    expect(mockSaveAnswers).toHaveBeenCalledTimes(2);
    expect(mockSaveAnswers).toHaveBeenLastCalledWith({ intro_0: saved });
    expect(saved).toMatchObject({ startTime: start, endTime: start + 30000, timedOut: false });
    expect(getBrowsedAwayIntervals(saved)).toEqual([{ start: start + 6000, end: start + 10000 }]);
    expect(getReplayIntervals(saved)).toEqual([{ kind: 'browsedAway', start: 6000, end: 10000 }]);

    const participant = makeParticipant({ answers: { intro_0: saved } });
    const studyConfig = makeStudyConfig({ components: { intro: { type: 'questionnaire', response: [] } } });
    const configs = { [participant.participantConfigHash]: studyConfig };
    expect(getOverviewStats([participant], 'intro', studyConfig, configs)).toMatchObject({ avgTime: 30, avgCleanTime: 26 });
    const storageEngine = makeStorageEngine({ getAllConfigsFromHash: async () => configs });
    const table = await getTableData(['duration', 'cleanedDuration'], [participant], storageEngine, 'study-1');
    expect(table.rows).toMatchObject([{ duration: 30000, cleanedDuration: 26000 }]);
  });

  test('shows the storage modal after a direct answer persistence failure', async () => {
    mockSaveAnswers.mockRejectedValueOnce(new Error('write failed'));

    renderToStaticMarkup(<HookHarness />);

    expect(capturedGoToNextStep).toBeDefined();

    capturedGoToNextStep?.();
    await Promise.resolve();

    expect(mockSaveAnswers).toHaveBeenCalledTimes(1);
    expect(mockSaveTrialAnswer).toHaveBeenCalledTimes(1);
    expect(mockNavigate).toHaveBeenCalledTimes(1);
    expect(mockSetAlertModal).toHaveBeenCalledWith({
      show: true,
      message: 'Your response could not be saved because the connection to the server was interrupted. Please check your internet connection, then click Retry. You can continue once your response is fully saved.',
      title: 'Failed to Save Response',
    });
    expect(mockShowNotification).not.toHaveBeenCalled();
    expect(mockStoredAnswer.endTime).toBeGreaterThan(-1);
  });

  test('allows another submission when a legacy save fails before navigation', async () => {
    const error = new Error('could not start the write');
    mockSaveAnswers.mockImplementationOnce(() => { throw error; });
    const logError = vi.spyOn(console, 'error').mockImplementation(() => {});
    render(<HookHarness />);

    try {
      await act(async () => capturedGoToNextStep?.());
      expect(logError).toHaveBeenCalledWith('Failed to advance to next step', error);
      expect(mockSaveTrialAnswer).not.toHaveBeenCalled();
      expect(mockNavigate).not.toHaveBeenCalled();

      await act(async () => capturedGoToNextStep?.());
      expect(mockSaveAnswers).toHaveBeenCalledTimes(2);
      expect(mockSaveTrialAnswer).toHaveBeenCalledTimes(1);
      expect(mockNavigate).toHaveBeenCalledTimes(1);
    } finally {
      logError.mockRestore();
    }
  });

  test('submits a required unanswered response as incorrect when its threshold is zero', async () => {
    const correctAnswer = [{ id: 'response', answer: 10, correctnessThreshold: 0 }];
    mockStoredAnswer.correctAnswer = correctAnswer;
    mockTrialValidation = {
      intro_0: {
        aboveStimulus: { valid: true, values: {} },
        belowStimulus: {
          valid: true,
          values: { response: '' },
        },
        sidebar: { valid: true, values: {} },
        stimulus: { valid: true, values: {} },
        provenanceGraph: {
          aboveStimulus: undefined,
          belowStimulus: undefined,
          stimulus: undefined,
          sidebar: undefined,
        },
      },
    };
    mockStudyConfig = {
      components: {
        intro: {
          type: 'questionnaire',
          response: [{
            id: 'response', type: 'numerical', prompt: 'Number', required: true,
          }],
          correctAnswer,
        },
      },
    };

    renderToStaticMarkup(<HookHarness />);
    capturedGoToNextStep?.();

    expect(mockSaveTrialAnswer).toHaveBeenCalledWith(expect.objectContaining({
      checkAnswer: expect.objectContaining({
        correct: false,
      }),
    }));
  });

  test('shows the storage modal after a provenance persistence failure', async () => {
    mockSaveAnswers.mockResolvedValueOnce(undefined);
    mockSaveProvenance.mockRejectedValueOnce(new Error('provenance write failed'));
    mockTrialValidation = {
      intro_0: {
        ...(mockTrialValidation.intro_0 as Record<string, unknown>),
        provenanceGraph: { nodes: {} },
      },
    };

    renderToStaticMarkup(<HookHarness />);

    capturedGoToNextStep?.();
    await Promise.resolve();

    expect(mockSaveProvenance).toHaveBeenCalledTimes(1);
    expect(mockSaveTrialAnswer).toHaveBeenCalledTimes(1);
    expect(mockNavigate).toHaveBeenCalledTimes(1);
    expect(mockSetAlertModal).toHaveBeenCalledWith(expect.objectContaining({
      show: true,
      title: 'Failed to Save Response',
    }));
  });

  test('starts the first visit of a step shown as the startup preview when the preview appeared', async () => {
    renderToStaticMarkup(
      <StartupPreviewProvider value={{ allowed: false, shownAt: 1234 }}>
        <HookHarness />
      </StartupPreviewProvider>,
    );
    expect(capturedVisitStartedAt).toBe(1234);
    capturedGoToNextStep?.();
    expect(mockSaveTrialAnswer.mock.calls[0][0].startTime).toBe(1234);
  });

  test('starts a later visit of that step when it mounts', () => {
    mockStoredAnswer.endTime = 10;
    renderToStaticMarkup(
      <StartupPreviewProvider value={{ allowed: false, shownAt: 1234 }}>
        <HookHarness />
      </StartupPreviewProvider>,
    );
    expect(capturedVisitStartedAt).toBeUndefined();
  });

  test('schedules the queued write and navigates without flushing it', async () => {
    mockSaveAnswers.mockResolvedValueOnce(undefined);

    renderToStaticMarkup(<HookHarness />);

    capturedGoToNextStep?.();

    expect(mockSaveAnswers).toHaveBeenCalledTimes(1);
    expect(mockNavigate).toHaveBeenCalledTimes(1);
    expect(mockSetAlertModal).not.toHaveBeenCalled();
  });

  test('does not disable next when stimulus validation fails', () => {
    renderToStaticMarkup(<HookHarness />);

    expect(capturedIsNextDisabled).toBe(false);

    mockTrialValidation = {
      intro_0: {
        aboveStimulus: { valid: false, values: {} },
        belowStimulus: { valid: false, values: {} },
        sidebar: { valid: false, values: {} },
        stimulus: { valid: false, values: {} },
        provenanceGraph: {
          aboveStimulus: undefined,
          belowStimulus: undefined,
          stimulus: undefined,
          sidebar: undefined,
        },
      },
    };
    renderToStaticMarkup(<HookHarness />);

    expect(capturedIsNextDisabled).toBe(false);
  });

  test('preserves participant query params on next navigation', async () => {
    mockSaveAnswers.mockResolvedValueOnce(undefined);
    vi.stubGlobal('window', {
      location: { pathname: '/', search: '?participantId=p-1' },
    });

    renderToStaticMarkup(<HookHarness />);

    await capturedGoToNextStep?.();
    await Promise.resolve();

    expect(mockNavigate).toHaveBeenCalledTimes(1);
    expect(mockNavigate.mock.calls[0][0]).toContain('?participantId=p-1');
  });

  test('marks timed out auto-advance answers as empty and does not use cleared answers for skip logic', async () => {
    mockSaveAnswers.mockResolvedValueOnce(undefined);
    mockSequence = {
      id: 'root',
      orderPath: 'root',
      order: 'fixed',
      components: ['intro', 'followup', 'skip-target'],
      skip: [{
        name: 'intro',
        check: 'response',
        responseId: 'response',
        comparison: 'equal',
        value: 'saved-answer',
        to: 'skip-target',
      }],
    };
    mockFlatSequence = ['intro', 'followup', 'skip-target'];
    mockStudyConfig = {
      components: {
        intro: {},
        followup: {},
        'skip-target': {},
      },
    };

    renderToStaticMarkup(<HookHarness />);

    await capturedGoToNextStep?.(false);
    await Promise.resolve();

    expect(mockSaveTrialAnswer).toHaveBeenCalledWith(expect.objectContaining({
      answer: {},
      timedOut: true,
    }));
    expect(mockNavigate).toHaveBeenCalledWith('/study-1/1');
  });

  test('excludes timed out answers from block skip conditions', async () => {
    mockSaveAnswers.mockResolvedValueOnce(undefined);
    mockSequence = {
      id: 'root',
      orderPath: 'root',
      order: 'fixed',
      components: ['intro', 'followup', 'skip-target'],
      skip: [{
        check: 'block',
        condition: 'numIncorrect',
        value: 1,
        to: 'skip-target',
      }],
    };
    mockFlatSequence = ['intro', 'followup', 'skip-target'];
    mockStudyConfig = {
      components: {
        intro: {
          type: 'questionnaire',
          response: [{
            id: 'response',
            type: 'radio',
            prompt: 'Pick one',
            options: ['saved-answer', 'other-answer'],
          }],
          correctAnswer: [{
            id: 'response',
            answer: 'saved-answer',
          }],
        },
        followup: {},
        'skip-target': {},
      },
    };

    renderToStaticMarkup(<HookHarness />);

    await capturedGoToNextStep?.(false);
    await Promise.resolve();

    expect(mockSaveTrialAnswer).toHaveBeenCalledWith(expect.objectContaining({
      answer: {},
      timedOut: true,
    }));
    expect(mockNavigate).toHaveBeenCalledWith('/study-1/1');
  });
});
