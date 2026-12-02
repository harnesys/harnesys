import { codedRunError, type RunEventAppendSink } from 'harnesys';
import type { OrgTransactionPort } from '../../domain/persistence/org-transaction.port.ts';
import { TransactionScopedWriteRequiredException } from '../../domain/persistence/transaction.error.ts';
import {
  currentTransactionScope,
  exitTransactionScope,
} from '../../domain/persistence/transaction-context.ts';
import type { OrgSqliteDb } from '../org-sqlite/org-sqlite-session.ts';
import { requireTransactionScope } from '../persistence/transaction/active-org-transaction.ts';
import type { RunEventObserver, RunEventPreparer } from './run-events-append.ts';
import { metaOf, preflightRuns, queuedAppendOf } from './run-events-group-preflight.ts';
import {
  initialRunState,
  type OpOutcome,
  type QueuedAppend,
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
  orgId: string;
  db: OrgSqliteDb;
  transactions: OrgTransactionPort;
  cachedSeq: (runId: string) => number | undefined;
  bumpSeq: (runId: string, seq: number) => void;
  prepare?: RunEventPreparer;
  observe?: RunEventObserver;
  onAppend?: RunEventAppendSink;
}

function storeClosedError(): Error {
  return codedRunError('run_event_store_closed', 'run event store is closed');
}

function appendLostError(runId: string): Error {
  return codedRunError('run_event_append_lost', `run ${runId} append outcome was lost`);
}

interface RunOpWrite {
  readonly op: RunEventAppendOp;
  readonly meta: RunGroupMeta | undefined;
  readonly state: RunGroupState;
  readonly outcomes: Map<RunEventAppendOp, OpOutcome>;
}

export class RunEventGroupCommit {
  private readonly queue: QueuedAppend[] = [];
  private timer: ReturnType<typeof setTimeout> | undefined;
  private pendingEvents = 0;
  private flushing = false;
  private flushAgain = false;
  private closed = false;
  private inFlight: Promise<void> | undefined;

  constructor(private readonly deps: RunEventGroupCommitDeps) {}

  enqueue(request: RunEventAppendRequest): void {
    const entry = queuedAppendOf(request);
    if (this.closed) {
      entry.op.reject(storeClosedError());
      return;
    }
    if (currentTransactionScope() !== undefined) {
      requireTransactionScope(this.deps.orgId);
      entry.op.reject(new TransactionScopedWriteRequiredException(this.deps.orgId));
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

  async close(): Promise<void> {
    if (this.closed) {
      await this.inFlight;
      return;
    }
    this.closed = true;
    this.clearTimer();
    while (this.flushing || this.queue.length > 0) {
      this.startFlush();
      await this.inFlight;
    }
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
    this.timer = setTimeout(() => {
      this.timer = undefined;
      exitTransactionScope(() => this.startFlush());
    }, RUN_EVENT_GROUP_COMMIT_MS);
  }

  private clearTimer(): void {
    if (this.timer !== undefined) {
      clearTimeout(this.timer);
      this.timer = undefined;
    }
  }

  private flushNow(): void {
    this.clearTimer();
    if (this.closed) {
      return;
    }
    exitTransactionScope(() => this.startFlush());
  }

  private startFlush(): void {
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
    this.inFlight = this.writeBatch(batch)
      .then(
        (outcomes) => this.settle(batch, outcomes),
        (error: unknown) => {
          for (const entry of batch) {
            entry.op.reject(error);
          }
        },
      )
      .finally(() => {
        this.flushing = false;
        if (this.flushAgain) {
          this.flushAgain = false;
          this.schedule();
        }
      });
  }

  private async writeBatch(batch: QueuedAppend[]): Promise<Map<RunEventAppendOp, OpOutcome>> {
    return exitTransactionScope(() =>
      this.deps.transactions.runInTransaction(this.deps.orgId, () =>
        this.runBatch(this.deps.db, batch),
      ),
    );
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
    runSafely(() => this.deps.onAppend?.(value.threadId, op.runId, value.stored));
  }

  private runBatch(tx: OrgSqliteDb, batch: QueuedAppend[]): Map<RunEventAppendOp, OpOutcome> {
    const outcomes = new Map<RunEventAppendOp, OpOutcome>();
    const rows = preflightRuns(tx, this.deps.orgId, batch, outcomes);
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
      this.writeOp(tx, { op, meta: metaOf(row), state, outcomes });
    }
    return outcomes;
  }

  private writeOp(tx: OrgSqliteDb, write: RunOpWrite): void {
    const { op, meta, state, outcomes } = write;
    let failed = false;
    let failure: unknown;
    try {
      const result = tx.transaction((inner) => {
        try {
          return writeRunOp(
            inner as OrgSqliteDb,
            this.deps.orgId,
            op,
            meta,
            {
              ...(this.deps.prepare === undefined ? {} : { prepare: this.deps.prepare }),
              ...(this.deps.observe === undefined ? {} : { observe: this.deps.observe }),
            },
            state,
          );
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
}

function runSafely(run: () => void): void {
  try {
    run();
  } catch {}
}
