import type {
  EvalAggregateView,
  EvalExperimentReport,
  EvalOutcomeCounts,
  EvalTrialReport,
} from '@harnesys/contracts';
import type {
  EvalLabCompareVariantsResult,
  EvalLabGetExperimentResult,
  EvalLabToolParticipantTarget,
  EvalLabToolTrialSummary,
  EvalLabToolVariantReport,
} from 'harnesys';
import { evalTrialOutcome } from '../../domain/eval/eval-aggregates.ts';
import {
  compactAggregate,
  compactParticipantTarget,
  compactText,
  EVAL_LAB_TOOL_MAX_CASES,
  EVAL_LAB_TOOL_MAX_DELTAS,
  EVAL_LAB_TOOL_MAX_FAILURES,
  EVAL_LAB_TOOL_MAX_NOTES,
  EVAL_LAB_TOOL_MAX_TRIALS,
  EVAL_LAB_TOOL_PROMOTION_HINT,
} from './eval-lab-tools.compact.ts';

function compactTrialSummary(trial: EvalTrialReport): EvalLabToolTrialSummary {
  const outcome = evalTrialOutcome(trial.trial.latestRun, trial.scores);
  return {
    trialId: trial.trial.id,
    participantId: trial.trial.participantId,
    caseId: trial.trial.caseId,
    repeatIndex: trial.trial.repeatIndex,
    variantId: trial.variantId,
    status: trial.trial.latestRun?.status ?? null,
    outcome,
    passed: trial.scores.passed,
    score: trial.scores.score,
  };
}

interface RecommendedCandidate {
  participantId: string;
  variantId: string | null;
  successRate: number | null;
  scoreMean: number | null;
  costUsd: number | null;
  stepsMean: number | null;
}

function recommendedParticipantOf(
  aggregates: readonly EvalAggregateView[],
): RecommendedCandidate | null {
  let best: RecommendedCandidate | null = null;
  for (const aggregate of aggregates) {
    if (aggregate.successRate === null && aggregate.score === null) {
      continue;
    }
    const candidate: RecommendedCandidate = {
      participantId: aggregate.participantId,
      variantId: aggregate.variantId,
      successRate: aggregate.successRate,
      scoreMean: aggregate.score?.mean ?? null,
      costUsd: aggregate.metrics.cost.usd,
      stepsMean: aggregate.metrics.steps.mean,
    };
    if (best === null || candidateBetter(candidate, best)) {
      best = candidate;
    }
  }
  return best;
}

function candidateBetter(left: RecommendedCandidate, right: RecommendedCandidate): boolean {
  const leftRate = left.successRate ?? -1;
  const rightRate = right.successRate ?? -1;
  if (leftRate !== rightRate) {
    return leftRate > rightRate;
  }
  const leftMean = left.scoreMean ?? -1;
  const rightMean = right.scoreMean ?? -1;
  if (leftMean !== rightMean) {
    return leftMean > rightMean;
  }
  if (left.costUsd !== right.costUsd) {
    if (left.costUsd === null) {
      return false;
    }
    if (right.costUsd === null) {
      return true;
    }
    return left.costUsd < right.costUsd;
  }
  const leftSteps = left.stepsMean ?? Number.POSITIVE_INFINITY;
  const rightSteps = right.stepsMean ?? Number.POSITIVE_INFINITY;
  return leftSteps < rightSteps;
}

function progressOf(report: EvalExperimentReport) {
  let completed = 0;
  let failed = 0;
  let running = 0;
  let queued = 0;
  for (const trial of report.trials) {
    const status = trial.trial.latestRun?.status;
    if (status === 'completed') {
      completed += 1;
    } else if (status === 'failed' || status === 'cancelled' || status === 'timed_out') {
      failed += 1;
    } else if (status === 'pending' || status === 'running') {
      running += 1;
    } else if (status === 'queued') {
      queued += 1;
    }
  }
  return { trialsTotal: report.trials.length, completed, failed, running, queued };
}

