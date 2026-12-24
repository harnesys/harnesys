import type {
  EvalEventFrame,
  EvalJsonValue,
  EvalTrialMemoryNote,
  EvalTrialToolCall,
} from '@harnesys/contracts';

const TOOL_ARGS_MAX_CHARS = 600;
const TOOL_RESULT_MAX_CHARS = 1200;
const TOOL_ERROR_MAX_CHARS = 300;
const MEMORY_NOTE_TEXT_MAX_CHARS = 4000;
const MAX_VALUE_DEPTH = 5;
const MAX_ARRAY_ITEMS = 20;
const MAX_OBJECT_KEYS = 30;
const MEMORY_CONTEXT_KINDS = new Set(['memory_semantic', 'memory_pin']);

function sortedFrames(events: readonly EvalEventFrame[]): EvalEventFrame[] {
  return [...events].sort((left, right) => left.seq - right.seq);
}

function clipString(value: string, maxChars: number): string {
  if (value.length <= maxChars) {
    return value;
  }
  return `${value.slice(0, Math.max(0, maxChars - 1))}…`;
}

interface ValueBudget {
  remaining: number;
}

// biome-ignore lint/complexity/noExcessiveCognitiveComplexity: bounded recursive JSON trimming
function compactValueInner(value: unknown, depth: number, budget: ValueBudget): EvalJsonValue {
  if (budget.remaining <= 0 || depth > MAX_VALUE_DEPTH) {
    return '[truncated]';
  }
  if (value === null || value === undefined) {
    return null;
  }
  if (typeof value === 'string') {
    const text = clipString(value, budget.remaining);
    budget.remaining -= text.length;
    return text;
  }
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : null;
  }
  if (typeof value === 'boolean') {
    return value;
  }
  if (typeof value === 'bigint') {
    return compactValueInner(value.toString(), depth + 1, budget);
  }
  if (typeof value === 'function' || typeof value === 'symbol') {
    return null;
  }
  if (Array.isArray(value)) {
    const result: EvalJsonValue[] = [];
    for (const item of value.slice(0, MAX_ARRAY_ITEMS)) {
      if (budget.remaining <= 0) {
        result.push('[truncated]');
        break;
      }
      result.push(compactValueInner(item, depth + 1, budget));
    }
    if (value.length > result.length && result.at(-1) !== '[truncated]') {
      result.push('[truncated]');
    }
    return result;
  }
  if (typeof value === 'object') {
    const result: { [key: string]: EvalJsonValue } = {};
    const entries = Object.entries(value as Record<string, unknown>);
    let kept = 0;
    for (const [key, entry] of entries.slice(0, MAX_OBJECT_KEYS)) {
      if (budget.remaining <= 0) {
        result.truncated = true;
        break;
      }
      const safeKey = clipString(key, 120);
      budget.remaining -= safeKey.length;
      result[safeKey] = compactValueInner(entry, depth + 1, budget);
      kept += 1;
    }
    if (entries.length > kept) {
      result.truncated = true;
    }
    return result;
  }
  return null;
}

export function compactEvalTraceValue(value: unknown, maxChars: number): EvalJsonValue | null {
  if (value === undefined || value === null) {
    return null;
  }
  return compactValueInner(value, 0, { remaining: Math.max(1, maxChars) });
}

interface ToolCallBuilder {
  toolCallId: string;
  name: string;
  startedSeq: number;
  completedSeq: number | null;
  at: string;
  args: EvalJsonValue | null;
  ok: boolean | null;
  result: EvalJsonValue | null;
  error: string | null;
  caseId?: string;
  repeatIndex?: number;
}

