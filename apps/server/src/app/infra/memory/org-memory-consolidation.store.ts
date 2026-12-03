import type { Kysely, Selectable, Transaction } from 'kysely';
import type { OrgSession } from '../persistence/persistence-provider.ts';
import { rowLocked } from '../persistence/row-lock.query.ts';
import type { MemoryConsolidationsTable, OrgDB } from '../persistence/schema/org-db.ts';

export type OrgExecutor = Kysely<OrgDB> | Transaction<OrgDB>;
type ConsolidationRow = Selectable<MemoryConsolidationsTable>;

export interface ConsolidationCursor {
  orgId: string;
  agentName: string;
  threadId: string;
  lastRunId: string;
  lastSeq: number;
  updatedAt: string;
}

export async function findConsolidationCursor(
  executor: OrgExecutor,
  orgId: string,
  agentName: string,
  threadId: string,
): Promise<ConsolidationCursor | undefined> {
  const row = await executor
    .selectFrom('memory_consolidations')
    .selectAll()
    .where('org_id', '=', orgId)
    .where('agent_name', '=', agentName)
    .where('thread_id', '=', threadId)
    .executeTakeFirst();
  return row === undefined ? undefined : toCursor(row);
}

export async function lockConsolidationCursor(
  executor: OrgExecutor,
  session: OrgSession,
  cursor: ConsolidationCursor,
): Promise<ConsolidationCursor> {
  await executor
    .insertInto('memory_consolidations')
    .values({
      org_id: cursor.orgId,
      agent_name: cursor.agentName,
      thread_id: cursor.threadId,
      last_run_id: '',
      last_seq: 0,
      updated_at: cursor.updatedAt,
    })
    .onConflict((conflict) => conflict.columns(['org_id', 'agent_name', 'thread_id']).doNothing())
    .execute();
  const row = await rowLocked(
    executor
      .selectFrom('memory_consolidations')
      .selectAll()
      .where('org_id', '=', cursor.orgId)
      .where('agent_name', '=', cursor.agentName)
      .where('thread_id', '=', cursor.threadId),
    session,
  ).executeTakeFirstOrThrow();
  return toCursor(row);
}

export async function saveConsolidationCursor(
  executor: OrgExecutor,
  cursor: ConsolidationCursor,
): Promise<void> {
  await executor
    .insertInto('memory_consolidations')
    .values({
      org_id: cursor.orgId,
      agent_name: cursor.agentName,
      thread_id: cursor.threadId,
      last_run_id: cursor.lastRunId,
      last_seq: cursor.lastSeq,
      updated_at: cursor.updatedAt,
    })
    .onConflict((conflict) =>
      conflict.columns(['org_id', 'agent_name', 'thread_id']).doUpdateSet({
        last_run_id: cursor.lastRunId,
        last_seq: cursor.lastSeq,
        updated_at: cursor.updatedAt,
      }),
    )
    .execute();
}

export function consolidationAlreadyApplied(
  current: ConsolidationCursor,
  next: ConsolidationCursor,
): boolean {
  return current.lastRunId === next.lastRunId && current.lastSeq >= next.lastSeq;
}

function toCursor(row: ConsolidationRow): ConsolidationCursor {
  return {
    orgId: row.org_id,
    agentName: row.agent_name,
    threadId: row.thread_id,
    lastRunId: row.last_run_id,
    lastSeq: row.last_seq,
    updatedAt: row.updated_at,
  };
}
