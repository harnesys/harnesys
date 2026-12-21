import type { WorkflowAgentLlmCall, WorkflowAgentToolCall } from '@harnesys/contracts';
import type { SessionEvent } from 'harnesys';
import {
  eventRecordOf,
  isRecord,
  nonEmptyString,
  nonNegativeInt,
  nullableNumber,
} from './get-workflow-agent-step-execution.mapping.ts';
import { toolCallsOf } from './get-workflow-agent-step-execution.tool-calls.ts';

export interface AgentExecutionTranscript {
  userPrompt: string | null;
  finalText: string | null;
  llmCalls: WorkflowAgentLlmCall[];
  toolCalls: WorkflowAgentToolCall[];
}

function stringOrNull(value: unknown): string | null {
  return typeof value === 'string' ? value : null;
}

function nonEmptyText(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value : null;
}

function firstDefined(...values: unknown[]): unknown {
  for (const value of values) {
    if (value !== null && value !== undefined) {
      return value;
    }
  }
  return undefined;
}

function firstNonEmptyString(...values: unknown[]): string | null {
  for (const value of values) {
    const text = nonEmptyString(value);
    if (text !== null) {
      return text;
    }
  }
  return null;
}

function isMemoryPurpose(purpose: unknown): boolean {
  return typeof purpose === 'string' && (purpose === 'memory' || purpose.startsWith('memory.'));
}

function userPromptOf(events: readonly SessionEvent[]): string | null {
  for (const event of events) {
    const rec = eventRecordOf(event);
    if (rec.type === 'user' && typeof rec.text === 'string') {
      return rec.text;
    }
  }
  return null;
}

function finalTextOfEvent(rec: Record<string, unknown>): string | null {
  if (rec.type === 'run.completed' || rec.type === 'done' || rec.type === 'run.failed') {
    return nonEmptyText(rec.text);
  }
  if (rec.type === 'model.usage' && rec.finishReason !== 'tool-calls') {
    return nonEmptyText(rec.text);
  }
  return null;
}

function finalTextOf(events: readonly SessionEvent[]): string | null {
  for (let index = events.length - 1; index >= 0; index -= 1) {
    const event = events[index];
    if (event === undefined) {
      continue;
    }
    const text = finalTextOfEvent(eventRecordOf(event));
    if (text !== null) {
      return text;
    }
  }
  return null;
}

function llmCallOf(rec: Record<string, unknown>, index: number): WorkflowAgentLlmCall {
  const usage = isRecord(rec.usage) ? rec.usage : {};
  return {
    index,
    model: firstNonEmptyString(usage.model, rec.model),
    promptTokens: nonNegativeInt(firstDefined(usage.promptTokens, usage.inputTokens, usage.input)),
    outputTokens: nonNegativeInt(
      firstDefined(usage.generatedTokens, usage.outputTokens, usage.output),
    ),
    cacheReadTokens: nonNegativeInt(firstDefined(usage.cacheReadTokens, usage.cacheRead)),
    cacheWriteTokens: nonNegativeInt(firstDefined(usage.cacheWriteTokens, usage.cacheWrite)),
    reasoningTokens: nonNegativeInt(firstDefined(usage.reasoningTokens, usage.reasoning)),
    durationMs: nullableNumber(usage.durationMs),
    costUsd: nullableNumber(rec.costUsd),
    finishReason: stringOrNull(rec.finishReason),
    text: stringOrNull(rec.text),
    startedAt: stringOrNull(usage.startedAt),
  };
}

function llmCallsOf(events: readonly SessionEvent[]): WorkflowAgentLlmCall[] {
  const calls: WorkflowAgentLlmCall[] = [];
  for (const event of events) {
    const rec = eventRecordOf(event);
    if (rec.type !== 'model.usage') {
      continue;
    }
    if (isMemoryPurpose(rec.purpose)) {
      continue;
    }
    calls.push(llmCallOf(rec, calls.length));
  }
  return calls;
}

export function transcriptFromEvents(events: readonly SessionEvent[]): AgentExecutionTranscript {
  return {
    userPrompt: userPromptOf(events),
    finalText: finalTextOf(events),
    llmCalls: llmCallsOf(events),
    toolCalls: toolCallsOf(events),
  };
}
