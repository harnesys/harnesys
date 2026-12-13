import type { BoardStatus, BoardStatusInput, StatusCategory } from '@harnesys/contracts';
import { BoardValidationException } from '../../domain/issue/board.error.ts';
import type { BoardStatusRecord } from '../../domain/issue/board.ts';
import type { BoardStatusesTable } from '../persistence/schema/org-db.ts';

type StatusRow = Pick<
  BoardStatusesTable,
  | 'key'
  | 'label'
  | 'category'
  | 'order'
  | 'color'
  | 'is_entry'
  | 'max_runs_per_status'
  | 'max_concurrent_runs'
>;

export interface BoardStatusPatch {
  label: string;
  category: string;
  order: number;
  color: string | null;
  is_entry: number;
  max_runs_per_status: number | null;
  max_concurrent_runs: number | null;
}

export function toStatus(row: StatusRow): BoardStatusRecord {
  return {
    key: row.key,
    label: row.label,
    category: row.category as StatusCategory,
    order: row.order,
    ...(row.color !== null ? { color: row.color } : {}),
    isEntry: row.is_entry === 1,
    maxRunsPerStatus: row.max_runs_per_status,
    maxConcurrentRuns: row.max_concurrent_runs,
  };
}

export function toStatusRow(
  orgId: string,
  boardId: string,
  status: BoardStatusRecord,
): BoardStatusesTable {
  return {
    id: crypto.randomUUID(),
    org_id: orgId,
    board_id: boardId,
    key: status.key,
    label: status.label,
    category: status.category,
    order: status.order,
    color: status.color ?? null,
    is_entry: status.isEntry ? 1 : 0,
    max_runs_per_status: status.maxRunsPerStatus ?? null,
    max_concurrent_runs: status.maxConcurrentRuns ?? null,
  };
}

export function toStatusPatch(status: BoardStatusRecord): BoardStatusPatch {
  return {
    label: status.label,
    category: status.category,
    order: status.order,
    color: status.color ?? null,
    is_entry: status.isEntry ? 1 : 0,
    max_runs_per_status: status.maxRunsPerStatus ?? null,
    max_concurrent_runs: status.maxConcurrentRuns ?? null,
  };
}

export function buildStatus(
  current: BoardStatusRecord[],
  input: BoardStatusInput,
): BoardStatusRecord {
  const key = requireStatusKey(input);
  const label = requireStatusLabel(input);
  assertUniqueKey(current, key);
  return {
    key,
    label,
    category: input.category ?? 'backlog',
    order: input.order ?? nextOrder(current),
    ...(input.color === undefined ? {} : { color: input.color }),
    isEntry: input.isEntry ?? false,
    maxRunsPerStatus: input.maxRunsPerStatus ?? null,
    maxConcurrentRuns: input.maxConcurrentRuns ?? null,
  };
}

export function requireStatus(current: BoardStatusRecord[], key: string): BoardStatusRecord {
  const existing = current.find((status) => status.key === key);
  if (!existing) {
    throw new BoardValidationException([{ field: 'statuses', code: 'unknown-key', key }]);
  }
  return existing;
}

export function assertImmutableKey(input: BoardStatusInput, key: string): void {
  if (input.key !== undefined && input.key !== key) {
    throw new BoardValidationException([{ field: 'statuses', code: 'immutable-key', key }]);
  }
}

export function mergeStatus(
  existing: BoardStatusRecord,
  input: BoardStatusInput,
): BoardStatusRecord {
  return {
    key: existing.key,
    label: input.label ?? existing.label,
    category: input.category ?? existing.category,
    order: input.order ?? existing.order,
    color: input.color ?? existing.color,
    isEntry: input.isEntry ?? existing.isEntry,
    maxRunsPerStatus:
      input.maxRunsPerStatus === undefined
        ? (existing.maxRunsPerStatus ?? null)
        : input.maxRunsPerStatus,
    maxConcurrentRuns:
      input.maxConcurrentRuns === undefined
        ? (existing.maxConcurrentRuns ?? null)
        : input.maxConcurrentRuns,
  };
}

export function entryKeyOf(status: BoardStatusRecord): string | undefined {
  return status.isEntry ? status.key : undefined;
}

export function applyEntryExclusive(
  statuses: BoardStatusRecord[],
  winnerKey?: string,
): BoardStatusRecord[] {
  const winner =
    statuses.find((status) => status.key === winnerKey && status.isEntry) ??
    statuses.find((status) => status.isEntry);
  if (!winner) {
    return statuses;
  }
  return statuses.map((status) =>
    status.isEntry && status.key !== winner.key ? { ...status, isEntry: false } : status,
  );
}

export function nextOrder(statuses: BoardStatusRecord[]): number {
  return statuses.reduce((max, status) => Math.max(max, status.order), -1) + 1;
}

function requireStatusKey(input: BoardStatusInput): string {
  if (!input.key) {
    throw new BoardValidationException([{ field: 'statuses', code: 'missing-key' }]);
  }
  return input.key;
}

function requireStatusLabel(input: BoardStatusInput): string {
  if (input.label === undefined) {
    throw new BoardValidationException([{ field: 'statuses', code: 'empty-label' }]);
  }
  return input.label;
}

function assertUniqueKey(current: BoardStatus[], key: string): void {
  if (current.some((status) => status.key === key)) {
    throw new BoardValidationException([{ field: 'statuses', code: 'dup-key', key }]);
  }
}
