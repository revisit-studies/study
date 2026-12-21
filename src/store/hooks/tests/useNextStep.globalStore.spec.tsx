import { useContext, type ContextType, type ReactNode } from 'react';
import { act, cleanup, renderHook } from '@testing-library/react';
import {
  afterEach, beforeEach, expect, test, vi,
} from 'vitest';
import { StudyStoreContext, studyStoreCreator, type StudyStore } from '../../store';
import type { StoreState } from '../../types';
import { makeStoredAnswer, makeStudyConfig } from '../../../tests/utils';
import { createGlobalStoreSubmission } from '../../globalStoreProvenance';
import { useNextStep } from '../useNextStep';
import { RecordingContext, useRecording } from '../useRecording';
import { useTrialAssetIdentifier } from '../useTrialAssetIdentifier';

const mocks = vi.hoisted(() => ({
  context: undefined as unknown as StudyStore,
  navigate: vi.fn(),
  save: vi.fn(),
  saveWebcam: vi.fn(async () => {}),
  saveAudio: vi.fn(async () => {}),
  recordingMedium: undefined as 'webcam' | 'microphone' | 'audio-only' | undefined,
  hasPermissionPage: true,
  confirm: undefined as undefined | (() => void),
  cancel: undefined as undefined | (() => void),
}));
vi.mock('../../store', async (original) => ({
  ...await original<Record<string, unknown>>(),
  useStoreSelector: (select: (state: StoreState) => unknown) => select(mocks.context.store.getState()),
  useStoreActions: () => mocks.context.actions,
  useStoreDispatch: () => mocks.context.store.dispatch,
  useFlatSequence: () => ['purchase', 'later', 'end'],
}));
vi.mock('../../../routes/utils', () => ({
  useCurrentComponent: () => 'purchase', useCurrentIdentifier: () => 'purchase_0', useCurrentStep: () => 0, useStudyId: () => 'study',
}));
vi.mock('../../../storage/storageEngineHooks', () => {
  const storageEngine = {
    saveGlobalStoreSubmission: mocks.save,
    saveWebcamRecording: mocks.saveWebcam,
    saveAudioRecording: mocks.saveAudio,
    saveScreenRecording: vi.fn(async () => {}),
    createAudioRecordingWriter: () => ({ save: mocks.saveAudio, track: (pending: Promise<unknown>) => pending }),
  };
  return { useStorageEngine: () => ({ storageEngine }) };
});
vi.mock('../useRecordingConfig', () => ({
  useRecordingConfig: () => ({
    hasRecordingPermissionStep: mocks.hasPermissionPage,
    isAfterRecordingPermission: mocks.hasPermissionPage,
    studyHasScreenRecording: !mocks.hasPermissionPage && mocks.recordingMedium !== 'audio-only',
    currentComponentHasScreenRecording: !mocks.hasPermissionPage && mocks.recordingMedium !== 'audio-only',
    studyHasWebcamRecording: mocks.recordingMedium !== 'audio-only',
    studyHasAudioRecording: mocks.recordingMedium === 'microphone' || mocks.recordingMedium === 'audio-only',
    currentComponentHasWebcamRecording: mocks.recordingMedium === 'webcam',
    currentComponentHasAudioRecording: mocks.recordingMedium === 'microphone' || mocks.recordingMedium === 'audio-only',
  }),
}));
vi.mock('../useStudyConfig', () => ({ useStudyConfig: () => mocks.context.store.getState().config }));
vi.mock('../useStoredAnswer', () => ({ useStoredAnswer: () => mocks.context.store.getState().answers.purchase_0 }));
vi.mock('../useWindowEvents', () => ({ useWindowEvents: () => ({ current: [] }) }));
vi.mock('../useIsAnalysis', () => ({ useIsAnalysis: () => false }));
vi.mock('../../../components/response/customResponseModules', () => ({ getCustomResponseModule: () => null, getCustomResponseModuleLoadError: () => null }));
vi.mock('react-router', () => ({ useNavigate: () => mocks.navigate, useParams: () => ({}) }));
vi.mock('@mantine/modals', () => ({ openConfirmModal: (options: { onConfirm: () => void; onCancel: () => void }) => { mocks.confirm = options.onConfirm; mocks.cancel = options.onCancel; } }));

