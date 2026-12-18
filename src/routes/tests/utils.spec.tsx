import { renderHook, act } from '@testing-library/react';
import { useLayoutEffect } from 'react';
import {
  beforeAll, beforeEach, describe, expect, test, vi,
} from 'vitest';
import { parseTrialOrder } from '../../utils/parseTrialOrder';
import { getComponent } from '../../utils/handleComponentInheritance';
import { decryptIndex } from '../../utils/encryptDecryptIndex';
import { findFuncBlock } from '../../utils/getSequenceFlatMap';
import type { IndividualComponent } from '../../parser/types';
import type { Sequence } from '../../store/types';
import { makeStudyConfig } from '../../tests/utils';
import {
  useStudyId, useCurrentStep, useCurrentComponent, useCurrentIdentifier,
} from '../utils';
import { getStudyModuleStatus, loadStudyModule, preloadStudyModules } from '../../utils/studyModules';

// Study code under src/public loads on demand; these tests read it synchronously.
beforeAll(async () => {
  await preloadStudyModules([
    'demo-dynamic/assets/dynamic.tsx',
    'demo-dynamic/assets/HSL.tsx',
    'test-step-logic/func.ts',
    'test-step-logic/Example.tsx',
  ]);
});

// Stimulus discovery imports every editor; these host tests do not exercise the drawing engine.
vi.mock('../../public/libraries/drawing/assets/DrawingEditor', () => ({ default: () => null }));

vi.mock('@trrack/core', () => {
  const mockRegistry = {
    register: vi.fn(() => vi.fn()),
  };
  return {
    initializeTrrack: vi.fn(() => ({ apply: vi.fn(), state: {} })),
    createState: vi.fn(() => ({})),
    Registry: { create: vi.fn(() => mockRegistry) },
  };
});
vi.mock('@visdesignlab/upset2-react', () => ({
  Upset: () => null,
}));

// ── mutable state ─────────────────────────────────────────────────────────────

let mockParams: Record<string, string | undefined> = { studyId: 'test-study' };
let mockSearchParams = new URLSearchParams();
let mockNavigate = vi.fn();
let mockFlatSequence: string[] = ['intro', 'end'];
let mockAnswers: Record<string, Record<string, string | number | object | undefined>> = {};
let mockParticipantSequence: Sequence = {
  id: 'root', orderPath: 'root', order: 'fixed', components: ['intro', 'end'], skip: [],
};
const mockPushToFuncSequence = vi.fn((payload) => payload);
const mockStoreDispatch = vi.fn();
const mockStudyConfig = makeStudyConfig({
  sequence: {
    id: 'root', order: 'fixed', components: ['intro', 'end'], skip: [],
  },
});

// ── mocks ─────────────────────────────────────────────────────────────────────

vi.mock('react-router', () => ({
  useNavigate: () => mockNavigate,
  useParams: () => mockParams,
  useSearchParams: () => [mockSearchParams, vi.fn()],
}));

vi.mock('../../store/store', () => ({
  useFlatSequence: () => mockFlatSequence,
  useStoreActions: () => ({ pushToFuncSequence: mockPushToFuncSequence }),
  useStoreDispatch: () => mockStoreDispatch,
  useStoreSelector: (selector: (s: { answers: typeof mockAnswers; sequence: Sequence }) => unknown) => selector({ answers: mockAnswers, sequence: mockParticipantSequence }),
}));

vi.mock('../../utils/encryptDecryptIndex', () => ({
  decryptIndex: vi.fn((x: string) => parseInt(x, 10)),
  encryptIndex: vi.fn((x: number) => String(x)),
}));

vi.mock('../../utils/parseTrialOrder', () => ({
  parseTrialOrder: vi.fn(() => ({ step: null, funcIndex: null })),
}));

vi.mock('../../utils/getSequenceFlatMap', () => ({
  findFuncBlock: vi.fn(() => null),
}));

vi.mock('../../store/hooks/useStudyConfig', () => ({
  useStudyConfig: () => mockStudyConfig,
}));

vi.mock('../../utils/handleComponentInheritance', () => ({
  getComponent: vi.fn(() => 'intro'),
  studyComponentToIndividualComponent: vi.fn(() => ({ response: [] })),
}));

