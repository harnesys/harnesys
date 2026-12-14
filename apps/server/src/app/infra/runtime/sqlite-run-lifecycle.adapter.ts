import {
  codedRunError,
  type PendingSessionEvent,
  RUN_NON_TERMINAL,
  RUN_TERMINAL_STATUSES,
  type RunCreateInput,
  type RunEventAppendSink,
  type RunLifecycleStore,
  type RunRecord,
  type RunTransitionPatch,
  type SessionEvent,
} from 'harnesys';
import { type Kysely, sql, type Transaction } from 'kysely';
import type { OrgTransactionPort } from '../../domain/persistence/org-transaction.port.ts';
import { writeExecutorFor } from '../org-sqlite/org-executor.ts';
import { kyselyExecutorFor } from '../org-sqlite/org-sqlite-session.ts';
import { isUniqueViolation } from '../persistence/db-constraint.ts';
import type { OrgDB } from '../persistence/schema/org-db.ts';
import type { PendingCheckpointStore } from './pending-checkpoint.store.ts';
import {
  type RunEventAppendWithinTx,
  type RunWriteSession,
  requireRunTransactionExecutor,
} from './run-append-context.ts';
import { writeTransitionCheckpoint } from './run-lifecycle-checkpoints.ts';
import {
  hasClientEventId,
  mergeNullableValue,
  retryableCreateError,
} from './sqlite-run-lifecycle.helpers.ts';
import {
  assertTransitionAllowed,
  claimRunRow,
  createRunInTx,
  maxRunThreadSeqOf,
  RUN_RECORD_COLUMNS,
  renewLeaseRow,
  rowToRecord,
  selectRunRecord,
} from './sqlite-run-records.ts';
import { notWorkerClaimedRunKysely } from './worker-claims.ts';

export const DEFAULT_LIST_LIMIT = 50;
export const DEFAULT_STALE_RUN_GRACE_MS = 60_000;

export interface RunLifecycleStoreDeps {
  session: RunWriteSession;
  orgId: string;
  transactions: OrgTransactionPort;
  checkpoints: PendingCheckpointStore;
  appendWithinTx: RunEventAppendWithinTx;
  onAppend?: RunEventAppendSink;
}

export class SqliteRunLifecycleStore implements RunLifecycleStore {
  constructor(private readonly deps: RunLifecycleStoreDeps) {}

  private readExecutor(): Kysely<OrgDB> | Transaction<OrgDB> {
    return kyselyExecutorFor(this.deps.orgId, this.deps.session);
  }

  private writeExecutor(): Kysely<OrgDB> | Transaction<OrgDB> {
    return writeExecutorFor(this.deps.orgId);
  }

