import { codedRunError, type RunEventAppendSink } from 'harnesys';
import type { OrgTransactionPort } from '../../domain/persistence/org-transaction.port.ts';
import { TransactionScopedWriteRequiredException } from '../../domain/persistence/transaction.error.ts';
import {
  currentTransactionScope,
  exitTransactionScope,
} from '../../domain/persistence/transaction-context.ts';
import type { OrgSqliteDb } from '../org-sqlite/org-sqlite-session.ts';
import { requireTransactionScope } from '../persistence/transaction/active-org-transaction.ts';
import { type RunStoreSession, requireRunTransactionExecutor } from './run-append-context.ts';
import type { RunEventObserver, RunEventPreparer } from './run-events-append.ts';
import { RunEventBatchFallbackError, writeRunEventBatch } from './run-events-batch-write.ts';
import { queuedAppendOf } from './run-events-group-preflight.ts';
import type {
  OpOutcome,
  QueuedAppend,
  RunEventAppendOp,
  RunEventAppendRequest,
  StoredOp,
} from './run-events-group-write.ts';
import { writeSequentialBatch } from './run-events-sequential-batch.ts';

const RUN_EVENT_GROUP_COMMIT_MS = 4;
const MAX_PENDING_OPS = 512;
const MAX_PENDING_EVENTS = 8192;
const MAX_QUEUED_OPS = 4096;
const MAX_QUEUED_EVENTS = 32768;
const MAX_BATCH_OPS = 256;
const MAX_BATCH_EVENTS = 2048;
const MAX_POSTGRES_FLUSHES = 6;

interface RunEventGroupCommitDeps {
  orgId: string;
  session: RunStoreSession;
  transactions: OrgTransactionPort;
  cachedSeq: (runId: string) => number | undefined;
  bumpSeq: (runId: string, seq: number) => void;
  prepare?: RunEventPreparer;
  observe?: RunEventObserver;
  onAppend?: RunEventAppendSink;
}

interface BatchSelection {
  entries: QueuedAppend[];
  keys: string[];
}

function storeClosedError(): Error {
  return codedRunError('run_event_store_closed', 'run event store is closed');
}

function appendLostError(runId: string): Error {
  return codedRunError('run_event_append_lost', `run ${runId} append outcome was lost`);
}

export class RunEventGroupCommit {
  private readonly queue: QueuedAppend[] = [];
  private readonly inFlightKeys = new Set<string>();
  private readonly inFlight = new Set<Promise<void>>();
  private timer: ReturnType<typeof setTimeout> | undefined;
  private immediate: ReturnType<typeof setImmediate> | undefined;
  private pendingEvents = 0;
  private inFlightFlushes = 0;
  private closed = false;
  private closePromise: Promise<void> | undefined;
  private readonly postgres: boolean;