// ── tests ─────────────────────────────────────────────────────────────────────

beforeEach(() => {
  mockParams = { studyId: 'test-study' };
  mockSearchParams = new URLSearchParams();
  mockNavigate = vi.fn();
  mockFlatSequence = ['intro', 'end'];
  mockAnswers = {};
  mockParticipantSequence = {
    id: 'root', orderPath: 'root', order: 'fixed', components: ['intro', 'end'], skip: [],
  };
  mockPushToFuncSequence.mockClear();
  mockStoreDispatch.mockClear();
  vi.mocked(parseTrialOrder).mockReturnValue({ step: null, funcIndex: null });
  vi.mocked(getComponent).mockReturnValue({ type: 'markdown', path: '/test.md', response: [] } as IndividualComponent);
  vi.mocked(decryptIndex).mockImplementation((x: string) => parseInt(x, 10));
  vi.mocked(findFuncBlock).mockReturnValue(undefined);
});

describe('useStudyId', () => {
  test('returns the studyId param as a string', () => {
    mockParams = { studyId: 'my-study' };
    const { result } = renderHook(() => useStudyId());
    expect(result.current).toBe('my-study');
  });

  test('returns "undefined" string when studyId param is missing', () => {
    mockParams = {};
    const { result } = renderHook(() => useStudyId());
    expect(result.current).toBe('undefined');
  });
});

describe('useCurrentStep', () => {
  test('returns 0 when index param is undefined', () => {
    mockParams = { studyId: 'test-study' };
    const { result } = renderHook(() => useCurrentStep());
    expect(result.current).toBe(0);
  });

  test('returns the reviewer- prefix unchanged', () => {
    mockParams = { studyId: 'test-study', index: 'reviewer-5' };
    const { result } = renderHook(() => useCurrentStep());
    expect(result.current).toBe('reviewer-5');
  });

  test('returns __ prefix unchanged', () => {
    mockParams = { studyId: 'test-study', index: '__special' };
    const { result } = renderHook(() => useCurrentStep());
    expect(result.current).toBe('__special');
  });

  test('decrypts a normal index', () => {
    mockParams = { studyId: 'test-study', index: '3' };
    const { result } = renderHook(() => useCurrentStep());
    expect(result.current).toBe(3);
  });

  test('falls through to decrypted index when currentTrialStep is null', () => {
    mockSearchParams = new URLSearchParams('currentTrial=intro_0');
    mockAnswers = { intro_0: { trialOrder: undefined } };
    vi.mocked(parseTrialOrder).mockReturnValue({ step: null, funcIndex: null });
    mockParams = { studyId: 'test-study', index: '1' };
    const { result } = renderHook(() => useCurrentStep());
    expect(result.current).toBe(1);
  });
});

