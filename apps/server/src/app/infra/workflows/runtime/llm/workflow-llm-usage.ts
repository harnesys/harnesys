import type { WorkflowLlmTraceUsage } from '@harnesys/contracts';
import { normalizeUsage } from '../../../../application/usage/pricing.ts';
import type { WorkflowLlmStepUsage } from '../../../../domain/workflow/run/workflow-llm.port.ts';
import { attachLlmUsage } from './workflow-llm-errors.ts';

export interface UsageAccumulator {
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
  providerCostUsd: number | undefined;
}

export function createUsageAccumulator(): UsageAccumulator {
  return {
    inputTokens: 0,
    outputTokens: 0,
    cacheReadTokens: 0,
    cacheWriteTokens: 0,
    providerCostUsd: undefined,
  };
}

export function emptyTraceUsage(): WorkflowLlmTraceUsage {
  return {
    inputTokens: 0,
    outputTokens: 0,
    totalTokens: 0,
    cacheReadTokens: 0,
    cacheWriteTokens: 0,
    reasoningTokens: 0,
  };
}

export function callUsageOf(raw: unknown): WorkflowLlmTraceUsage {
  const usage = normalizeUsage(raw);
  const inputTokens = usage.inputTokens;
  const outputTokens = usage.outputTokens;
  return {
    inputTokens,
    outputTokens,
    totalTokens: inputTokens + outputTokens,
    cacheReadTokens: usage.cacheReadTokens ?? 0,
    cacheWriteTokens: usage.cacheWriteTokens ?? 0,
    reasoningTokens: usage.reasoningTokens ?? 0,
    ...(usage.providerReportedCostUsd === null ? {} : { cost: usage.providerReportedCostUsd }),
  };
}

export function addCallUsage(
  accumulator: UsageAccumulator,
  callUsage: WorkflowLlmTraceUsage,
): void {
  accumulator.inputTokens += callUsage.inputTokens;
  accumulator.outputTokens += callUsage.outputTokens;
  accumulator.cacheReadTokens += callUsage.cacheReadTokens;
  accumulator.cacheWriteTokens += callUsage.cacheWriteTokens;
  if (callUsage.cost !== undefined) {
    accumulator.providerCostUsd = (accumulator.providerCostUsd ?? 0) + callUsage.cost;
  }
}

export function rawUsageOf(accumulator: UsageAccumulator): Record<string, unknown> {
  return {
    inputTokens: accumulator.inputTokens,
    outputTokens: accumulator.outputTokens,
    cacheReadTokens: accumulator.cacheReadTokens,
    cacheWriteTokens: accumulator.cacheWriteTokens,
    ...(accumulator.providerCostUsd === undefined ? {} : { cost: accumulator.providerCostUsd }),
  };
}

export function normalizedUsageOf(accumulator: UsageAccumulator): WorkflowLlmStepUsage {
  const normalized: WorkflowLlmStepUsage = {
    inputTokens: accumulator.inputTokens,
    outputTokens: accumulator.outputTokens,
    totalTokens: accumulator.inputTokens + accumulator.outputTokens,
    cacheReadTokens: accumulator.cacheReadTokens,
    cacheWriteTokens: accumulator.cacheWriteTokens,
  };
  if (accumulator.providerCostUsd !== undefined) {
    normalized.cost = accumulator.providerCostUsd;
  }
  return normalized;
}

export function rawUsageOfOutput(usage: WorkflowLlmStepUsage): unknown {
  return {
    inputTokens: usage.inputTokens,
    outputTokens: usage.outputTokens,
    ...(usage.cacheReadTokens === undefined ? {} : { cacheReadTokens: usage.cacheReadTokens }),
    ...(usage.cacheWriteTokens === undefined ? {} : { cacheWriteTokens: usage.cacheWriteTokens }),
    ...(usage.cost === undefined ? {} : { cost: usage.cost }),
  };
}

export function withAccumulatedLlmUsage(error: unknown, accumulator: UsageAccumulator): unknown {
  const snapshot = normalizedUsageOf(accumulator);
  if ((snapshot.inputTokens ?? 0) > 0 || (snapshot.outputTokens ?? 0) > 0) {
    attachLlmUsage(error, snapshot);
  }
  return error;
}