  constructor(private readonly deps: RunEventGroupCommitDeps) {
    this.postgres = deps.session.sqlite === undefined;
  }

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
    if (
      this.queue.length >= MAX_QUEUED_OPS ||
      this.pendingEvents + entry.op.events.length >= MAX_QUEUED_EVENTS
    ) {
      entry.op.reject(
        codedRunError(
          'run_event_queue_full',
          `run event queue is full: ${this.queue.length} ops, ${this.pendingEvents} events`,
        ),
      );
      return;
    }
    this.queue.push(entry);
    this.pendingEvents += entry.op.events.length;
    if (this.queue.length >= MAX_PENDING_OPS || this.pendingEvents >= MAX_PENDING_EVENTS) {
      this.flushNow();
      return;
    }
    this.schedule();
  }

  close(): Promise<void> {
    if (this.closePromise !== undefined) {
      return this.closePromise;
    }
    this.closed = true;
    this.clearTimer();
    this.closePromise = this.drain();
    return this.closePromise;
  }

  private async drain(): Promise<void> {
    while (this.queue.length > 0 || this.inFlightFlushes > 0) {
      this.startFlushes();
      if (this.inFlightFlushes === 0 && this.queue.length > 0) {
        const stranded = this.queue.splice(0, this.queue.length);
        this.pendingEvents = 0;
        for (const entry of stranded) {
          entry.op.reject(storeClosedError());
        }
        break;
      }
      await Promise.allSettled([...this.inFlight]);
    }
    const pending = this.queue.splice(0, this.queue.length);
    this.pendingEvents = 0;
    for (const entry of pending) {
      entry.op.reject(storeClosedError());
    }
  }

  private schedule(): void {
    if (this.closed) {
      return;
    }
    if (this.postgres) {
      if (this.immediate === undefined) {
        this.immediate = setImmediate(() => {
          this.immediate = undefined;
          exitTransactionScope(() => this.startFlushes());
        });
      }
      return;
    }
    if (this.timer !== undefined) {
      return;
    }
    this.timer = setTimeout(() => {
      this.timer = undefined;
      exitTransactionScope(() => this.startFlushes());
    }, RUN_EVENT_GROUP_COMMIT_MS);
  }

  private clearTimer(): void {
    if (this.timer !== undefined) {
      clearTimeout(this.timer);
      this.timer = undefined;
    }
    if (this.immediate !== undefined) {
      clearImmediate(this.immediate);
      this.immediate = undefined;
    }
  }

  private flushNow(): void {
    this.clearTimer();
    if (this.closed) {
      return;
    }
    exitTransactionScope(() => this.startFlushes());
  }

  private startFlushes(): void {
    const maxFlushes = this.postgres ? MAX_POSTGRES_FLUSHES : 1;
    while (this.inFlightFlushes < maxFlushes) {
      if (!this.startFlush()) {
        return;
      }
    }
  }

  private startFlush(): boolean {
    if (this.queue.length === 0) {
      return false;
    }
    const selection = this.select();
    if (selection.entries.length === 0) {
      return false;
    }
    for (const key of selection.keys) {
      this.inFlightKeys.add(key);
    }
    this.inFlightFlushes += 1;
    let promise: Promise<void> | undefined;
    promise = this.writeBatch(selection.entries)
      .then(
        (outcomes) => this.settle(selection.entries, outcomes),
        (error: unknown) => {
          for (const entry of selection.entries) {
            entry.op.reject(error);
          }
        },
      )
      .finally(() => {
        for (const key of selection.keys) {
          this.inFlightKeys.delete(key);
        }
        this.inFlightFlushes -= 1;
        if (promise !== undefined) {
          this.inFlight.delete(promise);
        }
        if (!this.closed && this.queue.length > 0) {
          if (this.postgres) {
            exitTransactionScope(() => this.startFlushes());
          } else {
            this.schedule();
          }
        }
      });
    this.inFlight.add(promise);
    return true;
  }

  private select(): BatchSelection {
    if (!this.postgres) {
      const entries = this.queue.splice(0, this.queue.length);
      let events = 0;
      for (const entry of entries) {
        events += entry.op.events.length;
      }
      this.pendingEvents = Math.max(0, this.pendingEvents - events);
      return { entries, keys: [] };
    }
    const selected: QueuedAppend[] = [];
    const remaining: QueuedAppend[] = [];
    const batchKeys = new Set<string>();
    let events = 0;
    for (const entry of this.queue) {
      const keys = this.keysOf(entry);
      const blocked = keys.some((key) => this.inFlightKeys.has(key));
      const overLimit =
        selected.length > 0 && (selected.length >= MAX_BATCH_OPS || events >= MAX_BATCH_EVENTS);
      if (blocked || overLimit) {
        remaining.push(entry);
        continue;
      }
      selected.push(entry);
      events += entry.op.events.length;
      for (const key of keys) {
        batchKeys.add(key);
      }
    }
    this.queue.splice(0, this.queue.length, ...remaining);
    this.pendingEvents = Math.max(0, this.pendingEvents - events);
    return { entries: selected, keys: [...batchKeys] };
  }

  private keysOf(entry: QueuedAppend): string[] {
    const keys = [`run:${entry.op.runId}`];
    if (entry.op.threadId !== undefined) {
      keys.push(`thread:${entry.op.threadId}`);
    }
    return keys;
  }

  private async writeBatch(batch: QueuedAppend[]): Promise<Map<RunEventAppendOp, OpOutcome>> {
    if (!this.postgres) {
      return exitTransactionScope(() =>
        this.deps.transactions.runInTransaction(this.deps.orgId, () => {
          const trx = requireRunTransactionExecutor(this.deps.orgId);
          return writeSequentialBatch(trx, batch, this.sequentialDeps());
        }),
      );
    }
    try {
      return await exitTransactionScope(() =>
        this.deps.transactions.runInTransaction(this.deps.orgId, () => {
          const trx = requireRunTransactionExecutor(this.deps.orgId);
          return writeRunEventBatch(trx, this.deps.orgId, batch, {
            cachedSeq: this.deps.cachedSeq,
            bumpSeq: this.deps.bumpSeq,
            ...this.writeDeps(),
          });
        }),
      );
    } catch (error) {
      if (!(error instanceof RunEventBatchFallbackError)) {
        throw error;
      }
      return exitTransactionScope(() =>
        this.deps.transactions.runInTransaction(this.deps.orgId, () => {
          const trx = requireRunTransactionExecutor(this.deps.orgId);
          return writeSequentialBatch(trx, batch, this.sequentialDeps());
        }),
      );
    }
  }

  private sequentialDeps() {
    return {
      orgId: this.deps.orgId,
      cachedSeq: this.deps.cachedSeq,
      bumpSeq: this.deps.bumpSeq,
      ...this.writeDeps(),
    };
  }

  private writeDeps(): {
    db?: OrgSqliteDb;
    prepare?: RunEventPreparer;
    observe?: RunEventObserver;
  } {
    return {
      ...(this.deps.session.db === undefined ? {} : { db: this.deps.session.db }),
      ...(this.deps.prepare === undefined ? {} : { prepare: this.deps.prepare }),
      ...(this.deps.observe === undefined ? {} : { observe: this.deps.observe }),
    };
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
}

function runSafely(run: () => void): void {
  try {
    run();
  } catch {}
}
