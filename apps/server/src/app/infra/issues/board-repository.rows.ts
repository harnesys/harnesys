import type { BoardStatus, IssueBoardStatus } from '@harnesys/contracts';
import type { Kysely, Transaction } from 'kysely';
import type {
  BoardRuleRecord,
  BoardStatusRecord,
  IssueBoardInsert,
  IssueBoardRecord,
} from '../../domain/issue/board.ts';
import type {
  BoardRulesTable,
  BoardStatusesTable,
  IssueBoardsTable,
  OrgDB,
} from '../persistence/schema/org-db.ts';
import { toRuleRecord } from './board-rule-mapper.ts';
import { toStatus } from './board-status-mapper.ts';

type OrgExecutor = Kysely<OrgDB> | Transaction<OrgDB>;

export async function hydrateBoard(
  executor: OrgExecutor,
  orgId: string,
  row: IssueBoardsTable,
): Promise<IssueBoardRecord> {
  return toBoardRecord(
    row,
    await loadStatuses(executor, orgId, row.id),
    await loadRules(executor, orgId, row.id),
  );
}

export async function listBoardRows(
  executor: OrgExecutor,
  orgId: string,
  options?: { includeArchived?: boolean },
): Promise<IssueBoardsTable[]> {
  let query = executor
    .selectFrom('issue_boards')
    .selectAll()
    .where('org_id', '=', orgId)
    .orderBy('created_at', 'asc');
  if (options?.includeArchived !== true) {
    query = query.where('status', '!=', 'archived').where('archived_at', 'is', null);
  }
  return await query.execute();
}

export async function loadStatuses(
  executor: OrgExecutor,
  orgId: string,
  boardId: string,
): Promise<BoardStatusRecord[]> {
  const rows = await executor
    .selectFrom('board_statuses')
    .selectAll()
    .where('org_id', '=', orgId)
    .where('board_id', '=', boardId)
    .orderBy('order', 'asc')
    .orderBy('key', 'asc')
    .execute();
  return rows.map(toStatus);
}

async function loadRules(
  executor: OrgExecutor,
  orgId: string,
  boardId: string,
): Promise<BoardRuleRecord[]> {
  const rows = await executor
    .selectFrom('board_rules')
    .selectAll()
    .where('org_id', '=', orgId)
    .where('board_id', '=', boardId)
    .orderBy('position', 'asc')
    .orderBy('created_at', 'asc')
    .orderBy('id', 'asc')
    .execute();
  return rows.map(toRuleRecord);
}

export async function hydrateBoardRows(
  executor: OrgExecutor,
  orgId: string,
  rows: IssueBoardsTable[],
): Promise<IssueBoardRecord[]> {
  if (rows.length === 0) {
    return [];
  }
  const boardIds = rows.map((row) => row.id);
  const statuses = await executor
    .selectFrom('board_statuses')
    .selectAll()
    .where('org_id', '=', orgId)
    .where('board_id', 'in', boardIds)
    .orderBy('order', 'asc')
    .orderBy('key', 'asc')
    .execute();
  const rules = await executor
    .selectFrom('board_rules')
    .selectAll()
    .where('org_id', '=', orgId)
    .where('board_id', 'in', boardIds)
    .orderBy('position', 'asc')
    .orderBy('created_at', 'asc')
    .orderBy('id', 'asc')
    .execute();
  return rows.map((row) =>
    toBoardRecord(row, statusesFor(statuses, row.id), rulesFor(rules, row.id)),
  );
}

function statusesFor(rows: BoardStatusesTable[], boardId: string): BoardStatusRecord[] {
  return rows.filter((row) => row.board_id === boardId).map(toStatus);
}

function rulesFor(rows: BoardRulesTable[], boardId: string): BoardRuleRecord[] {
  return rows.filter((row) => row.board_id === boardId).map(toRuleRecord);
}

export async function persistEntrySwaps(
  executor: OrgExecutor,
  orgId: string,
  boardId: string,
  statuses: BoardStatus[],
): Promise<void> {
  for (const status of statuses) {
    await executor
      .updateTable('board_statuses')
      .set({ is_entry: status.isEntry ? 1 : 0 })
      .where('org_id', '=', orgId)
      .where('board_id', '=', boardId)
      .where('key', '=', status.key)
      .execute();
  }
}

export function toBoardRecord(
  row: IssueBoardsTable,
  statuses: BoardStatusRecord[],
  rules: BoardRuleRecord[],
): IssueBoardRecord {
  return {
    id: row.id,
    orgId: row.org_id,
    name: row.name,
    description: row.description,
    color: row.color,
    icon: row.icon,
    status: row.status as IssueBoardStatus,
    departmentId: row.department_id,
    archivedAt: row.archived_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    statuses,
    rules,
    maxRunsPerStatus: row.max_runs_per_status ?? 10,
    maxConcurrentRuns: row.max_concurrent_runs ?? null,
  };
}

export function toBoardRow(rec: IssueBoardInsert): IssueBoardsTable {
  return {
    id: rec.id,
    org_id: rec.orgId,
    name: rec.name,
    description: rec.description,
    color: rec.color,
    icon: rec.icon,
    status: rec.status,
    archived_at: rec.archivedAt,
    department_id: rec.departmentId ?? null,
    max_runs_per_status: rec.maxRunsPerStatus ?? 10,
    max_concurrent_runs: rec.maxConcurrentRuns ?? null,
    created_at: rec.createdAt,
    updated_at: rec.updatedAt,
  };
}
