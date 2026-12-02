import { and, eq, sql } from 'drizzle-orm';
import type { PendingSessionEvent, SessionEvent } from 'harnesys';
import { ThreadValidationException } from '../../domain/thread/thread.error.ts';
import type { OrgSqliteDb } from '../org-sqlite/org-sqlite-session.ts';
import { runEventsTable, runsTable, threadsTable } from '../org-sqlite/schema/index.ts';
import { bumpConversationCount } from '../org-sqlite/thread-transcript.store.ts';
import {
  type BuiltRunEvent,
  buildRunEventRow,
  type ClientEventKey,
  clientEventIdOf,
  findClientEvents,
  type RunEventObserver,
  type RunEventPreparer,
} from './run-events-append.ts';
import { stampFinalAnswer } from './run-events-final-answer.ts';
import { type PlannedEntry, type PlannedEvent, planEvents } from './run-events-group-plan.ts';

const RUN_EVENT_INSERT_CHUNK = 100;

export interface RunEventAppendOp {
  runId: string;
  threadId?: string;
  advisorySeq?: boolean;
  events: PendingSessionEvent[];
  resolve: (stored: SessionEvent[]) => void;
  reject: (error: unknown) => void;
}

export interface RunEventAppendRequest extends RunEventAppendOp {
  expectedEpoch?: number;
}

export interface RunEventLease {
  runId: string;
  expectedEpoch: number;
}

export interface QueuedAppend {
  op: RunEventAppendOp;
  lease: RunEventLease | null;
}

export type OpOutcome = { ok: true; value: StoredOp } | { ok: false; error: unknown };

export interface RunGroupMeta {
  threadId: string;
  agentId?: string;
  agentName?: string;
}

export interface StoredOp {
  stored: SessionEvent[];
  threadId: string;
}

export interface RunGroupState {
  counter: number;
  persistedMax: number;
  seqSeen: Map<number, SessionEvent>;
}

interface RunOpResult {
  stored: StoredOp;
  counter: number;
  processed: number;
}

interface RunGroupWriteDeps {
  prepare?: RunEventPreparer;
  observe?: RunEventObserver;
}

export function initialRunState(lastSeq: number, cachedSeq: number | undefined): RunGroupState {
  return {
    counter: Math.max(lastSeq, cachedSeq ?? 0),
    persistedMax: lastSeq,
    seqSeen: new Map(),
  };
}

export function writeRunOp(
  tx: OrgSqliteDb,
  orgId: string,
  op: RunEventAppendOp,
  meta: RunGroupMeta | undefined,
  deps: RunGroupWriteDeps,
  state: RunGroupState,
): RunOpResult {
  const threadId = op.threadId ?? meta?.threadId ?? '';
  const events = prepareEvents(tx, orgId, op.runId, threadId, op.events, deps.prepare);
  const planned = planEvents(tx, orgId, threadId, events, {
    runId: op.runId,
    advisorySeq: op.advisorySeq === true,
    existing: findClientEvents(tx, orgId, clientKeysOf(threadId, events)),
    seqStored: state.seqSeen,
    counter: state.counter,
    persistedMax: state.persistedMax,
  });
  const built = buildRows(tx, orgId, op.runId, planned.plan, meta);
  insertRows(tx, built);
  bumpThreads(tx, built);
  updateRunSeq(tx, orgId, op.runId, planned.persistedMax, planned.entries.length);
  const stored: StoredOp = { stored: resolveEntries(planned.entries, built), threadId };
  observeOp(tx, op.runId, stored, deps.observe);
  state.counter = planned.counter;
  state.persistedMax = planned.persistedMax;
  for (const item of built) {
    const seq = item.row.seq;
    if (seq !== null && seq !== undefined) {
      state.seqSeen.set(seq, item.event);
    }
  }
  return {
    stored,
    counter: planned.counter,
    processed: planned.entries.length,
  };
}

function prepareEvents(
  tx: OrgSqliteDb,
  orgId: string,
  runId: string,
  threadId: string,
  events: PendingSessionEvent[],
  prepare: RunEventPreparer | undefined,
): PendingSessionEvent[] {
  const prepared = prepare ? prepare(tx, runId, threadId, events) : events;
  return stampFinalAnswer(tx, orgId, runId, prepared);
}

