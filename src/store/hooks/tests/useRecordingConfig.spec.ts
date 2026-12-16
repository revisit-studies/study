import { renderHook } from '@testing-library/react';
import {
  afterEach, describe, expect, test, vi,
} from 'vitest';

import { useCurrentComponent, useCurrentStep } from '../../../routes/utils';
import { useStudyConfig } from '../useStudyConfig';
import { useRecordingConfig } from '../useRecordingConfig';
import { makeStudyConfig } from '../../../tests/utils';

const mockStoreState = vi.hoisted(() => ({
  sequence: {
    order: 'fixed' as const,
    orderPath: 'root',
    components: ['trial1'] as (string | { order: 'dynamic', id: string, components: [] })[],
    skip: [],
  },
  funcSequence: {} as Record<string, string[]>,
}));

vi.mock('../useStudyConfig', () => ({
  useStudyConfig: vi.fn(() => ({
    uiConfig: {
      recordScreen: false, recordAudio: false, recordWebcam: false, clickToRecord: false,
    },
    components: {},
  })),
}));

vi.mock('../../../routes/utils', () => ({
  useCurrentComponent: vi.fn(() => 'trial1'),
  useCurrentStep: vi.fn(() => 0),
}));

vi.mock('../../store', () => ({
  useStoreSelector: (selector: (state: typeof mockStoreState) => unknown) => selector(mockStoreState),
}));

afterEach(() => {
  mockStoreState.sequence.components = ['trial1'];
  mockStoreState.funcSequence = {};
  vi.restoreAllMocks();
});

