import { renderHook } from '@testing-library/react';
import {
  beforeEach, describe, expect, test, vi,
} from 'vitest';
import { useParticipantSessionGuards } from '../useParticipantSessionGuards';
import { useDisableBrowserBack } from '../useDisableBrowserBack';

const mockNavigate = vi.fn();
let mockStartupBlocked = false;
let rejectParticipant: (() => void) | undefined;
const mockUnsubscribe = vi.fn();
const mockStorageEngine = {
  subscribeToCurrentParticipantRejection: vi.fn((listener: () => void) => {
    rejectParticipant = listener;
    return mockUnsubscribe;
  }),
};

vi.mock('react-router', () => ({ useNavigate: () => mockNavigate }));
vi.mock('../../routes/utils', () => ({ useStudyId: () => 'test-study' }));
vi.mock('../../storage/storageEngineHooks', () => ({ useStorageEngine: () => ({ storageEngine: mockStorageEngine }) }));
vi.mock('../../components/StartupContext', () => ({ useStartupInteractionBlocked: () => mockStartupBlocked }));
vi.mock('../useDisableBrowserBack', () => ({ useDisableBrowserBack: vi.fn() }));

describe('useParticipantSessionGuards', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockStartupBlocked = false;
    rejectParticipant = undefined;
    window.history.replaceState(null, '', '/?participantId=p1');
  });

  test('disables the back button and sends a rejected participant to the study timed-out page', () => {
    const { unmount } = renderHook(() => useParticipantSessionGuards());

    expect(useDisableBrowserBack).toHaveBeenCalled();
    rejectParticipant?.();
    expect(mockNavigate).toHaveBeenCalledWith('/test-study/__timedOut?participantId=p1');
    unmount();
    expect(mockUnsubscribe).toHaveBeenCalledTimes(1);
  });

  test('waits for startup before listening for rejection', () => {
    mockStartupBlocked = true;
    renderHook(() => useParticipantSessionGuards());
    expect(mockStorageEngine.subscribeToCurrentParticipantRejection).not.toHaveBeenCalled();
  });
});
