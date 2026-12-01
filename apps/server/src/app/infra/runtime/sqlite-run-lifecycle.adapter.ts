import { and, asc, desc, eq, gt, inArray, isNull, lt, lte, sql } from 'drizzle-orm';
import {
  codedRunError,
  type PendingSessionEvent,
  type RunCreateInput,
  type RunEventAppendSink,
  type RunLifecycleStatus,
  type RunLifecycleStore,
  type RunRecord,
  type RunTransitionPatch,
  type SessionEvent,
} from 'harnesys';
import type { OrgTransactionPort } from '../../domain/persistence/org-transaction.port.ts';
import type { OrgSqliteDb, OrgSqliteHandle } from '../org-sqlite/org-sqlite-session.ts';
import { runsTable } from '../org-sqlite/schema/index.ts';
import type { RunEventAppendWithinTx } from './run-append-context.ts';
import {
  assertTransitionAllowed,
  createRunInTx,
  maxSeqOf,
  rowToRecord,
} from './sqlite-run-records.ts';
import { notWorkerClaimedRun } from './worker-claims.ts';

interface RunIdRow {
  run_id: string;
}

const DEFAULT_LIST_LIMIT = 50;
const DEFAULT_STALE_RUN_GRACE_MS = 60_000;
const RUN_NON_TERMINAL: RunLifecycleStatus[] = ['queued', 'running', 'needs_input', 'waiting'];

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
      const record = createRunInTx(this.db, this.appendCaptured(captured), run, events);
      this.deps.transactions.afterCommit(this.deps.orgId, () =>
        this.emitAppended(record.threadId, record.runId, captured),
      );
      return record;
    });
  }

  get(runId: string): Promise<RunRecord | null> {
    const row = this.db.select().from(runsTable).where(eq(runsTable.runId, runId)).get();
    return Promise.resolve(row ? rowToRecord(row) : null);
  }

  activeByThread(threadId: string): Promise<RunRecord | null> {
    const row = this.db
      .select()
      .from(runsTable)
      .where(
        and(
          eq(runsTable.threadId, threadId),
          isNull(runsTable.parentRunId),
          inArray(runsTable.status, [...RUN_NON_TERMINAL]),
        ),
      )
      .orderBy(desc(runsTable.createdAt))
      .limit(1)
      .get();
    return Promise.resolve(row ? rowToRecord(row) : null);
  }

  childrenByParent(parentRunId: string): Promise<RunRecord[]> {
    return Promise.resolve(
      this.db
        .select()
        .from(runsTable)
        .where(eq(runsTable.parentRunId, parentRunId))
        .orderBy(asc(runsTable.createdAt))
        .all()
        .map(rowToRecord),
    );
  }

  claim(runId: string, instanceId: string, ttlMs: number): Promise<RunRecord | null> {
    const row = this.db
      .update(runsTable)
      .set({
        status: 'running',
        leaseInstanceId: instanceId,
        leaseExpiresAt: Date.now() + ttlMs,
        leaseEpoch: sql`lease_epoch + 1`,
        updatedAt: new Date().toISOString(),
      })
      .where(and(eq(runsTable.runId, runId), eq(runsTable.status, 'queued')))
      .returning()
      .get();
    return Promise.resolve(row ? rowToRecord(row) : null);
  }

  transition(runId: string, expectedEpoch: number, patch: RunTransitionPatch): Promise<RunRecord> {
    const captured: SessionEvent[] = [];
    const append = this.appendCaptured(captured);
    return this.deps.transactions.runInTransaction(this.deps.orgId, () => {
      const current = this.db.select().from(runsTable).where(eq(runsTable.runId, runId)).get();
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
        .where(eq(runsTable.runId, runId))
        .run();
      const row = this.db.select().from(runsTable).where(eq(runsTable.runId, runId)).get();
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

  renewLease(runId: string, instanceId: string, ttlMs: number): Promise<boolean> {
    const row = this.db.get<RunIdRow>(
      sql`UPDATE runs SET lease_expires_at = ${Date.now() + ttlMs}, updated_at = ${new Date().toISOString()} WHERE run_id = ${runId} AND lease_instance_id = ${instanceId} AND lease_epoch = (SELECT lease_epoch FROM runs WHERE run_id = ${runId}) RETURNING run_id`,
    );
    return Promise.resolve(row !== undefined);
  }

  listClaimable(opts?: { limit?: number; before?: string }): Promise<RunRecord[]> {
    const conditions = [
      eq(runsTable.status, 'queued'),
      isNull(runsTable.parentRunId),
      notWorkerClaimedRun(),
    ];
    if (opts?.before !== undefined) {
      conditions.push(gt(runsTable.createdAt, opts.before));
    }
    return Promise.resolve(
      this.db
        .select()
        .from(runsTable)
        .where(and(...conditions))
        .orderBy(asc(runsTable.createdAt))
        .limit(opts?.limit ?? DEFAULT_LIST_LIMIT)
        .all()
        .map(rowToRecord),
    );
  }

  listDueTimers(opts?: { limit?: number; now?: number }): Promise<RunRecord[]> {
    const now = opts?.now ?? Date.now();
    return Promise.resolve(
      this.db
        .select()
        .from(runsTable)
        .where(
          and(
            eq(runsTable.status, 'waiting'),
            sql`${runsTable.waitFireAt} IS NOT NULL`,
            lte(runsTable.waitFireAt, now),
          ),
        )
        .orderBy(asc(runsTable.waitFireAt))
        .limit(opts?.limit ?? DEFAULT_LIST_LIMIT)
        .all()
        .map(rowToRecord),
    );
  }

  listWaitingAwait(opts?: { limit?: number }): Promise<RunRecord[]> {
    return Promise.resolve(
      this.db
        .select()
        .from(runsTable)
        .where(and(eq(runsTable.status, 'waiting'), sql`${runsTable.wakeKey} IS NOT NULL`))
        .orderBy(asc(runsTable.updatedAt))
        .limit(opts?.limit ?? DEFAULT_LIST_LIMIT)
        .all()
        .map(rowToRecord),
    );
  }

  listStaleRunning(opts?: {
    limit?: number;
    now?: number;
    graceMs?: number;
  }): Promise<RunRecord[]> {
    const now = opts?.now ?? Date.now();
    const grace = opts?.graceMs ?? DEFAULT_STALE_RUN_GRACE_MS;
    const cutoffIso = new Date(now - grace).toISOString();
    return Promise.resolve(
      this.db
        .select()
        .from(runsTable)
        .where(
          and(
            eq(runsTable.status, 'running'),
            isNull(runsTable.parentRunId),
            sql`(${runsTable.leaseExpiresAt} IS NULL OR ${runsTable.leaseExpiresAt} < ${now - grace})`,
            lt(runsTable.updatedAt, cutoffIso),
            notWorkerClaimedRun(),
          ),
        )
        .orderBy(asc(runsTable.updatedAt))
        .limit(opts?.limit ?? DEFAULT_LIST_LIMIT)
        .all()
        .map(rowToRecord),
    );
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