describe('useRecordingConfig', () => {
  test('returns all false when uiConfig has no recording options', () => {
    const { result } = renderHook(() => useRecordingConfig());
    expect(result.current.studyHasScreenRecording).toBe(false);
    expect(result.current.studyHasAudioRecording).toBe(false);
    expect(result.current.studyHasWebcamRecording).toBe(false);
    expect(result.current.currentComponentHasScreenRecording).toBe(false);
    expect(result.current.currentComponentHasAudioRecording).toBe(false);
    expect(result.current.currentComponentHasWebcamRecording).toBe(false);
    expect(result.current.currentComponentHasClickToRecord).toBe(false);
    expect(result.current.currentComponentAllowsPauseRecording).toBe(false);
  });

  test('allows pausing recordings study-wide with a component-level override', () => {
    const config = makeStudyConfig({
      uiConfig: { recordScreen: true, allowPauseRecording: true },
      components: { trial1: {}, trial2: { allowPauseRecording: false } },
    });
    vi.mocked(useStudyConfig).mockReturnValueOnce(config).mockReturnValueOnce(config);
    const { result, rerender } = renderHook(() => useRecordingConfig());
    expect(result.current.currentComponentAllowsPauseRecording).toBe(true);

    vi.mocked(useCurrentComponent).mockReturnValueOnce('trial2');
    rerender();
    expect(result.current.currentComponentAllowsPauseRecording).toBe(false);
  });

  test('studyHasScreenRecording is true when uiConfig.recordScreen is set', () => {
    vi.mocked(useStudyConfig).mockReturnValueOnce(makeStudyConfig({ uiConfig: { recordScreen: true } }));
    const { result } = renderHook(() => useRecordingConfig());
    expect(result.current.studyHasScreenRecording).toBe(true);
  });

  test.each([
    ['screen', 0], ['screen', 1], ['screen', 2],
    ['webcam', 0], ['webcam', 1], ['webcam', 2],
  ] as const)('finds the %s permission step relative to study position %i', (medium, step) => {
    mockStoreState.sequence.components = ['intro', 'permissionAlias', 'trial1'];
    vi.mocked(useCurrentStep).mockReturnValueOnce(step);
    vi.mocked(useStudyConfig).mockReturnValueOnce(makeStudyConfig({
      uiConfig: { recordScreen: medium === 'screen', recordWebcam: medium === 'webcam' },
      baseComponents: {
        permission: {
          type: 'react-component',
          path: medium === 'screen' ? 'libraries/screen-recording/assets/ScreenRecording.tsx' : 'libraries/webcam-recording/assets/WebcamRecording.tsx',
        },
      },
      components: { permissionAlias: { baseComponent: 'permission' } },
    }));

    const { result } = renderHook(() => useRecordingConfig());
    expect(result.current.isBeforeScreenRecordingPermission).toBe(medium === 'screen' && step === 0);
    expect(result.current.hasRecordingPermissionStep).toBe(true);
    expect(result.current.isAfterRecordingPermission).toBe(step > 1);
  });

  test.each(['screen', 'webcam'] as const)('recognizes a %s permission step under another name', (medium) => {
    vi.mocked(useCurrentComponent).mockReturnValueOnce('permissionAlias');
    vi.mocked(useStudyConfig).mockReturnValueOnce(makeStudyConfig({
      baseComponents: {
        permission: {
          type: 'react-component',
          path: medium === 'screen' ? 'libraries/screen-recording/assets/ScreenRecording.tsx' : 'libraries/webcam-recording/assets/WebcamRecording.tsx',
        },
      },
      components: { permissionAlias: { baseComponent: 'permission' } },
    }));

    const { result } = renderHook(() => useRecordingConfig());
    expect(result.current.isScreenRecordingPermission).toBe(medium === 'screen');
    expect(result.current.isWebcamRecordingPermission).toBe(medium === 'webcam');
  });

  test('reports when the sequence has no permission step', () => {
    mockStoreState.sequence.components = ['intro', 'trial1'];
    vi.mocked(useCurrentStep).mockReturnValueOnce(1);
    vi.mocked(useStudyConfig).mockReturnValueOnce(makeStudyConfig({ uiConfig: { recordScreen: true } }));

    const { result } = renderHook(() => useRecordingConfig());
    expect(result.current.hasRecordingPermissionStep).toBe(false);
    expect(result.current.isAfterRecordingPermission).toBe(false);
  });

  test('does not exempt a recorded task when an unused permission component and a dynamic block exist', () => {
    mockStoreState.sequence.components = ['intro', 'trial1', { order: 'dynamic', id: 'dynamicBlock', components: [] }];
    vi.mocked(useCurrentStep).mockReturnValueOnce(1);
    vi.mocked(useStudyConfig).mockReturnValueOnce(makeStudyConfig({
      uiConfig: { recordScreen: true },
      baseComponents: {
        permission: { type: 'react-component', path: 'libraries/screen-recording/assets/ScreenRecording.tsx' },
      },
      components: { permissionAlias: { baseComponent: 'permission' } },
    }));

    const { result } = renderHook(() => useRecordingConfig());
    expect(result.current.isBeforeScreenRecordingPermission).toBe(false);
    expect(result.current.hasRecordingPermissionStep).toBe(false);
    expect(result.current.isAfterRecordingPermission).toBe(false);
    expect(result.current.currentComponentHasScreenRecording).toBe(true);
  });

  test('resolves recording options inherited by a component', () => {
    vi.mocked(useStudyConfig).mockReturnValueOnce(
      makeStudyConfig({
        uiConfig: { clickToRecord: true },
        baseComponents: { recorded: { recordScreen: true, recordWebcam: true } },
        components: { trial1: { baseComponent: 'recorded', clickToRecord: false } },
      }),
    );
    const { result } = renderHook(() => useRecordingConfig());
    expect(result.current.studyHasScreenRecording).toBe(true);
    expect(result.current.studyHasWebcamRecording).toBe(true);
    expect(result.current.currentComponentHasScreenRecording).toBe(true);
    expect(result.current.currentComponentHasWebcamRecording).toBe(true);
    expect(result.current.currentComponentHasClickToRecord).toBe(false);
  });

  test('studyHasAudioRecording is true when uiConfig.recordAudio is set', () => {
    vi.mocked(useStudyConfig).mockReturnValueOnce(makeStudyConfig({ uiConfig: { recordAudio: true } }));
    const { result } = renderHook(() => useRecordingConfig());
    expect(result.current.studyHasAudioRecording).toBe(true);
  });

  test('webcam recording can be enabled globally', () => {
    vi.mocked(useStudyConfig).mockReturnValueOnce(makeStudyConfig({ uiConfig: { recordWebcam: true } }));
    const { result } = renderHook(() => useRecordingConfig());
    expect(result.current.studyHasWebcamRecording).toBe(true);
    expect(result.current.currentComponentHasWebcamRecording).toBe(true);
  });

  test('finds recording options on components inside dynamic blocks', () => {
    mockStoreState.sequence.components = [{ order: 'dynamic', id: 'dynamicBlock', components: [] }];
    mockStoreState.funcSequence = { dynamicBlock: ['dynamicTrial'] };
    vi.mocked(useStudyConfig).mockReturnValueOnce(
      makeStudyConfig({ components: { dynamicTrial: { recordAudio: true } } }),
    );
    const { result } = renderHook(() => useRecordingConfig());
    expect(result.current.studyHasAudioRecording).toBe(true);
  });

  test('includes recording options for a restored dynamic component', () => {
    mockStoreState.sequence.components = [{ order: 'dynamic', id: 'dynamicBlock', components: [] }];
    vi.mocked(useStudyConfig).mockReturnValueOnce(makeStudyConfig({
      components: { trial1: { recordScreen: true, recordAudio: true } },
    }));

    const { result } = renderHook(() => useRecordingConfig());
    expect(result.current.studyHasScreenRecording).toBe(true);
    expect(result.current.studyHasAudioRecording).toBe(true);
  });

  test('ignores recording options on components outside the assigned sequence', () => {
    mockStoreState.sequence.components = ['webcamTrial'];
    vi.mocked(useStudyConfig).mockReturnValueOnce(
      makeStudyConfig({
        components: {
          webcamTrial: { recordWebcam: true },
          screenTrial: { recordScreen: true },
        },
        sequence: {
          order: 'fixed', orderPath: 'root', components: ['webcamTrial'], skip: [],
        },
      }),
    );
    const { result } = renderHook(() => useRecordingConfig());
    expect(result.current.studyHasWebcamRecording).toBe(true);
    expect(result.current.studyHasScreenRecording).toBe(false);
  });
});
