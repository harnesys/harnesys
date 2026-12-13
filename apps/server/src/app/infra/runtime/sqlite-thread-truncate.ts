import { codedRunError, type SessionEvent, type TruncateThreadResult } from 'harnesys';
import type { Kysely, Transaction } from 'kysely';
import { bumpThreadConversationCount } from '../org-sqlite/thread-conversation-count.ts';
import type { OrgDB } from '../persistence/schema/org-db.ts';
import { refreshThreadRunLocators } from './run-thread-locators.ts';

type ThreadWriteExecutor = Kysely<OrgDB> | Transaction<OrgDB>;

interface EventRow {
  metadata: string | null;
  type: string;
  seq: number | null;
  run_id: string | null;
  thread_seq: number;
  conversational: number;
}

export interface RunEventRecord {
  metadata: string | null;
  type: string;
  seq: number | null;
  runId: string | null;
  threadSeq: number;
  conversational: number;
  at?: number;
}

export interface RemoveThreadEventResult {
  removed: SessionEvent | null;
  runDeleted: boolean;
}

export function rowToEvent(
  row: RunEventRecord,
  agent?: { id?: string | null; name?: string | null },
): SessionEvent {
  const meta = row.metadata ? (JSON.parse(row.metadata) as Record<string, unknown>) : {};
  return {
    ...(agent?.id ? { agentId: agent.id } : {}),
    ...(agent?.name ? { agentName: agent.name } : {}),
    ...(meta as object),
    type: row.type,
    ...(row.at === undefined ? {} : { at: row.at }),
    ...(row.seq === null ? {} : { seq: row.seq }),
    ...(row.runId === null ? {} : { runId: row.runId }),
    threadSeq: row.threadSeq,
    conversational: row.conversational === 1,
  } as SessionEvent;
}

function eventRecordOf(row: EventRow): RunEventRecord {
  return {
    metadata: row.metadata,
    type: row.type,
    seq: row.seq,
    runId: row.run_id,
    threadSeq: row.thread_seq,
    conversational: row.conversational,
  };
}

async function eventAtOf(
  executor: ThreadWriteExecutor,
  orgId: string,
  threadId: string,
  threadSeq: number,
): Promise<EventRow | undefined> {
  return executor
    .selectFrom('run_events')
    .selectAll()
    .where('org_id', '=', orgId)
    .where('thread_id', '=', threadId)
    .where('thread_seq', '=', threadSeq)
    .executeTakeFirst();
}

export async function truncateThreadEvents(
  executor: ThreadWriteExecutor,
  orgId: string,
  threadId: string,
  threadSeq: number,
): Promise<TruncateThreadResult> {
  const target = await eventAtOf(executor, orgId, threadId, threadSeq);
  if (target === undefined) {
    throw codedRunError('unknown_event', `event ${threadId}:${threadSeq} not found`);
  }
  const cutoff = rowToEvent(eventRecordOf(target));
  const tail = await executor
    .selectFrom('run_events')
    .selectAll()
    .where('org_id', '=', orgId)
    .where('thread_id', '=', threadId)
    .where('thread_seq', '>=', threadSeq)
    .orderBy('thread_seq')
    .execute();
  await executor
    .deleteFrom('run_events')
    .where('org_id', '=', orgId)
    .where('thread_id', '=', threadId)
    .where('thread_seq', '>=', threadSeq)
    .execute();
  const conversational = tail.filter((row) => row.conversational === 1).length;
  await bumpThreadConversationCount(executor, orgId, threadId, -conversational);
  const lastThreadSeq = tail.reduce((max, row) => Math.max(max, row.thread_seq), threadSeq);
  const tailRunIds = new Set(
    tail.map((row) => row.run_id).filter((runId): runId is string => runId !== null),
  );
  const removedRunIds = await deleteEmptiedRuns(executor, orgId, tailRunIds);
  await refreshThreadRunLocators(executor, orgId, threadId);
  await clearThreadLastErrorForRuns(executor, orgId, threadId, tailRunIds);
  const remainingUserCount = (
    await executor
      .selectFrom('run_events')
      .select('thread_seq')
      .where('org_id', '=', orgId)
      .where('thread_id', '=', threadId)
      .where('type', '=', 'user')
      .execute()
  ).length;
  await executor
    .insertInto('thread_log_deletions')
    .values({
      org_id: orgId,
      thread_id: threadId,
      from_thread_seq: threadSeq,
      to_thread_seq: lastThreadSeq,
      deleted_at: Date.now(),
    })
    .execute();
  return { cutoff, lastThreadSeq, removedEvents: tail.length, removedRunIds, remainingUserCount };
}

