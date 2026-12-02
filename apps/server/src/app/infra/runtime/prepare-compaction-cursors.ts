import type { PendingSessionEvent } from 'harnesys';
import { type Kysely, type Transaction } from 'kysely';
import type { OrgDB } from '../persistence/schema/org-db.ts';

type OrgExecutor = Kysely<OrgDB> | Transaction<OrgDB>;

type CursorCompaction = Extract<PendingSessionEvent, { type: 'compaction' }>;

function needsThreadCursor(event: PendingSessionEvent): event is CursorCompaction {
  return (
    event.type === 'compaction' &&
    event.coveredUntilThreadSeq === undefined &&
    typeof event.coveredUntilRunId === 'string' &&
    typeof event.coveredUntilSeq === 'number'
  );
}

export function createCompactionCursorPreparer() {
  return async function prepareCompactionCursors(
    executor: OrgExecutor,
    orgId: string,
    _runId: string,
    _threadId: string,
    events: PendingSessionEvent[],
  ): Promise<PendingSessionEvent[]> {
    if (!events.some(needsThreadCursor)) {
      return events;
    }
    const prepared: PendingSessionEvent[] = [];
    for (const event of events) {
      prepared.push(await stampThreadCursor(executor, orgId, event));
    }
    return prepared;
  };
}

async function stampThreadCursor(
  executor: OrgExecutor,
  orgId: string,
  event: PendingSessionEvent,
): Promise<PendingSessionEvent> {
  if (!needsThreadCursor(event)) {
    return event;
  }
  const boundary = {
    runId: event.coveredUntilRunId as string,
    seq: event.coveredUntilSeq as number,
  };
  const row = await executor
    .selectFrom('run_events')
    .select('thread_seq')
    .where('org_id', '=', orgId)
    .where('run_id', '=', boundary.runId)
    .where('seq', '=', boundary.seq)
    .executeTakeFirst();
  if (!row) {
    return { ...event, durable: false, unresolvedReason: 'boundary-not-persisted' };
  }
  return { ...event, coveredUntilThreadSeq: row.thread_seq };
}