export function compactExperimentReport(
  report: EvalExperimentReport,
  includeTrials: boolean,
): EvalLabGetExperimentResult {
  const participantsById = new Map(
    report.participants.map((participant) => [participant.id, participant] as const),
  );
  const variants: EvalLabToolVariantReport[] = report.aggregates.slice(0, 10).map((aggregate) => {
    const participant = participantsById.get(aggregate.participantId);
    let target: EvalLabToolParticipantTarget;
    if (participant !== undefined) {
      target = compactParticipantTarget(participant.target);
    } else if (aggregate.variantId === null) {
      target = { kind: 'external', runnerId: 'unknown' };
    } else {
      target = { kind: 'variant', variantId: aggregate.variantId };
    }
    return {
      participantId: aggregate.participantId,
      variantId: aggregate.variantId,
      label: compactText(aggregate.label, 120),
      target,
      isolation: aggregate.isolation,
      aggregates: compactAggregate(aggregate),
    };
  });
  const result: EvalLabGetExperimentResult = {
    benchId: report.bench.id,
    title: compactText(report.bench.title, 120),
    status: report.bench.status,
    progress: progressOf(report),
    suite:
      report.suite === null
        ? null
        : {
            key: report.suite.suiteKey,
            version: report.suite.version,
            hash: report.suite.hash,
            name: compactText(report.suite.definition.name, 120),
            caseCount: report.suite.definition.cases.length,
          },
    verdict: {
      outcome: report.verdict.outcome,
      winnerParticipantId: report.verdict.winnerParticipantId,
      notes: compactText(report.verdict.notes, 2000),
    },
    variants,
    topFailures: report.diagnosis.taxonomy.slice(0, EVAL_LAB_TOOL_MAX_FAILURES).map((entry) => ({
      taxonomy: entry.code,
      count: entry.count,
      exampleTrialId: entry.exampleTrialIds[0] ?? null,
    })),
    flakyCaseCount: report.flaky.length,
    pendingGrades: report.pendingGrades.length,
    promotionHint: EVAL_LAB_TOOL_PROMOTION_HINT,
  };
  const recommended = recommendedParticipantOf(report.aggregates);
  if (recommended !== null) {
    result.recommendedParticipantId = recommended.participantId;
    if (recommended.variantId !== null) {
      result.recommendedVariantId = recommended.variantId;
    }
  }
  if (includeTrials) {
    result.trials = report.trials.slice(0, EVAL_LAB_TOOL_MAX_TRIALS).map(compactTrialSummary);
  }
  return result;
}

export function compactComparison(response: {
  baselineParticipantId: string | null;
  participants: {
    participantId: string;
    label: string;
    variantId: string | null;
    isolation: 'ephemeral_variant' | 'shared_agent' | 'external_pane';
  }[];
  rows: { caseId: string; outcomesByParticipant: Record<string, EvalOutcomeCounts> }[];
  aggregateDeltas: {
    participantId: string;
    vsParticipantId: string;
    successRateDelta: number | null;
    scoreMeanDelta: number | null;
    costDelta: number | null;
    stepsDelta: number | null;
    wallTimeMsDelta: number | null;
    toolErrorsDelta: number | null;
    artifactStabilityDelta: number | null;
  }[];
  notes: string[];
}): EvalLabCompareVariantsResult {
  return {
    baselineParticipantId: response.baselineParticipantId,
    participants: response.participants.slice(0, 10).map((participant) => ({
      participantId: participant.participantId,
      label: compactText(participant.label, 120),
      variantId: participant.variantId,
      isolation: participant.isolation,
    })),
    rows: response.rows.slice(0, EVAL_LAB_TOOL_MAX_CASES).map((row) => {
      const outcomesByParticipant: Record<
        string,
        { passed: number; failed: number; runFailed: number; pending: number }
      > = {};
      for (const [participantId, counts] of Object.entries(row.outcomesByParticipant).slice(
        0,
        10,
      )) {
        outcomesByParticipant[participantId] = {
          passed: counts.passed,
          failed: counts.failed,
          runFailed: counts.runFailed,
          pending: counts.pending,
        };
      }
      return { caseId: row.caseId, outcomesByParticipant };
    }),
    aggregateDeltas: response.aggregateDeltas.slice(0, EVAL_LAB_TOOL_MAX_DELTAS).map((delta) => ({
      participantId: delta.participantId,
      vsParticipantId: delta.vsParticipantId,
      successRateDelta: delta.successRateDelta,
      scoreMeanDelta: delta.scoreMeanDelta,
      costDelta: delta.costDelta,
      stepsDelta: delta.stepsDelta,
      wallTimeMsDelta: delta.wallTimeMsDelta,
      toolErrorsDelta: delta.toolErrorsDelta,
      artifactStabilityDelta: delta.artifactStabilityDelta,
    })),
    notes: response.notes.slice(0, EVAL_LAB_TOOL_MAX_NOTES).map((note) => compactText(note, 200)),
  };
}
