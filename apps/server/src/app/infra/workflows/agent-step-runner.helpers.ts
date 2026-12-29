import { createHash } from 'node:crypto';
import type { ThreadPolicy } from '@harnesys/contracts';
import { DEFAULT_STRUCTURED_OUTPUT_REPAIR_ATTEMPTS, type SessionEvent } from 'harnesys';
import type {
  WorkflowAgentStepError,
  WorkflowAgentStepInterrupt,
  WorkflowAgentStepUsage,
} from './agent-step-runner.types.ts';

export const EMPTY_USAGE: WorkflowAgentStepUsage = {
  modelCalls: 0,
  inputTokens: 0,
  outputTokens: 0,
  cacheReadTokens: 0,
  cacheWriteTokens: 0,
  costUsd: 0,
};

function stableUuid(prefix: string): string {
  const h = createHash('sha256').update(prefix).digest('hex');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-a${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

export function workflowAgentStepThreadIdOf(input: {
  orgId: string;
  workflowRunId: string;
  stepPathKey: string;
  attempt: number;
}): string {
  return stableUuid(
    `workflow-agent-thread:${input.orgId}:${input.workflowRunId}:${input.stepPathKey}:${input.attempt}`,
  );
}

export function workflowAgentStepRunIdOf(input: {
  orgId: string;
  workflowRunId: string;
  stepPathKey: string;
  attempt: number;
}): string {
  return stableUuid(
    `workflow-agent-run:${input.orgId}:${input.workflowRunId}:${input.stepPathKey}:${input.attempt}`,
  );
}

export const STRUCTURED_OUTPUT_REPAIR_MARKER = '[structured-output-repair]';
export const MAX_STRUCTURED_OUTPUT_REPAIR_ATTEMPTS = DEFAULT_STRUCTURED_OUTPUT_REPAIR_ATTEMPTS;

export function workflowAgentStepRepairRunIdOf(input: {
  orgId: string;
  threadId: string;
  repairAttempt: number;
}): string {
  return stableUuid(
    `workflow-agent-repair:${input.orgId}:${input.threadId}:${input.repairAttempt}`,
  );
}

export function countStructuredOutputRepairAttempts(events: readonly SessionEvent[]): number {
  let count = 0;
  for (const event of events) {
    if (
      event.type === 'user' &&
      typeof event.text === 'string' &&
      event.text.startsWith(STRUCTURED_OUTPUT_REPAIR_MARKER)
    ) {
      count += 1;
    }
  }
  return count;
}

export function parseOutputText(text: string): { ok: boolean; value?: unknown; error?: string } {
  const trimmed = text.trim();
  if (!trimmed) {
    return { ok: false, error: 'agent returned no final answer' };
  }
  const candidates = [trimmed];
  const fenced = /^```(?:json)?\s*([\s\S]*?)\s*```$/i.exec(trimmed);
  if (fenced?.[1] !== undefined) {
    candidates.unshift(fenced[1]);
  }
  for (const candidate of candidates) {
    try {
      return { ok: true, value: JSON.parse(candidate) as unknown };
    } catch {
      // try next candidate
    }
  }
  return { ok: false, error: 'agent final answer is not valid JSON' };
}

function nonEmptyText(text: string | undefined): string | undefined {
  return typeof text === 'string' && text.trim() ? text : undefined;
}

function finalTextEventOf(event: SessionEvent): string | undefined {
  if (event.type === 'run.completed' || event.type === 'done') {
    return nonEmptyText(event.text);
  }
  if (event.type === 'model.usage' && event.finishReason !== 'tool-calls') {
    return nonEmptyText(event.text);
  }
  return undefined;
}

export function finalTextOf(events: readonly SessionEvent[]): string | undefined {
  for (let i = events.length - 1; i >= 0; i -= 1) {
    const event = events[i];
    if (!event) {
      continue;
    }
    const text = finalTextEventOf(event);
    if (text !== undefined) {
      return text;
    }
  }
  return undefined;
}

function asRecord(value: unknown): Record<string, unknown> {
  return typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {};
}

export function usageOf(events: readonly SessionEvent[]): WorkflowAgentStepUsage {
  const usage: WorkflowAgentStepUsage = { ...EMPTY_USAGE };
  for (const event of events) {
    if (event.type !== 'model.usage') {
      continue;
    }
    const rec = asRecord(event);
    usage.modelCalls += 1;
    const u = asRecord(rec.usage);
    const num = (value: unknown): number =>
      typeof value === 'number' && Number.isFinite(value) ? value : 0;
    usage.inputTokens += num(u.promptTokens ?? u.inputTokens ?? u.input);
    usage.outputTokens += num(u.generatedTokens ?? u.outputTokens ?? u.output);
    usage.cacheReadTokens += num(u.cacheReadTokens ?? u.cacheRead);
    usage.cacheWriteTokens += num(u.cacheWriteTokens ?? u.cacheWrite);
    usage.costUsd += num(rec.costUsd);
  }
  return usage;
}

function findLastAsk(events: readonly SessionEvent[], interruptId: string | undefined) {
  for (let i = events.length - 1; i >= 0; i -= 1) {
    const event = events[i];
    if (event?.type === 'ask' && (interruptId === undefined || event.askId === interruptId)) {
      return event;
    }
  }
  return undefined;
}

export function interruptOf(
  events: readonly SessionEvent[],
  interruptId: string | undefined,
): WorkflowAgentStepInterrupt {
  const found = findLastAsk(events, interruptId);
  const askId = interruptId ?? found?.askId ?? '';
  return {
    askId,
    ...(typeof found?.prompt === 'string' ? { reason: found.prompt } : {}),
    ...(found !== undefined ? { source: found.source } : {}),
    ...(found?.tool !== undefined ? { tool: found.tool } : {}),
    ...(found?.schema && typeof found.schema === 'object' ? { schema: found.schema } : {}),
  };
}

export function failureOf(events: readonly SessionEvent[]): WorkflowAgentStepError | undefined {
  for (let i = events.length - 1; i >= 0; i -= 1) {
    const event = events[i];
    if (event?.type === 'run.failed') {
      return {
        code: typeof event.code === 'string' && event.code ? event.code : 'run_failed',
        message:
          typeof event.message === 'string' && event.message
            ? event.message
            : 'workflow agent run failed',
      };
    }
  }
  return undefined;
}

export function cancelReasonOf(events: readonly SessionEvent[]): string | undefined {
  for (let i = events.length - 1; i >= 0; i -= 1) {
    const event = events[i];
    if (event?.type === 'run.cancelled') {
      return typeof event.reason === 'string' ? event.reason : undefined;
    }
  }
  return undefined;
}

export function promptWithSchema(
  prompt: string,
  outputSchema: Record<string, unknown> | undefined,
): string {
  if (outputSchema === undefined) {
    return prompt;
  }
  return [
    prompt,
    '',
    '[structured-output]',
    'Return only a JSON value that matches this JSON Schema. Do not wrap it in prose or markdown fences.',
    JSON.stringify(outputSchema),
  ].join('\n');
}

export function hiddenThreadPolicy(): ThreadPolicy {
  return { version: 2, historyMode: 'none', responderMode: 'mention' };
}

export function errorCodeOf(error: unknown): string | undefined {
  if (typeof error !== 'object' || error === null || !('code' in error)) {
    return undefined;
  }
  return typeof error.code === 'string' ? error.code : undefined;
}

export function errorMessageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
