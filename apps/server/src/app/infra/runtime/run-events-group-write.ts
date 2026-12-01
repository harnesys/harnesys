import { eq, sql } from 'drizzle-orm';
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
  clientEventKeyOf,
  findClientEvents,
  type RunEventObserver,
  type RunEventPreparer,
  seqOf,
} from './run-events-append.ts';
import { stampFinalAnswer } from './run-events-final-answer.ts';

export const RUN_EVENT_INSERT_CHUNK = 100;

export interface RunEventAppendOp {
  runId: string;
  expectedEpoch?: number;
  threadId?: string;
  events: PendingSessionEvent[];
  resolve: (stored: SessionEvent[]) => void;
  reject: (error: unknown) => void;
}

export interface RunGroupMeta {
  threadId: string;
  lastSeq: number;
  agentId?: string;
  agentName?: string;
}

export interface StoredOp {
  stored: SessionEvent[];
  threadId: string;
}

export interface GroupResult {
  stored: StoredOp[];
  counter: number;
  processed: number;
}

export interface RunGroupWriteDeps {
  cachedSeq: (runId: string) => number | undefined;
  prepare?: RunEventPreparer;
  observe?: RunEventObserver;
}

interface PreparedOp {
  threadId: string;
  events: PendingSessionEvent[];
}

interface PlannedEvent {
  threadId: string;
  pending: PendingSessionEvent;
  now: number;
  seq: number;
}

type PlannedEntry = { kind: 'insert'; index: number } | { kind: 'existing'; event: SessionEvent };

interface OpGroup {
  entries: PlannedEntry[];
  threadId: string;
}

interface PlanContext {
  seen: Map<string, PlannedEntry>;
  existing: Map<string, SessionEvent>;
  plan: PlannedEvent[];
  counter: number;
  persistedMax: number;
}

interface PlannedGroup {
  plan: PlannedEvent[];
  groups: OpGroup[];
  counter: number;
  persistedMax: number;
  processed: number;
}

interface RunRow {
  threadId: string;
  lastSeq: number;
  agentId: string | null;
  agentName: string;
}

export function writeRunGroup(
  tx: OrgSqliteDb,
  runId: string,
  ops: RunEventAppendOp[],
  meta: RunGroupMeta | undefined,
  deps: RunGroupWriteDeps,
): GroupResult {
  const row = meta ?? selectRunRow(tx, runId);
  const prepared = prepareOps(tx, runId, ops, meta, deps.prepare);
  const planned = planGroup(
    prepared,
    findClientEvents(tx, clientKeysOf(prepared)),
    deps.cachedSeq(runId) ?? row?.lastSeq ?? 0,
    row?.lastSeq ?? 0,
  );
  const built = buildRows(tx, runId, planned.plan, row);
  insertRows(tx, built);
  bumpThreads(tx, built);
  updateRunSeq(tx, runId, planned.persistedMax, planned.processed);
  const stored = resolveOps(planned.groups, built);
  observeOps(tx, runId, stored, deps.observe);
  return { stored, counter: planned.counter, processed: planned.processed };
}

function prepareOps(
  tx: OrgSqliteDb,
  runId: string,
  ops: RunEventAppendOp[],
  meta: RunGroupMeta | undefined,
  prepare: RunEventPreparer | undefined,
): PreparedOp[] {
  return ops.map((op) => {
    const threadId = op.threadId ?? meta?.threadId ?? '';
    const events = prepare ? prepare(tx, runId, threadId, op.events) : op.events;
    return { threadId, events: stampFinalAnswer(tx, runId, events) };
  });
}

function clientKeysOf(prepared: PreparedOp[]): ClientEventKey[] {
  const keys: ClientEventKey[] = [];
  for (const item of prepared) {
    for (const pending of item.events) {
      const clientEventId = clientEventIdOf(pending);
      if (clientEventId !== undefined) {
        keys.push({ threadId: item.threadId, clientEventId });
      }
    }
  }
  return keys;
}

