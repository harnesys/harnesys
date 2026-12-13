import { isDeepStrictEqual } from 'node:util';
import { codedRunError, type PendingSessionEvent, type SessionEvent } from 'harnesys';
import type { RunWriteExecutor } from './run-append-context.ts';
import { runEventRowsQuery, runEventRowToSessionEvent } from './run-event-rows.ts';
import { clientEventIdOf, clientEventKeyOf, seqOf } from './run-events-append.ts';

const ENVELOPE_KEYS = new Set([
  'seq',
  'runId',
  'threadSeq',
  'conversational',
  'agentId',
  'agentName',
  'clientEventId',
  'at',
]);

export interface PlannedEvent {
  threadId: string;
  pending: PendingSessionEvent;
  now: number;
  seq: number;
  threadSeq: number;
  preassigned: boolean;
}

export type PlannedEntry =
  | { kind: 'insert'; index: number }
  | { kind: 'existing'; event: SessionEvent };

interface PlanInput {
  runId: string;
  advisorySeq: boolean;
  existing: Map<string, SessionEvent>;
  seqStored: Map<number, SessionEvent>;
  counter: number;
  persistedMax: number;
}

interface PlanOutput {
  entries: PlannedEntry[];
  plan: PlannedEvent[];
  counter: number;
  persistedMax: number;
}

interface PlanContext extends PlanInput {
  orgId: string;
  clientSeen: Map<string, PlannedEntry>;
  seqPlanned: Map<number, PlannedEntry>;
  plan: PlannedEvent[];
}

type SeqOccupant =
  | { kind: 'planned'; entry: PlannedEntry; pending: PendingSessionEvent }
  | { kind: 'stored'; event: SessionEvent };

export async function planEvents(
  executor: RunWriteExecutor,
  orgId: string,
  threadId: string,
  events: PendingSessionEvent[],
  input: PlanInput,
): Promise<PlanOutput> {
  const context: PlanContext = {
    ...input,
    orgId,
    clientSeen: new Map(),
    seqPlanned: new Map(),
    plan: [],
  };
  const entries: PlannedEntry[] = [];
  for (const pending of events) {
    entries.push(await planEvent(executor, context, threadId, pending));
  }
  return {
    entries,
    plan: context.plan,
    counter: context.counter,
    persistedMax: context.persistedMax,
  };
}

async function planEvent(
  executor: RunWriteExecutor,
  context: PlanContext,
  threadId: string,
  pending: PendingSessionEvent,
): Promise<PlannedEntry> {
  const clientKey = clientKeyOf(threadId, pending);
  const known = clientKey === undefined ? undefined : clientEntry(context, clientKey);
  if (known !== undefined) {
    return rememberClientKey(context, clientKey, known);
  }
  const assigned = seqOf(pending);
  if (assigned > 0) {
    const occupant = await seqOccupant(executor, context, assigned);
    if (occupant !== undefined) {
      return rememberClientKey(
        context,
        clientKey,
        settleOccupant(context, threadId, pending, assigned, occupant),
      );
    }
  }
  const seq = assigned > 0 ? assigned : nextSeq(context);
  return rememberClientKey(
    context,
    clientKey,
    planInsert(context, threadId, pending, seq, assigned > 0),
  );
}

function clientKeyOf(threadId: string, event: PendingSessionEvent): string | undefined {
  const clientEventId = clientEventIdOf(event);
  return clientEventId === undefined ? undefined : clientEventKeyOf(threadId, clientEventId);
}

function clientEntry(context: PlanContext, clientKey: string): PlannedEntry | undefined {
  const known = context.clientSeen.get(clientKey);
  if (known !== undefined) {
    return known;
  }
  const existing = context.existing.get(clientKey);
  return existing === undefined ? undefined : { kind: 'existing', event: existing };
}

async function seqOccupant(
  executor: RunWriteExecutor,
  context: PlanContext,
  assigned: number,
): Promise<SeqOccupant | undefined> {
  const planned = context.seqPlanned.get(assigned);
  if (planned !== undefined && planned.kind === 'insert') {
    const pending = context.plan[planned.index]?.pending;
    if (pending !== undefined) {
      return { kind: 'planned', entry: planned, pending };
    }
  }
  const stored =
    context.seqStored.get(assigned) ??
    (await storedEventAtSeq(
      executor,
      context.orgId,
      context.runId,
      assigned,
      context.persistedMax,
    ));
  return stored === undefined ? undefined : { kind: 'stored', event: stored };
}

function settleOccupant(
  context: PlanContext,
  threadId: string,
  pending: PendingSessionEvent,
  assigned: number,
  occupant: SeqOccupant,
): PlannedEntry {
  if (occupant.kind === 'stored') {
    return sameEvent(pending, occupant.event)
      ? { kind: 'existing', event: occupant.event }
      : planDisplacedSeq(context, threadId, pending, assigned);
  }
  return sameEvent(pending, occupant.pending)
    ? occupant.entry
    : planDisplacedSeq(context, threadId, pending, assigned);
}

function planDisplacedSeq(
  context: PlanContext,
  threadId: string,
  pending: PendingSessionEvent,
  assigned: number,
): PlannedEntry {
  if (!context.advisorySeq) {
    throw codedRunError(
      'run_event_seq_conflict',
      `run ${context.runId} seq ${assigned} is taken by a different event`,
    );
  }
  return planInsert(context, threadId, pending, nextSeq(context), false);
}

function planInsert(
  context: PlanContext,
  threadId: string,
  pending: PendingSessionEvent,
  seq: number,
  preassigned: boolean,
): PlannedEntry {
  const entry: PlannedEntry = { kind: 'insert', index: context.plan.length };
  context.plan.push({ threadId, pending, now: Date.now(), seq, threadSeq: 0, preassigned });
  context.seqPlanned.set(seq, entry);
  context.counter = Math.max(seq, context.counter);
  context.persistedMax = Math.max(seq, context.persistedMax);
  return entry;
}

function nextSeq(context: PlanContext): number {
  return Math.max(context.counter, context.persistedMax) + 1;
}

function sameEvent(
  left: SessionEvent | PendingSessionEvent,
  right: SessionEvent | PendingSessionEvent,
): boolean {
  const leftId = clientEventIdOf(left as PendingSessionEvent);
  if (leftId !== undefined) {
    return leftId === clientEventIdOf(right as PendingSessionEvent);
  }
  return left.type === right.type && isDeepStrictEqual(payloadOf(left), payloadOf(right));
}

function payloadOf(event: SessionEvent | PendingSessionEvent): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(event).filter(([key, value]) => value !== undefined && !ENVELOPE_KEYS.has(key)),
  );
}

function rememberClientKey(
  context: PlanContext,
  clientKey: string | undefined,
  entry: PlannedEntry,
): PlannedEntry {
  if (clientKey !== undefined) {
    context.clientSeen.set(clientKey, entry);
  }
  return entry;
}

async function storedEventAtSeq(
  executor: RunWriteExecutor,
  orgId: string,
  runId: string,
  seq: number,
  persistedMax: number,
): Promise<SessionEvent | undefined> {
  if (seq > persistedMax) {
    return undefined;
  }
  const row = await runEventRowsQuery(executor)
    .where('run_events.org_id', '=', orgId)
    .where('run_events.run_id', '=', runId)
    .where('run_events.seq', '=', seq)
    .executeTakeFirst();
  return row === undefined ? undefined : runEventRowToSessionEvent(row);
}