describe('useCurrentComponent', () => {
  test('a dynamic child resolves when its function code arrives after the first render', async () => {
    const functionPath = 'libraries/berlin-num/assets/dynamic.tsx';
    expect(getStudyModuleStatus(functionPath)).not.toBe('loaded');
    mockParams = { studyId: 'test-study', index: '0', funcIndex: '0' };
    mockFlatSequence = ['myFunc', 'end'];
    vi.mocked(getComponent).mockReturnValue(null);
    vi.mocked(findFuncBlock).mockReturnValue({
      id: 'myFunc', order: 'dynamic', functionPath, components: [],
    } as never);
    const { result } = renderHook(() => useCurrentComponent());
    expect(result.current).toBe('__dynamicLoading');
    await act(async () => { await loadStudyModule(functionPath); });
    expect(result.current).toBe('$berlin-num.components.q1-choir-probability');
  });

  test('reports loading before resolving a new iteration of the same dynamic component', () => {
    mockParams = { studyId: 'test-study', index: '0', funcIndex: '0' };
    mockFlatSequence = ['myFunc', 'end'];
    vi.mocked(findFuncBlock).mockReturnValue({
      id: 'myFunc', order: 'dynamic', functionPath: 'demo-dynamic/assets/dynamic.tsx',
    });
    vi.mocked(getComponent).mockReturnValue(null);
    const onComponent = vi.fn();
    const { result, rerender } = renderHook(() => {
      const component = useCurrentComponent();
      useLayoutEffect(() => { onComponent(component); }, [component]);
      return component;
    });
    expect(result.current).toBe('HSLColorCodes');
    onComponent.mockClear();

    mockParams = { ...mockParams, funcIndex: '1' };
    rerender();

    expect(onComponent.mock.calls).toEqual([['__dynamicLoading'], ['HSLColorCodes']]);
  });

  test('returns "end" when flatSequence[currentStep] is "end"', async () => {
    mockParams = { studyId: 'test-study', index: '1' };
    mockFlatSequence = ['intro', 'end'];
    vi.mocked(getComponent).mockReturnValue(null);
    const { result } = renderHook(() => useCurrentComponent());
    expect(result.current).toBe('end');
  });

  test('returns the component name when currentComponent is truthy', async () => {
    mockParams = { studyId: 'test-study', index: '0' };
    mockFlatSequence = ['intro', 'end'];
    vi.mocked(getComponent).mockReturnValue({ type: 'markdown', path: '/test.md', response: [] } as IndividualComponent);
    const { result } = renderHook(() => useCurrentComponent());
    expect(result.current).toBe('intro');
  });

  test('returns stripped name when currentStep is reviewer- string', async () => {
    mockParams = { studyId: 'test-study', index: 'reviewer-intro' };
    vi.mocked(getComponent).mockReturnValue(null);
    const { result } = renderHook(() => useCurrentComponent());
    expect(result.current).toBe('intro');
  });

  test('returns "__dynamicLoading" when no component is resolved', async () => {
    mockParams = { studyId: 'test-study', index: '0' };
    mockFlatSequence = ['myFunc', 'end'];
    vi.mocked(getComponent).mockReturnValue(null);
    const { result } = renderHook(() => useCurrentComponent());
    expect(result.current).toBe('__dynamicLoading');
  });

  test('effect fires navigate when nextFunc is set and no funcIndex', async () => {
    mockParams = { studyId: 'test-study', index: '0' };
    mockFlatSequence = ['myFunc', 'end'];
    vi.mocked(getComponent).mockReturnValue(null);
    await act(async () => {
      renderHook(() => useCurrentComponent());
    });
    expect(mockNavigate).not.toHaveBeenCalled();
  });

  test('existing answer sets compName', async () => {
    mockParams = { studyId: 'test-study', index: '0', funcIndex: '0' };
    mockFlatSequence = ['myFunc', 'end'];
    mockAnswers = { myFunc_0_CompA_0: { componentName: 'CompA' } };
    vi.mocked(getComponent).mockImplementation((name) => (name === 'CompA'
      ? { type: 'markdown', path: 'comp-a.md', response: [] } as IndividualComponent
      : null));
    vi.mocked(decryptIndex).mockReturnValue(0);
    const { result } = renderHook(() => useCurrentComponent());
    expect(result.current).toBe('CompA');
  });

  test('answer lookup matches the exact funcIndex, not a partial suffix', async () => {
    mockParams = { studyId: 'test-study', index: '0', funcIndex: '1' };
    mockFlatSequence = ['myFunc', 'end'];
    mockAnswers = {
      myFunc_0_CompEleven_11: { componentName: 'CompEleven' },
      myFunc_0_CompOne_1: { componentName: 'CompOne' },
    };
    vi.mocked(getComponent).mockImplementation((name) => (name === 'CompEleven' || name === 'CompOne'
      ? { type: 'markdown', path: 'component.md', response: [] } as IndividualComponent
      : null));
    const { result } = renderHook(() => useCurrentComponent());
    expect(result.current).toBe('CompOne');
  });

  test('recreates a dynamic iteration when its only stored answer is malformed', async () => {
    mockParams = { studyId: 'test-study', index: '0', funcIndex: '0' };
    mockFlatSequence = ['myFunc', 'end'];
    mockAnswers = {
      myFunc_0___dynamicLoading_0: { componentName: undefined },
    };
    vi.mocked(findFuncBlock).mockReturnValue({
      id: 'myFunc',
      order: 'dynamic',
      functionPath: 'demo-dynamic/assets/dynamic.tsx',
    });
    vi.mocked(getComponent).mockImplementation((name) => (name === 'HSLColorCodes'
      ? { type: 'react-component', path: 'demo-dynamic/assets/HSL.tsx', response: [] } as IndividualComponent
      : null));

    const { result } = renderHook(() => useCurrentComponent());

    expect(result.current).toBe('HSLColorCodes');
  });

  test('skips a malformed answer before a valid configured answer for the same iteration', async () => {
    mockParams = { studyId: 'test-study', index: '0', funcIndex: '0' };
    mockFlatSequence = ['myFunc', 'end'];
    mockAnswers = {
      myFunc_0___dynamicLoading_0: { componentName: undefined },
      myFunc_0_CompA_0: { componentName: 'CompA' },
    };
    vi.mocked(getComponent).mockImplementation((name) => (name === 'CompA'
      ? { type: 'markdown', path: 'comp-a.md', response: [] } as IndividualComponent
      : null));

    const { result } = renderHook(() => useCurrentComponent());

    expect(result.current).toBe('CompA');
  });

  test('passes participant sequence parameters to the dynamic function', async () => {
    mockParams = { studyId: 'test-study', index: '0', funcIndex: '0' };
    mockFlatSequence = ['myFunc', 'end'];
    mockAnswers = { participant: { endTime: 1 } };
    mockParticipantSequence = {
      id: 'root',
      orderPath: 'root',
      order: 'fixed',
      components: [{
        id: 'myFunc',
        orderPath: 'root-0',
        order: 'dynamic',
        components: [],
        parameters: { name: 'participant' },
        skip: [],
      }, 'end'],
      skip: [],
    };
    const configuredBlock = {
      id: 'myFunc',
      order: 'dynamic' as const,
      functionPath: 'test-step-logic/func.ts',
      parameters: { name: 'configured' },
    };
    vi.mocked(findFuncBlock).mockImplementation((_name, sequence) => (
      sequence === mockParticipantSequence ? mockParticipantSequence.components[0] as Sequence : configuredBlock
    ) as never);
    vi.mocked(getComponent).mockImplementation((name) => (name === 'reactComponent'
      ? { type: 'react-component', path: 'test-step-logic/Example.tsx', response: [] } as IndividualComponent
      : null));

    const { result } = renderHook(() => useCurrentComponent());

    expect(result.current).toBe('reactComponent');
    expect(mockStoreDispatch).toHaveBeenCalledWith(expect.objectContaining({
      component: 'reactComponent',
      parameters: { n: 1 },
    }));
  });
});

