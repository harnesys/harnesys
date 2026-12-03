import { THREAD_HISTORY_RANGE_MAX_EVENTS } from '@harnesys/contracts';
import { type Kysely, sql, type Transaction } from 'kysely';
import { waitingForProfileIdFromEvents } from '../../application/threads/thread-waiting-profile.ts';
import type { OrgDB } from '../persistence/schema/org-db.ts';
import type { RunEventAgentRow } from '../runtime/run-event-rows.ts';
import { rowsToSessionEvents, runEventRowsQuery } from '../runtime/run-event-rows.ts';

const WAITING_SCAN_LIMIT = 50;
const WAITING_EVENT_TYPES = ['placement.decided', 'wait.started'];
const PAGE_BOUNDARY_MAX = 20;
const LOOSE_PAGE_MAX = 200;

type OrgExecutor = Kysely<OrgDB> | Transaction<OrgDB>;

export async function maxThreadSeqOf(
  executor: OrgExecutor,
  orgId: string,
  threadId: string,
): Promise<number> {
  const row = await executor
    .selectFrom('run_events')
    .select(sql<number | null>`MAX(thread_seq)`.as('value'))
    .where('org_id', '=', orgId)
    .where('thread_id', '=', threadId)
    .executeTakeFirst();
  return row?.value ?? 0;
}

export async function waitingForProfileIdOf(
  executor: OrgExecutor,
  orgId: string,
  threadId: string,
): Promise<string | undefined> {
  const rows = await runEventRowsQuery(executor)
    .where('run_events.org_id', '=', orgId)
    .where('run_events.thread_id', '=', threadId)
    .where('run_events.type', 'in', WAITING_EVENT_TYPES)
    .orderBy('run_events.thread_seq', 'desc')
    .limit(WAITING_SCAN_LIMIT)
    .execute();
  return waitingForProfileIdFromEvents(rowsToSessionEvents(rows).reverse());
}

export async function firstUserThreadSeqOf(
  executor: OrgExecutor,
  orgId: string,
  threadId: string,
): Promise<number | null> {
  const row = await executor
    .selectFrom('run_events')
    .select(sql<number | null>`MIN(thread_seq)`.as('value'))
    .where('org_id', '=', orgId)
    .where('thread_id', '=', threadId)
    .where('type', '=', 'user')
    .executeTakeFirst();
  return row?.value ?? null;
}

export async function boundaryLooseSeqsOf(
  executor: OrgExecutor,
  orgId: string,
  threadId: string,
  pageStart: number,
): Promise<number[]> {
  const rows = await executor
    .selectFrom('run_events')
    .select(['thread_seq', 'run_id'])
    .where('org_id', '=', orgId)
    .where('thread_id', '=', threadId)
    .where('thread_seq', '<', pageStart)
    .orderBy('thread_seq', 'desc')
    .limit(PAGE_BOUNDARY_MAX)
    .execute();
  const seqs: number[] = [];
  for (const row of rows) {
    if (row.run_id !== null) {
      break;
    }
    seqs.push(row.thread_seq);
  }
  return seqs;
}

export async function looseSeqsInRangeOf(
  executor: OrgExecutor,
  orgId: string,
  threadId: string,
  fromThreadSeq: number,
  toThreadSeq: number,
): Promise<number[]> {
  const rows = await executor
    .selectFrom('run_events')
    .select('thread_seq')
    .where('org_id', '=', orgId)
    .where('thread_id', '=', threadId)
    .where('run_id', 'is', null)
    .where('thread_seq', '>=', fromThreadSeq)
    .where('thread_seq', '<=', toThreadSeq)
    .orderBy('thread_seq')
    .execute();
  return rows.map((row) => row.thread_seq);
}

export async function looseSeqsAfterOf(
  executor: OrgExecutor,
  orgId: string,
  threadId: string,
  afterThreadSeq: number,
): Promise<number[]> {
  const rows = await executor
    .selectFrom('run_events')
    .select('thread_seq')
    .where('org_id', '=', orgId)
    .where('thread_id', '=', threadId)
    .where('run_id', 'is', null)
    .where('thread_seq', '>', afterThreadSeq)
    .orderBy('thread_seq')
    .execute();
  return rows.map((row) => row.thread_seq);
}

