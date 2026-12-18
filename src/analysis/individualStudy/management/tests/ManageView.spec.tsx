import {
  Children, cloneElement, isValidElement, ReactNode,
} from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  render, act, cleanup, screen, fireEvent, waitFor,
} from '@testing-library/react';
import {
  afterEach, beforeEach, describe, expect, test, vi,
} from 'vitest';
import { openConfirmModal } from '@mantine/modals';
import { ManageView } from '../ManageView';
import { RevisitModesItem } from '../RevisitModesItem';
import {
  getDefaultDesiredParticipantCounts, getDesiredParticipantCounts, getStageParticipantStatusCounts, StageManagementItem,
} from '../StageManagementItem';
import { DataManagementItem } from '../DataManagementItem';
import { showNotification } from '../../../../utils/notifications';
import { StudyConfig } from '../../../../parser/types';
import { getBetweenSubjectsCombinationKey } from '../../../../storage/engines/types';
import { makeParticipant } from '../../../../tests/utils';
import { DISTINCT_COLOR_PALETTE } from '../../../../utils/colors';

let mockStorageEngine: {
  getModes: ReturnType<typeof vi.fn>;
  setMode: ReturnType<typeof vi.fn>;
  getStudyHiddenFromLandingPage: ReturnType<typeof vi.fn>;
  setStudyHiddenFromLandingPage: ReturnType<typeof vi.fn>;
  getStageData: ReturnType<typeof vi.fn>;
  getAllSequenceAssignments: ReturnType<typeof vi.fn>;
  setCurrentStage: ReturnType<typeof vi.fn>;
  updateStage: ReturnType<typeof vi.fn>;
  setStageCombinationEnabled: ReturnType<typeof vi.fn>;
  setStageDesiredParticipants: ReturnType<typeof vi.fn>;
  setStageParticipantAssignmentMode: ReturnType<typeof vi.fn>;
  getSnapshots: ReturnType<typeof vi.fn>;
  createSnapshot: ReturnType<typeof vi.fn>;
  renameSnapshot: ReturnType<typeof vi.fn>;
  restoreSnapshot: ReturnType<typeof vi.fn>;
  removeSnapshotOrLive: ReturnType<typeof vi.fn>;
  getAllParticipantsData: ReturnType<typeof vi.fn>;
  updateSnapshotParticipantCounts: ReturnType<typeof vi.fn>;
} | undefined;

vi.mock('../../../../storage/storageEngineHooks', () => ({
  useStorageEngine: () => ({ storageEngine: mockStorageEngine }),
}));

vi.mock('../../ParticipantTimeoutModal', () => ({
  ParticipantTimeoutModal: ({
    opened,
    participants,
    description,
  }: {
    opened?: boolean;
    participants: { participantId: string }[];
    description?: string;
  }) => (opened ? (
    <div>
      <div data-testid="timeout-participants">{participants.map((participant) => participant.participantId).join(',')}</div>
      <div data-testid="timeout-description">{description}</div>
    </div>
  ) : null),
}));

vi.mock('@mantine/core', () => ({
  Paper: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  Stack: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  Group: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  Title: ({ children }: { children: ReactNode }) => <h3>{children}</h3>,
  Text: ({
    children, span, role,
  }: { children: ReactNode; span?: boolean; role?: string }) => (span ? <span role={role}>{children}</span> : <p role={role}>{children}</p>),
  Button: ({
    children, onClick, disabled, 'aria-label': ariaLabel,
  }: { children: ReactNode; onClick?: () => void; disabled?: boolean; 'aria-label'?: string }) => (
    <button type="button" onClick={onClick} disabled={disabled} aria-label={ariaLabel}>{children}</button>
  ),
  TextInput: ({
    onBlur, onChange, placeholder, value, 'aria-label': ariaLabel,
  }: {
    onBlur?: () => void; onChange?: React.ChangeEventHandler<HTMLInputElement>; placeholder?: string; value?: string; 'aria-label'?: string;
  }) => (
    <input aria-label={ariaLabel} onBlur={onBlur} onChange={onChange} placeholder={placeholder} value={value} />
  ),
  NumberInput: ({
    disabled, onBlur, onChange, placeholder, value, 'aria-label': ariaLabel,
  }: { disabled?: boolean; onBlur?: () => void; onChange?: (value: number | string) => void; placeholder?: string; value?: number | string; 'aria-label'?: string }) => (
    <input disabled={disabled} aria-label={ariaLabel} placeholder={placeholder} value={value ?? ''} onBlur={onBlur} onChange={(event) => onChange?.(event.currentTarget.value === '' ? '' : Number(event.currentTarget.value))} />
  ),
  ColorPicker: ({
    value, onChange, 'aria-label': ariaLabel,
  }: {
    value?: string;
    onChange?: (value: string) => void;
    'aria-label'?: string;
  }) => <input aria-label={ariaLabel} value={value ?? ''} onChange={(event) => onChange?.(event.currentTarget.value)} />,
  Loader: () => <div>Loading...</div>,
  LoadingOverlay: () => null,
  ActionIcon: ({
    children, onClick, 'aria-label': ariaLabel,
  }: { children: ReactNode; onClick?: () => void; 'aria-label'?: string }) => (
    <button type="button" onClick={onClick} aria-label={ariaLabel}>{children}</button>
  ),
  Radio: ({ checked, onChange, 'aria-label': ariaLabel }: { checked: boolean; onChange?: () => void; 'aria-label'?: string }) => (
    <input type="radio" readOnly checked={checked} onChange={onChange} aria-label={ariaLabel} />
  ),
  Switch: ({
    checked, disabled, label, onChange, 'aria-label': ariaLabel,
  }: { checked?: boolean; disabled?: boolean; label?: ReactNode; onChange?: React.ChangeEventHandler<HTMLInputElement>; 'aria-label'?: string }) => (
    <label>
      {label}
      <input type="checkbox" checked={checked} disabled={disabled} onChange={onChange} aria-label={ariaLabel} />
    </label>
  ),
  Flex: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  Modal: ({ opened, children }: { opened: boolean; children: ReactNode }) => (opened ? <div>{children}</div> : null),
  Popover: Object.assign(
    ({ children, opened }: { children: ReactNode; opened?: boolean }) => (
      <div>
        {Children.map(children, (child) => (isValidElement<{ opened?: boolean }>(child)
          ? cloneElement(child, { opened })
          : child))}
      </div>
    ),
    {
      Target: ({ children }: { children: ReactNode }) => <div>{children}</div>,
      Dropdown: ({ children, opened }: { children: ReactNode; opened?: boolean }) => (
        opened ? <div>{children}</div> : null
      ),
    },
  ),
  ScrollArea: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  Divider: () => <hr />,
  SegmentedControl: ({
    data, disabled, onChange, value,
  }: {
    data: { label: string; value: string }[];
    disabled?: boolean;
    onChange?: (value: string) => void;
    value?: string;
  }) => (
    <div>
      {data.map((option) => (
        <button
          aria-pressed={value === option.value}
          disabled={disabled}
          key={option.value}
          onClick={() => onChange?.(option.value)}
          type="button"
        >
          {option.label}
        </button>
      ))}
    </div>
  ),
  Tooltip: ({ children, label, opened }: { children: ReactNode; label?: ReactNode; opened?: boolean }) => (
    <div>
      {opened ? <span>{label}</span> : null}
      {children}
    </div>
  ),
  Space: () => <div />,
  Box: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  Collapse: ({ children, in: open }: { children: ReactNode; in: boolean }) => (open ? <div>{children}</div> : null),
  Badge: ({
    children, component, onClick, 'aria-label': ariaLabel,
  }: {
    children: ReactNode;
    component?: string;
    onClick?: () => void;
    'aria-label'?: string;
  }) => (component === 'button'
    ? <button type="button" aria-label={ariaLabel} onClick={onClick}>{children}</button>
    : <span>{children}</span>),
  Table: Object.assign(
    ({ children }: { children: ReactNode }) => <table>{children}</table>,
    {
      Thead: ({ children }: { children: ReactNode }) => <thead>{children}</thead>,
      Tbody: ({ children }: { children: ReactNode }) => <tbody>{children}</tbody>,
      Tr: ({ children }: { children: ReactNode }) => <tr>{children}</tr>,
      Th: ({ children }: { children: ReactNode }) => <th>{children}</th>,
      Td: ({ children }: { children: ReactNode }) => <td>{children}</td>,
    },
  ),
}));

type MrtColumn = {
  id?: string;
  accessorKey?: string;
  accessorFn?: (row: Record<string, unknown>) => unknown;
  header: string;
  Header?: () => ReactNode;
  Cell?: (props: { row: { original: Record<string, unknown> } }) => ReactNode;
};
type MrtTableOptions = {
  columns: MrtColumn[];
  data: Record<string, unknown>[];
  getRowId: (row: Record<string, unknown>) => string;
};