describe('useCurrentIdentifier', () => {
  test('returns identifier with funcIndex when funcIndex is set', () => {
    mockParams = { studyId: 'test-study', index: '0', funcIndex: '0' };
    mockFlatSequence = ['intro', 'end'];
    vi.mocked(getComponent).mockReturnValue({ type: 'markdown', path: '/test.md', response: [] } as IndividualComponent);
    vi.mocked(decryptIndex).mockReturnValue(0);
    const { result } = renderHook(() => useCurrentIdentifier());
    expect(result.current).toBe('intro_0_intro_0');
  });

  test('returns short identifier without funcIndex', () => {
    mockParams = { studyId: 'test-study', index: '0' };
    mockFlatSequence = ['intro', 'end'];
    vi.mocked(getComponent).mockReturnValue({ type: 'markdown', path: '/test.md', response: [] } as IndividualComponent);
    const { result } = renderHook(() => useCurrentIdentifier());
    expect(result.current).toBe('intro_0');
  });
});

test('global-store replay never generates a missing historical dynamic trial', () => {
  mockParams = { studyId: 'test-study', index: '0', funcIndex: '0' };
  mockSearchParams = new URLSearchParams('participantId=p1');
  mockStudyConfig.globalVariables = { budget: { initialValue: 100 } };
  mockFlatSequence = ['myFunc', 'end'];
  vi.mocked(getComponent).mockReturnValue(null);
  const { result } = renderHook(useCurrentComponent);
  expect(result.current).toBe('Notfound');
  expect(mockStoreDispatch).not.toHaveBeenCalled();
  delete mockStudyConfig.globalVariables;
});
