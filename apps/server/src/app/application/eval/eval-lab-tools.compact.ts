import type {
  EvalAggregateView,
  EvalParticipantTarget,
  EvalParticipantView,
  EvalSuiteSummary,
  EvalVariantView,
} from '@harnesys/contracts';
import type {
  EvalLabToolAggregate,
  EvalLabToolIsolation,
  EvalLabToolJsonValue,
  EvalLabToolMetric,
  EvalLabToolParticipantSummary,
  EvalLabToolParticipantTarget,
  EvalLabToolPreset,
  EvalLabToolSuiteSummary,
  EvalLabToolVariantSummary,
} from 'harnesys';
import type { EvalBenchSummaryRecord } from '../../domain/eval/eval-bench.ts';

export const EVAL_LAB_TOOL_PROMOTION_HINT =
  'Promotion changes a real agent and requires explicit owner confirmation (approval-gated eval_variant action "promote" or the Lab page)';
export const EVAL_LAB_TOOL_MAX_PRESETS = 20;
export const EVAL_LAB_TOOL_MAX_VARIANTS = 50;
export const EVAL_LAB_TOOL_DEFAULT_VARIANTS = 20;
export const EVAL_LAB_TOOL_MAX_RUNNER_MODELS = 200;
export const EVAL_LAB_TOOL_DEFAULT_RUNNER_MODELS = 50;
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
export const EVAL_LAB_TOOL_MAX_TOOL_CALLS = 40;
export const EVAL_LAB_TOOL_MAX_MEMORY_NOTES = 20;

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

export function asToolJsonValue(value: unknown): EvalLabToolJsonValue {
  return JSON.parse(JSON.stringify(value ?? null)) as EvalLabToolJsonValue;
}

export function compactParticipantTarget(
  target: EvalParticipantTarget,
): EvalLabToolParticipantTarget {
  if (target.kind === 'agent') {
    return { kind: 'agent', agentId: target.agentId };
  }
  if (target.kind === 'variant') {
    return { kind: 'variant', variantId: target.variantId };
  }
  return {
    kind: 'external',
    runnerId: target.runnerId,
    ...(target.model === undefined ? {} : { model: target.model }),
    ...(target.effort === undefined ? {} : { effort: target.effort }),
    ...(target.variant === undefined ? {} : { variant: target.variant }),
  };
}

export function compactParticipantSummary(
  participant: EvalParticipantView,
): EvalLabToolParticipantSummary {
  const target = compactParticipantTarget(participant.target);
  let isolation: EvalLabToolIsolation = 'shared_agent';
  if (target.kind === 'variant') {
    isolation = 'ephemeral_variant';
  } else if (target.kind === 'external') {
    isolation = 'external_pane';
  }
  return {
    participantId: participant.id,
    label: participant.label,
    target,
    variantId: target.kind === 'variant' ? target.variantId : null,
    isolation,
  };
}

export function compactSuiteSummary(suite: EvalSuiteSummary): EvalLabToolSuiteSummary {
  return {
    id: suite.id,
    name: suite.name,
    description: compactText(suite.description, 1000),
    sourceKind: suite.sourceKind,
    latestVersion: suite.latestVersion,
    caseCount: suite.caseCount,
    tags: suite.tags.slice(0, 20),
    requiresCommands: suite.requiresCommands,
    requiresJudge: suite.requiresJudge,
    createdAt: suite.createdAt,
    updatedAt: suite.updatedAt,
  };
}