export async function loosePageOf(
  executor: OrgExecutor,
  orgId: string,
  threadId: string,
  beforeThreadSeq?: number | null,
): Promise<{ seqs: number[]; hasMore: boolean }> {
  const scoped = executor
    .selectFrom('run_events')
    .select('thread_seq')
    .where('org_id', '=', orgId)
    .where('thread_id', '=', threadId)
    .where('run_id', 'is', null);
  const query = beforeThreadSeq == null ? scoped : scoped.where('thread_seq', '<', beforeThreadSeq);
  const rows = await query
    .orderBy('thread_seq', 'desc')
    .limit(LOOSE_PAGE_MAX + 1)
    .execute();
  const seqs = rows.slice(0, LOOSE_PAGE_MAX).map((row) => row.thread_seq);
  const truncated = rows.length > LOOSE_PAGE_MAX;
  const minSeq = seqs.length > 0 ? (seqs[seqs.length - 1] as number) : 0;
  const hasMore =
    truncated || (seqs.length > 0 && (await hasEventsBeforeOf(executor, orgId, threadId, minSeq)));
  return { seqs, hasMore };
}

export async function hasEventsBeforeOf(
  executor: OrgExecutor,
  orgId: string,
  threadId: string,
  threadSeq: number,
): Promise<boolean> {
  const row = await executor
    .selectFrom('run_events')
    .select('thread_seq')
    .where('org_id', '=', orgId)
    .where('thread_id', '=', threadId)
    .where('thread_seq', '<', threadSeq)
    .orderBy('thread_seq', 'desc')
    .limit(1)
    .executeTakeFirst();
  return row !== undefined;
}

export async function eventRowsAfterOf(
  executor: OrgExecutor,
  orgId: string,
  threadId: string,
  afterThreadSeq: number,
  limit: number,
): Promise<RunEventAgentRow[]> {
  return runEventRowsQuery(executor)
    .where('run_events.org_id', '=', orgId)
    .where('run_events.thread_id', '=', threadId)
    .where('run_events.thread_seq', '>', afterThreadSeq)
    .orderBy('run_events.thread_seq')
    .limit(limit)
    .execute();
}

export async function eventRowsInRangeOf(
  executor: OrgExecutor,
  orgId: string,
  threadId: string,
  fromThreadSeq: number,
  toThreadSeq: number,
): Promise<RunEventAgentRow[]> {
  return runEventRowsQuery(executor)
    .where('run_events.org_id', '=', orgId)
    .where('run_events.thread_id', '=', threadId)
    .where('run_events.thread_seq', '>=', fromThreadSeq)
    .where('run_events.thread_seq', '<', toThreadSeq)
    .orderBy('run_events.thread_seq')
    .limit(THREAD_HISTORY_RANGE_MAX_EVENTS + 1)
    .execute();
}

export async function toolEventRowsOf(
  executor: OrgExecutor,
  orgId: string,
  threadId: string,
): Promise<RunEventAgentRow[]> {
  return runEventRowsQuery(executor)
    .where('run_events.org_id', '=', orgId)
    .where('run_events.thread_id', '=', threadId)
    .where('run_events.type', '=', 'tool')
    .orderBy('run_events.thread_seq')
    .execute();
}

export async function pageRowsOf(
  executor: OrgExecutor,
  orgId: string,
  threadId: string,
  runIds: readonly string[],
  userSeqs: readonly number[],
): Promise<RunEventAgentRow[]> {
  if (runIds.length === 0 && userSeqs.length === 0) {
    return [];
  }
  const scoped = runEventRowsQuery(executor)
    .where('run_events.org_id', '=', orgId)
    .where('run_events.thread_id', '=', threadId);
  if (runIds.length === 0) {
    return scoped
      .where('run_events.thread_seq', 'in', [...userSeqs])
      .orderBy('run_events.thread_seq')
      .execute();
  }
  if (userSeqs.length === 0) {
    return scoped
      .where('run_events.run_id', 'in', [...runIds])
      .orderBy('run_events.thread_seq')
      .execute();
  }
  return scoped
    .where((eb) =>
      eb.or([
        eb('run_events.run_id', 'in', [...runIds]),
        eb('run_events.thread_seq', 'in', [...userSeqs]),
      ]),
    )
    .orderBy('run_events.thread_seq')
    .execute();
}
