import type { BudgetExtension } from '../domain/agent-definition.ts';
import type { Cursor, Event, Snapshot } from '../domain/snapshot.ts';
import { RUNTIME_VERSION } from '../domain/snapshot.ts';
import type { RuntimeState } from '../ports/runtime-state.ts';
import { hashStr } from './graph-helpers.ts';
import {
  type AbandonedCallContext,
  abandonedContextOf,
  abandonedToolResult,
} from './tool-message.ts';

export interface ForeignDecision {
  content: string;
}
export interface SnapCtx {
  sessionId: string;
  runId: string;
  seq: number;
  agentJson: string;
  orderJson: string;
  definitionHash?: string;
  planHash?: string;
  input: unknown;
  state: Record<string, unknown>;
  output?: unknown;
  cur: string;
  steps: number;
  tokens: number;
  startedAt: number;
  nodeStep: number;
  stops: number;
  memoryWrites?: number;
  nudges?: number;
  extend?: BudgetExtension;
  deadlineAt?: number;
  lastLlmNodeId?: string;
  stopAttempts?: number;
}

const HASH_CACHE_MAX = 64;
const hashCache = new Map<string, string>();

function cachedHashStr(value: string): string {
  const cached = hashCache.get(value);
  if (cached !== undefined) {
    return cached;
  }
  const digest = hashStr(value);
  if (hashCache.size >= HASH_CACHE_MAX) {
    const oldest = hashCache.keys().next().value;
    if (oldest !== undefined) {
      hashCache.delete(oldest);
    }
  }
  hashCache.set(value, digest);
  return digest;
}

export function mkSnap(ctx: SnapCtx, status: string): Snapshot {
  return {
    sessionId: ctx.sessionId,
    runId: ctx.runId,
    definitionHash: ctx.definitionHash ?? cachedHashStr(ctx.agentJson),
    planHash: ctx.planHash ?? cachedHashStr(ctx.orderJson),
    sequence: ctx.seq,
    status,
    runtimeVersion: RUNTIME_VERSION,
    initialInput: ctx.input,
    output: ctx.output,
    state: ctx.state,
    cursor: {
      nodes: {
        [ctx.cur]: {
          phase: 'executing',
          nodeExecutionId: `${ctx.runId}:${ctx.cur}:${ctx.nodeStep}`,
        },
      },
      budget: {
        steps: ctx.steps,
        tokens: ctx.tokens,
        startedAt: ctx.startedAt,
        stops: ctx.stops,
        memoryWrites: ctx.memoryWrites ?? 0,
        nudges: ctx.nudges ?? 0,
        extend: ctx.extend,
        deadlineAt: ctx.deadlineAt,
      },
      ...(ctx.lastLlmNodeId !== undefined ? { lastLlmNodeId: ctx.lastLlmNodeId } : {}),
      ...(ctx.stopAttempts !== undefined && ctx.stopAttempts > 0
        ? { stopAttempts: ctx.stopAttempts }
        : {}),
    } as Cursor,
  };
}
export function mkEv(ctx: SnapCtx, type: string): Event {
  return {
    eventId: crypto.randomUUID(),
    type,
    timestamp: Date.now(),
    sessionId: ctx.sessionId,
    runId: ctx.runId,
    agentId: '',
    sequence: ctx.seq,
    metadata: {},
  };
}
export function decisionTextOf(
  answer: {
    payload?: unknown;
    rejected?: boolean;
    note?: string;
  } | null,
): ForeignDecision | undefined {
  if (answer === null) {
    return undefined;
  }
  const note = typeof answer.note === 'string' && answer.note !== '' ? `: ${answer.note}` : '';
  if (answer.rejected === true) {
    return { content: `denied by user${note}` };
  }
  if (
    answer.payload !== null &&
    typeof answer.payload === 'object' &&
    (answer.payload as { approved?: unknown }).approved === false
  ) {
    return { content: `denied by user${note}` };
  }
  if (
    answer.payload !== null &&
    typeof answer.payload === 'object' &&
    (answer.payload as { approved?: unknown }).approved === true
  ) {
    return { content: 'approved by user, but the run closed before the call was executed' };
  }
  return undefined;
}
function pairDanglingToolCalls(
  state: Record<string, unknown>,
  decision: ForeignDecision | undefined,
  context?: AbandonedCallContext,
): Record<string, unknown> {
  const prev = state.messages;
  if (!Array.isArray(prev) || prev.length === 0) {
    return state;
  }
  const last = prev[prev.length - 1];
  if (!last || typeof last !== 'object' || Array.isArray(last)) {
    return state;
  }
  const rec = last as Record<string, unknown>;
  if (rec.role !== 'assistant' || !Array.isArray(rec.toolCalls) || rec.toolCalls.length === 0) {
    return state;
  }
  const messages = [...prev];
  for (const raw of rec.toolCalls) {
    if (!raw || typeof raw !== 'object') {
      continue;
    }
    const call = raw as Record<string, unknown>;
    const toolCallId = typeof call.id === 'string' ? call.id : '';
    const name = typeof call.name === 'string' ? call.name : 'tool';
    if (!toolCallId) {
      continue;
    }
    messages.push({
      role: 'tool',
      toolCallId,
      name,
      content: decision?.content ?? abandonedToolResult(context),
    });
  }
  return { ...state, messages };
}
export async function abandonForeignSnapshot(
  state: RuntimeState,
  runId: string,
  decision?: ForeignDecision,
): Promise<void> {
  const snap = await state.load();
  if (!snap || snap.runId === runId) {
    return;
  }
  if (snap.status !== 'needs_input' && snap.status !== 'running') {
    return;
  }
  const sequence = snap.sequence + 1;
  const cursor = { ...snap.cursor };
  const context = abandonedContextOf(cursor.interrupt);
  delete cursor.interrupt;
  await state.commit(
    {
      ...snap,
      status: 'completed',
      sequence,
      state: pairDanglingToolCalls(snap.state, decision, context),
      cursor,
    },
    [],
    { kind: 'recorded', sequence },
  );
}
