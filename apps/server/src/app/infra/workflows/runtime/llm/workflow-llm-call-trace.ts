import type { WorkflowLlmTraceUsage } from '@harnesys/contracts';
import { type CompletedChunk, callLlmOnce, type LlmModelCallInput } from './workflow-llm-call.ts';
import { resolveLlmOutputCost } from './workflow-llm-cost.ts';
import { errorMessage } from './workflow-llm-errors.ts';
import { emitLlmTrace } from './workflow-llm-trace.ts';
import { callUsageOf, emptyTraceUsage } from './workflow-llm-usage.ts';

type LlmResolveCost = (
  orgId: string,
  input: { model: string; modelId: string | null; usage: unknown },
) => Promise<{ costUsd: number }>;

export async function callLlmWithTrace(
  resolveCost: LlmResolveCost | undefined,
  input: LlmModelCallInput & { callIndex: number },
): Promise<{ completed: CompletedChunk; callUsage: WorkflowLlmTraceUsage }> {
  const target = {
    pathKey: input.request.pathKey,
    nodeId: input.request.nodeId,
    attempt: input.request.attempt,
    callIndex: input.callIndex,
  };
  const model = { provider: input.binding.name, model: input.binding.model.name };
  const startedAt = new Date().toISOString();
  const startedAtMs = Date.now();
  await emitLlmTrace(input.request, {
    type: 'llm.call.started',
    payload: { ...target, model, startedAt },
  });
  let completed: CompletedChunk;
  try {
    completed = await callLlmOnce(input);
  } catch (error) {
    await emitLlmTrace(input.request, {
      type: 'llm.call.completed',
      payload: {
        ...target,
        model,
        startedAt,
        status: 'failed',
        finishReason: null,
        text: null,
        reasoning: null,
        error: errorMessage(error),
        durationMs: Math.max(0, Date.now() - startedAtMs),
        usage: emptyTraceUsage(),
        toolCallCount: 0,
      },
    });
    throw error;
  }
  const calls = completed.toolCalls ?? [];
  let callUsage = callUsageOf(completed.usage);
  if (callUsage.cost === undefined) {
    const priced = await resolveLlmOutputCost(
      { ...(resolveCost === undefined ? {} : { resolveCost }) },
      input.request,
      input.binding,
      { usage: callUsage },
    );
    callUsage = priced.usage;
  }
  await emitLlmTrace(input.request, {
    type: 'llm.call.completed',
    payload: {
      ...target,
      model,
      startedAt,
      status: 'completed',
      finishReason: completed.finishReason,
      text: completed.text ?? null,
      reasoning: completed.reasoning ?? null,
      error: null,
      durationMs: Math.max(0, Date.now() - startedAtMs),
      usage: callUsage,
      toolCallCount: calls.length,
    },
  });
  return { completed, callUsage };
}
