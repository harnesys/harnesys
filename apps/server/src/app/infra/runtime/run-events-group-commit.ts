import { inArray } from 'drizzle-orm';
import { codedRunError, type RunEventAppendSink } from 'harnesys';
import type { OrgSqliteDb } from '../org-sqlite/org-sqlite-session.ts';
import { runsTable } from '../org-sqlite/schema/index.ts';
import type { RunEventObserver, RunEventPreparer } from './run-events-append.ts';
import {
  initialRunState,
  type RunEventAppendOp,
  type RunEventAppendRequest,
  type RunGroupMeta,
  type RunGroupState,
  type StoredOp,
  writeRunOp,
} from './run-events-group-write.ts';

const RUN_EVENT_GROUP_COMMIT_MS = 4;
const MAX_PENDING_OPS = 512;
const MAX_PENDING_EVENTS = 8192;

interface RunEventGroupCommitDeps {
  db: OrgSqliteDb;
  cachedSeq: (runId: string) => number | undefined;
  bumpSeq: (runId: string, seq: number) => void;
  prepare?: RunEventPreparer;
  observe?: RunEventObserver;
  onAppend?: RunEventAppendSink;
}

interface RunEventLease {
  runId: string;
  expectedEpoch: number;
}

interface QueuedAppend {
  op: RunEventAppendOp;
  lease: RunEventLease | null;
}

interface RunPreflightRow {
  runId: string;
  threadId: string;
  status: string;
  leaseEpoch: number;
  lastSeq: number;
  agentId: string | null;
  agentName: string;
}

type OpOutcome = { ok: true; value: StoredOp } | { ok: false; error: unknown };

function storeClosedError(): Error {
  return codedRunError('run_event_store_closed', 'run event store is closed');
}

function appendLostError(runId: string): Error {
  return codedRunError('run_event_append_lost', `run ${runId} append outcome was lost`);
}

export class RunEventGroupCommit {
  private readonly queue: QueuedAppend[] = [];
  private timer: ReturnType<typeof setTimeout> | undefined;
  private pendingEvents = 0;
  private flushing = false;
  private flushAgain = false;
  private closed = false;

  constructor(private readonly deps: RunEventGroupCommitDeps) {}

  enqueue(request: RunEventAppendRequest): void {
    const entry = queuedAppendOf(request);
    if (this.closed) {
      entry.op.reject(storeClosedError());
      return;
    }
    this.queue.push(entry);
    this.pendingEvents += entry.op.events.length;
    if (this.queue.length >= MAX_PENDING_OPS || this.pendingEvents >= MAX_PENDING_EVENTS) {
      this.flushNow();
      return;
    }
    if (this.flushing) {
      this.flushAgain = true;
      return;
    }
    this.schedule();
  }

  close(): void {
    if (this.closed) {
      return;
    }
    this.clearTimer();
    this.flush();
    this.clearTimer();
    this.closed = true;
    const pending = this.queue.splice(0, this.queue.length);
    this.pendingEvents = 0;
    for (const entry of pending) {
      entry.op.reject(storeClosedError());
    }
  }

  private schedule(): void {
    if (this.timer !== undefined || this.flushing || this.closed) {
      return;
    }
    this.timer = setTimeout(() => this.flushNow(), RUN_EVENT_GROUP_COMMIT_MS);
  }

  private clearTimer(): void {
    if (this.timer !== undefined) {
      clearTimeout(this.timer);
      this.timer = undefined;
    }
  }

  private flushNow(): void {
    this.clearTimer();
    this.flush();
  }

  private flush(): void {
    if (this.closed) {
      return;
    }
    if (this.flushing) {
      this.flushAgain = true;
      return;
    }
    if (this.queue.length === 0) {
      return;
    }
    this.flushing = true;
    const batch = this.queue.splice(0, this.queue.length);
    this.pendingEvents = 0;
    try {
      this.settle(batch, this.writeBatch(batch));
    } catch (error) {
      for (const entry of batch) {
        entry.op.reject(error);
      }
    } finally {
      this.flushing = false;
      if (this.flushAgain) {
        this.flushAgain = false;
        this.schedule();
      }
    }
  }

  private settle(batch: QueuedAppend[], outcomes: Map<RunEventAppendOp, OpOutcome>): void {
    for (const entry of batch) {
      const outcome = outcomes.get(entry.op);
      if (outcome === undefined) {
        entry.op.reject(appendLostError(entry.op.runId));
        continue;
      }
      if (!outcome.ok) {
        entry.op.reject(outcome.error);
        continue;
      }
      this.emit(entry.op, outcome.value);
      entry.op.resolve(outcome.value.stored);
    }
  }

