import { renderHook } from '@testing-library/react';
import { MRT_ColumnDef as MrtColumnDef, useMantineReactTable } from 'mantine-react-table';
import { describe, expect, test } from 'vitest';
import {
  getParticipantDuration, getParticipantEndTime, getParticipantStartTime, timeColumnSorting,
} from '../participantTimes';

type Answers = Parameters<typeof getParticipantStartTime>[0];
type Row = { id: string; answers: Answers };

const answers = (...times: [number, number][]): Answers => Object.fromEntries(
  times.map(([startTime, endTime], index) => [`task_${index}`, { startTime, endTime }]),
);

const NOV_1 = Date.UTC(2026, 10, 1);
const NOV_20 = Date.UTC(2026, 10, 20);
const DEC_3 = Date.UTC(2026, 11, 3);

// A mix of valid, missing, and zero/unset times, deliberately out of order.
const rows: Row[] = [
  { id: 'dec', answers: answers([DEC_3, DEC_3 + 5_000]) },
  { id: 'empty', answers: {} },
  { id: 'nov1', answers: answers([NOV_1 + 1_000, NOV_1 + 4_000], [NOV_1, NOV_1 + 2_000]) },
  { id: 'zero', answers: answers([0, -1], [0, 0]) },
  { id: 'nov20', answers: answers([NOV_20, NOV_20 + 60_000]) },
  { id: 'startedOnly', answers: answers([NOV_20 + 1, -1]) },
  // More rows than TanStack's auto sorting function samples, so the explicit sortingFn is what is exercised.
  ...Array.from({ length: 12 }, (_, i) => ({ id: `filler${i}`, answers: {} })),
];

function sortedIds(accessorFn: (row: Row) => number | undefined, desc: boolean) {
  const columns: MrtColumnDef<Row>[] = [{
    id: 'time', header: 'Time', accessorFn, ...timeColumnSorting,
  }];
  const { result } = renderHook(() => useMantineReactTable({
    columns,
    data: rows,
    getRowId: (row) => row.id,
    initialState: { sorting: [{ id: 'time', desc }] },
  }));
  return result.current.getSortedRowModel().rows.map((row) => row.id).filter((id) => !id.startsWith('filler'));
}

describe('participant time helpers', () => {
  test('use the earliest positive start and latest positive end', () => {
    const value = answers([NOV_1 + 1_000, NOV_1 + 4_000], [NOV_1, NOV_1 + 2_000], [0, -1]);
    expect(getParticipantStartTime(value)).toBe(NOV_1);
    expect(getParticipantEndTime(value)).toBe(NOV_1 + 4_000);
    expect(getParticipantDuration(value)).toBe(4_000);
  });

  test('return undefined rather than invalid numbers when times are missing or zero', () => {
    for (const value of [{}, answers([0, -1]), answers([0, 0])]) {
      expect(getParticipantStartTime(value)).toBeUndefined();
      expect(getParticipantEndTime(value)).toBeUndefined();
      expect(getParticipantDuration(value)).toBeUndefined();
    }
    expect(getParticipantDuration(answers([NOV_1, -1]))).toBeUndefined();
    expect(getParticipantDuration(answers([0, NOV_1]))).toBeUndefined();
  });
});

describe('time column sorting', () => {
  const byStart = (row: Row) => getParticipantStartTime(row.answers);
  const byDuration = (row: Row) => getParticipantDuration(row.answers);

  test('start time sorts ascending with missing values last', () => {
    const ids = sortedIds(byStart, false);
    expect(ids.slice(0, 4)).toEqual(['nov1', 'nov20', 'startedOnly', 'dec']);
    expect(ids.slice(4).sort()).toEqual(['empty', 'zero']);
  });

  test('start time sorts descending with missing values still last', () => {
    const ids = sortedIds(byStart, true);
    expect(ids.slice(0, 4)).toEqual(['dec', 'startedOnly', 'nov20', 'nov1']);
    expect(ids.slice(4).sort()).toEqual(['empty', 'zero']);
  });

  test('duration sorts in both directions with missing values last', () => {
    const missing = ['empty', 'startedOnly', 'zero'];
    const asc = sortedIds(byDuration, false);
    expect(asc.slice(0, 3)).toEqual(['nov1', 'dec', 'nov20']);
    expect(asc.slice(3).sort()).toEqual(missing);

    const desc = sortedIds(byDuration, true);
    expect(desc.slice(0, 3)).toEqual(['nov20', 'dec', 'nov1']);
    expect(desc.slice(3).sort()).toEqual(missing);
  });
});
