import type {
  PendingSessionEvent,
  RunEventAppendSink,
  RunEventStore,
  SessionEvent,
  TruncateThreadResult,
} from 'harnesys';
import type { Kysely, Transaction } from 'kysely';
import type { OrgTransactionPort } from '../../domain/persistence/org-transaction.port.ts';
import { kyselyExecutorFor } from '../org-sqlite/org-sqlite-session.ts';
import type { OrgDB } from '../persistence/schema/org-db.ts';
import type { PendingCheckpointStore } from './pending-checkpoint.store.ts';
import type { RunStoreSession, RunWriteExecutor } from './run-append-context.ts';
import {
  rowsToSessionEvents,
  runEventRowsQuery,
  runEventRowToSessionEvent,
} from './run-event-rows.ts';
import type { RunEventObserver, RunEventPreparer } from './run-events-append.ts';
import { RunEventGroupCommit } from './run-events-group-commit.ts';
import { initialRunState, writeRunOp } from './run-events-group-write.ts';
import {
  removeThreadEventRange,
  removeThreadEventRow,
  truncateThreadEvents,
} from './sqlite-thread-truncate.ts';

export type { RunEventObserver, RunEventPreparer } from './run-events-append.ts';

export type RunEventAppendListener = RunEventAppendSink;

export interface RunEventStoreOptions {
  observe?: RunEventObserver;
  prepare?: RunEventPreparer;
  onAppend?: RunEventAppendListener;
  maxCachedRuns?: number;
}

const DEFAULT_MAX_SEQ_BY_RUN = 2_000;

export interface RunEventStoreDeps extends RunEventStoreOptions {
  session: RunStoreSession;
  orgId: string;
  transactions: OrgTransactionPort;
  checkpoints: PendingCheckpointStore;
}

export class SqliteRunEventStore implements RunEventStore {
  private readonly seqByRun = new Map<string, number>();
  private readonly maxCachedRuns: number;
  private readonly committer: RunEventGroupCommit;

  constructor(protected readonly deps: RunEventStoreDeps) {
    this.maxCachedRuns = Math.max(1, deps.maxCachedRuns ?? DEFAULT_MAX_SEQ_BY_RUN);
    this.committer = new RunEventGroupCommit({
      orgId: deps.orgId,
      session: deps.session,
      transactions: deps.transactions,
      checkpoints: deps.checkpoints,
      cachedSeq: (runId) => this.seqByRun.get(runId),
      bumpSeq: (runId, seq) => this.bump(runId, seq),
      ...(deps.prepare === undefined ? {} : { prepare: deps.prepare }),
      ...(deps.observe === undefined ? {} : { observe: deps.observe }),
      ...(deps.onAppend === undefined ? {} : { onAppend: deps.onAppend }),
    });
  }

  private lastSeqSync(runId: string): number {
    const known = this.seqByRun.get(runId);
    if (known !== undefined) {
      this.seqByRun.delete(runId);
      this.seqByRun.set(runId, known);
      return known;
    }
    const seq = this.deps.session.runEvents.lastSeq(runId);
    this.bump(runId, seq);
    return seq;
  }

  private bump(runId: string, seq: number): void {
    const known = this.seqByRun.get(runId);
    if (known !== undefined) {
      this.seqByRun.delete(runId);
      this.seqByRun.set(runId, seq > known ? seq : known);
      return;
    }
    this.seqByRun.set(runId, seq);
    while (this.seqByRun.size > this.maxCachedRuns) {
      const oldest = this.seqByRun.keys().next().value;
      if (oldest === undefined) {
        break;
      }
      this.seqByRun.delete(oldest);
    }
  }

  private executor(): Kysely<OrgDB> | Transaction<OrgDB> {
    return kyselyExecutorFor(this.deps.orgId, this.deps.session);
  }

  next(runId: string): number {
    const seq = this.lastSeqSync(runId) + 1;
    this.bump(runId, seq);
    return seq;
  }

  async appendWithinTx(
    executor: RunWriteExecutor,
    runId: string,
    threadId: string,
    events: PendingSessionEvent[],
  ): Promise<SessionEvent[]> {
    const runRow = await executor
      .selectFrom('runs')
      .select(['agent_id', 'agent_name', 'last_seq'])
      .where('org_id', '=', this.deps.orgId)
      .where('run_id', '=', runId)
      .executeTakeFirst();
    if (events.length === 0) {
      this.bump(runId, runRow?.last_seq ?? 0);
      return [];
    }
    const state = initialRunState(runRow?.last_seq ?? 0, this.seqByRun.get(runId));
    const meta =
      runRow === undefined
        ? undefined
        : {
            threadId,
            ...(runRow.agent_id === null ? {} : { agentId: runRow.agent_id }),
            agentName: runRow.agent_name,
          };
    const result = await writeRunOp({
      executor,
      orgId: this.deps.orgId,
      op: { runId, threadId, events },
      meta,
      deps: {
        ...(this.deps.prepare === undefined ? {} : { prepare: this.deps.prepare }),
        ...(this.deps.observe === undefined ? {} : { observe: this.deps.observe }),
      },
      state,
    });
    this.bump(runId, result.counter);
    return result.stored.stored;
  }

