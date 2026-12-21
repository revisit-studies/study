import { ReactNode, useState } from 'react';
import {
  render, act, cleanup, screen, fireEvent,
} from '@testing-library/react';
import {
  afterEach, beforeEach, describe, expect, test, vi,
} from 'vitest';
import { ParticipantRejectModal } from '../individualStudy/ParticipantRejectModal';
import { ParticipantData } from '../../storage/types';
import { makeParticipant as _makeParticipant } from '../../tests/utils';

let mockUser: { isAdmin: boolean };
let mockStorageEngine: {
  getParticipantData: ReturnType<typeof vi.fn>;
  rejectParticipant: ReturnType<typeof vi.fn>;
  undoRejectParticipant: ReturnType<typeof vi.fn>;
} | undefined;
let mockSearchParams = new URLSearchParams();

vi.mock('../../storage/storageEngineHooks', () => ({
  useStorageEngine: () => ({ storageEngine: mockStorageEngine }),
}));

vi.mock('../../store/hooks/useAuth', () => ({
  useAuth: () => ({ user: mockUser }),
}));

vi.mock('react-router', () => ({
  useParams: () => ({ studyId: 'test-study' }),
  useSearchParams: () => [mockSearchParams],
}));

vi.mock('@mantine/core', () => ({
  Modal: ({ opened, children, title }: { opened: boolean; children: ReactNode; title?: ReactNode }) => (
    opened ? (
      <div>
        {title}
        {children}
      </div>
    ) : null
  ),
  Button: ({ children, onClick, disabled }: { children: ReactNode; onClick?: () => void; disabled?: boolean }) => (
    <button type="button" onClick={onClick} disabled={disabled}>{children}</button>
  ),
  TextInput: ({ onChange, label }: { onChange?: React.ChangeEventHandler<HTMLInputElement>; label?: ReactNode }) => (
    <div>
      <label>
        {label}
        <input onChange={onChange} />
      </label>
    </div>
  ),
  Alert: ({ children, title }: { children: ReactNode; title?: ReactNode }) => (
    <div role="alert">
      {title}
      {children}
    </div>
  ),
  Tooltip: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  Flex: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  Group: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  Text: ({ children }: { children: ReactNode }) => <p>{children}</p>,
}));

vi.mock('@tabler/icons-react', () => ({
  IconAlertTriangle: () => <span>warning</span>,
}));

function makeParticipant(overrides: Partial<ParticipantData> = {}): ParticipantData {
  return _makeParticipant({
    participantConfigHash: 'hash',
    ...overrides,
  });
}

