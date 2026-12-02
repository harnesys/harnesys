import { and, eq } from 'drizzle-orm';
import {
  codedRunError,
  type PendingSessionEvent,
  RUN_NON_TERMINAL,
  type RunCreateInput,
  type RunEventAppendSink,
  type RunLifecycleStore,
  type RunRecord,
  type RunTransitionPatch,
  type SessionEvent,
} from 'harnesys';
import { type Kysely, sql, type Transaction } from 'kysely';
import type { OrgTransactionPort } from '../../domain/persistence/org-transaction.port.ts';
import type { OrgSqliteDb, OrgSqliteHandle } from '../org-sqlite/org-sqlite-session.ts';
import { kyselyExecutorFor } from '../org-sqlite/org-sqlite-session.ts';
import { runsTable } from '../org-sqlite/schema/index.ts';
import type { OrgDB } from '../persistence/schema/org-db.ts';
import { transactionExecutorOf } from '../persistence/transaction/active-org-transaction.ts';
import type { RunEventAppendWithinTx } from './run-append-context.ts';
import {
  assertTransitionAllowed,
  createRunInTx,
  maxSeqOf,
  rowToRecord,
} from './sqlite-run-records.ts';
import { notWorkerClaimedRunKysely } from './worker-claims.ts';

export const DEFAULT_LIST_LIMIT = 50;
export const DEFAULT_STALE_RUN_GRACE_MS = 60_000;

const RUN_RECORD_COLUMNS = [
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
  'created_at as createdAt',
  'updated_at as updatedAt',
] as const;

export interface RunLifecycleStoreDeps {
  session: OrgSqliteHandle;
  orgId: string;
  transactions: OrgTransactionPort;
  appendWithinTx: RunEventAppendWithinTx;
  onAppend?: RunEventAppendSink;
}

export class SqliteRunLifecycleStore implements RunLifecycleStore {
  private readonly db: OrgSqliteDb;

  constructor(private readonly deps: RunLifecycleStoreDeps) {
    this.db = deps.session.db;
  }

  private readExecutor(): Kysely<OrgDB> | Transaction<OrgDB> {
    return kyselyExecutorFor(this.deps.orgId, this.deps.session);
  }

  private writeExecutor(): Kysely<OrgDB> | Transaction<OrgDB> {
    return transactionExecutorOf(this.deps.orgId) ?? this.deps.session.kysely;
  }

  private appendCaptured(captured: SessionEvent[]): RunEventAppendWithinTx {
    return (tx, runId, threadId, events, context) => {
      const stored = this.deps.appendWithinTx(tx, runId, threadId, events, context);
      captured.push(...stored);
      return stored;
    };
  }

  private emitAppended(threadId: string, runId: string, events: SessionEvent[]): void {
    if (this.deps.onAppend === undefined || events.length === 0) {
      return;
    }
    try {
      this.deps.onAppend(threadId, runId, events);
    } catch {
      // events are committed already; realtime fan-out must not fail the transition
    }
  }

  create(run: RunCreateInput, events: PendingSessionEvent[] = []): Promise<RunRecord> {
    const captured: SessionEvent[] = [];
    return this.deps.transactions.runInTransaction(this.deps.orgId, () => {
      const record = createRunInTx(
        this.db,
        this.deps.orgId,
        this.appendCaptured(captured),
        run,
        events,
      );
      this.deps.transactions.afterCommit(this.deps.orgId, () =>
        this.emitAppended(record.threadId, record.runId, captured),
      );
      return record;
    });
  }

  async get(runId: string): Promise<RunRecord | null> {
    const row = await this.readExecutor()
      .selectFrom('runs')
      .select(RUN_RECORD_COLUMNS)
      .where('org_id', '=', this.deps.orgId)
      .where('run_id', '=', runId)
      .executeTakeFirst();
    return row === undefined ? null : rowToRecord(row);
  }

  async activeByThread(threadId: string): Promise<RunRecord | null> {
    const row = await this.readExecutor()
      .selectFrom('runs')
      .select(RUN_RECORD_COLUMNS)
      .where('org_id', '=', this.deps.orgId)
      .where('thread_id', '=', threadId)
      .where('parent_run_id', 'is', null)
      .where('status', 'in', [...RUN_NON_TERMINAL])
      .orderBy('created_at', 'desc')
      .limit(1)
      .executeTakeFirst();
    return row === undefined ? null : rowToRecord(row);
  }

  async childrenByParent(parentRunId: string): Promise<RunRecord[]> {
    const rows = await this.readExecutor()
      .selectFrom('runs')
      .select(RUN_RECORD_COLUMNS)
      .where('org_id', '=', this.deps.orgId)
      .where('parent_run_id', '=', parentRunId)
      .orderBy('created_at', 'asc')
      .execute();
    return rows.map(rowToRecord);
  }

  async claim(runId: string, instanceId: string, ttlMs: number): Promise<RunRecord | null> {
    const row = await this.writeExecutor()
      .updateTable('runs')
      .set({
        status: 'running',
        lease_instance_id: instanceId,
        lease_expires_at: Date.now() + ttlMs,
        lease_epoch: sql<number>`lease_epoch + 1`,
        updated_at: new Date().toISOString(),
      })
      .where('org_id', '=', this.deps.orgId)
      .where('run_id', '=', runId)
      .where('status', '=', 'queued')
      .returning(RUN_RECORD_COLUMNS)
      .executeTakeFirst();
    return row === undefined ? null : rowToRecord(row);
  }

