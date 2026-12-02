import { and, eq } from 'drizzle-orm';
import {
  type PendingSessionEvent,
  type RunEventAppendSink,
  type RunEventStore,
  type SessionEvent,
  type TruncateThreadResult,
} from 'harnesys';
import type { Kysely, Transaction } from 'kysely';
import type { OrgTransactionPort } from '../../domain/persistence/org-transaction.port.ts';
import type { OrgSqliteDb, OrgSqliteHandle } from '../org-sqlite/org-sqlite-session.ts';
import { kyselyExecutorFor } from '../org-sqlite/org-sqlite-session.ts';
import { runsTable } from '../org-sqlite/schema/index.ts';
import type { OrgDB } from '../persistence/schema/org-db.ts';
import {
  rowsToSessionEvents,
  runEventRowsQuery,
  runEventRowToSessionEvent,
} from './run-event-rows.ts';
import {
  appendOneEvent,
  type RunEventObserver,
  type RunEventPreparer,
} from './run-events-append.ts';
import { stampFinalAnswer } from './run-events-final-answer.ts';
import { RunEventGroupCommit } from './run-events-group-commit.ts';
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
}

export interface RunEventStoreDeps extends RunEventStoreOptions {
  session: OrgSqliteHandle;
  orgId: string;
  transactions: OrgTransactionPort;
}

export class SqliteRunEventStore implements RunEventStore {
  private readonly seqByRun = new Map<string, number>();
  private readonly committer: RunEventGroupCommit;

  constructor(protected readonly deps: RunEventStoreDeps) {
    this.committer = new RunEventGroupCommit({
      orgId: deps.orgId,
      db: deps.session.db,
      transactions: deps.transactions,
      cachedSeq: (runId) => this.seqByRun.get(runId),
      bumpSeq: (runId, seq) => this.bump(runId, seq),
      ...(deps.prepare === undefined ? {} : { prepare: deps.prepare }),
      ...(deps.observe === undefined ? {} : { observe: deps.observe }),
      ...(deps.onAppend === undefined ? {} : { onAppend: deps.onAppend }),
    });
  }

  private lastSeqOf(runId: string, tx: OrgSqliteDb): number {
    const known = this.seqByRun.get(runId);
    if (known !== undefined) {
      return known;
    }
    const row = tx
      .select()
      .from(runsTable)
      .where(and(eq(runsTable.orgId, this.deps.orgId), eq(runsTable.runId, runId)))
      .get();
    return row?.lastSeq ?? 0;
  }

  private bump(runId: string, seq: number): void {
    const known = this.seqByRun.get(runId) ?? 0;
    if (seq > known) {
      this.seqByRun.set(runId, seq);
    }
  }

  private executor(): Kysely<OrgDB> | Transaction<OrgDB> {
    return kyselyExecutorFor(this.deps.orgId, this.deps.session);
  }

  next(runId: string): number {
    const seq = this.lastSeqOf(runId, this.deps.session.db) + 1;
    this.bump(runId, seq);
    return seq;
  }

  appendWithinTx(
    tx: OrgSqliteDb,
    runId: string,
    threadId: string,
    events: PendingSessionEvent[],
  ): SessionEvent[] {
    const now = Date.now();
    const assigned: SessionEvent[] = [];
    const runRow = tx
      .select()
      .from(runsTable)
      .where(and(eq(runsTable.orgId, this.deps.orgId), eq(runsTable.runId, runId)))
      .get();
    let counter = this.lastSeqOf(runId, tx);
    let persistedMax = runRow?.lastSeq ?? 0;
    const agentId = runRow?.agentId ?? undefined;
    const agentName = runRow?.agentName;
    const prepared = this.deps.prepare ? this.deps.prepare(tx, runId, threadId, events) : events;
    const stamped = stampFinalAnswer(tx, this.deps.orgId, runId, prepared);
    for (const pending of stamped) {
      const result = appendOneEvent(tx, {
        orgId: this.deps.orgId,
        pending,
        runId,
        threadId,
        now,
        counter,
        persistedMax,
        agentId,
        agentName,
      });
      assigned.push(result.event);
      counter = result.counter;
      persistedMax = result.persistedMax;
    }
    if (stamped.length > 0) {
      this.bump(runId, counter);
      tx.update(runsTable)
        .set({ lastSeq: persistedMax, updatedAt: new Date().toISOString() })
        .where(and(eq(runsTable.orgId, this.deps.orgId), eq(runsTable.runId, runId)))
        .run();
    }
    if (assigned.length > 0) {
      this.deps.observe?.(tx, runId, threadId, assigned);
    }
    return assigned;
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
    return rowsToSessionEvents(rows);
  }

  async latestSeq(runId: string): Promise<number> {
    const row = await this.executor()
      .selectFrom('runs')
      .select('last_seq')
      .where('org_id', '=', this.deps.orgId)
      .where('run_id', '=', runId)
      .executeTakeFirst();
    return row?.last_seq ?? 0;
  }

  async listByRun(runId: string): Promise<SessionEvent[]> {
    const rows = await runEventRowsQuery(this.executor())
      .where('run_events.org_id', '=', this.deps.orgId)
      .where('run_events.run_id', '=', runId)
      .orderBy('run_events.seq')
      .execute();
    return rowsToSessionEvents(rows);
  }

  async listByThread(threadId: string): Promise<SessionEvent[]> {
    const rows = await runEventRowsQuery(this.executor())
      .where('run_events.org_id', '=', this.deps.orgId)
      .where('run_events.thread_id', '=', threadId)
      .orderBy('run_events.thread_seq')
      .execute();
    return rowsToSessionEvents(rows);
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
    return this.deps.transactions.runInTransaction(this.deps.orgId, () => {
      const result = truncateThreadEvents(
        this.deps.session.db,
        this.deps.orgId,
        threadId,
        threadSeq,
      );
      for (const id of result.removedRunIds) {
        this.seqByRun.delete(id);
      }
      return result;
    });
  }

  removeEvent(threadId: string, threadSeq: number): Promise<SessionEvent | null> {
    return this.deps.transactions.runInTransaction(this.deps.orgId, () => {
      const result = removeThreadEventRow(
        this.deps.session.db,
        this.deps.orgId,
        threadId,
        threadSeq,
      );
      if (result.runDeleted && result.removed?.runId) {
        this.seqByRun.delete(result.removed.runId);
      }
      return result.removed;
    });
  }

  removeEventRange(
    threadId: string,
    fromThreadSeq: number,
    toThreadSeq: number,
  ): Promise<SessionEvent | null> {
    return this.deps.transactions.runInTransaction(this.deps.orgId, () => {
      const result = removeThreadEventRange(
        this.deps.session.db,
        this.deps.orgId,
        threadId,
        fromThreadSeq,
        toThreadSeq,
      );
      for (const runId of result.removedRunIds) {
        this.seqByRun.delete(runId);
      }
      return result.removed;
    });
  }
}
