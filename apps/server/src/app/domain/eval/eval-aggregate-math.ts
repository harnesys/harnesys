import { createHash } from 'node:crypto';
import type {
  EvalCostAggregate,
  EvalCostBasis,
  EvalIsolationKind,
  EvalOutcomeCounts,
  EvalParticipant,
  EvalRun,
  EvalTrialScoreSummary,
} from '@harnesys/contracts';
import type {
  EvalAggregateTrialInput,
  EvalTrialOutcome,
  MetricStat,
  NumericDistribution,
} from './eval-aggregate-types.ts';
import { isEvalRunTerminal } from './eval-policy.ts';

export function evalParticipantIsolation(participant: EvalParticipant): EvalIsolationKind {
  if (participant.target.kind === 'variant') {
    return 'ephemeral_variant';
  }
  return participant.target.kind === 'agent' ? 'shared_agent' : 'external_pane';
}

export function evalTrialOutcome(
  latestRun: Pick<EvalRun, 'status'> | null,
  score: EvalTrialScoreSummary,
): EvalTrialOutcome {
  if (latestRun === null || !isEvalRunTerminal(latestRun.status)) {
    return 'pending';
  }
  if (latestRun.status !== 'completed') {
    return 'run_failed';
  }
  if (score.pending) {
    return 'pending';
  }
  if (score.passed === true) {
    return 'passed';
  }
  if (score.passed === false) {
    return 'failed';
  }
  return 'passed';
}

export function distributionOf(values: readonly number[]): NumericDistribution | null {
  if (values.length === 0) {
    return null;
  }
  const sorted = [...values].sort((left, right) => left - right);
  const mean = values.reduce((sum, value) => sum + value, 0) / values.length;
  const middle = Math.floor(sorted.length / 2);
  const median =
    sorted.length % 2 === 0
      ? ((sorted[middle - 1] ?? 0) + (sorted[middle] ?? 0)) / 2
      : (sorted[middle] ?? 0);
  const variance = values.reduce((sum, value) => sum + (value - mean) ** 2, 0) / values.length;
  return { mean, median, stddev: Math.sqrt(variance) };
}

export function metricStat(values: readonly number[]): MetricStat {
  const distribution = distributionOf(values);
  return {
    mean: distribution?.mean ?? null,
    median: distribution?.median ?? null,
    stddev: distribution?.stddev ?? null,
    count: values.length,
  };
}

export function countsOf(outcomes: readonly EvalTrialOutcome[]): EvalOutcomeCounts {
  const counts: EvalOutcomeCounts = { passed: 0, failed: 0, runFailed: 0, pending: 0 };
  for (const outcome of outcomes) {
    if (outcome === 'passed') {
      counts.passed += 1;
    } else if (outcome === 'failed') {
      counts.failed += 1;
    } else if (outcome === 'run_failed') {
      counts.runFailed += 1;
    } else {
      counts.pending += 1;
    }
  }
  return counts;
}

export function passRateOf(counts: EvalOutcomeCounts): number | null {
  const graded = counts.passed + counts.failed + counts.runFailed;
  return graded > 0 ? counts.passed / graded : null;
}

export function groupTrialsByCase(
  trials: readonly EvalAggregateTrialInput[],
): Map<string, EvalAggregateTrialInput[]> {
  const groups = new Map<string, EvalAggregateTrialInput[]>();
  for (const trial of trials) {
    const list = groups.get(trial.trial.caseId) ?? [];
    list.push(trial);
    groups.set(trial.trial.caseId, list);
  }
  return groups;
}

function costAggregateOf(runs: readonly EvalRun[]): EvalCostAggregate {
  let known = 0;
  let usd = 0;
  let sawNotional = false;
  let sawActual = false;
  for (const run of runs) {
    const stats = run.stats;
    if (stats.costUsd === null || stats.costBasis === 'unavailable') {
      continue;
    }
    known += 1;
    usd += stats.costUsd;
    if (stats.costBasis === 'notional') {
      sawNotional = true;
    } else {
      sawActual = true;
    }
  }
  let basis: EvalCostBasis = 'unavailable';
  if (known > 0) {
    basis = sawNotional || !sawActual ? 'notional' : 'actual';
  }
  return { usd: known > 0 ? usd : null, known, total: runs.length, basis };
}

export function metricsOf(latestRuns: readonly EvalRun[]) {
  const steps = latestRuns.map((run) => run.stats.steps);
  const wallTimeMs = latestRuns
    .map((run) => run.wallTimeMs ?? run.stats.wallTimeMs)
    .filter((value): value is number => value !== null);
  const toolCalls = latestRuns.map((run) => run.stats.toolCalls);
  const toolErrors = latestRuns.map((run) => run.stats.toolErrors);
  const inputTokens = latestRuns
    .map((run) => run.stats.inputTokens)
    .filter((value): value is number => value !== null);
  const outputTokens = latestRuns
    .map((run) => run.stats.outputTokens)
    .filter((value): value is number => value !== null);
  const totalTokens: number[] = [];
  for (const run of latestRuns) {
    if (run.stats.inputTokens !== null && run.stats.outputTokens !== null) {
      totalTokens.push(run.stats.inputTokens + run.stats.outputTokens);
    }
  }
  return {
    steps: metricStat(steps),
    wallTimeMs: metricStat(wallTimeMs),
    toolCalls: metricStat(toolCalls),
    toolErrors: metricStat(toolErrors),
    inputTokens: metricStat(inputTokens),
    outputTokens: metricStat(outputTokens),
    totalTokens: metricStat(totalTokens),
    cost: costAggregateOf(latestRuns),
  };
}

function sha256Of(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex');
}

function manifestKeyOf(trial: EvalAggregateTrialInput): string {
  const manifest = trial.artifacts.find((artifact) => artifact.kind === 'manifest');
  return manifest?.sha256 ?? 'none';
}

function finalTextKeyOf(trial: EvalAggregateTrialInput): string {
  const finalText = trial.latestRun?.finalText ?? null;
  return finalText === null ? 'none' : sha256Of(finalText);
}

export function artifactStabilityOf(groups: ReadonlyMap<string, EvalAggregateTrialInput[]>): {
  manifestFraction: number | null;
  finalTextFraction: number | null;
} {
  let repeated = 0;
  let manifestConsistent = 0;
  let finalTextConsistent = 0;
  for (const trials of groups.values()) {
    if (trials.length < 2) {
      continue;
    }
    repeated += 1;
    const manifestKeys = trials.map(manifestKeyOf);
    const textKeys = trials.map(finalTextKeyOf);
    if (manifestKeys.every((key) => key === manifestKeys[0])) {
      manifestConsistent += 1;
    }
    if (textKeys.every((key) => key === textKeys[0])) {
      finalTextConsistent += 1;
    }
  }
  if (repeated === 0) {
    return { manifestFraction: null, finalTextFraction: null };
  }
  return {
    manifestFraction: manifestConsistent / repeated,
    finalTextFraction: finalTextConsistent / repeated,
  };
}