  transition(runId: string, expectedEpoch: number, patch: RunTransitionPatch): Promise<RunRecord> {
    const captured: SessionEvent[] = [];
    const append = this.appendCaptured(captured);
    return this.deps.transactions.runInTransaction(this.deps.orgId, () => {
      const current = this.db
        .select()
        .from(runsTable)
        .where(and(eq(runsTable.orgId, this.deps.orgId), eq(runsTable.runId, runId)))
        .get();
      if (!current) {
        throw codedRunError('unknown_run', `run ${runId} not found`);
      }
      const record = rowToRecord(current);
      assertTransitionAllowed(record, expectedEpoch, patch);
      const stored = append(this.db, runId, record.threadId, patch.events ?? [], {
        park: patch.to === 'needs_input',
      });
      const lastSeq = maxSeqOf(stored, record.lastSeq);
      const waitFireAt = mergeNullableValue(record.waitFireAt ?? null, patch.waitFireAt);
      const wakeKey = mergeNullableValue(record.wakeKey ?? null, patch.wakeKey);
      this.db
        .update(runsTable)
        .set({
          status: patch.to,
          interruptId:
            patch.interruptId === null ? null : (patch.interruptId ?? record.interruptId ?? null),
          waitFireAt,
          wakeKey,
          attempt: patch.advanceAttempt ? record.attempt + 1 : record.attempt,
          leaseInstanceId: null,
          leaseExpiresAt: null,
          leaseEpoch: record.leaseEpoch + 1,
          lastSeq,
          updatedAt: new Date().toISOString(),
        })
        .where(and(eq(runsTable.orgId, this.deps.orgId), eq(runsTable.runId, runId)))
        .run();
      const row = this.db
        .select()
        .from(runsTable)
        .where(and(eq(runsTable.orgId, this.deps.orgId), eq(runsTable.runId, runId)))
        .get();
      if (!row) {
        throw codedRunError('unknown_run', `run ${runId} not found`);
      }
      const updated = rowToRecord(row);
      this.deps.transactions.afterCommit(this.deps.orgId, () =>
        this.emitAppended(updated.threadId, runId, captured),
      );
      return updated;
    });
  }

  async renewLease(runId: string, instanceId: string, ttlMs: number): Promise<boolean> {
    const row = await this.writeExecutor()
      .updateTable('runs')
      .set({
        lease_expires_at: Date.now() + ttlMs,
        updated_at: new Date().toISOString(),
      })
      .where('org_id', '=', this.deps.orgId)
      .where('run_id', '=', runId)
      .where('lease_instance_id', '=', instanceId)
      .where('lease_epoch', '=', (eb) =>
        eb
          .selectFrom('runs')
          .select('lease_epoch')
          .where('org_id', '=', this.deps.orgId)
          .where('run_id', '=', runId),
      )
      .returning('run_id')
      .executeTakeFirst();
    return row !== undefined;
  }

  async listClaimable(opts?: { limit?: number; before?: string }): Promise<RunRecord[]> {
    const matching = this.readExecutor()
      .selectFrom('runs')
      .select(RUN_RECORD_COLUMNS)
      .where('org_id', '=', this.deps.orgId)
      .where('status', '=', 'queued')
      .where('parent_run_id', 'is', null)
      .where(notWorkerClaimedRunKysely);
    const scoped =
      opts?.before === undefined ? matching : matching.where('created_at', '>', opts.before);
    const rows = await scoped
      .orderBy('created_at', 'asc')
      .limit(opts?.limit ?? DEFAULT_LIST_LIMIT)
      .execute();
    return rows.map(rowToRecord);
  }

  async listDueTimers(opts?: { limit?: number; now?: number }): Promise<RunRecord[]> {
    const now = opts?.now ?? Date.now();
    const rows = await this.readExecutor()
      .selectFrom('runs')
      .select(RUN_RECORD_COLUMNS)
      .where('org_id', '=', this.deps.orgId)
      .where('status', '=', 'waiting')
      .where('wait_fire_at', 'is not', null)
      .where('wait_fire_at', '<=', now)
      .orderBy('wait_fire_at', 'asc')
      .limit(opts?.limit ?? DEFAULT_LIST_LIMIT)
      .execute();
    return rows.map(rowToRecord);
  }

  async listWaitingAwait(opts?: { limit?: number }): Promise<RunRecord[]> {
    const rows = await this.readExecutor()
      .selectFrom('runs')
      .select(RUN_RECORD_COLUMNS)
      .where('org_id', '=', this.deps.orgId)
      .where('status', '=', 'waiting')
      .where('wake_key', 'is not', null)
      .orderBy('updated_at', 'asc')
      .limit(opts?.limit ?? DEFAULT_LIST_LIMIT)
      .execute();
    return rows.map(rowToRecord);
  }

  async listStaleRunning(opts?: {
    limit?: number;
    now?: number;
    graceMs?: number;
  }): Promise<RunRecord[]> {
    const now = opts?.now ?? Date.now();
    const grace = opts?.graceMs ?? DEFAULT_STALE_RUN_GRACE_MS;
    const cutoffIso = new Date(now - grace).toISOString();
    const rows = await this.readExecutor()
      .selectFrom('runs')
      .select(RUN_RECORD_COLUMNS)
      .where('org_id', '=', this.deps.orgId)
      .where('status', '=', 'running')
      .where('parent_run_id', 'is', null)
      .where((eb) =>
        eb.or([eb('lease_expires_at', 'is', null), eb('lease_expires_at', '<', now - grace)]),
      )
      .where('updated_at', '<', cutoffIso)
      .where(notWorkerClaimedRunKysely)
      .orderBy('updated_at', 'asc')
      .limit(opts?.limit ?? DEFAULT_LIST_LIMIT)
      .execute();
    return rows.map(rowToRecord);
  }
}

function mergeNullableValue<T>(current: T | null, patchValue: T | null | undefined): T | null {
  if (patchValue === null) {
    return null;
  }
  if (patchValue === undefined) {
    return current;
  }
  return patchValue;
}
