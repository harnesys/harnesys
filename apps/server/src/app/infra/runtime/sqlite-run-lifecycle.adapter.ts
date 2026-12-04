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
import { writeExecutorFor } from '../org-sqlite/org-executor.ts';
import { kyselyExecutorFor } from '../org-sqlite/org-sqlite-session.ts';
import { isUniqueViolation } from '../persistence/db-constraint.ts';
import type { OrgDB } from '../persistence/schema/org-db.ts';
import {
  isThreadBusyError,
  type RunEventAppendWithinTx,
  type RunWriteSession,
  requireRunTransactionExecutor,
} from './run-append-context.ts';
import { clientEventIdOf } from './run-events-append.ts';
import {
  assertTransitionAllowed,
  createRunInTx,
  RUN_RECORD_COLUMNS,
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
  appendWithinTx: RunEventAppendWithinTx;
  onAppend?: RunEventAppendSink;
}

export class SqliteRunLifecycleStore implements RunLifecycleStore {
  constructor(private readonly deps: RunLifecycleStoreDeps) {}

  private readExecutor(): Kysely<OrgDB> | Transaction<OrgDB> {
    return kyselyExecutorFor(this.deps.orgId, this.deps.session);
  }

  private writeExecutor(): Kysely<OrgDB> | Transaction<OrgDB> {
    return writeExecutorFor(this.deps.orgId, this.deps.session);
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
    return this.deps.transactions.runInTransaction(this.deps.orgId, async () => {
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
    return this.deps.transactions.runInTransaction(this.deps.orgId, async () => {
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
      const waitFireAt = mergeNullableValue(record.waitFireAt ?? null, patch.waitFireAt);
      const wakeKey = mergeNullableValue(record.wakeKey ?? null, patch.wakeKey);
      const row = await executor
        .updateTable('runs')
        .set({
          status: patch.to,
          interrupt_id:
            patch.interruptId === null ? null : (patch.interruptId ?? record.interruptId ?? null),
          wait_fire_at: waitFireAt,
          wake_key: wakeKey,
          attempt: patch.advanceAttempt ? record.attempt + 1 : record.attempt,
          lease_instance_id: null,
          lease_expires_at: null,
          lease_epoch: record.leaseEpoch + 1,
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

function hasClientEventId(event: PendingSessionEvent): boolean {
  return clientEventIdOf(event) !== undefined;
}

function retryableCreateError(error: unknown): boolean {
  return isThreadBusyError(error) || isUniqueViolation(error);
}