// biome-ignore lint/complexity/noExcessiveCognitiveComplexity: single pass joins started/completed tool events
export function projectEvalTraceToolCalls(events: readonly EvalEventFrame[]): EvalTrialToolCall[] {
  const ordered = sortedFrames(events);
  const byId = new Map<string, ToolCallBuilder>();
  const order: string[] = [];
  for (const frame of ordered) {
    const event = frame.event;
    if (event.type === 'tool.started') {
      const existing = byId.get(event.toolCallId);
      if (existing === undefined) {
        byId.set(event.toolCallId, {
          toolCallId: event.toolCallId,
          name: event.name,
          startedSeq: frame.seq,
          completedSeq: null,
          at: frame.at,
          args:
            event.input === undefined
              ? null
              : compactEvalTraceValue(event.input, TOOL_ARGS_MAX_CHARS),
          ok: null,
          result: null,
          error: null,
          ...(frame.caseId === undefined ? {} : { caseId: frame.caseId }),
          ...(frame.repeatIndex === undefined ? {} : { repeatIndex: frame.repeatIndex }),
        });
        order.push(event.toolCallId);
      } else {
        existing.name = event.name;
        if (event.input !== undefined) {
          existing.args = compactEvalTraceValue(event.input, TOOL_ARGS_MAX_CHARS);
        }
      }
      continue;
    }
    if (event.type !== 'tool.completed') {
      continue;
    }
    let existing = byId.get(event.toolCallId);
    if (existing === undefined) {
      existing = {
        toolCallId: event.toolCallId,
        name: event.name,
        startedSeq: frame.seq,
        completedSeq: null,
        at: frame.at,
        args: null,
        ok: null,
        result: null,
        error: null,
        ...(frame.caseId === undefined ? {} : { caseId: frame.caseId }),
        ...(frame.repeatIndex === undefined ? {} : { repeatIndex: frame.repeatIndex }),
      };
      byId.set(event.toolCallId, existing);
      order.push(event.toolCallId);
    }
    existing.name = event.name;
    existing.completedSeq = frame.seq;
    existing.ok = event.ok;
    if (event.output !== undefined) {
      existing.result = compactEvalTraceValue(event.output, TOOL_RESULT_MAX_CHARS);
    }
    existing.error = event.ok
      ? null
      : clipString(event.error ?? 'tool failed', TOOL_ERROR_MAX_CHARS);
  }
  return order
    .map((id) => byId.get(id))
    .filter((call): call is ToolCallBuilder => call !== undefined)
    .map((call) => ({ ...call }));
}

function parseContextSnapshot(text: string): { tag: string | null; facts: string[] } {
  const trimmed = text.trim();
  const match = /^<([a-z0-9-]+)>\n?([\s\S]*?)\n?<\/\1>$/.exec(trimmed);
  const tag = match?.[1] ?? null;
  const body = match?.[2] ?? trimmed;
  const facts = body
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line.length > 0)
    .map((line) => (line.startsWith('- ') ? line.slice(2).trim() : line))
    .filter((line) => line.length > 0);
  return { tag, facts };
}

export function projectEvalTraceMemoryNotes(
  events: readonly EvalEventFrame[],
): EvalTrialMemoryNote[] {
  const ordered = sortedFrames(events);
  const notes: EvalTrialMemoryNote[] = [];
  for (const frame of ordered) {
    const event = frame.event;
    if (event.type !== 'context' || !MEMORY_CONTEXT_KINDS.has(event.kind)) {
      continue;
    }
    const { tag, facts } = parseContextSnapshot(event.text);
    notes.push({
      seq: frame.seq,
      at: frame.at,
      kind: event.kind,
      tag,
      facts,
      text: clipString(event.text, MEMORY_NOTE_TEXT_MAX_CHARS),
      hash: event.hash,
      supersedes: event.supersedes === true,
      ...(frame.caseId === undefined ? {} : { caseId: frame.caseId }),
      ...(frame.repeatIndex === undefined ? {} : { repeatIndex: frame.repeatIndex }),
    });
  }
  return notes;
}

export function projectEvalTrace(events: readonly EvalEventFrame[]): {
  toolCalls: EvalTrialToolCall[];
  memoryNotes: EvalTrialMemoryNote[];
} {
  return {
    toolCalls: projectEvalTraceToolCalls(events),
    memoryNotes: projectEvalTraceMemoryNotes(events),
  };
}