export async function removeThreadEventRow(
  executor: ThreadWriteExecutor,
  orgId: string,
  threadId: string,
  threadSeq: number,
): Promise<RemoveThreadEventResult> {
  const target = await eventAtOf(executor, orgId, threadId, threadSeq);
  if (target === undefined) {
    return { removed: null, runDeleted: false };
  }
  const removed = rowToEvent(eventRecordOf(target));
  await executor
    .deleteFrom('run_events')
    .where('org_id', '=', orgId)
    .where('thread_id', '=', threadId)
    .where('thread_seq', '=', threadSeq)
    .execute();
  if (target.conversational === 1) {
    await bumpThreadConversationCount(executor, orgId, threadId, -1);
  }
  const runIds = target.run_id === null ? new Set<string>() : new Set([target.run_id]);
  const deleted = (await deleteEmptiedRuns(executor, orgId, runIds)).length > 0;
  await refreshThreadRunLocators(executor, orgId, threadId);
  if (target.type === 'run.failed' || target.type === 'error') {
    await clearThreadLastErrorForRuns(executor, orgId, threadId, runIds);
  }
  await executor
    .insertInto('thread_log_deletions')
    .values({
      org_id: orgId,
      thread_id: threadId,
      from_thread_seq: threadSeq,
      to_thread_seq: threadSeq,
      deleted_at: Date.now(),
    })
    .execute();
  return { removed, runDeleted: deleted };
}

export async function removeThreadEventRange(
  executor: ThreadWriteExecutor,
  orgId: string,
  threadId: string,
  fromThreadSeq: number,
  toThreadSeq: number,
): Promise<{ removed: SessionEvent | null; removedRunIds: string[] }> {
  const rows = await executor
    .selectFrom('run_events')
    .selectAll()
    .where('org_id', '=', orgId)
    .where('thread_id', '=', threadId)
    .where('thread_seq', '>=', fromThreadSeq)
    .where('thread_seq', '<=', toThreadSeq)
    .execute();
  if (rows.length === 0) {
    return { removed: null, removedRunIds: [] };
  }
  const cutoffRow = rows.find((row) => row.thread_seq === toThreadSeq) ?? rows[rows.length - 1];
  const removed = cutoffRow ? rowToEvent(eventRecordOf(cutoffRow)) : null;
  await executor
    .deleteFrom('run_events')
    .where('org_id', '=', orgId)
    .where('thread_id', '=', threadId)
    .where('thread_seq', '>=', fromThreadSeq)
    .where('thread_seq', '<=', toThreadSeq)
    .execute();
  const conversational = rows.filter((row) => row.conversational === 1).length;
  await bumpThreadConversationCount(executor, orgId, threadId, -conversational);
  const runIds = new Set(
    rows.map((row) => row.run_id).filter((runId): runId is string => runId !== null),
  );
  const removedRunIds = await deleteEmptiedRuns(executor, orgId, runIds);
  await refreshThreadRunLocators(executor, orgId, threadId);
  await clearThreadLastErrorForRuns(executor, orgId, threadId, runIds);
  await executor
    .insertInto('thread_log_deletions')
    .values({
      org_id: orgId,
      thread_id: threadId,
      from_thread_seq: fromThreadSeq,
      to_thread_seq: toThreadSeq,
      deleted_at: Date.now(),
    })
    .execute();
  return { removed, removedRunIds };
}

async function deleteEmptiedRuns(
  executor: ThreadWriteExecutor,
  orgId: string,
  runIds: Set<string>,
): Promise<string[]> {
  const removed: string[] = [];
  for (const id of runIds) {
    const left = await executor
      .selectFrom('run_events')
      .select('thread_seq')
      .where('org_id', '=', orgId)
      .where('run_id', '=', id)
      .limit(1)
      .executeTakeFirst();
    if (left === undefined) {
      await executor
        .deleteFrom('runs')
        .where('org_id', '=', orgId)
        .where('run_id', '=', id)
        .execute();
      removed.push(id);
    }
  }
  return removed;
}

async function clearThreadLastErrorForRuns(
  executor: ThreadWriteExecutor,
  orgId: string,
  threadId: string,
  runIds: Set<string>,
): Promise<void> {
  if (runIds.size === 0) {
    return;
  }
  const row = await executor
    .selectFrom('threads')
    .select('metadata')
    .where('org_id', '=', orgId)
    .where('id', '=', threadId)
    .executeTakeFirst();
  if (row === undefined) {
    return;
  }
  const metadata = parseThreadMetadata(row.metadata);
  const lastError = metadata.lastError;
  if (!lastError || typeof lastError !== 'object' || Array.isArray(lastError)) {
    return;
  }
  const runId = (lastError as Record<string, unknown>).runId;
  if (typeof runId !== 'string' || !runIds.has(runId)) {
    return;
  }
  delete metadata.lastError;
  await executor
    .updateTable('threads')
    .set({ metadata: JSON.stringify(metadata) })
    .where('org_id', '=', orgId)
    .where('id', '=', threadId)
    .execute();
}

function parseThreadMetadata(raw: string): Record<string, unknown> {
  try {
    const parsed: unknown = JSON.parse(raw);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : {};
  } catch {
    return {};
  }
}
