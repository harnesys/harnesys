import type { CompactionOutcome, CompactionRequest } from 'harnesys';
import { RUN_NON_TERMINAL } from 'harnesys';
import { type Kysely, type Transaction } from 'kysely';
import type { OrgDB } from '../persistence/schema/org-db.ts';

type OrgExecutor = Kysely<OrgDB> | Transaction<OrgDB>;

export type CompactionRequestStatus = 'pending' | 'consumed' | 'settled' | 'withdrawn';

export interface CompactionRequestRecord {
  requestId: string;
  threadId: string;
  targetRunId: string;
  status: CompactionRequestStatus;
  queuedAt: string;
  settledAt: string | null;
}

export async function enqueueCompactionRequest(
  executor: OrgExecutor,
  orgId: string,
  request: CompactionRequest,
): Promise<void> {
  await executor
    .insertInto('compaction_requests')
    .values({
      org_id: orgId,
      request_id: request.requestId,
      thread_id: request.threadId,
      target_run_id: request.targetRunId,
      status: 'pending',
      queued_at: new Date().toISOString(),
    })
    .onConflict((conflict) => conflict.doNothing())
    .execute();
}

export async function takePendingCompactionRequest(
  executor: OrgExecutor,
  orgId: string,
  threadId: string,
  runId: string,
): Promise<CompactionRequest | null> {
  const head = executor
    .selectFrom('compaction_requests')
    .select('request_id')
    .where('org_id', '=', orgId)
    .where('thread_id', '=', threadId)
    .where('target_run_id', '=', runId)
    .where('status', '=', 'pending')
    .orderBy('queued_at')
    .limit(1);
  const row = await executor
    .updateTable('compaction_requests')
    .set({ status: 'consumed' })
    .where('org_id', '=', orgId)
    .where('request_id', 'in', head)
    .returning(['request_id', 'thread_id', 'target_run_id'])
    .executeTakeFirst();
  return row === undefined
    ? null
    : { requestId: row.request_id, threadId: row.thread_id, targetRunId: row.target_run_id };
}

export async function settleCompactionRequest(
  executor: OrgExecutor,
  orgId: string,
  requestId: string,
  outcome: CompactionOutcome,
): Promise<void> {
  await executor
    .updateTable('compaction_requests')
    .set({
      status: 'settled',
      outcome_json: JSON.stringify(outcome),
      settled_at: new Date().toISOString(),
    })
    .where('org_id', '=', orgId)
    .where('request_id', '=', requestId)
    .where('status', 'in', ['pending', 'consumed'])
    .execute();
}

export async function readCompactionOutcome(
  executor: OrgExecutor,
  orgId: string,
  requestId: string,
): Promise<CompactionOutcome | null> {
  const row = await executor
    .selectFrom('compaction_requests')
    .select('outcome_json')
    .where('org_id', '=', orgId)
    .where('request_id', '=', requestId)
    .where('status', '=', 'settled')
    .executeTakeFirst();
  if (!row?.outcome_json) {
    return null;
  }
  try {
    return JSON.parse(row.outcome_json) as CompactionOutcome;
  } catch {
    return null;
  }
}

export async function readCompactionRequest(
  executor: OrgExecutor,
  orgId: string,
  requestId: string,
): Promise<CompactionRequestRecord | null> {
  const row = await executor
    .selectFrom('compaction_requests')
    .selectAll()
    .where('org_id', '=', orgId)
    .where('request_id', '=', requestId)
    .executeTakeFirst();
  if (!row) {
    return null;
  }
  return {
    requestId: row.request_id,
    threadId: row.thread_id,
    targetRunId: row.target_run_id,
    status: row.status as CompactionRequestStatus,
    queuedAt: row.queued_at,
    settledAt: row.settled_at,
  };
}

export async function withdrawCompactionRequest(
  executor: OrgExecutor,
  orgId: string,
  requestId: string,
): Promise<void> {
  await executor
    .updateTable('compaction_requests')
    .set({ status: 'withdrawn', settled_at: new Date().toISOString() })
    .where('org_id', '=', orgId)
    .where('request_id', '=', requestId)
    .where('status', '=', 'pending')
    .execute();
}

export async function hasPendingCompactionRequest(
  executor: OrgExecutor,
  orgId: string,
  threadId: string,
): Promise<boolean> {
  const row = await executor
    .selectFrom('compaction_requests')
    .select('request_id')
    .where('org_id', '=', orgId)
    .where('thread_id', '=', threadId)
    .where('status', '=', 'pending')
    .where('target_run_id', 'not in', (eb) =>
      eb
        .selectFrom('runs')
        .select('run_id')
        .where('org_id', '=', orgId)
        .where('status', 'not in', [...RUN_NON_TERMINAL]),
    )
    .limit(1)
    .executeTakeFirst();
  return row !== undefined;
}
