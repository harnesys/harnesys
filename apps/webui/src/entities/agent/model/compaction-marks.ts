import type { PortRef, ProviderPublic } from '@harnesys/studio-shared';
import {
  type ParsedCompactionSpec,
  parseThresholdSpec,
  primaryModelRefOfGraph,
  resolveCompactionBudget,
  THRESHOLD_SUMMARY_NAME,
} from 'harnesys/domain';
import { modelLimits } from '@/shared/lib/model-limits';
import type { Agent } from './agent';

export interface CompactionMarks {
  auto: boolean;
  threshold: number;
  preNote: number | null;
  protect: number;
  reserve: number;
  exhausted: boolean;
}

export function compactionMarks(
  ref: PortRef | null | undefined,
  window: number,
  reserve = 0,
): CompactionMarks | null {
  if (!ref || ref.name !== THRESHOLD_SUMMARY_NAME || window <= 0) {
    return null;
  }
  return marksFromSpec(parseThresholdSpec(ref.spec), window, reserve);
}

export function agentCompactionMarks(
  agent: Agent | null,
  modelId: string | null,
  providers: ProviderPublic[],
  displayWindow: number,
): CompactionMarks | null {
  if (
    !agent?.compaction ||
    agent.compaction.name !== THRESHOLD_SUMMARY_NAME ||
    displayWindow <= 0
  ) {
    return null;
  }
  const contextWindow = agentContextWindow(agent, modelId, providers) ?? displayWindow;
  const spec = parseThresholdSpec(agent.compaction.spec);
  const reserve = agentReplyReserve(
    agent,
    modelId,
    providers,
    contextWindow,
    spec.outputReserveRatio,
  );
  return marksFromSpec(spec, contextWindow, reserve);
}

export function agentContextWindow(
  agent: Agent | null,
  modelId: string | null,
  providers: ProviderPublic[],
): number | undefined {
  const modelWindow = modelLimits(modelId, providers).contextWindow;
  const override = positiveInt(
    agent ? primaryModelRefOfGraph(agent.graph)?.generation?.contextWindowTokens : undefined,
  );
  if (override && modelWindow) {
    return Math.min(override, modelWindow);
  }
  return override ?? modelWindow;
}

export function agentReplyReserve(
  agent: Agent | null,
  modelId: string | null,
  providers: ProviderPublic[],
  contextWindow: number,
  reserveRatio: number,
): number {
  const graphMax = positiveInt(
    agent ? primaryModelRefOfGraph(agent.graph)?.generation?.maxTokens : undefined,
  );
  const modelMax = modelLimits(modelId, providers).maxOutputTokens ?? 0;
  const reserve = graphMax ?? modelMax;
  const cap = Math.floor(contextWindow * reserveRatio);
  return Math.max(0, Math.min(reserve, contextWindow, cap));
}

function marksFromSpec(
  spec: ParsedCompactionSpec,
  window: number,
  reserve: number,
): CompactionMarks {
  const budget = resolveCompactionBudget(spec, window, reserve);
  const preNote =
    spec.auto && spec.preCompactNote
      ? Math.floor(budget.threshold * (1 - spec.preThresholdGapRatio))
      : 0;
  return {
    auto: spec.auto,
    threshold: budget.threshold,
    preNote: preNote > 0 ? preNote : null,
    protect: budget.protectTokens,
    reserve,
    exhausted: budget.exhausted,
  };
}

function positiveInt(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) && value > 0
    ? Math.floor(value)
    : undefined;
}
