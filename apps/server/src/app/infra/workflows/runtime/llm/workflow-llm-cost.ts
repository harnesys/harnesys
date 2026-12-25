import type { ModelBinding } from 'harnesys';
import type {
  WorkflowLlmStepRequest,
  WorkflowLlmStepUsage,
} from '../../../../domain/workflow/run/workflow-llm.port.ts';
import { llmUsageOfError } from './workflow-llm-errors.ts';
import { rawUsageOfOutput } from './workflow-llm-usage.ts';

export interface LlmCostResolverDeps {
  resolveCost?: (
    orgId: string,
    input: { model: string; modelId: string | null; usage: unknown },
  ) => Promise<{ costUsd: number }>;
}

async function resolvedCost(
  deps: LlmCostResolverDeps,
  request: WorkflowLlmStepRequest,
  binding: ModelBinding,
  usage: unknown,
): Promise<number | undefined> {
  if (deps.resolveCost === undefined) {
    return undefined;
  }
  try {
    const resolved = await deps.resolveCost(request.orgId, {
      model: binding.model.name,
      modelId: binding.model.id ?? null,
      usage,
    });
    return typeof resolved.costUsd === 'number' &&
      Number.isFinite(resolved.costUsd) &&
      resolved.costUsd > 0
      ? resolved.costUsd
      : undefined;
  } catch {
    // Pricing lookup is best-effort; never fail or mask an llm step because cost could not be resolved.
    return undefined;
  }
}

export async function resolveLlmErrorCost(
  deps: LlmCostResolverDeps,
  request: WorkflowLlmStepRequest,
  binding: ModelBinding,
  error: unknown,
): Promise<void> {
  const usage = llmUsageOfError(error);
  if (usage === undefined || usage.cost !== undefined) {
    return;
  }
  const cost = await resolvedCost(deps, request, binding, rawUsageOfOutput(usage));
  if (cost !== undefined) {
    usage.cost = cost;
  }
}

export async function resolveLlmOutputCost<T extends { usage: WorkflowLlmStepUsage }>(
  deps: LlmCostResolverDeps,
  request: WorkflowLlmStepRequest,
  binding: ModelBinding,
  result: T,
): Promise<T> {
  if (result.usage.cost !== undefined) {
    return result;
  }
  const cost = await resolvedCost(deps, request, binding, {
    inputTokens: result.usage.inputTokens ?? 0,
    outputTokens: result.usage.outputTokens ?? 0,
    cacheReadTokens: result.usage.cacheReadTokens ?? 0,
    cacheWriteTokens: result.usage.cacheWriteTokens ?? 0,
  });
  return cost === undefined ? result : { ...result, usage: { ...result.usage, cost } };
}
