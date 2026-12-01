import { inArray } from 'drizzle-orm';
import { codedRunError, type RunEventAppendSink } from 'harnesys';
import type { OrgSqliteDb } from '../org-sqlite/org-sqlite-session.ts';
import { runsTable } from '../org-sqlite/schema/index.ts';
import type { RunEventObserver, RunEventPreparer } from './run-events-append.ts';
import {
  type RunEventAppendOp,
  type RunGroupMeta,
  type StoredOp,
  writeRunGroup,
} from './run-events-group-write.ts';

export const RUN_EVENT_GROUP_COMMIT_MS = 4;
export const MAX_PENDING_OPS = 512;
export const MAX_PENDING_EVENTS = 8192;

export interface RunEventGroupCommitDeps {
  db: OrgSqliteDb;
  cachedSeq: (runId: string) => number | undefined;
  bumpSeq: (runId: string, seq: number) => void;
  prepare?: RunEventPreparer;
  observe?: RunEventObserver;
  onAppend?: RunEventAppendSink;
}

type OpOutcome = { ok: true; value: StoredOp } | { ok: false; error: unknown };

export function storeClosedError(): Error {
  return codedRunError('run_event_store_closed', 'run event store is closed');
}

export class RunEventGroupCommit {
  private readonly queue: RunEventAppendOp[] = [];
  private timer: ReturnType<typeof setTimeout> | undefined;
  private pendingEvents = 0;
  private flushing = false;
  private flushAgain = false;
  private closed = false;

  constructor(private readonly deps: RunEventGroupCommitDeps) {}

  enqueue(op: RunEventAppendOp): void {
    if (this.closed) {
      op.reject(storeClosedError());
      return;
    }
    this.queue.push(op);
    this.pendingEvents += op.events.length;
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
    for (const op of pending) {
      op.reject(storeClosedError());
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
      for (const op of batch) {
        op.reject(error);
      }
    } finally {
      this.flushing = false;
      if (this.flushAgain) {
        this.flushAgain = false;
        this.schedule();
      }
    }
  }

  private settle(batch: RunEventAppendOp[], outcomes: Map<RunEventAppendOp, OpOutcome>): void {
    for (const op of batch) {
      const outcome = outcomes.get(op);
      if (outcome?.ok !== true) {
        op.reject(outcome?.error ?? storeClosedError());
        continue;
      }
      this.emit(op, outcome.value);
      op.resolve(outcome.value.stored);
    }
  }

  private emit(op: RunEventAppendOp, value: StoredOp): void {
    if (value.stored.length === 0) {
      return;
    }
    try {
      this.deps.onAppend?.(value.threadId, op.runId, value.stored);
    } catch {
      // events are committed already; realtime fan-out must not fail the append
    }
  }

  private writeBatch(batch: RunEventAppendOp[]): Map<RunEventAppendOp, OpOutcome> {
    return this.deps.db.transaction((tx) => this.runBatch(tx as OrgSqliteDb, batch), {
      behavior: 'immediate',
    });
  }

  private runBatch(tx: OrgSqliteDb, batch: RunEventAppendOp[]): Map<RunEventAppendOp, OpOutcome> {
    const outcomes = new Map<RunEventAppendOp, OpOutcome>();
    const metas = this.leaseMetas(tx, batch, outcomes);
    for (const [runId, ops] of groupOps(batch, outcomes)) {
      this.writeGroup(tx, runId, ops, metas.get(runId), outcomes);
    }
    return outcomes;
  }

  private writeGroup(
    tx: OrgSqliteDb,
    runId: string,
    ops: RunEventAppendOp[],
    meta: RunGroupMeta | undefined,
    outcomes: Map<RunEventAppendOp, OpOutcome>,
  ): void {
    try {
      const result = tx.transaction((inner) =>
        writeRunGroup(inner as OrgSqliteDb, runId, ops, meta, this.deps),
      );
      if (result.processed > 0) {
        this.deps.bumpSeq(runId, result.counter);
      }
      ops.forEach((op, index) => {
        const stored = result.stored[index];
        if (stored) {
          outcomes.set(op, { ok: true, value: stored });
        }
      });
    } catch (error) {
      for (const op of ops) {
        outcomes.set(op, { ok: false, error });
      }
    }
  }

  private leaseMetas(
    tx: OrgSqliteDb,
    batch: RunEventAppendOp[],
    outcomes: Map<RunEventAppendOp, OpOutcome>,
  ): Map<string, RunGroupMeta> {
    const metas = new Map<string, RunGroupMeta>();
    const checked = batch.filter((op) => op.expectedEpoch !== undefined);
    if (checked.length === 0) {
      return metas;
    }
    const runIds = [...new Set(checked.map((op) => op.runId))];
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
    for (const op of checked) {
      const row = byRun.get(op.runId);
      if (row?.status !== 'running' || row.leaseEpoch !== op.expectedEpoch) {
        outcomes.set(op, {
          ok: false,
          error: codedRunError(
            'lease_stale',
            `run ${op.runId} not executable by epoch ${op.expectedEpoch}`,
          ),
        });
        continue;
      }
      metas.set(op.runId, {
        threadId: row.threadId,
        lastSeq: row.lastSeq,
        agentId: row.agentId ?? undefined,
        agentName: row.agentName,
      });
    }
    return metas;
  }
}

function groupOps(
  batch: RunEventAppendOp[],
  outcomes: Map<RunEventAppendOp, OpOutcome>,
): Map<string, RunEventAppendOp[]> {
  const groups = new Map<string, RunEventAppendOp[]>();
  for (const op of batch) {
    if (outcomes.has(op)) {
      continue;
    }
    const ops = groups.get(op.runId);
    if (ops) {
      ops.push(op);
    } else {
      groups.set(op.runId, [op]);
    }
  }
  return groups;
}