function clientKeysOf(threadId: string, events: PendingSessionEvent[]): ClientEventKey[] {
  const keys: ClientEventKey[] = [];
  for (const pending of events) {
    const clientEventId = clientEventIdOf(pending);
    if (clientEventId !== undefined) {
      keys.push({ threadId, clientEventId });
    }
  }
  return keys;
}

function takeThreadSeq(tx: OrgSqliteDb, threadId: string, count: number): number {
  const row = tx
    .update(threadsTable)
    .set({ lastThreadSeq: sql`${threadsTable.lastThreadSeq} + ${count}` })
    .where(eq(threadsTable.id, threadId))
    .returning({ lastThreadSeq: threadsTable.lastThreadSeq })
    .get();
  if (!row) {
    throw new ThreadValidationException(`thread not found: ${threadId}`);
  }
  return row.lastThreadSeq - count + 1;
}

function buildRows(
  tx: OrgSqliteDb,
  orgId: string,
  runId: string,
  plan: PlannedEvent[],
  meta: RunGroupMeta | undefined,
): BuiltRunEvent[] {
  const counts = new Map<string, number>();
  for (const item of plan) {
    counts.set(item.threadId, (counts.get(item.threadId) ?? 0) + 1);
  }
  const bases = new Map<string, number>();
  for (const [threadId, count] of counts) {
    bases.set(threadId, takeThreadSeq(tx, threadId, count));
  }
  const agentId = meta?.agentId;
  const agentName = meta?.agentName;
  return plan.map((item) => {
    const threadSeq = bases.get(item.threadId) ?? 1;
    bases.set(item.threadId, threadSeq + 1);
    return buildRunEventRow({
      orgId,
      pending: item.pending,
      runId,
      threadId: item.threadId,
      now: item.now,
      seq: item.seq,
      threadSeq,
      ...(agentId ? { agentId } : {}),
      ...(agentName ? { agentName } : {}),
    });
  });
}

function insertRows(tx: OrgSqliteDb, built: BuiltRunEvent[]): void {
  for (let index = 0; index < built.length; index += RUN_EVENT_INSERT_CHUNK) {
    const chunk = built.slice(index, index + RUN_EVENT_INSERT_CHUNK).map((item) => item.row);
    tx.insert(runEventsTable).values(chunk).run();
  }
}

function bumpThreads(tx: OrgSqliteDb, built: BuiltRunEvent[]): void {
  const deltas = new Map<string, number>();
  for (const item of built) {
    if (item.row.conversational === 1) {
      deltas.set(item.row.threadId, (deltas.get(item.row.threadId) ?? 0) + 1);
    }
  }
  for (const [threadId, delta] of deltas) {
    bumpConversationCount(tx, threadId, delta);
  }
}

function updateRunSeq(
  tx: OrgSqliteDb,
  orgId: string,
  runId: string,
  lastSeq: number,
  processed: number,
): void {
  if (processed === 0) {
    return;
  }
  tx.update(runsTable)
    .set({
      lastSeq: sql`MAX(${runsTable.lastSeq}, ${lastSeq})`,
      updatedAt: new Date().toISOString(),
    })
    .where(and(eq(runsTable.orgId, orgId), eq(runsTable.runId, runId)))
    .run();
}

function resolveEntries(entries: PlannedEntry[], built: BuiltRunEvent[]): SessionEvent[] {
  const events = built.map((item) => item.event);
  const stored: SessionEvent[] = [];
  for (const entry of entries) {
    const event = entry.kind === 'existing' ? entry.event : events[entry.index];
    if (event) {
      stored.push(event);
    }
  }
  return stored;
}

function observeOp(
  tx: OrgSqliteDb,
  runId: string,
  stored: StoredOp,
  observe: RunEventObserver | undefined,
): void {
  if (!observe || stored.stored.length === 0) {
    return;
  }
  observe(tx, runId, stored.threadId, stored.stored);
}
