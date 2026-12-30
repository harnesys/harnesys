import {
  codedRunError,
  type PendingSessionEvent,
  RUN_TERMINAL_STATUSES,
  type RunAttribution,
  type RunCreateInput,
  type RunLifecycleStatus,
  type RunPurpose,
  type RunRecord,
  type RunTransitionPatch,
  type SessionEvent,
} from 'harnesys';
import { sql } from 'kysely';
import { type RunAttributionRow, runAttributionOf } from '../org-sqlite/run-attribution.ts';
import { isUniqueViolation } from '../persistence/db-constraint.ts';
import type { RunEventAppendWithinTx, RunWriteExecutor } from './run-append-context.ts';

export interface RunRecordRow extends RunAttributionRow {
  runId: string;
  threadId: string;
  agentId: string | null;
  agentName: string;
  status: string;
  interruptId: string | null;
  waitFireAt: number | null;
  wakeKey: string | null;
  parentRunId: string | null;
  attempt: number;
  leaseInstanceId: string | null;
  leaseExpiresAt: number | null;
  leaseEpoch: number;
  lastSeq: number;
  createdAt: string;
  updatedAt: string;
  environment: string | null;
  purpose: string | null;
  triggerInstanceId: string | null;
  stopReason: string | null;
  startedAt: string | null;
}

export const RUN_RECORD_COLUMNS = [
  'run_id as runId',
  'thread_id as threadId',
  'agent_id as agentId',
  'agent_name as agentName',
  'status',
  'interrupt_id as interruptId',
  'wait_fire_at as waitFireAt',
  'wake_key as wakeKey',
  'parent_run_id as parentRunId',
  'attempt',
  'lease_instance_id as leaseInstanceId',
  'lease_expires_at as leaseExpiresAt',
  'lease_epoch as leaseEpoch',
  'last_seq as lastSeq',
  'started_by_user_id as startedByUserId',
  'via',
  'on_node_id as onNodeId',
  'environment',
  'purpose',
  'trigger_instance_id as triggerInstanceId',
  'stop_reason as stopReason',
  'started_at as startedAt',
  'created_at as createdAt',
  'updated_at as updatedAt',
] as const;

export function rowToRecord(row: RunRecordRow): RunRecord {
  return {
    runId: row.runId,
    threadId: row.threadId,
    ...(row.agentId !== null ? { agentId: row.agentId } : {}),
    agentName: row.agentName,
    status: row.status as RunLifecycleStatus,
    interruptId: row.interruptId ?? undefined,
    waitFireAt: row.waitFireAt ?? undefined,
    wakeKey: row.wakeKey ?? undefined,
    parentRunId: row.parentRunId ?? undefined,
    attempt: row.attempt,
    leaseInstanceId: row.leaseInstanceId ?? undefined,
    leaseExpiresAt: row.leaseExpiresAt ?? undefined,
    leaseEpoch: row.leaseEpoch,
    lastSeq: row.lastSeq,
    createdAt: row.createdAt,
    ...(row.startedAt !== null ? { startedAt: row.startedAt } : {}),
    updatedAt: row.updatedAt,
    attribution: runAttributionOf(row),
    ...(row.environment !== null ? { environmentJson: row.environment } : {}),
    ...(row.purpose !== null ? { purpose: row.purpose as RunPurpose } : {}),
    ...(row.triggerInstanceId !== null ? { triggerInstanceId: row.triggerInstanceId } : {}),
    ...(row.stopReason !== null ? { stopReason: row.stopReason } : {}),
  };
}

function clientEventIdOf(event: PendingSessionEvent): string | undefined {
  return (event as { clientEventId?: string }).clientEventId;
}

function interruptIdOf(event: PendingSessionEvent | SessionEvent): string | undefined {
  return (event as { interruptId?: string }).interruptId;
}

export function assertTransitionAllowed(
  record: RunRecord,
  expectedEpoch: number,
  patch: RunTransitionPatch,
): void {
  if (record.status === 'completed') {
    throw codedRunError('run_terminal', `run ${record.runId} is terminal`);
  }
  if (patch.to === 'queued' && record.status === 'queued') {
    throw codedRunError('already_queued', `run ${record.runId} is already queued`);
  }
  if (expectedEpoch !== record.leaseEpoch) {
    throw codedRunError('lease_stale', `run ${record.runId} epoch ${expectedEpoch} is stale`);
  }
  if (record.status !== patch.from) {
    throw codedRunError('already_resumed', `run ${record.runId} is ${record.status}`);
  }
  if (patch.to === 'queued' && record.interruptId !== undefined) {
    const first = patch.events?.[0];
    if (record.interruptId !== (first ? interruptIdOf(first) : undefined)) {
      throw codedRunError('unknown_interrupt', `run ${record.runId} interrupt mismatch`);
    }
  }
}

export async function selectRunRecord(
  executor: RunWriteExecutor,
  orgId: string,
  runId: string,
): Promise<RunRecordRow | undefined> {
  return executor
    .selectFrom('runs')
    .select(RUN_RECORD_COLUMNS)
    .where('org_id', '=', orgId)
    .where('run_id', '=', runId)
    .executeTakeFirst();
}

export async function setRunStartThreadSeq(
  executor: RunWriteExecutor,
  orgId: string,
  runId: string,
  startThreadSeq: number,
): Promise<void> {
  await executor
    .updateTable('runs')
    .set({ start_thread_seq: startThreadSeq })
    .where('org_id', '=', orgId)
    .where('run_id', '=', runId)
    .where('start_thread_seq', '=', 0)
    .execute();
}