  private emit(op: RunEventAppendOp, value: StoredOp): void {
    if (value.stored.length === 0) {
      return;
    }
    emitSafely(() => this.deps.onAppend?.(value.threadId, op.runId, value.stored));
  }

  private writeBatch(batch: QueuedAppend[]): Map<RunEventAppendOp, OpOutcome> {
    return this.deps.db.transaction((tx) => this.runBatch(tx as OrgSqliteDb, batch), {
      behavior: 'immediate',
    });
  }

  private runBatch(tx: OrgSqliteDb, batch: QueuedAppend[]): Map<RunEventAppendOp, OpOutcome> {
    const outcomes = new Map<RunEventAppendOp, OpOutcome>();
    const rows = this.preflightRuns(tx, batch, outcomes);
    const states = new Map<string, RunGroupState>();
    for (const entry of batch) {
      const op = entry.op;
      if (outcomes.has(op)) {
        continue;
      }
      const row = rows.get(op.runId);
      const state =
        states.get(op.runId) ?? initialRunState(row?.lastSeq ?? 0, this.deps.cachedSeq(op.runId));
      states.set(op.runId, state);
      this.writeOp(tx, op, metaOf(row), state, outcomes);
    }
    return outcomes;
  }

  private writeOp(
    tx: OrgSqliteDb,
    op: RunEventAppendOp,
    meta: RunGroupMeta | undefined,
    state: RunGroupState,
    outcomes: Map<RunEventAppendOp, OpOutcome>,
  ): void {
    let failed = false;
    let failure: unknown;
    try {
      const result = tx.transaction((inner) => {
        try {
          return writeRunOp(inner as OrgSqliteDb, op, meta, this.deps, state);
        } catch (error) {
          failed = true;
          failure = error;
          throw error;
        }
      });
      if (result.processed > 0) {
        this.deps.bumpSeq(op.runId, result.counter);
      }
      outcomes.set(op, { ok: true, value: result.stored });
    } catch (error) {
      if (!failed || error !== failure) {
        throw error;
      }
      outcomes.set(op, { ok: false, error: failure });
    }
  }

  private preflightRuns(
    tx: OrgSqliteDb,
    batch: QueuedAppend[],
    outcomes: Map<RunEventAppendOp, OpOutcome>,
  ): Map<string, RunPreflightRow> {
    const runIds = [...new Set(batch.map((entry) => entry.op.runId))];
    const rows = tx
      .select({
        runId: runsTable.runId,
        threadId: runsTable.threadId,
        status: runsTable.status,
        leaseEpoch: runsTable.leaseEpoch,
        lastSeq: runsTable.lastSeq,
        agentId: runsTable.agentId,
        agentName: runsTable.agentName,
      })
      .from(runsTable)
      .where(inArray(runsTable.runId, runIds))
      .all();
    const byRun = new Map(rows.map((row) => [row.runId, row]));
    for (const entry of batch) {
      const lease = entry.lease;
      if (lease === null) {
        continue;
      }
      const row = byRun.get(lease.runId);
      if (row?.status !== 'running' || row.leaseEpoch !== lease.expectedEpoch) {
        outcomes.set(entry.op, {
          ok: false,
          error: codedRunError(
            'lease_stale',
            `run ${lease.runId} not executable by epoch ${lease.expectedEpoch}`,
          ),
        });
      }
    }
    return byRun;
  }
}

function queuedAppendOf(request: RunEventAppendRequest): QueuedAppend {
  const lease =
    request.expectedEpoch === undefined
      ? null
      : { runId: request.runId, expectedEpoch: request.expectedEpoch };
  return {
    op: {
      runId: request.runId,
      events: request.events,
      resolve: request.resolve,
      reject: request.reject,
      advisorySeq: lease !== null,
      ...(request.threadId === undefined ? {} : { threadId: request.threadId }),
    },
    lease,
  };
}

function metaOf(row: RunPreflightRow | undefined): RunGroupMeta | undefined {
  if (row === undefined) {
    return undefined;
  }
  return {
    threadId: row.threadId,
    agentName: row.agentName,
    ...(row.agentId === null ? {} : { agentId: row.agentId }),
  };
}

function emitSafely(emit: () => void): void {
  try {
    emit();
  } catch {}
}