beforeEach(async () => {
  vi.clearAllMocks();
  mocks.recordingMedium = undefined;
  mocks.hasPermissionPage = true;
  mocks.confirm = undefined;
  mocks.cancel = undefined;
  mocks.save.mockResolvedValue(undefined);
  window.history.replaceState({}, '', '/study/purchase');
  const config = makeStudyConfig({
    globalVariables: { budget: { initialValue: 100 } },
    components: {
      purchase: {
        type: 'questionnaire',
        response: [{
          id: 'cost', type: 'numerical', prompt: 'Cost', onSubmit: [{ variable: 'budget', operation: 'subtract' }],
        }],
      },
    },
  });
  mocks.context = await studyStoreCreator('study', config, {
    order: 'fixed', orderPath: 'root', components: ['purchase', 'later', 'end'], skip: [],
  }, {
    userAgent: '', resolution: {}, language: '', ip: null,
  }, {
    purchase_0: makeStoredAnswer({
      identifier: 'purchase_0', componentName: 'purchase', trialOrder: '0', endTime: -1,
    }),
  }, { dataCollectionEnabled: true, developmentModeEnabled: true, dataSharingEnabled: false }, 'participant', false, false);
  const { store, actions } = mocks.context;
  (['aboveStimulus', 'belowStimulus', 'sidebar', 'stimulus'] as const).forEach((location) => {
    store.dispatch(actions.updateResponseBlockValidation({
      identifier: 'purchase_0', location, status: true, values: location === 'belowStimulus' ? { cost: 10 } : {},
    }));
  });
});
afterEach(() => { cleanup(); vi.useRealTimers(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });
function mount() {
  return renderHook(() => useNextStep(), { wrapper: ({ children }: { children: ReactNode }) => <StudyStoreContext.Provider value={mocks.context}>{children}</StudyStoreContext.Provider> });
}

test('keeps a submitted answer but does not advance if monitor sharing ends during the save', async () => {
  let sharing = true;
  let finish!: () => void;
  mocks.save.mockImplementation(() => new Promise<void>((resolve) => { finish = resolve; }));
  const recording = {
    isRequiredCaptureMissing: () => !sharing,
  } as ContextType<typeof RecordingContext>;
  const hook = renderHook(() => useNextStep(), {
    wrapper: ({ children }: { children: ReactNode }) => (
      <StudyStoreContext.Provider value={mocks.context}>
        <RecordingContext.Provider value={recording}>{children}</RecordingContext.Provider>
      </StudyStoreContext.Provider>
    ),
  });
  let pending!: Promise<void>;
  act(() => { pending = hook.result.current.goToNextStep(); });
  await vi.waitFor(() => expect(finish).toBeTypeOf('function'));
  sharing = false;
  await act(async () => { finish(); await pending; });

  expect(mocks.context.store.getState()).toMatchObject({ globalStoreRevision: 1, globalStoreSubmitting: false });
  expect(mocks.navigate).not.toHaveBeenCalled();
});

test.each([
  ['webcam', true], ['microphone', false], ['audio-only', false],
] as const)('stays on the current task if the %s ends mid-save (permission page: %s)', async (medium, hasPermissionPage) => {
  mocks.recordingMedium = medium;
  mocks.hasPermissionPage = hasPermissionPage;
  const { store, actions } = mocks.context;
  store.dispatch(actions.setModes({ ...store.getState().modes, developmentModeEnabled: false }));
  const makeTrack = () => Object.assign(new EventTarget(), {
    readyState: 'live', stop: vi.fn(), clone: vi.fn(), getSettings: () => ({ displaySurface: 'monitor' }),
  });
  const webcamTrack = makeTrack();
  const micTrack = makeTrack();
  const track = medium === 'webcam' ? webcamTrack : micTrack;
  class TestMediaStream {
    constructor(private tracks: ReturnType<typeof makeTrack>[]) {}

    getTracks() { return this.tracks; }

    getAudioTracks() { return this.tracks; }

    getVideoTracks() { return this.tracks; }

    removeTrack() {}
  }
  const getUserMedia = vi.fn()
    .mockResolvedValueOnce(new TestMediaStream([medium === 'audio-only' ? micTrack : webcamTrack]))
    .mockResolvedValueOnce(new TestMediaStream([micTrack]));
  const getDisplayMedia = vi.fn().mockResolvedValue(new TestMediaStream([makeTrack()]));
  vi.stubGlobal('navigator', { mediaDevices: { getUserMedia, getDisplayMedia } });
  vi.stubGlobal('MediaStream', TestMediaStream);
  vi.stubGlobal('MediaRecorder', class {
    state = 'recording';

    addEventListener() {}

    start() {}

    stop() { this.state = 'inactive'; }
  });

  let finish!: () => void;
  mocks.save.mockImplementation(() => new Promise<void>((resolve) => { finish = resolve; }));
  function CaptureProvider({ children }: { children: ReactNode }) {
    const recording = useRecording();
    return <RecordingContext.Provider value={recording}>{children}</RecordingContext.Provider>;
  }
  const hook = renderHook(() => ({ next: useNextStep(), recording: useContext(RecordingContext)! }), {
    wrapper: ({ children }: { children: ReactNode }) => (
      <StudyStoreContext.Provider value={mocks.context}>
        <CaptureProvider>{children}</CaptureProvider>
      </StudyStoreContext.Provider>
    ),
  });

  if (medium !== 'audio-only') act(() => { hook.result.current.recording.startScreenCapture(); });
  await vi.waitFor(() => expect(hook.result.current.next.isNextDisabled).toBe(false));
  let pending!: Promise<void>;
  act(() => { pending = hook.result.current.next.goToNextStep(); });
  await vi.waitFor(() => expect(finish).toBeTypeOf('function'));
  if (medium === 'audio-only') {
    expect(mocks.save.mock.calls[0][0].purchase_0).toMatchObject(hook.result.current.recording.getAudioVisit()!);
    expect(mocks.save.mock.calls[0][0].purchase_0.hasAudioSegmentIndex).toBe(true);
  }
  track.readyState = 'ended';
  await act(async () => { finish(); await pending; });

  expect(store.getState()).toMatchObject({ globalStoreRevision: 1, globalStoreSubmitting: false });
  expect(mocks.navigate).not.toHaveBeenCalled();
});

test('publishes a durable save after browser navigation and suppresses only the old navigation', async () => {
  let finish!: () => void;
  mocks.save.mockImplementation(() => new Promise<void>((resolve) => { finish = resolve; }));
  const hook = mount();
  let pending!: Promise<void>;
  act(() => { pending = hook.result.current.goToNextStep(); });
  await vi.waitFor(() => expect(finish).toBeTypeOf('function'));
  window.history.pushState({}, '', '/study/previous');
  await act(async () => { finish(); await pending; });
  expect(mocks.context.store.getState()).toMatchObject({ globalStoreRevision: 1, globalVariables: { budget: 90 }, globalStoreSubmitting: false });
  expect(mocks.navigate).not.toHaveBeenCalled();
});

test('keeps auto submission retryable when stimulus validation changes during the updater', async () => {
  let finishUpdater!: (patch: Record<string, never>) => void;
  mocks.context.globalStoreUpdaters.set('purchase_0', () => new Promise((resolve) => { finishUpdater = resolve; }));
  const { store, actions } = mocks.context;
  const hook = mount();
  let pending!: Promise<void>;
  act(() => { pending = hook.result.current.goToNextStep(true, true); });
  await vi.waitFor(() => expect(finishUpdater).toBeTypeOf('function'));

  store.dispatch(actions.updateResponseBlockValidation({
    identifier: 'purchase_0', location: 'stimulus', status: false, values: {},
  }));
  await act(async () => { finishUpdater({}); await pending; });

  expect(store.getState().globalStoreSubmitting).toBe(false);
  expect(store.getState().globalStoreError).toContain('response changed');
  expect(mocks.navigate).not.toHaveBeenCalled();
  expect(mocks.save).not.toHaveBeenCalled();

  store.dispatch(actions.updateResponseBlockValidation({
    identifier: 'purchase_0', location: 'stimulus', status: true, values: {},
  }));
  mocks.context.globalStoreUpdaters.set('purchase_0', () => ({}));
  await act(async () => { await hook.result.current.goToNextStep(true, true); });
  expect(mocks.save).toHaveBeenCalledTimes(1);
  expect(mocks.navigate).toHaveBeenCalledTimes(1);
});

test.each(['updater', 'answers', 'revision', 'participant', 'completed', 'asset'] as const)('rejects a prepared earlier edit when %s changes during confirmation', async (change) => {
  const { store, actions } = mocks.context;
  const original = makeStoredAnswer({
    identifier: 'purchase_0', componentName: 'purchase', trialOrder: '0', answer: { cost: 30 },
  });
  const later = makeStoredAnswer({
    identifier: 'later_1', componentName: 'later', trialOrder: '1', answer: { cost: 20 },
  });
  const definitions = { budget: { initialValue: 100 } };
  const first = createGlobalStoreSubmission(undefined, definitions, original, { budget: 70 }, [], {});
  const second = createGlobalStoreSubmission(first.graph, definitions, later, { budget: 50 }, [], {});
  store.dispatch(actions.acceptGlobalStoreSubmission({ graph: second.graph, answers: { purchase_0: original, later_1: later }, revision: 2 }));
  mocks.context.globalStoreUpdaters.set('purchase_0', () => ({}));
  const hook = mount();
  let pending!: Promise<void>;
  act(() => { pending = hook.result.current.goToNextStep(); });
  await vi.waitFor(() => expect(mocks.confirm).toBeTypeOf('function'));
  if (change === 'updater') mocks.context.globalStoreUpdaters.delete('purchase_0');
  if (change === 'answers') {
    store.dispatch(actions.updateResponseBlockValidation({
      identifier: 'purchase_0', location: 'belowStimulus', status: true, values: { cost: 15 },
    }));
  }
  if (change === 'revision') store.dispatch(actions.acceptGlobalStoreSubmission({ graph: second.graph, answers: { purchase_0: original, later_1: later }, revision: 3 }));
  if (change === 'completed') store.dispatch(actions.setParticipantCompleted(true));
  if (change === 'participant') vi.spyOn(store, 'getState').mockReturnValue({ ...store.getState(), participantId: 'other' });
  if (change === 'asset') store.dispatch(actions.setAssetStatus({ identifier: 'purchase_0', status: 'loading' }));
  await act(async () => { mocks.confirm!(); await pending; });
  expect(mocks.save).not.toHaveBeenCalled();
  expect(mocks.navigate).not.toHaveBeenCalled();
});

test('canceling invalidation leaves an explicit retry without saving or navigating', async () => {
  const { store, actions } = mocks.context;
  const original = makeStoredAnswer({
    identifier: 'purchase_0', componentName: 'purchase', trialOrder: '0', answer: { cost: 30 },
  });
  const later = makeStoredAnswer({
    identifier: 'later_1', componentName: 'later', trialOrder: '1', answer: { cost: 20 },
  });
  const definitions = { budget: { initialValue: 100 } };
  const first = createGlobalStoreSubmission(undefined, definitions, original, { budget: 70 }, [], {});
  const second = createGlobalStoreSubmission(first.graph, definitions, later, { budget: 50 }, [], {});
  store.dispatch(actions.acceptGlobalStoreSubmission({ graph: second.graph, answers: { purchase_0: original, later_1: later }, revision: 2 }));
  mocks.context.globalStoreUpdaters.set('purchase_0', () => ({}));
  const hook = mount();
  let pending!: Promise<void>;
  act(() => { pending = hook.result.current.goToNextStep(); });
  await vi.waitFor(() => expect(mocks.cancel).toBeTypeOf('function'));
  await act(async () => { mocks.cancel!(); await pending; });
  expect(store.getState().globalStoreSubmitting).toBe(false);
  expect(store.getState().globalStoreError).toContain('canceled');
  expect(mocks.save).not.toHaveBeenCalled();
  expect(mocks.navigate).not.toHaveBeenCalled();

  mocks.confirm = undefined;
  act(() => { pending = hook.result.current.goToNextStep(); });
  await vi.waitFor(() => expect(mocks.confirm).toBeTypeOf('function'));
  await act(async () => { mocks.confirm!(); await pending; });
  expect(mocks.save).toHaveBeenCalledTimes(1);
  expect(mocks.navigate).toHaveBeenCalledTimes(1);
});

test('normal advancement keeps the lock until the destination trial mounts', async () => {
  const hook = mount();
  await act(async () => { await hook.result.current.goToNextStep(); });
  expect(mocks.context.store.getState().globalStoreRevision).toBe(1);
  expect(mocks.navigate).toHaveBeenCalledTimes(1);
  expect(mocks.context.store.getState().globalStoreSubmitting).toBe(true);
});

test('one-argument global-store submissions preserve Next time restrictions', async () => {
  vi.useFakeTimers();
  vi.setSystemTime(0);
  const { store, actions } = mocks.context;
  store.dispatch(actions.setConfig({
    ...store.getState().config,
    uiConfig: { ...store.getState().config.uiConfig, nextButtonEnableTime: 1000 },
  }));
  const hook = mount();

  await act(async () => { await hook.result.current.goToNextStep(); });
  expect(mocks.navigate).not.toHaveBeenCalled();
  expect(mocks.save).not.toHaveBeenCalled();

  vi.setSystemTime(1000);
  await act(async () => { await hook.result.current.goToNextStep(); });
  expect(mocks.navigate).toHaveBeenCalledTimes(1);
  expect(mocks.save).toHaveBeenCalledTimes(1);
});

test.each([10, 30])('a revisit of cost %s saves the current recording and visit times', async (originalCost) => {
  const { store, actions } = mocks.context;
  const original = makeStoredAnswer({
    identifier: 'purchase_0',
    componentName: 'purchase',
    trialOrder: '0',
    answer: { cost: originalCost },
    assetIdentifier: 'purchase_0__global_0',
    startTime: 1000,
    endTime: 2000,
    windowEvents: [[1500, 'focus', 'INPUT']],
  });
  const first = createGlobalStoreSubmission(undefined, { budget: { initialValue: 100 } }, original, { budget: 100 - originalCost }, [], {});
  store.dispatch(actions.acceptGlobalStoreSubmission({ graph: first.graph, answers: { purchase_0: original }, revision: 1 }));
  const now = vi.spyOn(Date, 'now').mockReturnValue(61000);
  const hook = mount();
  now.mockReturnValue(62000);
  await act(async () => { await hook.result.current.goToNextStep(); });
  const saved = mocks.save.mock.calls[0][0].purchase_0;
  expect(saved.answer).toEqual({ cost: 10 });
  expect(saved.assetIdentifier).toMatch(/^purchase_0__global_/);
  expect(saved.assetIdentifier).not.toBe(original.assetIdentifier);
  expect(saved.startTime).toBe(61000);
  expect(saved.endTime).toBe(62000);
  expect(saved.windowEvents).toEqual([]);
  expect(mocks.context.store.getState().answers.purchase_0).toEqual(saved);
});

test('the accepted answer uses the same unique visit key as the recorder', async () => {
  const hook = renderHook(() => ({ recorderKey: useTrialAssetIdentifier(), next: useNextStep() }), {
    wrapper: ({ children }: { children: ReactNode }) => <StudyStoreContext.Provider value={mocks.context}>{children}</StudyStoreContext.Provider>,
  });
  const key = hook.result.current.recorderKey;
  await act(async () => { await hook.result.current.next.goToNextStep(); });
  expect(mocks.save.mock.calls[0][0].purchase_0.assetIdentifier).toBe(key);
  expect(mocks.context.store.getState().answers.purchase_0.assetIdentifier).toBe(key);
});

test.each(['ready', 'missing'] as const)('release regression: saves and advances with a %s video asset', async (status) => {
  const { store, actions } = mocks.context;
  store.dispatch(actions.setAssetStatus({ identifier: 'purchase_0', status }));
  const hook = mount();
  expect(hook.result.current.isNextDisabled).toBe(false);
  await act(async () => { await hook.result.current.goToNextStep(); });
  expect(mocks.save).toHaveBeenCalledTimes(1);
  expect(mocks.navigate).toHaveBeenCalledTimes(1);
});
