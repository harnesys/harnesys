import { and, eq, gte, lte } from 'drizzle-orm';
import { codedRunError, type SessionEvent, type TruncateThreadResult } from 'harnesys';
import type { OrgSqliteDb } from '../org-sqlite/org-sqlite-session.ts';
import {
  type RunEventRow,
  runEventsTable,
  runsTable,
  threadLogDeletionsTable,
  threadsTable,
} from '../org-sqlite/schema/index.ts';
import { bumpConversationCount } from '../org-sqlite/thread-transcript.store.ts';

export interface RemoveThreadEventResult {
  removed: SessionEvent | null;
  runDeleted: boolean;
}

export function rowToEvent(
  row: RunEventRow,
  agent?: { id?: string | null; name?: string | null },
): SessionEvent {
  const meta = row.metadata ? (JSON.parse(row.metadata) as Record<string, unknown>) : {};
  return {
    ...(agent?.id ? { agentId: agent.id } : {}),
    ...(agent?.name ? { agentName: agent.name } : {}),
    ...(meta as object),
    type: row.type,
    ...(row.seq === null ? {} : { seq: row.seq }),
    ...(row.runId === null ? {} : { runId: row.runId }),
    threadSeq: row.threadSeq,
    conversational: row.conversational === 1,
  } as SessionEvent;
}

export function truncateThreadEvents(
  tx: OrgSqliteDb,
  orgId: string,
  threadId: string,
  threadSeq: number,
): TruncateThreadResult {
  const target = tx
    .select()
    .from(runEventsTable)
    .where(
      and(
        eq(runEventsTable.orgId, orgId),
        eq(runEventsTable.threadId, threadId),
        eq(runEventsTable.threadSeq, threadSeq),
      ),
    )
    .get();
  if (!target) {
    throw codedRunError('unknown_event', `event ${threadId}:${threadSeq} not found`);
  }
  const cutoff = rowToEvent(target);
  const tail = tx
    .select()
    .from(runEventsTable)
    .where(
      and(
        eq(runEventsTable.orgId, orgId),
        eq(runEventsTable.threadId, threadId),
        gte(runEventsTable.threadSeq, threadSeq),
      ),
    )
    .all();
  for (const row of tail) {
    tx.delete(runEventsTable)
      .where(
        and(
          eq(runEventsTable.orgId, orgId),
          eq(runEventsTable.threadId, threadId),
          eq(runEventsTable.threadSeq, row.threadSeq),
        ),
      )
      .run();
  }
  const conversational = tail.filter((row) => row.conversational === 1).length;
  bumpConversationCount(tx, threadId, -conversational);
  const lastThreadSeq = tail.reduce((max, row) => Math.max(max, row.threadSeq), threadSeq);
  const tailRunIds = new Set(
    tail.map((row) => row.runId).filter((runId): runId is string => runId !== null),
  );
  const removedRunIds = deleteEmptiedRuns(tx, orgId, tailRunIds);
  clearThreadLastErrorForRuns(tx, threadId, tailRunIds);
  const remainingUserCount = tx
    .select({ threadSeq: runEventsTable.threadSeq })
    .from(runEventsTable)
    .where(
      and(
        eq(runEventsTable.orgId, orgId),
        eq(runEventsTable.threadId, threadId),
        eq(runEventsTable.type, 'user'),
      ),
    )
    .all().length;
  tx.insert(threadLogDeletionsTable)
    .values({
      threadId,
      fromThreadSeq: threadSeq,
      toThreadSeq: lastThreadSeq,
      deletedAt: Date.now(),
    })
    .run();
  return { cutoff, lastThreadSeq, removedEvents: tail.length, removedRunIds, remainingUserCount };
}