// mantine-react-table is not transformed by Vitest, so it resolves the real
// @mantine/core instead of the mock above and then fails without a provider.
// Render an equivalent plain table so the cells stay assertable.
vi.mock('mantine-react-table', () => ({
  useMantineReactTable: (options: MrtTableOptions) => options,
  MantineReactTable: ({ table }: { table: MrtTableOptions }) => (
    <table>
      <thead>
        <tr>
          {table.columns.map((column) => (
            <th key={column.id ?? column.accessorKey}>
              {column.Header ? column.Header() : column.header}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {table.data.map((row) => (
          <tr key={table.getRowId(row)}>
            {table.columns.map((column) => (
              <td key={column.id ?? column.accessorKey}>
                {column.Cell
                  ? column.Cell({ row: { original: row } })
                  : String((column.accessorFn ? column.accessorFn(row) : row[column.accessorKey as string]) ?? '')}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  ),
}));

vi.mock('@tabler/icons-react', () => ({
  IconEdit: () => <span>edit</span>,
  IconCheck: () => <span>check</span>,
  IconQuestionMark: () => <span>?</span>,
  IconX: () => <span>x</span>,
  IconChevronDown: () => <span>down</span>,
  IconChevronUp: () => <span>up</span>,
  IconTrashX: () => <span>trash</span>,
  IconRefresh: () => <span>refresh</span>,
  IconPencil: () => <span>pencil</span>,
}));

vi.mock('@mantine/modals', () => ({
  openConfirmModal: vi.fn(),
}));

vi.mock('../../../../utils/notifications', () => ({
  showNotification: vi.fn(),
}));

vi.mock('../../../../components/downloader/DownloadButtons', () => ({
  DownloadButtons: () => <div>DownloadButtons</div>,
}));

const successResponse = { status: 'SUCCESS', notifications: [] };
const DEFAULT_STAGE_COLOR = DISTINCT_COLOR_PALETTE[0];
// getNextStageColor hands out the first unused palette color, so a second stage
// takes the entry after the default one.
const FIRST_ADDITIONAL_STAGE_COLOR = DISTINCT_COLOR_PALETTE[1];

const makeEngine = () => ({
  getModes: vi.fn().mockResolvedValue({
    dataCollectionEnabled: true,
    developmentModeEnabled: false,
    dataSharingEnabled: false,
  }),
  setMode: vi.fn().mockResolvedValue(undefined),
  getStudyHiddenFromLandingPage: vi.fn().mockResolvedValue(false),
  setStudyHiddenFromLandingPage: vi.fn().mockResolvedValue(undefined),
  getStageData: vi.fn().mockResolvedValue({
    currentStage: { stageName: 'DEFAULT', color: DEFAULT_STAGE_COLOR },
    allStages: [{ stageName: 'DEFAULT', color: DEFAULT_STAGE_COLOR }],
  }),
  getAllSequenceAssignments: vi.fn().mockResolvedValue([]),
  setCurrentStage: vi.fn().mockResolvedValue(undefined),
  updateStage: vi.fn().mockResolvedValue(undefined),
  setStageCombinationEnabled: vi.fn().mockResolvedValue(undefined),
  setStageDesiredParticipants: vi.fn().mockResolvedValue(undefined),
  setStageParticipantAssignmentMode: vi.fn().mockResolvedValue(undefined),
  getSnapshots: vi.fn().mockResolvedValue({}),
  createSnapshot: vi.fn().mockResolvedValue(successResponse),
  renameSnapshot: vi.fn().mockResolvedValue(successResponse),
  restoreSnapshot: vi.fn().mockResolvedValue(successResponse),
  removeSnapshotOrLive: vi.fn().mockResolvedValue(successResponse),
  getAllParticipantsData: vi.fn().mockResolvedValue([]),
  updateSnapshotParticipantCounts: vi.fn().mockResolvedValue(undefined),
});

describe('ManageView', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockStorageEngine = makeEngine();
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  // ── ManageView layout ────────────────────────────────────────────────────

  test('renders the visibility setting in its own card directly after ReVISit Modes', async () => {
    await act(async () => {
      render(<ManageView studyId="my-study" refresh={async () => []} />);
    });
    const visibilityCard = screen.getByText('Study visibility').parentElement;
    expect(screen.getByText('Show study on landing page')).toBeDefined();
    expect(screen.getByText(/^By default, all available studies are publicly visible/).parentElement).toBe(visibilityCard);
    expect(visibilityCard?.previousElementSibling).toBe(screen.getByText('ReVISit Modes').parentElement);
    expect(screen.getByText('Data Management')).toBeDefined();
  });

  // ── RevisitModesItem ─────────────────────────────────────────────────────

  test('RevisitModesItem renders nothing before fetch completes', () => {
    const html = renderToStaticMarkup(<RevisitModesItem studyId="test-study" />);
    expect(html).toBe('');
  });

  test('RevisitModesItem renders mode section titles after fetch', async () => {
    await act(async () => {
      render(<RevisitModesItem studyId="test-study" />);
    });
    expect(screen.getByText('ReVISit Modes')).toBeDefined();
    expect(screen.getByText('Data Collection')).toBeDefined();
    expect(screen.getByText('Development Mode')).toBeDefined();
    expect(screen.getByText('Share Data and Make Analytics Interface Public')).toBeDefined();
    expect(screen.queryByText('Show study on landing page')).toBeNull();
  });

  test('RevisitModesItem calls getModes with the provided studyId', async () => {
    await act(async () => {
      render(<RevisitModesItem studyId="my-study" />);
    });
    expect(mockStorageEngine!.getModes).toHaveBeenCalledWith('my-study');
  });

  test('RevisitModesItem renders nothing when storageEngine is undefined', () => {
    mockStorageEngine = undefined;
    const html = renderToStaticMarkup(<RevisitModesItem studyId="test-study" />);
    expect(html).toBe('');
  });

  test('RevisitModesItem handleSwitch calls setMode and updates state', async () => {
    await act(async () => {
      render(<RevisitModesItem studyId="test-study" />);
    });
    const dataCollectionSwitch = screen.getByRole('checkbox', { name: 'Data Collection' });
    await act(async () => {
      fireEvent.click(dataCollectionSwitch);
    });
    expect(mockStorageEngine!.setMode).toHaveBeenCalledWith('test-study', 'dataCollectionEnabled', false);
  });

  test('RevisitModesItem handleSwitch covers developmentMode and dataSharing branches', async () => {
    await act(async () => {
      render(<RevisitModesItem studyId="test-study" />);
    });
    const devModeSwitch = screen.getByRole('checkbox', { name: 'Development Mode' });
    const dataSharingSwitch = screen.getByRole('checkbox', { name: 'Share Data and Make Analytics Interface Public' });
    await act(async () => { fireEvent.click(devModeSwitch); });
    expect(mockStorageEngine!.setMode).toHaveBeenCalledWith('test-study', 'developmentModeEnabled', true);
    await act(async () => { fireEvent.click(dataSharingSwitch); });
    expect(mockStorageEngine!.setMode).toHaveBeenCalledWith('test-study', 'dataSharingEnabled', true);
  });

  // ── StageManagementItem ──────────────────────────────────────────────────

  test('StageManagementItem shows loader before data loads', () => {
    const html = renderToStaticMarkup(<StageManagementItem studyId="test-study" />);
    expect(html).toContain('Loading stage data...');
  });

  test('StageManagementItem renders table and Add New Stage button after data loads', async () => {
    await act(async () => {
      render(<StageManagementItem studyId="test-study" />);
    });
    expect(screen.getByText('Stage Management')).toBeDefined();
    expect(screen.getByRole('button', { name: 'Active stage DEFAULT' })).toBeDefined();
    expect(screen.getByText('Add New Stage')).toBeDefined();
  });

  test('StageManagementItem calls getStageData with the provided studyId', async () => {
    await act(async () => {
      render(<StageManagementItem studyId="my-study" />);
    });
    expect(mockStorageEngine!.getStageData).toHaveBeenCalledWith('my-study');
  });

  test('StageManagementItem shows defaults and sets asyncStatus on getStageData error', async () => {
    mockStorageEngine!.getStageData.mockRejectedValue(new Error('db error'));
    const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => { });
    await act(async () => {
      render(<StageManagementItem studyId="test-study" />);
    });
    expect(consoleSpy).toHaveBeenCalledWith('Failed to load stage data:', expect.any(Error));
    expect(screen.getByRole('button', { name: 'Active stage DEFAULT' })).toBeDefined();
  });

  test('StageManagementItem confirms before activating a stage', async () => {
    mockStorageEngine!.getStageData.mockResolvedValue({
      currentStage: { stageName: 'DEFAULT', color: DEFAULT_STAGE_COLOR },
      allStages: [
        { stageName: 'DEFAULT', color: DEFAULT_STAGE_COLOR },
        { stageName: 'REVIEW', color: '#00AAFF' },
      ],
    });
    await act(async () => {
      render(<StageManagementItem studyId="test-study" />);
    });
    const reviewButton = screen.getByRole('button', { name: 'Inactive stage REVIEW' });
    await act(async () => {
      fireEvent.click(reviewButton);
    });
    expect(screen.getByText('New participants will enter REVIEW stage. Existing participant records will remain in their current stages.')).toBeDefined();
    expect(mockStorageEngine!.setCurrentStage).not.toHaveBeenCalled();
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Yes, activate stage' }));
    });
    expect(mockStorageEngine!.setCurrentStage).toHaveBeenCalledWith('test-study', 'REVIEW', '#00AAFF');
  });

  test('StageManagementItem edits stage colors beside the stage name and can cancel', async () => {
    await act(async () => {
      render(<StageManagementItem studyId="test-study" />);
    });
    expect(screen.queryByRole('columnheader', { name: 'Edit' })).toBeNull();
    const editBtn = screen.getByRole('button', { name: 'Change color for stage DEFAULT' });
    await act(async () => { fireEvent.click(editBtn); });
    expect(screen.getByLabelText('Color for stage DEFAULT')).toBeDefined();
    const cancelBtn = screen.getByRole('button', { name: 'Cancel' });
    await act(async () => { fireEvent.click(cancelBtn); });
    expect(screen.getByRole('button', { name: 'Change color for stage DEFAULT' })).toBeDefined();
  });

  test('StageManagementItem saves only the stage color then refreshes', async () => {
    mockStorageEngine!.updateStage = vi.fn().mockResolvedValue(undefined);
    await act(async () => {
      render(<StageManagementItem studyId="test-study" />);
    });
    const editBtn = screen.getByRole('button', { name: 'Change color for stage DEFAULT' });
    await act(async () => { fireEvent.click(editBtn); });
    const saveBtn = screen.getByRole('button', { name: 'Save' });
    await act(async () => { fireEvent.click(saveBtn); });
    expect(mockStorageEngine!.updateStage).toHaveBeenCalledWith('test-study', 'DEFAULT', {
      color: DEFAULT_STAGE_COLOR,
    });
    expect(mockStorageEngine!.getStageData).toHaveBeenCalledTimes(2);
  });

  test('StageManagementItem handleAddNewStage shows new row, handleCancelAddNewStage hides it', async () => {
    await act(async () => {
      render(<StageManagementItem studyId="test-study" />);
    });
    await act(async () => { fireEvent.click(screen.getByText('Add New Stage')); });
    expect(screen.getByPlaceholderText('Enter stage name')).toBeDefined();
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Cancel new stage' })); });
    expect(screen.getByText('Add New Stage')).toBeDefined();
  });

  test('getDefaultDesiredParticipantCounts evenly distributes a stage maximum', () => {
    const combinations = [
      { key: 'a', parameters: {} },
      { key: 'b', parameters: {} },
      { key: 'c', parameters: {} },
      { key: 'd', parameters: {} },
    ];

    expect(getDefaultDesiredParticipantCounts(10, combinations)).toEqual({
      a: 3, b: 3, c: 2, d: 2,
    });
    expect(getDefaultDesiredParticipantCounts(undefined, combinations)).toEqual({});
  });

  test('getDesiredParticipantCounts distributes the remaining maximum after overrides', () => {
    const combinations = [
      { key: 'a', parameters: {} },
      { key: 'b', parameters: {} },
      { key: 'c', parameters: {} },
      { key: 'd', parameters: {} },
    ];

    expect(getDesiredParticipantCounts(10, combinations, { a: 4 })).toEqual({
      a: 4, b: 2, c: 2, d: 2,
    });
    expect(getDesiredParticipantCounts(10, combinations, { a: 4, d: 1 })).toEqual({
      a: 4, b: 3, c: 2, d: 1,
    });
  });

  test('getDesiredParticipantCounts shows the targets admission enforces when a condition is disabled', () => {
    const combinations = [
      { key: 'a', parameters: {} },
      { key: 'b', parameters: {} },
    ];

    expect(getDesiredParticipantCounts(10, combinations, undefined, ['b'])).toEqual({ a: 10, b: 0 });
    expect(getDesiredParticipantCounts(undefined, combinations, { a: 4 })).toEqual({ a: 4, b: '' });
  });

  test('StageManagementItem handleSaveNewStage shows error for invalid name', async () => {
    await act(async () => {
      render(<StageManagementItem studyId="test-study" />);
    });
    await act(async () => { fireEvent.click(screen.getByText('Add New Stage')); });
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Save new stage' })); });
    expect(mockStorageEngine!.setCurrentStage).not.toHaveBeenCalled();
  });

  test('StageManagementItem handleSaveNewStage success calls setCurrentStage and refreshes', async () => {
    mockStorageEngine!.getStageData
      .mockResolvedValueOnce({
        currentStage: { stageName: 'DEFAULT', color: DEFAULT_STAGE_COLOR },
        allStages: [{ stageName: 'DEFAULT', color: DEFAULT_STAGE_COLOR }],
      })
      .mockResolvedValueOnce({
        currentStage: { stageName: 'NEWSTAGE', color: FIRST_ADDITIONAL_STAGE_COLOR },
        allStages: [
          { stageName: 'DEFAULT', color: DEFAULT_STAGE_COLOR },
          { stageName: 'NEWSTAGE', color: FIRST_ADDITIONAL_STAGE_COLOR },
        ],
      });
    await act(async () => {
      render(<StageManagementItem studyId="test-study" />);
    });
    await act(async () => { fireEvent.click(screen.getByText('Add New Stage')); });
    fireEvent.change(screen.getByPlaceholderText('Enter stage name'), { target: { value: 'NEWSTAGE' } });
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Save new stage' })); });
    expect(mockStorageEngine!.setCurrentStage).toHaveBeenCalledWith('test-study', 'NEWSTAGE', FIRST_ADDITIONAL_STAGE_COLOR);
    expect(mockStorageEngine!.getStageData).toHaveBeenCalledTimes(2);
  });

  test('StageManagementItem picks a new stage color from the same palette picker used for editing', async () => {
    await act(async () => {
      render(<StageManagementItem studyId="test-study" />);
    });
    await act(async () => { fireEvent.click(screen.getByText('Add New Stage')); });
    expect(screen.queryByLabelText('Color for new stage')).toBeNull();
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Choose color for new stage' })); });
    fireEvent.change(screen.getByLabelText('Color for new stage'), { target: { value: DISTINCT_COLOR_PALETTE[3] } });
    fireEvent.change(screen.getByPlaceholderText('Enter stage name'), { target: { value: 'NEWSTAGE' } });
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Save new stage' })); });
    expect(mockStorageEngine!.setCurrentStage).toHaveBeenCalledWith('test-study', 'NEWSTAGE', DISTINCT_COLOR_PALETTE[3]);
  });

  test('StageManagementItem saves an exact hex color and discards invalid input on blur', async () => {
    await act(async () => {
      render(<StageManagementItem studyId="test-study" />);
    });
    fireEvent.click(screen.getByRole('button', { name: 'Add New Stage' }));
    fireEvent.change(screen.getByPlaceholderText('Enter stage name'), { target: { value: 'NEWSTAGE' } });
    fireEvent.click(screen.getByRole('button', { name: 'Choose color for new stage' }));
    const hexInput = screen.getByRole<HTMLInputElement>('textbox', { name: 'Hex color for new stage' });
    fireEvent.change(hexInput, { target: { value: '#123abc' } });
    fireEvent.change(hexInput, { target: { value: '#invalid' } });
    fireEvent.blur(hexInput);
    expect(hexInput.value).toBe('#123abc');
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Save new stage' })); });
    expect(mockStorageEngine!.setCurrentStage).toHaveBeenCalledWith('test-study', 'NEWSTAGE', '#123abc');
  });

  test('StageManagementItem shows each stage participant count and maximum', async () => {
    mockStorageEngine!.getStageData.mockResolvedValue({
      currentStage: { stageName: 'DEFAULT', color: DEFAULT_STAGE_COLOR },
      allStages: [{ stageName: 'DEFAULT', color: DEFAULT_STAGE_COLOR, maxParticipants: 5 }],
    });
    mockStorageEngine!.getAllParticipantsData.mockResolvedValue([
      { stage: 'DEFAULT', rejected: false, completed: true },
      { stage: 'DEFAULT', rejected: false, completed: false },
      { stage: 'DEFAULT', rejected: { reason: 'test', timestamp: 1 } },
    ]);

    await act(async () => {
      render(<StageManagementItem studyId="test-study" />);
    });

    expect(screen.getByRole('columnheader', { name: 'Current' })).toBeDefined();
    expect(screen.getByRole('columnheader', { name: 'Completed' })).toBeDefined();
    expect(screen.getByRole('columnheader', { name: 'Total / Maximum' })).toBeDefined();
    expect(screen.getAllByText('1')).toHaveLength(2);
    expect(screen.getByText('2 / 5')).toBeDefined();
  });

  test('StageManagementItem shows allocation details only for the selected current stage', async () => {
    mockStorageEngine!.getStageData.mockResolvedValue({
      currentStage: { stageName: 'DEFAULT', color: DEFAULT_STAGE_COLOR },
      allStages: [
        { stageName: 'DEFAULT', color: DEFAULT_STAGE_COLOR, maxParticipants: 4 },
        { stageName: 'REVIEW', color: '#00AAFF', maxParticipants: 6 },
      ],
    });
    const studyConfig = {
      factors: { letter: ['a', 'b'] },
      betweenSubjects: ['letter'],
    } as unknown as StudyConfig;

    await act(async () => {
      render(<StageManagementItem studyId="test-study" studyConfig={studyConfig} />);
    });

    expect(screen.getByRole('heading', { name: 'Participant limits for DEFAULT' })).toBeDefined();
    expect(screen.queryByRole('heading', { name: 'Participant limits for REVIEW' })).toBeNull();

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Inactive stage REVIEW' }));
    });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Yes, activate stage' }));
    });

    expect(screen.getByRole('heading', { name: 'Participant limits for REVIEW' })).toBeDefined();
    expect(screen.queryByRole('heading', { name: 'Participant limits for DEFAULT' })).toBeNull();
  });

  test('StageManagementItem reviews only the clicked stage in-progress participants', async () => {
    mockStorageEngine!.getStageData.mockResolvedValue({
      currentStage: { stageName: 'DEFAULT', color: DEFAULT_STAGE_COLOR },
      allStages: [{ stageName: 'DEFAULT', color: DEFAULT_STAGE_COLOR }],
    });
    mockStorageEngine!.getAllParticipantsData.mockResolvedValue([
      {
        participantId: 'in-progress', stage: 'DEFAULT', rejected: false, completed: false,
      },
      {
        participantId: 'completed', stage: 'DEFAULT', rejected: false, completed: true,
      },
      {
        participantId: 'other-stage', stage: 'OTHER', rejected: false, completed: false,
      },
      {
        participantId: 'rejected', stage: 'DEFAULT', rejected: { reason: 'test', timestamp: 1 }, completed: false,
      },
    ]);

    await act(async () => {
      render(<StageManagementItem studyId="test-study" />);
    });

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Review 1 in-progress participant' }));
    });

    expect(screen.getByTestId('timeout-participants').textContent).toBe('in-progress');
    expect(screen.getByTestId('timeout-description').textContent).toBe(
      'Showing only in-progress participants in the DEFAULT stage — not all in-progress participants in the study.',
    );
  });

  test('StageManagementItem always shows the current stage condition table below the stage list', async () => {
    const disabledCombination = getBetweenSubjectsCombinationKey(
      { letter: 'a', number: 2 },
      ['letter', 'number'],
    );
    mockStorageEngine!.getStageData.mockResolvedValue({
      currentStage: { stageName: 'DEFAULT', color: DEFAULT_STAGE_COLOR },
      allStages: [{
        stageName: 'DEFAULT',
        color: DEFAULT_STAGE_COLOR,
        disabledBetweenSubjectsCombinations: [disabledCombination],
      }],
    });
    mockStorageEngine!.getAllParticipantsData.mockResolvedValue([
      {
        stage: 'DEFAULT',
        rejected: false,
        sequence: { parameters: { letter: 'a', number: 1 } },
      },
      {
        stage: 'DEFAULT',
        rejected: false,
        sequence: { parameters: { letter: 'a', number: 2 } },
      },
      {
        stage: 'DEFAULT',
        rejected: false,
        sequence: { parameters: { letter: 'b', number: 1 } },
      },
    ]);
    const studyConfig = {
      factors: { letter: ['a', 'b'], number: [1, 2] },
      betweenSubjects: ['letter', 'number'],
    } as unknown as StudyConfig;

    await act(async () => {
      render(<StageManagementItem studyId="test-study" studyConfig={studyConfig} />);
    });

    expect(screen.getByRole('heading', { name: 'Participant limits for DEFAULT' })).toBeDefined();
    expect(screen.getByText('letter')).toBeDefined();
    expect(screen.getByText('number')).toBeDefined();
    expect(screen.getAllByLabelText('Information about current participants')).toHaveLength(1);
    expect(screen.getAllByLabelText('Information about completed participants')).toHaveLength(1);
    expect(screen.getAllByLabelText('Information about enabled participants')).toHaveLength(1);

    await act(async () => {
      fireEvent.click(screen.getByRole('checkbox', { name: 'Enable a / 2 for DEFAULT' }));
    });
    expect(screen.getByText('This condition will be available for future participant assignments. Existing participant data will not change.')).toBeDefined();
    expect(mockStorageEngine!.setStageCombinationEnabled).not.toHaveBeenCalled();
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Yes, enable condition' }));
    });
    expect(mockStorageEngine!.setStageCombinationEnabled)
      .toHaveBeenCalledWith('test-study', 'DEFAULT', disabledCombination, true);
  });

  test.each(['constructor', 'toString', '__proto__'])('counts participants and saves targets in a stage named %s', async (stageName) => {
    const key = getBetweenSubjectsCombinationKey({ letter: 'a' }, ['letter']);
    mockStorageEngine!.getStageData.mockResolvedValue({
      currentStage: { stageName, color: DEFAULT_STAGE_COLOR },
      allStages: [{
        stageName, color: DEFAULT_STAGE_COLOR, maxParticipants: 10, participantAssignmentMode: 'manual', manualDesiredParticipantsByCombination: { [key]: 10 },
      }],
    });
    const participants = [{ ...makeParticipant({ participantId: 'p1', stage: stageName, sequence: { ...makeParticipant().sequence, parameters: { letter: 'a' } } }), completed: false }];
    mockStorageEngine!.getAllParticipantsData.mockResolvedValue(participants);
    expect(getStageParticipantStatusCounts(participants)[stageName]).toEqual({ completed: 0, inProgress: 1 });
    const studyConfig = { factors: { letter: ['a'] }, betweenSubjects: ['letter'] } as unknown as StudyConfig;
    await act(async () => { render(<StageManagementItem studyId="test-study" studyConfig={studyConfig} />); });
    const input = screen.getByLabelText(`Desired participants for ${key} in ${stageName}`);
    await act(async () => { fireEvent.change(input, { target: { value: '11' } }); });
    await act(async () => { fireEvent.blur(input); });
    expect(mockStorageEngine!.setStageDesiredParticipants).toHaveBeenCalledWith('test-study', stageName, key, 11, { [key]: 10 });
  });

  test('keeps unfinished target edits local and saves only the completed number on blur', async () => {
    const key = getBetweenSubjectsCombinationKey({ letter: 'a' }, ['letter']);
    mockStorageEngine!.getStageData.mockResolvedValue({
      currentStage: { stageName: 'DEFAULT', color: DEFAULT_STAGE_COLOR },
      allStages: [{
        stageName: 'DEFAULT', color: DEFAULT_STAGE_COLOR, maxParticipants: 20, participantAssignmentMode: 'manual', manualDesiredParticipantsByCombination: { [key]: 20 },
      }],
    });
    const studyConfig = { factors: { letter: ['a'] }, betweenSubjects: ['letter'] } as unknown as StudyConfig;
    await act(async () => { render(<StageManagementItem studyId="test-study" studyConfig={studyConfig} />); });
    const input = screen.getByLabelText(`Desired participants for ${key} in DEFAULT`) as HTMLInputElement;
    await act(async () => { fireEvent.change(input, { target: { value: '' } }); });
    expect(input.value).toBe('');
    expect(mockStorageEngine!.setStageDesiredParticipants).not.toHaveBeenCalled();
    await act(async () => { fireEvent.blur(input); });
    expect(input.value).toBe('20');
    expect(mockStorageEngine!.setStageDesiredParticipants).not.toHaveBeenCalled();
    await act(async () => { fireEvent.change(input, { target: { value: '3' } }); });
    await act(async () => { fireEvent.change(input, { target: { value: '30' } }); });
    expect(mockStorageEngine!.setStageDesiredParticipants).not.toHaveBeenCalled();
    await act(async () => { fireEvent.blur(input); });
    expect(mockStorageEngine!.setStageDesiredParticipants).toHaveBeenCalledTimes(1);
    expect(mockStorageEngine!.setStageDesiredParticipants).toHaveBeenCalledWith('test-study', 'DEFAULT', key, 30, { [key]: 20 });
  });

  test.each(['combinationKey', 'enabled', 'desiredParticipants', 'participantStatusCounts'])('keeps controls working with a factor named %s', async (factorName) => {
    const key = getBetweenSubjectsCombinationKey({ [factorName]: 'A' }, [factorName]);
    mockStorageEngine!.getStageData.mockResolvedValue({
      currentStage: { stageName: 'DEFAULT', color: DEFAULT_STAGE_COLOR },
      allStages: [{
        stageName: 'DEFAULT', color: DEFAULT_STAGE_COLOR, maxParticipants: 10, participantAssignmentMode: 'manual', manualDesiredParticipantsByCombination: { [key]: 10 }, disabledBetweenSubjectsCombinations: [key],
      }],
    });
    mockStorageEngine!.getAllParticipantsData.mockResolvedValue([{
      participantId: 'collision', stage: 'DEFAULT', rejected: false, completed: false, sequence: { parameters: { [factorName]: 'A' } },
    }]);
    const studyConfig = { factors: { [factorName]: ['A'] }, betweenSubjects: [factorName] } as unknown as StudyConfig;
    await act(async () => { render(<StageManagementItem studyId="test-study" studyConfig={studyConfig} />); });
    const toggle = screen.getByRole('checkbox', { name: 'Enable A for DEFAULT' }) as HTMLInputElement;
    expect(toggle.checked).toBe(false);
    expect(screen.getAllByRole('button', { name: 'Review 1 in-progress participant' })).toHaveLength(2);
    const target = screen.getByLabelText(`Desired participants for ${key} in DEFAULT`) as HTMLInputElement;
    expect(target.value).toBe('10');
    await act(async () => { fireEvent.change(target, { target: { value: '11' } }); });
    await act(async () => { fireEvent.blur(target); });
    expect(mockStorageEngine!.setStageDesiredParticipants).toHaveBeenCalledWith('test-study', 'DEFAULT', key, 11, { [key]: 10 });
    await act(async () => { fireEvent.click(toggle); });
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Yes, enable condition' })); });
    expect(mockStorageEngine!.setStageCombinationEnabled).toHaveBeenCalledWith('test-study', 'DEFAULT', key, true);
  });

  test('StageManagementItem populates derived groups and saves their complete condition keys', async () => {
    const studyConfig = {
      factors: {
        task: ['A', 'B'],
        interface: ['FFL', 'LaTeX'],
        assignment: { action: 'cross', factors: ['task', 'interface'] },
      },
      betweenSubjects: ['assignment'],
    } as unknown as StudyConfig;

    await act(async () => {
      render(<StageManagementItem studyId="test-study" studyConfig={studyConfig} />);
    });

    expect(screen.getAllByRole('checkbox', { name: /^Enable / })).toHaveLength(4);
    await act(async () => {
      fireEvent.click(screen.getByRole('checkbox', { name: 'Enable {"task":"A","interface":"FFL"} for DEFAULT' }));
    });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Yes, disable condition' }));
    });
    expect(mockStorageEngine!.setStageCombinationEnabled).toHaveBeenCalledWith(
      'test-study',
      'DEFAULT',
      getBetweenSubjectsCombinationKey({ assignment: { task: 'A', interface: 'FFL' } }, ['assignment']),
      false,
    );
  });

  test.each(['even', 'manual'])('StageManagementItem keeps the cap editable without groups when saved mode is %s', async (participantAssignmentMode) => {
    mockStorageEngine!.getStageData.mockResolvedValue({
      currentStage: { stageName: 'DEFAULT', color: DEFAULT_STAGE_COLOR },
      allStages: [{
        stageName: 'DEFAULT',
        color: DEFAULT_STAGE_COLOR,
        maxParticipants: 10,
        participantAssignmentMode,
        manualDesiredParticipantsByCombination: {},
      }],
    });
    await act(async () => {
      render(<StageManagementItem studyId="test-study" />);
    });

    expect(screen.queryByRole('button', { name: 'Manually' })).toBeNull();
    const maximum = screen.getByLabelText('Maximum participants for DEFAULT') as HTMLInputElement;
    expect(maximum.disabled).toBe(false);
    expect(maximum.value).toBe('10');
    await act(async () => { fireEvent.change(maximum, { target: { value: '11' } }); });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Save maximum participants for DEFAULT' }));
    });
    expect(mockStorageEngine!.updateStage).toHaveBeenCalledWith('test-study', 'DEFAULT', { maxParticipants: 11 });
  });

  test('StageManagementItem enables a nonzero cap without groups when manual mode was saved', async () => {
    mockStorageEngine!.getStageData.mockResolvedValue({
      currentStage: { stageName: 'DEFAULT', color: DEFAULT_STAGE_COLOR },
      allStages: [{
        stageName: 'DEFAULT',
        color: DEFAULT_STAGE_COLOR,
        participantAssignmentMode: 'manual',
        manualDesiredParticipantsByCombination: {},
      }],
    });
    await act(async () => {
      render(<StageManagementItem studyId="test-study" />);
    });
    await act(async () => {
      fireEvent.click(screen.getByRole('checkbox', { name: 'Limit participants' }));
    });

    expect(mockStorageEngine!.updateStage).toHaveBeenCalledWith('test-study', 'DEFAULT', { maxParticipants: 10, participantLimitEnabled: true });
  });

  test('StageManagementItem disables even allocations and enables manual assignments', async () => {
    const combinations = [
      getBetweenSubjectsCombinationKey({ letter: 'a' }, ['letter']),
      getBetweenSubjectsCombinationKey({ letter: 'b' }, ['letter']),
    ];
    mockStorageEngine!.getStageData.mockResolvedValue({
      currentStage: { stageName: 'DEFAULT', color: DEFAULT_STAGE_COLOR },
      allStages: [{
        stageName: 'DEFAULT', color: DEFAULT_STAGE_COLOR, maxParticipants: 4,
      }],
    });
    const studyConfig = {
      factors: { letter: ['a', 'b'] },
      betweenSubjects: ['letter'],
    } as unknown as StudyConfig;

    await act(async () => {
      render(<StageManagementItem studyId="test-study" studyConfig={studyConfig} />);
    });

    expect(screen.queryByLabelText(/Desired participants/)).toBeNull();
    expect(screen.getByText('Assign participants')).toBeDefined();
    expect(screen.getByText('Set a maximum number of participants who can enter this stage.')).toBeDefined();
    expect(screen.getByText('Choose whether that maximum is divided evenly or set for each condition.')).toBeDefined();
    expect(screen.getByText('Enter the maximum number of participants for this stage.')).toBeDefined();
    expect(screen.queryByText('Set and save a maximum before allocating participants across conditions.')).toBeNull();

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Manually' }));
    });
    expect(mockStorageEngine!.setStageParticipantAssignmentMode).toHaveBeenCalledWith('test-study', 'DEFAULT', 'manual', combinations);
  });

  test('StageManagementItem reports and reloads a failed stage change', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    mockStorageEngine!.getStageData.mockResolvedValue({
      currentStage: { stageName: 'DEFAULT', color: DEFAULT_STAGE_COLOR },
      allStages: [{ stageName: 'DEFAULT', color: DEFAULT_STAGE_COLOR, maxParticipants: 4 }],
    });
    mockStorageEngine!.setStageParticipantAssignmentMode.mockRejectedValueOnce(new Error('write failed'));
    const studyConfig = {
      factors: { letter: ['a', 'b'] },
      betweenSubjects: ['letter'],
    } as unknown as StudyConfig;

    await act(async () => {
      render(<StageManagementItem studyId="test-study" studyConfig={studyConfig} />);
    });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Manually' }));
    });

    expect(showNotification).toHaveBeenCalledWith(expect.objectContaining({
      title: 'Stage settings not saved',
      color: 'red',
    }));
    expect(mockStorageEngine!.getStageData).toHaveBeenCalledTimes(2);
  });

  test('StageManagementItem sets an initial limit of ten participants per condition group', async () => {
    mockStorageEngine!.getStageData
      .mockResolvedValueOnce({
        currentStage: { stageName: 'DEFAULT', color: DEFAULT_STAGE_COLOR },
        allStages: [{ stageName: 'DEFAULT', color: DEFAULT_STAGE_COLOR }],
      })
      .mockResolvedValueOnce({
        currentStage: { stageName: 'DEFAULT', color: DEFAULT_STAGE_COLOR },
        allStages: [{ stageName: 'DEFAULT', color: DEFAULT_STAGE_COLOR, maxParticipants: 20 }],
      });
    const studyConfig = {
      factors: { letter: ['a', 'b'] },
      betweenSubjects: ['letter'],
    } as unknown as StudyConfig;

    await act(async () => {
      render(<StageManagementItem studyId="test-study" studyConfig={studyConfig} />);
    });

    await act(async () => {
      fireEvent.click(screen.getByRole('checkbox', { name: 'Limit participants' }));
    });

    expect(mockStorageEngine!.updateStage).toHaveBeenCalledWith('test-study', 'DEFAULT', {
      maxParticipants: 20,
      participantLimitEnabled: true,
    });
    expect((screen.getByLabelText('Maximum participants for DEFAULT') as HTMLInputElement).value).toBe('20');
  });

  test('StageManagementItem enables limits at the assigned population when it exceeds the default', async () => {
    mockStorageEngine!.getStageData.mockResolvedValue({
      currentStage: { stageName: 'DEFAULT', color: DEFAULT_STAGE_COLOR },
      allStages: [{ stageName: 'DEFAULT', color: DEFAULT_STAGE_COLOR }],
    });
    mockStorageEngine!.getAllParticipantsData.mockResolvedValue(Array.from({ length: 11 }, () => ({
      stage: 'DEFAULT', rejected: false, completed: false,
    })));
    await act(async () => { render(<StageManagementItem studyId="test-study" />); });
    await act(async () => { fireEvent.click(screen.getByRole('checkbox', { name: 'Limit participants' })); });
    expect(mockStorageEngine!.updateStage).toHaveBeenCalledWith('test-study', 'DEFAULT', { maxParticipants: 11, participantLimitEnabled: true });
  });

  test('StageManagementItem displays the saved maximum only after persistence succeeds', async () => {
    let finishSave!: () => void;
    const pendingSave = new Promise<void>((resolve) => { finishSave = resolve; });
    mockStorageEngine!.updateStage.mockReturnValueOnce(pendingSave);
    mockStorageEngine!.getStageData
      .mockResolvedValueOnce({
        currentStage: { stageName: 'DEFAULT', color: DEFAULT_STAGE_COLOR },
        allStages: [{ stageName: 'DEFAULT', color: DEFAULT_STAGE_COLOR, maxParticipants: 4 }],
      });

    await act(async () => {
      render(<StageManagementItem studyId="test-study" />);
    });

    expect((screen.getByRole('button', { name: 'Save maximum participants for DEFAULT' }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(screen.getByLabelText('Maximum participants for DEFAULT'), { target: { value: '12' } });
    expect((screen.getByRole('button', { name: 'Save maximum participants for DEFAULT' }) as HTMLButtonElement).disabled).toBe(false);
    act(() => {
      fireEvent.click(screen.getByRole('button', { name: 'Save maximum participants for DEFAULT' }));
    });

    expect(mockStorageEngine!.updateStage).toHaveBeenCalledWith('test-study', 'DEFAULT', {
      maxParticipants: 12,
    });
    expect(screen.getByText('0 / 4')).toBeDefined();
    expect((screen.getByRole('button', { name: 'Save maximum participants for DEFAULT' }) as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByLabelText('Maximum participants for DEFAULT') as HTMLInputElement).disabled).toBe(true);
    expect((screen.getByRole('checkbox', { name: 'Limit participants' }) as HTMLInputElement).disabled).toBe(true);
    expect((screen.getByRole('button', { name: 'Active stage DEFAULT' }) as HTMLButtonElement).disabled).toBe(true);

    await act(async () => {
      finishSave();
      await pendingSave;
    });
    expect(screen.getByText('0 / 12')).toBeDefined();
    expect(mockStorageEngine!.getStageData).toHaveBeenCalledTimes(1);
  });

  test('StageManagementItem keeps a failed maximum save retryable without a recovery read', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    mockStorageEngine!.getStageData
      .mockResolvedValueOnce({
        currentStage: { stageName: 'DEFAULT', color: DEFAULT_STAGE_COLOR },
        allStages: [{ stageName: 'DEFAULT', color: DEFAULT_STAGE_COLOR, maxParticipants: 4 }],
      })
      .mockRejectedValue(new Error('offline read'));
    mockStorageEngine!.updateStage.mockRejectedValueOnce(new Error('offline write'));

    await act(async () => { render(<StageManagementItem studyId="test-study" />); });
    fireEvent.change(screen.getByLabelText('Maximum participants for DEFAULT'), { target: { value: '12' } });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Save maximum participants for DEFAULT' }));
    });

    expect(screen.getByText('0 / 4')).toBeDefined();
    expect((screen.getByLabelText('Maximum participants for DEFAULT') as HTMLInputElement).value).toBe('12');
    expect((screen.getByRole('button', { name: 'Save maximum participants for DEFAULT' }) as HTMLButtonElement).disabled).toBe(false);
    expect(showNotification).toHaveBeenCalledWith(expect.objectContaining({
      title: 'Stage settings not saved',
      // The backend's reason reaches the admin, such as a maximum below the assigned count.
      message: 'offline write',
    }));

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Save maximum participants for DEFAULT' }));
    });
    expect(mockStorageEngine!.updateStage).toHaveBeenCalledTimes(2);
    expect(mockStorageEngine!.updateStage).toHaveBeenLastCalledWith('test-study', 'DEFAULT', { maxParticipants: 12 });
    expect(screen.getByText('0 / 12')).toBeDefined();
    expect(mockStorageEngine!.getStageData).toHaveBeenCalledTimes(1);
  });

  test.each([true, false])('StageManagementItem preserves the confirmed limit when toggling to %s fails', async (enabled) => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    mockStorageEngine!.getStageData
      .mockResolvedValueOnce({
        currentStage: { stageName: 'DEFAULT', color: DEFAULT_STAGE_COLOR },
        allStages: [{
          stageName: 'DEFAULT', color: DEFAULT_STAGE_COLOR, maxParticipants: 4, participantLimitEnabled: !enabled,
        }],
      })
      .mockRejectedValue(new Error('offline read'));
    mockStorageEngine!.updateStage.mockRejectedValueOnce(new Error('offline write'));

    await act(async () => { render(<StageManagementItem studyId="test-study" />); });
    await act(async () => { fireEvent.click(screen.getByRole('checkbox', { name: 'Limit participants' })); });

    expect((screen.getByRole('checkbox', { name: 'Limit participants' }) as HTMLInputElement).checked).toBe(!enabled);
    expect((screen.getByRole('checkbox', { name: 'Limit participants' }) as HTMLInputElement).disabled).toBe(false);
    expect(screen.getByText(enabled ? '0 / Unlimited' : '0 / 4')).toBeDefined();

    await act(async () => { fireEvent.click(screen.getByRole('checkbox', { name: 'Limit participants' })); });
    expect((screen.getByRole('checkbox', { name: 'Limit participants' }) as HTMLInputElement).checked).toBe(enabled);
    expect(screen.getByText(enabled ? '0 / 4' : '0 / Unlimited')).toBeDefined();
    expect(mockStorageEngine!.updateStage).toHaveBeenCalledTimes(2);
    expect(mockStorageEngine!.getStageData).toHaveBeenCalledTimes(1);
  });

  test('StageManagementItem retains the saved maximum and manual allocations while limits are off', async () => {
    const firstCombination = getBetweenSubjectsCombinationKey({ letter: 'a' }, ['letter']);
    const secondCombination = getBetweenSubjectsCombinationKey({ letter: 'b' }, ['letter']);
    const manualStage = {
      stageName: 'DEFAULT',
      color: DEFAULT_STAGE_COLOR,
      maxParticipants: 14,
      participantAssignmentMode: 'manual' as const,
      manualDesiredParticipantsByCombination: {
        [firstCombination]: 6,
        [secondCombination]: 8,
      },
    };
    mockStorageEngine!.getStageData
      .mockResolvedValueOnce({
        currentStage: { stageName: 'DEFAULT', color: DEFAULT_STAGE_COLOR },
        allStages: [manualStage],
      })
      .mockResolvedValueOnce({
        currentStage: { stageName: 'DEFAULT', color: DEFAULT_STAGE_COLOR },
        allStages: [{ ...manualStage, participantLimitEnabled: false }],
      })
      .mockResolvedValueOnce({
        currentStage: { stageName: 'DEFAULT', color: DEFAULT_STAGE_COLOR },
        allStages: [{ ...manualStage, participantLimitEnabled: true }],
      });
    const studyConfig = {
      factors: { letter: ['a', 'b'] },
      betweenSubjects: ['letter'],
    } as unknown as StudyConfig;

    await act(async () => {
      render(<StageManagementItem studyId="test-study" studyConfig={studyConfig} />);
    });

    await act(async () => {
      fireEvent.click(screen.getByRole('checkbox', { name: 'Limit participants' }));
    });

    expect(mockStorageEngine!.updateStage).toHaveBeenCalledWith('test-study', 'DEFAULT', {
      participantLimitEnabled: false,
    });
    expect((screen.getByLabelText('Maximum participants for DEFAULT') as HTMLInputElement).value).toBe('14');
    expect(screen.queryByLabelText(/Desired participants/)).toBeNull();
    expect(screen.getByText('0 / 6')).toBeDefined();
    expect(screen.getByText('0 / 8')).toBeDefined();

    await act(async () => {
      fireEvent.click(screen.getByRole('checkbox', { name: 'Limit participants' }));
    });

    expect(mockStorageEngine!.updateStage).toHaveBeenLastCalledWith('test-study', 'DEFAULT', {
      maxParticipants: 14,
      participantLimitEnabled: true,
    });
    expect((screen.getByLabelText('Maximum participants for DEFAULT') as HTMLInputElement).value).toBe('14');
    const desiredParticipantInputs = screen.getAllByLabelText(/Desired participants/) as HTMLInputElement[];
    expect(desiredParticipantInputs.map((input) => input.value)).toEqual(['6', '8']);
    desiredParticipantInputs.forEach((input) => {
      expect(input.disabled).toBe(false);
    });
  });

  test('StageManagementItem keeps the maximum in sync with manual assignments', async () => {
    const firstCombination = getBetweenSubjectsCombinationKey({ letter: 'a' }, ['letter']);
    const secondCombination = getBetweenSubjectsCombinationKey({ letter: 'b' }, ['letter']);
    mockStorageEngine!.getStageData.mockResolvedValue({
      currentStage: { stageName: 'DEFAULT', color: DEFAULT_STAGE_COLOR },
      allStages: [{
        stageName: 'DEFAULT',
        color: DEFAULT_STAGE_COLOR,
        maxParticipants: 4,
        desiredParticipantsByCombination: {
          [firstCombination]: 1,
          [secondCombination]: 2,
        },
      }],
    });
    const studyConfig = {
      factors: { letter: ['a', 'b'] },
      betweenSubjects: ['letter'],
    } as unknown as StudyConfig;

    await act(async () => {
      render(<StageManagementItem studyId="test-study" studyConfig={studyConfig} />);
    });

    expect(screen.queryByRole('alert')).toBeNull();
    const maximumParticipantInput = screen.getByLabelText('Maximum participants for DEFAULT') as HTMLInputElement;
    expect(maximumParticipantInput.hasAttribute('disabled')).toBe(true);
    expect(maximumParticipantInput.value).toBe('3');
    screen.getAllByLabelText(/Desired participants/).forEach((input) => {
      expect(input.hasAttribute('disabled')).toBe(false);
    });
  });

  // ── DataManagementItem ───────────────────────────────────────────────────

  test('DataManagementItem returns null when storageEngine is undefined', async () => {
    mockStorageEngine = undefined;
    let container: HTMLElement;
    await act(async () => {
      ({ container } = render(<DataManagementItem studyId="test-study" refresh={async () => []} />));
    });
    expect(container!.firstChild).toBeNull();
  });

  test('DataManagementItem renders main actions and "No snapshots" when snapshots empty', async () => {
    await act(async () => {
      render(<DataManagementItem studyId="test-study" refresh={async () => []} />);
    });
    expect(screen.getByText('Data Management')).toBeDefined();
    expect(screen.getByText('No snapshots.')).toBeDefined();
  });

  test('DataManagementItem renders snapshot table rows when snapshots exist', async () => {
    mockStorageEngine!.getSnapshots.mockResolvedValue({
      'test-study-snapshot-2026T01:00': {
        name: 'my-snapshot',
        participantCounts: { completed: 4, inProgress: 2, rejected: 1 },
      },
    });
    await act(async () => {
      render(<DataManagementItem studyId="test-study" refresh={async () => []} />);
    });
    expect(screen.getByText('my-snapshot')).toBeDefined();
    expect(screen.getByText('Completed')).toBeDefined();
    expect(screen.getByText('In Progress')).toBeDefined();
    expect(screen.getByText('Rejected')).toBeDefined();
    expect(screen.getByText('4')).toBeDefined();
    expect(screen.getByText('2')).toBeDefined();
    expect(screen.getByText('1')).toBeDefined();
    expect(screen.getByText('DownloadButtons')).toBeDefined();
  });

  test('DataManagementItem sorts snapshots by newest creation date first', async () => {
    mockStorageEngine!.getSnapshots.mockResolvedValue({
      'test-study-snapshot-2026-06-09T01:00:00': {
        name: 'older-snapshot',
        participantCounts: { completed: 1, inProgress: 0, rejected: 0 },
      },
      'test-study-snapshot-2026-06-10T01:00:00': {
        name: 'newer-snapshot',
        participantCounts: { completed: 2, inProgress: 0, rejected: 0 },
      },
    });

    await act(async () => {
      render(<DataManagementItem studyId="test-study" refresh={async () => []} />);
    });

    expect(screen.getAllByText(/-snapshot$/).map((element) => element.textContent)).toEqual([
      'newer-snapshot',
      'older-snapshot',
    ]);
  });

  test('DataManagementItem backfills missing snapshot participant counts', async () => {
    mockStorageEngine!.getSnapshots.mockResolvedValue({
      'dev-test-study-snapshot-2026T01:00': { name: 'my-snapshot' },
    });
    mockStorageEngine!.getAllParticipantsData.mockResolvedValue([
      { completed: true, rejected: false },
      { completed: true, rejected: { reason: 'quality', timestamp: 1 } },
      { completed: false, rejected: false },
      { completed: false, rejected: false },
      { completed: false, rejected: { reason: 'duplicate', timestamp: 2 } },
      { completed: false, rejected: false, timedOut: true },
      { completed: true, rejected: false, timedOut: true },
    ]);

    await act(async () => {
      render(<DataManagementItem studyId="test-study" refresh={async () => []} />);
    });

    await waitFor(() => {
      expect(mockStorageEngine!.updateSnapshotParticipantCounts).toHaveBeenCalledWith(
        'test-study',
        'dev-test-study-snapshot-2026T01:00',
        {
          completed: 1, inProgress: 2, rejected: 2, timedOut: 1, completedLate: 1,
        },
      );
    });
    expect(mockStorageEngine!.getAllParticipantsData).toHaveBeenCalledWith('test-study-snapshot-2026T01:00');
    expect(screen.getAllByText('1').length).toBe(3);
    expect(screen.getAllByText('2').length).toBe(2);
  });

  test('DataManagementItem backfills missing snapshot participant counts one at a time', async () => {
    let resolveFirstBackfill: (participants: unknown[]) => void = () => { };
    const firstBackfill = new Promise((resolve) => {
      resolveFirstBackfill = resolve;
    });
    let resolveFirstUpdate: () => void = () => { };
    const firstUpdate = new Promise<void>((resolve) => {
      resolveFirstUpdate = resolve;
    });
    mockStorageEngine!.getSnapshots.mockResolvedValue({
      'dev-test-study-snapshot-2026T01:00': { name: 'first-snapshot' },
      'dev-test-study-snapshot-2026T02:00': { name: 'second-snapshot' },
    });
    mockStorageEngine!.getAllParticipantsData.mockImplementation((snapshotStudyId: string) => {
      if (snapshotStudyId === 'test-study-snapshot-2026T01:00') {
        return firstBackfill;
      }

      return Promise.resolve([{ completed: false, rejected: false }]);
    });
    mockStorageEngine!.updateSnapshotParticipantCounts.mockImplementation((_, snapshotName: string) => {
      if (snapshotName === 'dev-test-study-snapshot-2026T01:00') {
        return firstUpdate;
      }

      return Promise.resolve();
    });

    await act(async () => {
      render(<DataManagementItem studyId="test-study" refresh={async () => []} />);
    });

    await waitFor(() => {
      expect(mockStorageEngine!.getAllParticipantsData).toHaveBeenCalledTimes(1);
    });
    expect(mockStorageEngine!.getAllParticipantsData).toHaveBeenCalledWith('test-study-snapshot-2026T01:00');
    expect(mockStorageEngine!.updateSnapshotParticipantCounts).not.toHaveBeenCalled();

    await act(async () => {
      resolveFirstBackfill([{ completed: true, rejected: false }]);
      await firstBackfill;
    });

    await waitFor(() => {
      expect(mockStorageEngine!.updateSnapshotParticipantCounts).toHaveBeenCalledTimes(1);
    });
    expect(mockStorageEngine!.getAllParticipantsData).toHaveBeenCalledTimes(1);

    await act(async () => {
      resolveFirstUpdate();
      await firstUpdate;
    });

    await waitFor(() => {
      expect(mockStorageEngine!.getAllParticipantsData).toHaveBeenCalledTimes(2);
    });
    expect(mockStorageEngine!.getAllParticipantsData).toHaveBeenCalledWith('test-study-snapshot-2026T02:00');
  });

  test('DataManagementItem keeps snapshot actions available when count backfill fails', async () => {
    const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => { });
    mockStorageEngine!.getSnapshots.mockResolvedValue({
      'dev-test-study-snapshot-2026T01:00': { name: 'snap-one' },
    });
    mockStorageEngine!.getAllParticipantsData.mockRejectedValue(new Error('snapshot unavailable'));

    await act(async () => {
      render(<DataManagementItem studyId="test-study" refresh={async () => []} />);
    });

    await waitFor(() => {
      // One per status column: completed, in progress, rejected, timed out, completed late.
      expect(screen.getAllByText('Unavailable').length).toBe(5);
    });
    expect(screen.getByRole('button', { name: 'Rename snapshot snap-one' })).toBeDefined();
    expect(screen.getByRole('button', { name: 'Restore snapshot snap-one' })).toBeDefined();
    expect(screen.getByRole('button', { name: 'Delete snapshot snap-one' })).toBeDefined();
    expect(consoleSpy).toHaveBeenCalledWith(
      'Failed to backfill participant counts for snapshot dev-test-study-snapshot-2026T01:00:',
      expect.any(Error),
    );
  });

  test('DataManagementItem getDateFromSnapshotName returns null for key without snapshot pattern', async () => {
    mockStorageEngine!.getSnapshots.mockResolvedValue({
      'plain-key': { name: 'no-date-snap' },
    });
    await act(async () => {
      render(<DataManagementItem studyId="test-study" refresh={async () => []} />);
    });
    // snapshot renders but date cell is null — just verify the row appears without throwing
    expect(screen.getByText('no-date-snap')).toBeDefined();
  });

  test('DataManagementItem createSnapshot called via handleCreateSnapshot', async () => {
    await act(async () => {
      render(<DataManagementItem studyId="test-study" refresh={async () => []} />);
    });
    fireEvent.click(screen.getByText('Snapshot'));
    expect(openConfirmModal).toHaveBeenCalled();
    // invoke the onConfirm callback directly
    const call = (openConfirmModal as ReturnType<typeof vi.fn>).mock.calls[0][0];
    await act(async () => { await call.onConfirm(); });
    expect(mockStorageEngine!.createSnapshot).toHaveBeenCalledWith('test-study', false);
  });

  test('DataManagementItem handleArchiveData calls createSnapshot with archive=true', async () => {
    await act(async () => {
      render(<DataManagementItem studyId="test-study" refresh={async () => []} />);
    });
    // open archive modal
    fireEvent.click(screen.getByText('Archive'));
    // type the study id to enable the button
    const input = screen.getByPlaceholderText('test-study');
    fireEvent.change(input, { target: { value: 'test-study' } });
    // The second "Archive" text is the confirm button inside the modal
    const archiveButtons = screen.getAllByText('Archive').map((el) => el.closest('button')!);
    await act(async () => { fireEvent.click(archiveButtons[archiveButtons.length - 1]); });
    expect(mockStorageEngine!.createSnapshot).toHaveBeenCalledWith('test-study', true);
  });

  test.each(['SUCCESS', 'FAILED'] as const)('DataManagementItem shows the archive backup after incomplete cleanup (%s)', async (status) => {
    const error = {
      title: 'Live data cleanup incomplete.',
      message: 'A backup was created. Files outside that backup were left in live storage.',
    };
    const warning = { ...error, color: 'red' };
    mockStorageEngine!.createSnapshot.mockResolvedValue(status === 'SUCCESS'
      ? { status, notifications: [warning] }
      : { status, error });
    mockStorageEngine!.getSnapshots.mockResolvedValueOnce({}).mockResolvedValue({
      'test-study-snapshot-2026-06-10T01:00:00': { name: 'archive backup' },
    });
    const refresh = vi.fn().mockRejectedValueOnce(new Error('participant read failed'));
    render(<DataManagementItem studyId="test-study" refresh={refresh} />);
    fireEvent.click(screen.getByText('Archive'));
    fireEvent.change(screen.getByPlaceholderText('test-study'), { target: { value: 'test-study' } });
    const archiveButtons = screen.getAllByRole('button', { name: 'Archive' });
    fireEvent.click(archiveButtons[archiveButtons.length - 1]);

    expect(await screen.findByRole('button', { name: 'Restore snapshot archive backup' })).toBeDefined();
    expect(refresh).toHaveBeenCalledOnce();
    expect(showNotification).toHaveBeenCalledWith(warning);
  });

  test('DataManagementItem handleDeleteLive calls removeSnapshotOrLive', async () => {
    await act(async () => {
      render(<DataManagementItem studyId="test-study" refresh={async () => []} />);
    });
    fireEvent.click(screen.getByText('Delete'));
    const input = screen.getByPlaceholderText('test-study');
    fireEvent.change(input, { target: { value: 'test-study' } });
    // The second "Delete" text is the confirm button inside the modal
    const deleteButtons = screen.getAllByText('Delete').map((el) => el.closest('button')!);
    await act(async () => { fireEvent.click(deleteButtons[deleteButtons.length - 1]); });
    expect(mockStorageEngine!.removeSnapshotOrLive).toHaveBeenCalledWith('test-study', 'test-study');
  });

  test('DataManagementItem rename snapshot action works from snapshot row', async () => {
    mockStorageEngine!.getSnapshots.mockResolvedValue({
      'test-study-snapshot-2026T01:00': { name: 'snap-one' },
    });
    await act(async () => {
      render(<DataManagementItem studyId="test-study" refresh={async () => []} />);
    });
    const pencilBtn = screen.getByRole('button', { name: 'Rename snapshot snap-one' });
    fireEvent.click(pencilBtn);
    const renameInput = screen.getByPlaceholderText('test-study-snapshot-2026T01:00');
    fireEvent.change(renameInput, { target: { value: 'new-name' } });
    await act(async () => { fireEvent.click(screen.getByText('Rename')); });
    expect(mockStorageEngine!.renameSnapshot).toHaveBeenCalledWith('test-study-snapshot-2026T01:00', 'new-name', 'test-study');
  });

  test('DataManagementItem delete snapshot modal calls removeSnapshotOrLive', async () => {
    mockStorageEngine!.getSnapshots.mockResolvedValue({
      'test-study-snapshot-2026T01:00': { name: 'snap-one' },
    });
    await act(async () => {
      render(<DataManagementItem studyId="test-study" refresh={async () => []} />);
    });
    const trashBtn = screen.getByRole('button', { name: 'Delete snapshot snap-one' });
    fireEvent.click(trashBtn);
    const input = screen.getByPlaceholderText('test-study');
    fireEvent.change(input, { target: { value: 'test-study' } });
    // The second "Delete" text is the confirm button inside the modal
    const deleteButtons = screen.getAllByText('Delete').map((el) => el.closest('button')!);
    await act(async () => { fireEvent.click(deleteButtons[deleteButtons.length - 1]); });
    expect(mockStorageEngine!.removeSnapshotOrLive).toHaveBeenCalledWith('test-study-snapshot-2026T01:00', 'test-study');
  });

  test('DataManagementItem restore snapshot modal fires via openConfirmModal', async () => {
    mockStorageEngine!.getSnapshots.mockResolvedValue({
      'test-study-snapshot-2026T01:00': { name: 'snap-one' },
    });
    await act(async () => {
      render(<DataManagementItem studyId="test-study" refresh={async () => []} />);
    });
    const refreshBtn = screen.getByRole('button', { name: 'Restore snapshot snap-one' });
    fireEvent.click(refreshBtn);
    expect(openConfirmModal).toHaveBeenCalled();
    const call = (openConfirmModal as ReturnType<typeof vi.fn>).mock.calls[0][0];
    await act(async () => { await call.onConfirm(); });
    expect(mockStorageEngine!.restoreSnapshot).toHaveBeenCalledWith('test-study', 'test-study-snapshot-2026T01:00');
  });

  test.each([false, true])('DataManagementItem shows the backup and restore error even if participant refresh fails: %s', async (failRefresh) => {
    const selected = 'test-study-snapshot-2026-06-09T01:00:00';
    const backup = 'test-study-snapshot-2026-06-10T01:00:00';
    const initialSnapshots = { [selected]: { name: 'selected snapshot' } };
    const error = { title: 'Restore failed', message: 'A backup was created before the restore failed.' };
    mockStorageEngine!.getSnapshots.mockResolvedValueOnce(initialSnapshots).mockResolvedValue({
      ...initialSnapshots,
      [backup]: { name: 'recovery backup' },
    });
    mockStorageEngine!.restoreSnapshot.mockResolvedValueOnce({ status: 'FAILED', error });
    const refresh = vi.fn().mockResolvedValue([]);
    if (failRefresh) refresh.mockRejectedValueOnce(new Error('participant read failed'));

    render(<DataManagementItem studyId="test-study" refresh={refresh} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Restore snapshot selected snapshot' }));
    const restore = vi.mocked(openConfirmModal).mock.calls[0][0];
    await act(async () => { await restore.onConfirm?.(); });

    expect(showNotification).toHaveBeenCalledWith({ ...error, color: 'red' });
    expect(refresh).toHaveBeenCalledTimes(1);
    fireEvent.click(await screen.findByRole('button', { name: 'Restore snapshot recovery backup' }));
    const recover = vi.mocked(openConfirmModal).mock.calls[1][0];
    await act(async () => { await recover.onConfirm?.(); });
    expect(mockStorageEngine!.restoreSnapshot).toHaveBeenLastCalledWith('test-study', backup);
  });

  test('DataManagementItem snapshotAction shows notification on failure', async () => {
    mockStorageEngine!.createSnapshot.mockResolvedValue({
      status: 'ERROR',
      error: { title: 'Test error', message: 'Something went wrong' },
    });
    await act(async () => {
      render(<DataManagementItem studyId="test-study" refresh={async () => []} />);
    });
    fireEvent.click(screen.getByText('Snapshot'));
    const call = (openConfirmModal as ReturnType<typeof vi.fn>).mock.calls[0][0];
    await act(async () => { await call.onConfirm(); });
    expect(showNotification).toHaveBeenCalledWith(expect.objectContaining({ color: 'red' }));
  });
});