function planGroup(
  prepared: PreparedOp[],
  existing: Map<string, SessionEvent>,
  counter: number,
  persistedMax: number,
): PlannedGroup {
  const context: PlanContext = {
    seen: new Map(),
    existing,
    plan: [],
    counter,
    persistedMax,
  };
  const groups: OpGroup[] = [];
  let processed = 0;
  for (const item of prepared) {
    const entries = item.events.map((pending) => planEvent(context, item.threadId, pending));
    processed += entries.length;
    groups.push({ entries, threadId: item.threadId });
  }
  return {
    plan: context.plan,
    groups,
    counter: context.counter,
    persistedMax: context.persistedMax,
    processed,
  };
}

function planEvent(
  context: PlanContext,
  threadId: string,
  pending: PendingSessionEvent,
): PlannedEntry {
  const clientEventId = clientEventIdOf(pending);
  if (clientEventId !== undefined) {
    const key = clientEventKeyOf(threadId, clientEventId);
    const known = context.seen.get(key);
    if (known) {
      return known;
    }
    const existing = context.existing.get(key);
    if (existing) {
      const entry: PlannedEntry = { kind: 'existing', event: existing };
      context.seen.set(key, entry);
      return entry;
    }
    context.seen.set(key, { kind: 'insert', index: context.plan.length });
  }
  const pre = seqOf(pending);
  const seq = pre > 0 ? pre : context.counter + 1;
  context.counter = seq > context.counter ? seq : context.counter;
  context.persistedMax = seq > context.persistedMax ? seq : context.persistedMax;
  context.plan.push({ threadId, pending, now: Date.now(), seq });
  return { kind: 'insert', index: context.plan.length - 1 };
}

function selectRunRow(tx: OrgSqliteDb, runId: string): RunRow | undefined {
  return tx
    .select({
      threadId: runsTable.threadId,
      lastSeq: runsTable.lastSeq,
      agentId: runsTable.agentId,
      agentName: runsTable.agentName,
    })
    .from(runsTable)
    .where(eq(runsTable.runId, runId))
    .get();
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
  runId: string,
  plan: PlannedEvent[],
  row: RunRow | RunGroupMeta | undefined,
): BuiltRunEvent[] {
  const counts = new Map<string, number>();
  for (const item of plan) {
    counts.set(item.threadId, (counts.get(item.threadId) ?? 0) + 1);
  }
  const bases = new Map<string, number>();
  for (const [threadId, count] of counts) {
    bases.set(threadId, takeThreadSeq(tx, threadId, count));
  }
  const agentId = row?.agentId ?? undefined;
  const agentName = row?.agentName;
  return plan.map((item) => {
    const threadSeq = bases.get(item.threadId) ?? 1;
    bases.set(item.threadId, threadSeq + 1);
    return buildRunEventRow({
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

function updateRunSeq(tx: OrgSqliteDb, runId: string, lastSeq: number, processed: number): void {
  if (processed === 0) {
    return;
  }
  tx.update(runsTable)
    .set({ lastSeq, updatedAt: new Date().toISOString() })
    .where(eq(runsTable.runId, runId))
    .run();
}

function resolveOps(groups: OpGroup[], built: BuiltRunEvent[]): StoredOp[] {
  const events = built.map((item) => item.event);
  return groups.map((group) => {
    const stored: SessionEvent[] = [];
    for (const entry of group.entries) {
      const event = entry.kind === 'existing' ? entry.event : events[entry.index];
      if (event) {
        stored.push(event);
      }
    }
    return { stored, threadId: group.threadId };
  });
}

function observeOps(
  tx: OrgSqliteDb,
  runId: string,
  stored: StoredOp[],
  observe: RunEventObserver | undefined,
): void {
  if (!observe) {
    return;
  }
  for (const entry of stored) {
    if (entry.stored.length > 0) {
      observe(tx, runId, entry.threadId, entry.stored);
    }
  }
}
