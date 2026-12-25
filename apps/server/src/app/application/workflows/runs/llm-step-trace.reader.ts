import {
  type WorkflowLlmCall,
  type WorkflowLlmCallCompletedPayload,
  WorkflowLlmCallCompletedPayloadSchema,
  type WorkflowLlmCallStartedPayload,
  WorkflowLlmCallStartedPayloadSchema,
  type WorkflowLlmToolCall,
  type WorkflowLlmToolCompletedPayload,
  WorkflowLlmToolCompletedPayloadSchema,
  type WorkflowLlmToolStartedPayload,
  WorkflowLlmToolStartedPayloadSchema,
  type WorkflowStepLlmTrace,
} from '@harnesys/contracts';
import type { WorkflowEventRecord } from '../../../domain/workflow/run/workflow-run.ts';

interface CallPair {
  started?: WorkflowLlmCallStartedPayload;
  completed?: WorkflowLlmCallCompletedPayload;
}

interface ToolPair {
  started?: WorkflowLlmToolStartedPayload;
  completed?: WorkflowLlmToolCompletedPayload;
}

type ToolCallStatus = 'requested' | 'running' | 'completed' | 'failed' | 'skipped';

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function matchesTarget(
  payload: Record<string, unknown>,
  pathKey: string,
  attempt: number,
): boolean {
  return payload.pathKey === pathKey && payload.attempt === attempt;
}

function applyCallEvent(
  event: WorkflowEventRecord,
  payload: Record<string, unknown>,
  calls: Map<number, CallPair>,
): void {
  if (event.type === 'llm.call.started') {
    const parsed = WorkflowLlmCallStartedPayloadSchema.safeParse(payload);
    if (parsed.success) {
      const pair = calls.get(parsed.data.callIndex) ?? {};
      pair.started = parsed.data;
      calls.set(parsed.data.callIndex, pair);
    }
    return;
  }
  if (event.type !== 'llm.call.completed') {
    return;
  }
  const parsed = WorkflowLlmCallCompletedPayloadSchema.safeParse(payload);
  if (parsed.success) {
    const pair = calls.get(parsed.data.callIndex) ?? {};
    pair.completed = parsed.data;
    calls.set(parsed.data.callIndex, pair);
  }
}

function applyToolEvent(
  event: WorkflowEventRecord,
  payload: Record<string, unknown>,
  tools: Map<string, ToolPair>,
): void {
  if (event.type === 'llm.tool_call.started') {
    const parsed = WorkflowLlmToolStartedPayloadSchema.safeParse(payload);
    if (parsed.success) {
      const pair = tools.get(parsed.data.toolCallId) ?? {};
      pair.started = parsed.data;
      tools.set(parsed.data.toolCallId, pair);
    }
    return;
  }
  if (event.type !== 'llm.tool_call.completed') {
    return;
  }
  const parsed = WorkflowLlmToolCompletedPayloadSchema.safeParse(payload);
  if (parsed.success) {
    const pair = tools.get(parsed.data.toolCallId) ?? {};
    pair.completed = parsed.data;
    tools.set(parsed.data.toolCallId, pair);
  }
}

// biome-ignore lint/complexity/noExcessiveCognitiveComplexity: flat mapping from event pair
function llmCallOf(index: number, pair: CallPair): WorkflowLlmCall {
  const started = pair.started;
  const completed = pair.completed;
  const model = (completed ?? started)?.model;
  const usage = completed?.usage;
  return {
    index,
    model: model === undefined ? null : `${model.provider}/${model.model}`,
    status: completed?.status ?? (started === undefined ? 'failed' : 'running'),
    promptTokens: usage?.inputTokens ?? 0,
    outputTokens: usage?.outputTokens ?? 0,
    cacheReadTokens: usage?.cacheReadTokens ?? 0,
    cacheWriteTokens: usage?.cacheWriteTokens ?? 0,
    reasoningTokens: usage?.reasoningTokens ?? 0,
    durationMs: completed?.durationMs ?? null,
    costUsd: usage?.cost ?? null,
    finishReason: completed?.finishReason ?? null,
    text: completed?.text ?? null,
    reasoning: completed?.reasoning ?? null,
    error: completed?.error ?? null,
    startedAt: started?.startedAt ?? completed?.startedAt ?? null,
  };
}

function toolCallOf(toolCallId: string, pair: ToolPair): WorkflowLlmToolCall {
  const started = pair.started;
  const completed = pair.completed;
  const source = started ?? completed;
  const status: ToolCallStatus =
    completed?.status ?? (started === undefined ? 'failed' : 'running');
  const input = started?.input ?? completed?.input;
  return {
    toolCallId,
    name: source?.name ?? 'tool',
    status,
    ...(source?.callIndex === undefined ? {} : { callIndex: source.callIndex }),
    ...(input === undefined ? {} : { input }),
    ...(completed?.output === undefined ? {} : { output: completed.output }),
    error: completed?.error ?? null,
    sideEffect: null,
    durationMs: completed?.durationMs ?? null,
    at: started?.startedAt ?? completed?.startedAt ?? null,
  };
}

export function llmTraceOfEvents(
  events: readonly WorkflowEventRecord[],
  pathKey: string,
  attempt: number,
): WorkflowStepLlmTrace {
  const calls = new Map<number, CallPair>();
  const tools = new Map<string, ToolPair>();
  for (const event of events) {
    if (!isRecord(event.payload) || !matchesTarget(event.payload, pathKey, attempt)) {
      continue;
    }
    applyCallEvent(event, event.payload, calls);
    applyToolEvent(event, event.payload, tools);
  }
  const llmCalls = [...calls.entries()]
    .sort(([left], [right]) => left - right)
    .map(([index, pair]) => llmCallOf(index, pair));
  const toolCalls = [...tools.entries()]
    .map(([toolCallId, pair]) => toolCallOf(toolCallId, pair))
    .sort(
      (left, right) =>
        (left.at ?? '').localeCompare(right.at ?? '') ||
        left.toolCallId.localeCompare(right.toolCallId),
    );
  return {
    modelCallCount: llmCalls.length,
    toolCallCount: toolCalls.length,
    llmCalls,
    toolCalls,
  };
}