export async function maxRunThreadSeqOf(
  executor: RunWriteExecutor,
  orgId: string,
  runId: string,
): Promise<number | null> {
  const row = await executor
    .selectFrom('run_events')
    .select(sql<number | null>`MAX(thread_seq)`.as('value'))
    .where('org_id', '=', orgId)
    .where('run_id', '=', runId)
    .executeTakeFirst();
  return row?.value ?? null;
}

export async function endThreadSeqForRun(
  executor: RunWriteExecutor,
  orgId: string,
  runId: string,
  to: RunLifecycleStatus,
): Promise<number | null> {
  return RUN_TERMINAL_STATUSES.has(to) ? await maxRunThreadSeqOf(executor, orgId, runId) : null;
}

export async function claimRunRow(
  executor: RunWriteExecutor,
  orgId: string,
  runId: string,
  instanceId: string,
  ttlMs: number,
): Promise<RunRecordRow | undefined> {
  return executor
    .updateTable('runs')
    .set({
      status: 'running',
      started_at: sql<string>`coalesce(started_at, ${new Date().toISOString()})`,
      lease_instance_id: instanceId,
      lease_expires_at: Date.now() + ttlMs,
      lease_epoch: sql<number>`lease_epoch + 1`,
      updated_at: new Date().toISOString(),
    })
    .where('org_id', '=', orgId)
    .where('run_id', '=', runId)
    .where('status', '=', 'queued')
    .returning(RUN_RECORD_COLUMNS)
    .executeTakeFirst();
}

export async function renewLeaseRow(
  executor: RunWriteExecutor,
  orgId: string,
  runId: string,
  instanceId: string,
  ttlMs: number,
): Promise<string | undefined> {
  const row = await executor
    .updateTable('runs')
    .set({
      lease_expires_at: Date.now() + ttlMs,
      updated_at: new Date().toISOString(),
    })
    .where('org_id', '=', orgId)
    .where('run_id', '=', runId)
    .where('lease_instance_id', '=', instanceId)
    .where('lease_epoch', '=', (eb) =>
      eb
        .selectFrom('runs')
        .select('lease_epoch')
        .where('org_id', '=', orgId)
        .where('run_id', '=', runId),
    )
    .returning('run_id')
    .executeTakeFirst();
  return row?.run_id;
}

async function findIdempotentRun(
  executor: RunWriteExecutor,
  orgId: string,
  threadId: string,
  events: PendingSessionEvent[],
): Promise<RunRecord | null> {
  for (const event of events) {
    const clientEventId = clientEventIdOf(event);
    if (clientEventId === undefined) {
      continue;
    }
    const found = await executor
      .selectFrom('run_events')
      .select('run_id')
      .where('org_id', '=', orgId)
      .where('thread_id', '=', threadId)
      .where('client_event_id', '=', clientEventId)
      .limit(1)
      .executeTakeFirst();
    if (found?.run_id === null || found?.run_id === undefined) {
      continue;
    }
    const existing = await selectRunRecord(executor, orgId, found.run_id);
    if (existing !== undefined) {
      return rowToRecord(existing);
    }
  }
  return null;
}

function attributionValues(attribution: RunAttribution | undefined) {
  if (attribution === undefined) {
    return {};
  }
  return {
    started_by_user_id: attribution.startedByUserId ?? null,
    via: attribution.via,
    on_node_id: attribution.onNodeId ?? null,
  };
}

async function parentRootRunIdOf(
  executor: RunWriteExecutor,
  orgId: string,
  parentRunId: string,
  fallbackRunId: string,
): Promise<string> {
  const parent = await executor
    .selectFrom('runs')
    .select('root_run_id')
    .where('org_id', '=', orgId)
    .where('run_id', '=', parentRunId)
    .executeTakeFirst();
  if (parent === undefined) {
    return fallbackRunId;
  }
  return parent.root_run_id ?? parentRunId;
}

async function insertQueuedRun(
  executor: RunWriteExecutor,
  orgId: string,
  run: RunCreateInput,
): Promise<void> {
  const now = new Date().toISOString();
  const rootRunId =
    run.parentRunId === undefined
      ? run.runId
      : await parentRootRunIdOf(executor, orgId, run.parentRunId, run.runId);
  try {
    await executor
      .insertInto('runs')
      .values({
        run_id: run.runId,
        org_id: orgId,
        thread_id: run.threadId,
        agent_id: run.agentId === '' ? null : run.agentId,
        agent_name: run.agentName,
        status: 'queued',
        parent_run_id: run.parentRunId ?? null,
        root_run_id: rootRunId,
        attempt: 1,
        lease_epoch: 0,
        last_seq: 0,
        environment: run.environmentJson ?? null,
        purpose: run.purpose ?? null,
        trigger_instance_id: run.triggerInstanceId ?? null,
        ...attributionValues(run.attribution),
        created_at: now,
        updated_at: now,
      })
      .execute();
  } catch (err) {
    if (isUniqueViolation(err)) {
      throw codedRunError('thread_busy', 'thread already has an active run');
    }
    throw err;
  }
}

export async function createRunInTx(
  executor: RunWriteExecutor,
  orgId: string,
  appendWithinTx: RunEventAppendWithinTx,
  run: RunCreateInput,
  events: PendingSessionEvent[],
): Promise<RunRecord> {
  const existing = await findIdempotentRun(executor, orgId, run.threadId, events);
  if (existing) {
    return existing;
  }
  await insertQueuedRun(executor, orgId, run);
  await appendWithinTx(executor, run.runId, run.threadId, events);
  const row = await selectRunRecord(executor, orgId, run.runId);
  if (row === undefined) {
    throw codedRunError('unknown_run', `run ${run.runId} not found`);
  }
  return rowToRecord(row);
}