export function removeThreadEventRow(
  tx: OrgSqliteDb,
  orgId: string,
  threadId: string,
  threadSeq: number,
): RemoveThreadEventResult {
  const target = tx
    .select()
    .from(runEventsTable)
    .where(
      and(
        eq(runEventsTable.orgId, orgId),
        eq(runEventsTable.threadId, threadId),
        eq(runEventsTable.threadSeq, threadSeq),
      ),
    )
    .get();
  if (!target) {
    return { removed: null, runDeleted: false };
  }
  const removed = rowToEvent(target);
  tx.delete(runEventsTable)
    .where(
      and(
        eq(runEventsTable.orgId, orgId),
        eq(runEventsTable.threadId, threadId),
        eq(runEventsTable.threadSeq, threadSeq),
      ),
    )
    .run();
  if (target.conversational === 1) {
    bumpConversationCount(tx, threadId, -1);
  }
  const runIds = target.runId === null ? new Set<string>() : new Set([target.runId]);
  const deleted = deleteEmptiedRuns(tx, orgId, runIds).length > 0;
  if (target.type === 'run.failed' || target.type === 'error') {
    clearThreadLastErrorForRuns(tx, threadId, runIds);
  }
  tx.insert(threadLogDeletionsTable)
    .values({ threadId, fromThreadSeq: threadSeq, toThreadSeq: threadSeq, deletedAt: Date.now() })
    .run();
  return { removed, runDeleted: deleted };
}

export function removeThreadEventRange(
  tx: OrgSqliteDb,
  orgId: string,
  threadId: string,
  fromThreadSeq: number,
  toThreadSeq: number,
): { removed: SessionEvent | null; removedRunIds: string[] } {
  const rows = tx
    .select()
    .from(runEventsTable)
    .where(
      and(
        eq(runEventsTable.orgId, orgId),
        eq(runEventsTable.threadId, threadId),
        gte(runEventsTable.threadSeq, fromThreadSeq),
        lte(runEventsTable.threadSeq, toThreadSeq),
      ),
    )
    .all();
  if (rows.length === 0) {
    return { removed: null, removedRunIds: [] };
  }
  const cutoffRow = rows.find((row) => row.threadSeq === toThreadSeq) ?? rows[rows.length - 1];
  const removed = cutoffRow ? rowToEvent(cutoffRow) : null;
  for (const row of rows) {
    tx.delete(runEventsTable)
      .where(
        and(
          eq(runEventsTable.orgId, orgId),
          eq(runEventsTable.threadId, threadId),
          eq(runEventsTable.threadSeq, row.threadSeq),
        ),
      )
      .run();
  }
  const conversational = rows.filter((row) => row.conversational === 1).length;
  bumpConversationCount(tx, threadId, -conversational);
  const runIds = new Set(
    rows.map((row) => row.runId).filter((runId): runId is string => runId !== null),
  );
  const removedRunIds = deleteEmptiedRuns(tx, orgId, runIds);
  clearThreadLastErrorForRuns(tx, threadId, runIds);
  tx.insert(threadLogDeletionsTable)
    .values({ threadId, fromThreadSeq, toThreadSeq, deletedAt: Date.now() })
    .run();
  return { removed, removedRunIds };
}

function deleteEmptiedRuns(tx: OrgSqliteDb, orgId: string, runIds: Set<string>): string[] {
  const removed: string[] = [];
  for (const id of runIds) {
    const left = tx
      .select({ threadSeq: runEventsTable.threadSeq })
      .from(runEventsTable)
      .where(and(eq(runEventsTable.orgId, orgId), eq(runEventsTable.runId, id)))
      .limit(1)
      .get();
    if (!left) {
      tx.delete(runsTable)
        .where(and(eq(runsTable.orgId, orgId), eq(runsTable.runId, id)))
        .run();
      removed.push(id);
    }
  }
  return removed;
}

function clearThreadLastErrorForRuns(tx: OrgSqliteDb, threadId: string, runIds: Set<string>): void {
  if (runIds.size === 0) {
    return;
  }
  const row = tx
    .select({ metadata: threadsTable.metadata })
    .from(threadsTable)
    .where(eq(threadsTable.id, threadId))
    .get();
  if (!row) {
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
  tx.update(threadsTable)
    .set({ metadata: JSON.stringify(metadata) })
    .where(eq(threadsTable.id, threadId))
    .run();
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