  append(runId: string, expectedEpoch: number, events: SessionEvent[]): Promise<SessionEvent[]> {
    return new Promise((resolve, reject) => {
      this.committer.enqueue({ runId, expectedEpoch, events, resolve, reject });
    });
  }

  appendForThread(
    threadId: string,
    runId: string,
    events: PendingSessionEvent[],
  ): Promise<SessionEvent[]> {
    return new Promise((resolve, reject) => {
      this.committer.enqueue({ runId, threadId, events, resolve, reject });
    });
  }

  close(): Promise<void> {
    return this.committer.close();
  }

  async tail(runId: string, fromSeq: number): Promise<SessionEvent[]> {
    const rows = await runEventRowsQuery(this.executor())
      .where('run_events.org_id', '=', this.deps.orgId)
      .where('run_events.run_id', '=', runId)
      .where('run_events.seq', '>', fromSeq)
      .orderBy('run_events.seq')
      .execute();
    const events = rowsToSessionEvents(rows);
    this.remember(runId, events);
    return events;
  }

  async latestSeq(runId: string): Promise<number> {
    const row = await this.executor()
      .selectFrom('runs')
      .select('last_seq')
      .where('org_id', '=', this.deps.orgId)
      .where('run_id', '=', runId)
      .executeTakeFirst();
    const seq = row?.last_seq ?? 0;
    this.bump(runId, seq);
    return seq;
  }

  async listByRun(runId: string): Promise<SessionEvent[]> {
    const run = await this.executor()
      .selectFrom('runs')
      .select('last_seq')
      .where('org_id', '=', this.deps.orgId)
      .where('run_id', '=', runId)
      .executeTakeFirst();
    this.bump(runId, run?.last_seq ?? 0);
    const rows = await runEventRowsQuery(this.executor())
      .where('run_events.org_id', '=', this.deps.orgId)
      .where('run_events.run_id', '=', runId)
      .orderBy('run_events.seq')
      .execute();
    const events = rowsToSessionEvents(rows);
    this.remember(runId, events);
    return events;
  }

  async listByThread(threadId: string): Promise<SessionEvent[]> {
    const rows = await runEventRowsQuery(this.executor())
      .where('run_events.org_id', '=', this.deps.orgId)
      .where('run_events.thread_id', '=', threadId)
      .orderBy('run_events.thread_seq')
      .execute();
    const events = rowsToSessionEvents(rows);
    for (const event of events) {
      if (event.runId !== undefined) {
        this.bump(event.runId, event.seq ?? 0);
      }
    }
    return events;
  }

  private remember(runId: string, events: readonly SessionEvent[]): void {
    for (const event of events) {
      this.bump(runId, event.seq ?? 0);
    }
  }

  async eventAt(threadId: string, threadSeq: number): Promise<SessionEvent | null> {
    const row = await runEventRowsQuery(this.executor())
      .where('run_events.org_id', '=', this.deps.orgId)
      .where('run_events.thread_id', '=', threadId)
      .where('run_events.thread_seq', '=', threadSeq)
      .executeTakeFirst();
    return row === undefined ? null : runEventRowToSessionEvent(row);
  }

  async hasRun(runId: string): Promise<boolean> {
    const row = await this.executor()
      .selectFrom('run_events')
      .select('thread_seq')
      .where('org_id', '=', this.deps.orgId)
      .where('run_id', '=', runId)
      .where('run_id', 'is not', null)
      .limit(1)
      .executeTakeFirst();
    return row !== undefined;
  }

  truncateThreadFrom(threadId: string, threadSeq: number): Promise<TruncateThreadResult> {
    return this.deps.transactions.runInTransaction(
      this.deps.orgId,
      async () => {
        const result = await truncateThreadEvents(
          this.executor(),
          this.deps.orgId,
          threadId,
          threadSeq,
        );
        for (const id of result.removedRunIds) {
          this.seqByRun.delete(id);
        }
        return result;
      },
      `truncate thread ${threadId} events from ${threadSeq}`,
    );
  }

  removeEvent(threadId: string, threadSeq: number): Promise<SessionEvent | null> {
    return this.deps.transactions.runInTransaction(
      this.deps.orgId,
      async () => {
        const result = await removeThreadEventRow(
          this.executor(),
          this.deps.orgId,
          threadId,
          threadSeq,
        );
        if (result.runDeleted && result.removed?.runId) {
          this.seqByRun.delete(result.removed.runId);
        }
        return result.removed;
      },
      `remove thread ${threadId} event ${threadSeq}`,
    );
  }

  removeEventRange(
    threadId: string,
    fromThreadSeq: number,
    toThreadSeq: number,
  ): Promise<SessionEvent | null> {
    return this.deps.transactions.runInTransaction(
      this.deps.orgId,
      async () => {
        const result = await removeThreadEventRange(
          this.executor(),
          this.deps.orgId,
          threadId,
          fromThreadSeq,
          toThreadSeq,
        );
        for (const runId of result.removedRunIds) {
          this.seqByRun.delete(runId);
        }
        return result.removed;
      },
      `remove thread ${threadId} events ${fromThreadSeq}..${toThreadSeq}`,
    );
  }
}
