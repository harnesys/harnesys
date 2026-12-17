import type { EvalAggregateView, EvalVariantView } from '@harnesys/contracts';
import type {
  EvalLabToolAggregate,
  EvalLabToolMetric,
  EvalLabToolPreset,
  EvalLabToolVariantSummary,
} from 'harnesys';
import type { EvalBenchSummaryRecord } from '../../domain/eval/eval-bench.ts';

export const EVAL_LAB_TOOL_PROMOTION_HINT = 'Promotion requires user confirmation on the Lab page';
export const EVAL_LAB_TOOL_MAX_PRESETS = 20;
export const EVAL_LAB_TOOL_MAX_VARIANTS = 10;
export const EVAL_LAB_TOOL_MAX_CASES = 20;
export const EVAL_LAB_TOOL_MAX_FAILURES = 5;
export const EVAL_LAB_TOOL_MAX_TRIALS = 20;
export const EVAL_LAB_TOOL_MAX_EVENTS = 100;
export const EVAL_LAB_TOOL_MIN_EVENTS = 20;
export const EVAL_LAB_TOOL_DEFAULT_EVENTS = 50;
export const EVAL_LAB_TOOL_MAX_EXPERIMENTS = 20;
export const EVAL_LAB_TOOL_MAX_DELTAS = 20;
export const EVAL_LAB_TOOL_MAX_NOTES = 10;
export const EVAL_LAB_TOOL_MAX_SCORES = 20;

export function evalLabDeepLink(orgId: string, benchId: string): string {
  return `/o/${orgId}/evals/${benchId}`;
}

export function compactText(value: string, max: number): string {
  if (value.length <= max) {
    return value;
  }
  return `${value.slice(0, Math.max(0, max - 1))}…`;
}

export function compactMetric(stat: {
  mean: number | null;
  median: number | null;
  stddev: number | null;
  count: number;
}): EvalLabToolMetric {
  return {
    mean: stat.mean,
    median: stat.median,
    stddev: stat.stddev,
    count: stat.count,
  };
}

export function compactAggregate(aggregate: EvalAggregateView): EvalLabToolAggregate {
  const cost = aggregate.metrics.cost;
  return {
    successRate: aggregate.successRate,
    score:
      aggregate.score === null
        ? null
        : {
            mean: aggregate.score.mean,
            median: aggregate.score.median,
            stddev: aggregate.score.stddev,
          },
    outcomes: {
      passed: aggregate.outcomes.passed,
      failed: aggregate.outcomes.failed,
      runFailed: aggregate.outcomes.runFailed,
      pending: aggregate.outcomes.pending,
    },
    stability: {
      consistentCases: aggregate.stability.consistentCases,
      casesWithRepeats: aggregate.stability.casesWithRepeats,
      fraction: aggregate.stability.fraction,
    },
    steps: compactMetric(aggregate.metrics.steps),
    wallTimeMs: compactMetric(aggregate.metrics.wallTimeMs),
    tokens: compactMetric(aggregate.metrics.totalTokens),
    cost: {
      usd: cost.usd,
      coverage: cost.total > 0 ? cost.known / cost.total : null,
      basis: cost.basis,
    },
    artifactStability: {
      manifestFraction: aggregate.artifactStability.manifestFraction,
      finalTextFraction: aggregate.artifactStability.finalTextFraction,
    },
    flakyCaseCount: aggregate.flakyCases.length,
  };
}

export function compactPreset(preset: {
  key: string;
  name: string;
  version: number;
  description: string;
  caseCount: number;
  defaultRepeats: number;
  tags: string[];
  requiresJudge: boolean;
  requiresCommands: boolean;
}): EvalLabToolPreset {
  return {
    key: preset.key,
    name: preset.name,
    version: preset.version,
    description: compactText(preset.description, 400),
    caseCount: preset.caseCount,
    defaultRepeats: preset.defaultRepeats,
    tags: preset.tags.slice(0, 20),
    requiresJudge: preset.requiresJudge,
    requiresCommands: preset.requiresCommands,
  };
}

export function compactVariantSummary(variant: EvalVariantView): EvalLabToolVariantSummary {
  return {
    id: variant.id,
    name: variant.name,
    hash: variant.hash,
    sourceKind: variant.sourceKind,
    sourceAgentId: variant.sourceAgentId,
    baseVariantId: variant.baseVariantId,
    createdAt: variant.createdAt,
  };
}

export function compactExperimentSummary(item: EvalBenchSummaryRecord, orgId: string) {
  return {
    benchId: item.id,
    title: item.title,
    status: item.status,
    createdAt: item.createdAt,
    origin: {
      kind: item.origin.kind,
      agentId: item.origin.agentId,
      threadId: item.origin.threadId,
      runId: item.origin.runId,
    },
    deepLink: evalLabDeepLink(orgId, item.id),
  };
}