describe('ParticipantRejectModal', () => {
  beforeEach(() => {
    mockUser = { isAdmin: true };
    mockSearchParams = new URLSearchParams();
    mockStorageEngine = {
      getParticipantData: vi.fn().mockResolvedValue(null),
      rejectParticipant: vi.fn().mockResolvedValue(undefined),
      undoRejectParticipant: vi.fn().mockResolvedValue(undefined),
    };
  });

  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  test('shows Reject button for non-rejected participant', async () => {
    const participants = [makeParticipant({ participantId: 'p1' })];
    await act(async () => {
      render(<ParticipantRejectModal selectedParticipants={participants} />);
    });
    expect(screen.getByRole('button', { name: /Reject Participant \(1\)/ })).toBeDefined();
  });

  test('shows Undo Reject button for rejected participant', async () => {
    const participants = [makeParticipant({ participantId: 'p1', rejected: { reason: 'test', timestamp: 0 } })];
    await act(async () => {
      render(<ParticipantRejectModal selectedParticipants={participants} />);
    });
    expect(screen.getByRole('button', { name: /Undo Reject Participant \(1\)/ })).toBeDefined();
  });

  test('shows both buttons when participants have mixed rejected status', async () => {
    const participants = [
      makeParticipant({ participantId: 'p1' }),
      makeParticipant({ participantId: 'p2', rejected: { reason: 'test', timestamp: 0 } }),
    ];
    await act(async () => {
      render(<ParticipantRejectModal selectedParticipants={participants} />);
    });
    expect(screen.getByRole('button', { name: /Undo Reject/ })).toBeDefined();
    expect(screen.getByRole('button', { name: 'Reject Participant (1)' })).toBeDefined();
  });

  test('Reject button is disabled when user is not admin', async () => {
    mockUser = { isAdmin: false };
    const participants = [makeParticipant({ participantId: 'p1' })];
    await act(async () => {
      render(<ParticipantRejectModal selectedParticipants={participants} />);
    });
    const btn = screen.getByRole('button', { name: /Reject Participant \(1\)/ });
    expect((btn as HTMLButtonElement).disabled).toBe(true);
  });

  test('opens reject modal when Reject button clicked', async () => {
    const participants = [makeParticipant({ participantId: 'p1' })];
    await act(async () => {
      render(<ParticipantRejectModal selectedParticipants={participants} />);
    });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /Reject Participant \(1\)/ }));
    });
    expect(screen.getByText(/When participants are rejected/)).toBeDefined();
  });

  test('calls rejectParticipant when reject confirmed', async () => {
    const participants = [makeParticipant({ participantId: 'p1' })];
    await act(async () => {
      render(<ParticipantRejectModal selectedParticipants={participants} />);
    });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /Reject Participant \(1\)/ }));
    });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Reject Participant' }));
    });
    expect(mockStorageEngine!.rejectParticipant).toHaveBeenCalledWith('p1', 'Rejected by admin');
  });

  test('opens undo reject modal when Undo Reject clicked', async () => {
    const participants = [makeParticipant({ participantId: 'p1', rejected: { reason: 'test', timestamp: 0 } })];
    await act(async () => {
      render(<ParticipantRejectModal selectedParticipants={participants} />);
    });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /Undo Reject Participant \(1\)/ }));
    });
    expect(screen.getByText(/Are you sure you want to undo the rejection of\s+this participant\?/)).toBeDefined();
  });

  test('calls undoRejectParticipant when undo confirmed', async () => {
    const participants = [makeParticipant({ participantId: 'p1', rejected: { reason: 'done', timestamp: 0 } })];
    await act(async () => {
      render(<ParticipantRejectModal selectedParticipants={participants} />);
    });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /Undo Reject Participant \(1\)/ }));
    });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Undo Reject Participant' }));
    });
    expect(mockStorageEngine!.undoRejectParticipant).toHaveBeenCalledWith('p1');
  });
  test('shows rejection failures and refreshes after all bulk attempts settle', async () => {
    const participants = ['failed', 'successful'].map((participantId) => makeParticipant({ participantId }));
    let finishRejection!: () => void;
    mockStorageEngine!.rejectParticipant.mockImplementation(async (participantId: string) => {
      if (participantId === 'failed') throw new Error('Storage unavailable');
      await new Promise<void>((resolve) => { finishRejection = resolve; });
    });
    const refresh = vi.fn().mockResolvedValue(undefined);
    await act(async () => { render(<ParticipantRejectModal selectedParticipants={participants} refresh={refresh} />); });
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Reject Participants (2)' })); });
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Reject Participants' })); });
    expect(refresh).not.toHaveBeenCalled();
    await act(async () => { finishRejection(); });
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(screen.getByText(/failed.*Storage unavailable/)).toBeDefined();
    expect(screen.getByRole('button', { name: 'Reject Participants' })).toBeDefined();
  });

  test('shows restore failures and refreshes only after every bulk attempt finishes', async () => {
    const participants = ['claimed', 'available'].map((participantId) => makeParticipant({ participantId, rejected: { reason: 'test', timestamp: 1 } }));
    let finishRestore!: () => void;
    mockStorageEngine!.undoRejectParticipant.mockImplementation(async (participantId: string) => {
      if (participantId === 'claimed') throw new Error('The place has already been reassigned');
      await new Promise<void>((resolve) => { finishRestore = resolve; });
    });
    const refresh = vi.fn().mockResolvedValue(undefined);
    await act(async () => { render(<ParticipantRejectModal selectedParticipants={participants} refresh={refresh} />); });
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Undo Reject Participants (2)' })); });
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Undo Reject Participants' })); });
    expect(refresh).not.toHaveBeenCalled();
    await act(async () => { finishRestore(); });
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(screen.getByText(/claimed.*already been reassigned/)).toBeDefined();
    expect(screen.getByRole('button', { name: 'Undo Reject Participants' })).toBeDefined();
  });
  test('shows a refresh error after restoring and permits retrying', async () => {
    const participants = [makeParticipant({ participantId: 'p1', rejected: { reason: 'test', timestamp: 1 } })];
    const refresh = vi.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValue(undefined);
    await act(async () => { render(<ParticipantRejectModal selectedParticipants={participants} refresh={refresh} />); });
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Undo Reject Participant (1)' })); });
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Undo Reject Participant' })); });
    expect(screen.getByText(/participant list could not be refreshed/)).toBeDefined();
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Undo Reject Participant' })); });
    expect(refresh).toHaveBeenCalledTimes(2);
    expect(mockStorageEngine!.undoRejectParticipant).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('button', { name: 'Undo Reject Participant' })).toBeNull();
  });

  test.each(['reject', 'restore'] as const)('retries only failed %s targets after refresh clears the table selection', async (operation) => {
    const restoring = operation === 'restore';
    const participants = ['failed', 'successful'].map((participantId) => makeParticipant({
      participantId,
      rejected: restoring ? { reason: 'test', timestamp: 1 } : false,
    }));
    const mutate = restoring ? mockStorageEngine!.undoRejectParticipant : mockStorageEngine!.rejectParticipant;
    let fail = true;
    mutate.mockImplementation(async (participantId: string) => {
      if (participantId === 'failed' && fail) {
        fail = false;
        throw new Error('Storage unavailable');
      }
    });
    function Harness() {
      const [selected, setSelected] = useState(participants);
      return <ParticipantRejectModal selectedParticipants={selected} refresh={async () => setSelected([])} />;
    }
    render(<Harness />);
    const label = restoring ? 'Undo Reject Participants' : 'Reject Participants';
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: `${label} (2)` })); });
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: label })); });
    expect(screen.getByText(/failed.*Storage unavailable/)).toBeDefined();

    await act(async () => { fireEvent.click(screen.getByRole('button', { name: label })); });

    expect(mutate.mock.calls.map(([participantId]) => participantId)).toEqual(['failed', 'successful', 'failed']);
    expect(screen.queryByText(/Storage unavailable/)).toBeNull();
    expect(screen.queryByRole('button', { name: label })).toBeNull();
  });

  test.each(['reject', 'restore'] as const)('uses the new selection after cancelling a failed %s dialog', async (operation) => {
    const restoring = operation === 'restore';
    const rejected = restoring ? { reason: 'test', timestamp: 1 } : false;
    const mutate = restoring ? mockStorageEngine!.undoRejectParticipant : mockStorageEngine!.rejectParticipant;
    mutate.mockRejectedValueOnce(new Error('Storage unavailable'));
    const view = render(<ParticipantRejectModal selectedParticipants={[makeParticipant({ participantId: 'old', rejected })]} />);
    const label = restoring ? 'Undo Reject Participant' : 'Reject Participant';
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: `${label} (1)` })); });
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: label })); });
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Cancel' })); });
    view.rerender(<ParticipantRejectModal selectedParticipants={[makeParticipant({ participantId: 'new', rejected })]} />);
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: `${label} (1)` })); });
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: label })); });
    expect(mutate.mock.calls.map(([participantId]) => participantId)).toEqual(['old', 'new']);
  });

  test('refreshes the footer participant after rejecting its captured target', async () => {
    mockSearchParams = new URLSearchParams('participantId=p1');
    mockStorageEngine!.getParticipantData
      .mockResolvedValueOnce(makeParticipant({ participantId: 'p1' }))
      .mockResolvedValueOnce(makeParticipant({ participantId: 'p1', rejected: { reason: 'test', timestamp: 1 } }));
    await act(async () => { render(<ParticipantRejectModal selectedParticipants={[]} footer />); });
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Reject' })); });
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Reject Participant' })); });

    expect(mockStorageEngine!.rejectParticipant).toHaveBeenCalledWith('p1', 'Rejected by admin');
    expect(screen.getByRole('button', { name: 'Undo Reject' })).toBeDefined();
  });
});