  private appendCaptured(captured: SessionEvent[]): RunEventAppendWithinTx {
    return async (executor, runId, threadId, events, context) => {
      const stored = await this.deps.appendWithinTx(executor, runId, threadId, events, context);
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

  async create(run: RunCreateInput, events: PendingSessionEvent[] = []): Promise<RunRecord> {
    try {
      return await this.createOnce(run, events);
    } catch (error) {
      if (!retryableCreateError(error) || !events.some(hasClientEventId)) {
        throw error;
      }
      return this.createOnce(run, events);
    }
  }

  private async createOnce(run: RunCreateInput, events: PendingSessionEvent[]): Promise<RunRecord> {
    const captured: SessionEvent[] = [];
    return this.deps.transactions.runInTransaction(
      this.deps.orgId,
      async () => {
        const executor = requireRunTransactionExecutor(this.deps.orgId);
        const record = await createRunInTx(
          executor,
          this.deps.orgId,
          this.appendCaptured(captured),
          run,
          events,
        );
        this.deps.transactions.afterCommit(this.deps.orgId, () =>
          this.emitAppended(record.threadId, record.runId, captured),
        );
        return record;
      },
      `create run ${run.runId}`,
    );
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
  private activeRunsQuery() {
    return this.readExecutor()
      .selectFrom('runs')
      .select(RUN_RECORD_COLUMNS)
      .where('org_id', '=', this.deps.orgId)
      .where('status', 'in', [...RUN_NON_TERMINAL]);
  }
  async listActiveByAgent(agentId: string): Promise<RunRecord[]> {
    const rows = await this.activeRunsQuery()
      .where('agent_id', '=', agentId)
      .orderBy('created_at', 'asc')
      .execute();
    return rows.map(rowToRecord);
  }
  async listActiveByThreads(threadIds: readonly string[]): Promise<RunRecord[]> {
    if (threadIds.length === 0) {
      return [];
    }
    const rows = await this.activeRunsQuery()
      .where('thread_id', 'in', [...threadIds])
      .orderBy('created_at', 'asc')
      .execute();
    return rows.map(rowToRecord);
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
    return this.deps.transactions.runInTransaction(
      this.deps.orgId,
      async () => {
        const row = await claimRunRow(
          this.writeExecutor(),
          this.deps.orgId,
          runId,
          instanceId,
          ttlMs,
        );
        return row === undefined ? null : rowToRecord(row);
      },
      `claim run ${runId}`,
    );
  }
  async transition(
    runId: string,
    expectedEpoch: number,
    patch: RunTransitionPatch,
  ): Promise<RunRecord> {
    try {
      return await this.transitionOnce(runId, expectedEpoch, patch);
    } catch (error) {
      if (!isUniqueViolation(error) || !patch.events?.some(hasClientEventId)) {
        throw error;
      }
      return this.transitionOnce(runId, expectedEpoch, patch);
    }
  }

  private async transitionOnce(
    runId: string,
    expectedEpoch: number,
    patch: RunTransitionPatch,
  ): Promise<RunRecord> {
    const captured: SessionEvent[] = [];
    const append = this.appendCaptured(captured);
    const stopReason = patch.to === 'cancelled' ? (patch.stopReason ?? null) : null;
    const startedAt =
      patch.to === 'running'
        ? sql<string>`coalesce(started_at, ${new Date().toISOString()})`
        : null;
    return this.deps.transactions.runInTransaction(
      this.deps.orgId,
      async () => {
        const executor = requireRunTransactionExecutor(this.deps.orgId);
        const current = await selectRunRecord(executor, this.deps.orgId, runId);
        if (current === undefined) {
          throw codedRunError('unknown_run', `run ${runId} not found`);
        }
        const record = rowToRecord(current);
        assertTransitionAllowed(record, expectedEpoch, patch);
        await append(executor, runId, record.threadId, patch.events ?? [], {
          park: patch.to === 'needs_input',
        });
        const endThreadSeq = RUN_TERMINAL_STATUSES.has(patch.to)
          ? await maxRunThreadSeqOf(executor, this.deps.orgId, runId)
          : null;
        const waitFireAt = mergeNullableValue(record.waitFireAt ?? null, patch.waitFireAt);
        const wakeKey = mergeNullableValue(record.wakeKey ?? null, patch.wakeKey);
        const row = await executor
          .updateTable('runs')
          .set({
            status: patch.to,
            ...(startedAt === null ? {} : { started_at: startedAt }),
            interrupt_id:
              patch.interruptId === null ? null : (patch.interruptId ?? record.interruptId ?? null),
            wait_fire_at: waitFireAt,
            wake_key: wakeKey,
            attempt: patch.advanceAttempt ? record.attempt + 1 : record.attempt,
            stop_reason: stopReason,
            lease_instance_id: null,
            lease_expires_at: null,
            lease_epoch: record.leaseEpoch + 1,
            end_thread_seq: endThreadSeq,
            updated_at: new Date().toISOString(),
          })
          .where('org_id', '=', this.deps.orgId)
          .where('run_id', '=', runId)
          .where('lease_epoch', '=', expectedEpoch)
          .returning(RUN_RECORD_COLUMNS)
          .executeTakeFirst();
        if (row === undefined) {
          throw codedRunError('lease_stale', `run ${runId} epoch ${expectedEpoch} is stale`);
        }
        const updated = rowToRecord(row);
        await writeTransitionCheckpoint(executor, runId, patch.to, this.deps);
        this.deps.transactions.afterCommit(this.deps.orgId, () =>
          this.emitAppended(updated.threadId, runId, captured),
        );
        return updated;
      },
      `transition run ${runId} to ${patch.to}`,
    );
  }

  async renewLease(runId: string, instanceId: string, ttlMs: number): Promise<boolean> {
    return this.deps.transactions.runInTransaction(
      this.deps.orgId,
      async () =>
        (await renewLeaseRow(this.writeExecutor(), this.deps.orgId, runId, instanceId, ttlMs)) !==
        undefined,
      `renew lease run ${runId}`,
    );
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
