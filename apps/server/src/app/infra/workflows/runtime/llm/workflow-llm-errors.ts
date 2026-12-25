import type { StreamChunk } from 'harnesys';
import {
  WorkflowLlmStepError,
  type WorkflowLlmStepRequest,
  type WorkflowLlmStepUsage,
} from '../../../../domain/workflow/run/workflow-llm.port.ts';

export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export function attachLlmUsage(error: unknown, usage: WorkflowLlmStepUsage): void {
  if (error === null || typeof error !== 'object') {
    return;
  }
  if (error instanceof WorkflowLlmStepError) {
    error.usage = usage;
    return;
  }
  (error as { llmUsage?: WorkflowLlmStepUsage }).llmUsage = usage;
}

export function llmUsageOfError(error: unknown): WorkflowLlmStepUsage | undefined {
  if (error instanceof WorkflowLlmStepError) {
    return error.usage;
  }
  if (error !== null && typeof error === 'object' && 'llmUsage' in error) {
    return (error as { llmUsage?: WorkflowLlmStepUsage }).llmUsage;
  }
  return undefined;
}

export function combineSignals(
  ...signals: Array<AbortSignal | undefined>
): AbortSignal | undefined {
  const active = signals.filter((entry): entry is AbortSignal => entry !== undefined);
  if (active.length === 0) {
    return undefined;
  }
  if (active.length === 1) {
    return active[0];
  }
  if (typeof AbortSignal.any === 'function') {
    return AbortSignal.any(active);
  }
  const controller = new AbortController();
  for (const signal of active) {
    if (signal.aborted) {
      controller.abort(signal.reason);
      break;
    }
    signal.addEventListener('abort', () => controller.abort(signal.reason), { once: true });
  }
  return controller.signal;
}

export function translateLlmError(
  request: WorkflowLlmStepRequest,
  error: unknown,
  timedOut: boolean,
  timeoutMs: number | undefined,
): never {
  if (error instanceof WorkflowLlmStepError) {
    throw error;
  }
  const usage = llmUsageOfError(error);
  let translated: WorkflowLlmStepError;
  if (timedOut) {
    translated = new WorkflowLlmStepError(
      'llm_timeout',
      `llm "${request.nodeId}" timed out after ${timeoutMs}ms`,
      { nodeId: request.nodeId, timeoutMs, reason: errorMessage(error) },
    );
  } else if (request.signal?.aborted === true) {
    translated = new WorkflowLlmStepError(
      'llm_failed',
      `llm "${request.nodeId}" was aborted: ${errorMessage(error)}`,
      { nodeId: request.nodeId, reason: errorMessage(error) },
    );
  } else {
    translated = new WorkflowLlmStepError(
      'llm_failed',
      `llm "${request.nodeId}" failed: ${errorMessage(error)}`,
      { nodeId: request.nodeId, reason: errorMessage(error) },
    );
  }
  if (usage !== undefined) {
    translated.usage = usage;
  }
  throw translated;
}

export function assertNotTruncatedOutput(
  request: WorkflowLlmStepRequest,
  completed: Extract<StreamChunk, { type: 'completed' }>,
): void {
  if (completed.finishReason !== 'length') {
    return;
  }
  const maxTokens = request.generation?.maxTokens;
  const limit = maxTokens === undefined ? '' : ` (generation.maxTokens = ${maxTokens})`;
  const reasoning =
    completed.reasoning === undefined || completed.reasoning.length === 0
      ? ''
      : ' Reasoning tokens count toward the output limit.';
  throw new WorkflowLlmStepError(
    'llm_truncated',
    `llm "${request.nodeId}" output was truncated by the model output token limit${limit}; increase generation.maxTokens or shorten the prompt.${reasoning}`,
    {
      nodeId: request.nodeId,
      finishReason: completed.finishReason,
      ...(maxTokens === undefined ? {} : { maxTokens }),
      textChars: (completed.text ?? '').length,
      reasoningChars: completed.reasoning?.length ?? 0,
    },
  );
}
