import type { WorkflowAgentToolCall } from '@harnesys/contracts';
import type { SessionEvent } from 'harnesys';
import {
  eventRecordOf,
  finiteNumber,
  nonEmptyString,
} from './get-workflow-agent-step-execution.mapping.ts';

type ToolCallPhase = 'streaming' | 'requested' | 'completed' | 'failed' | 'skipped';
type ToolCallStatus = 'requested' | 'running' | 'completed' | 'failed' | 'skipped';

const TOOL_PHASE_STATUS: Record<ToolCallPhase, ToolCallStatus> = {
  streaming: 'running',
  requested: 'requested',
  completed: 'completed',
  failed: 'failed',
  skipped: 'skipped',
};

const TERMINAL_TOOL_PHASES = new Set<ToolCallPhase>(['completed', 'failed', 'skipped']);

interface ToolCallAccumulator {
  toolCallId: string;
  name: string;
  status: ToolCallStatus;
  input: unknown;
  hasInput: boolean;
  output: unknown;
  hasOutput: boolean;
  error: string | null;
  sideEffect: string | null;
  at: string | null;
  startMs: number | null;
  endMs: number | null;
  terminal: boolean;
}

interface ParsedToolEvent {
  rec: Record<string, unknown>;
  phase: ToolCallPhase;
  toolCallId: string;
  atMs: number | undefined;
}

function toolPhaseOf(value: unknown): ToolCallPhase | null {
  switch (value) {
    case 'streaming':
    case 'requested':
    case 'completed':
    case 'failed':
    case 'skipped':
      return value;
    default:
      return null;
  }
}

function isoFromMs(value: unknown): string | null {
  const ms = finiteNumber(value);
  return ms === undefined ? null : new Date(ms).toISOString();
}

function parseToolEvent(event: SessionEvent): ParsedToolEvent | null {
  const rec = eventRecordOf(event);
  if (rec.type !== 'tool') {
    return null;
  }
  const phase = toolPhaseOf(rec.phase);
  const toolCallId = nonEmptyString(rec.toolCallId);
  if (phase === null || toolCallId === null) {
    return null;
  }
  return { rec, phase, toolCallId, atMs: finiteNumber(rec.at) };
}

function createAccumulator(parsed: ParsedToolEvent): ToolCallAccumulator {
  return {
    toolCallId: parsed.toolCallId,
    name: nonEmptyString(parsed.rec.name) ?? '',
    status: TOOL_PHASE_STATUS[parsed.phase],
    input: undefined,
    hasInput: false,
    output: undefined,
    hasOutput: false,
    error: null,
    sideEffect: null,
    at: isoFromMs(parsed.rec.at),
    startMs: null,
    endMs: null,
    terminal: TERMINAL_TOOL_PHASES.has(parsed.phase),
  };
}

function applyToolTimes(entry: ToolCallAccumulator, parsed: ParsedToolEvent): void {
  if ((parsed.phase === 'streaming' || parsed.phase === 'requested') && parsed.atMs !== undefined) {
    if (entry.startMs === null) {
      entry.startMs = parsed.atMs;
    }
  }
  if (TERMINAL_TOOL_PHASES.has(parsed.phase) && parsed.atMs !== undefined) {
    entry.endMs = parsed.atMs;
  }
}

function applyToolFields(entry: ToolCallAccumulator, parsed: ParsedToolEvent): void {
  const { rec, phase } = parsed;
  if (rec.input !== undefined) {
    entry.input = rec.input;
    entry.hasInput = true;
  }
  if (rec.output !== undefined) {
    entry.output = rec.output;
    entry.hasOutput = true;
  }
  const sideEffect = nonEmptyString(rec.sideEffect);
  if (sideEffect !== null) {
    entry.sideEffect = sideEffect;
  }
  if (phase === 'failed') {
    entry.error = typeof rec.message === 'string' ? rec.message : null;
  }
  applyToolTimes(entry, parsed);
}

function advanceToolEntry(entry: ToolCallAccumulator, parsed: ParsedToolEvent): void {
  const name = nonEmptyString(parsed.rec.name);
  if (name !== null) {
    entry.name = name;
  }
  entry.status = TOOL_PHASE_STATUS[parsed.phase];
  if (TERMINAL_TOOL_PHASES.has(parsed.phase)) {
    entry.terminal = true;
  }
  applyToolFields(entry, parsed);
}

function toolCallOfAccumulator(entry: ToolCallAccumulator): WorkflowAgentToolCall {
  const durationMs =
    entry.startMs !== null && entry.endMs !== null && entry.endMs >= entry.startMs
      ? entry.endMs - entry.startMs
      : null;
  return {
    toolCallId: entry.toolCallId,
    name: entry.name,
    status: entry.status,
    ...(entry.hasInput ? { input: entry.input } : {}),
    ...(entry.hasOutput ? { output: entry.output } : {}),
    error: entry.error,
    sideEffect: entry.sideEffect,
    durationMs,
    at: entry.at,
  };
}

export function toolCallsOf(events: readonly SessionEvent[]): WorkflowAgentToolCall[] {
  const entries = new Map<string, ToolCallAccumulator>();
  for (const event of events) {
    const parsed = parseToolEvent(event);
    if (parsed === null) {
      continue;
    }
    const existing = entries.get(parsed.toolCallId);
    if (existing === undefined) {
      const entry = createAccumulator(parsed);
      entries.set(parsed.toolCallId, entry);
      applyToolFields(entry, parsed);
      continue;
    }
    if (existing.terminal) {
      continue;
    }
    advanceToolEntry(existing, parsed);
  }
  return [...entries.values()].map(toolCallOfAccumulator);
}
