import type { EvalExperimentReport, EvalTrialReport, EvalVariantView } from '@harnesys/contracts';
import { EvalExperimentReportSchema } from '@harnesys/contracts';
import { evalParticipantIsolation } from '../../domain/eval/eval-aggregates.ts';
import type { EvalBenchAggregate, EvalParticipant } from '../../domain/eval/eval-bench.ts';
import type { EvalExperimentReadModel, EvalTrialRead } from './eval-read.helpers.ts';
import { toEvalTrialArtifactView } from './eval-read-events.helpers.ts';
import { toEvalScoreView } from './eval-score.helpers.ts';
import { toEvalBenchSnapshot, toEvalRunView } from './eval-snapshot.ts';

export function variantHashOf(
  aggregate: EvalBenchAggregate,
  participant: EvalParticipant,
  variants: readonly EvalVariantView[],
): { variantId: string | null; variantHash: string | null } {
  if (participant.target.kind !== 'variant') {
    return { variantId: null, variantHash: null };
  }
  const variantId = participant.target.variantId;
  const storedHash = aggregate.variantHashes?.[variantId];
  if (storedHash !== undefined) {
    return { variantId, variantHash: storedHash };
  }
  const view = variants.find((item) => item.id === variantId);
  return { variantId, variantHash: view?.hash ?? null };
}

function buildTrialReport(
  read: EvalTrialRead,
  aggregate: EvalBenchAggregate,
  variants: readonly EvalVariantView[],
): EvalTrialReport {
  const variant = variantHashOf(aggregate, read.participant, variants);
  return {
    trial: {
      id: read.trial.id,
      participantId: read.trial.participantId,
      caseId: read.trial.caseId,
      repeatIndex: read.trial.repeatIndex,
      createdAt: read.trial.createdAt,
      latestRun: read.latestRun === null ? null : toEvalRunView(read.latestRun),
      runCount: read.runs.length,
    },
    runs: read.runs.map(toEvalRunView),
    isolation: evalParticipantIsolation(read.participant),
    variantId: variant.variantId,
    variantHash: variant.variantHash,
    scores: read.scoreSummary,
    artifacts: read.artifacts.map(toEvalTrialArtifactView),
    diagnosis: read.diagnosis,
  };
}

export function buildEvalExperimentReport(
  read: EvalExperimentReadModel,
  exportedAt = new Date().toISOString(),
): EvalExperimentReport {
  const aggregate = read.aggregate;
  const snapshot = toEvalBenchSnapshot(aggregate);
  const report = {
    schemaVersion: 2 as const,
    exportedAt,
    bench: aggregate.bench,
    participants: snapshot.participants,
    verdict: aggregate.bench.verdict,
    suite: aggregate.bench.suite,
    options: aggregate.bench.options,
    budget: aggregate.bench.budget,
    origin: aggregate.bench.origin,
    determinism: read.determinism,
    variants: read.variantViews,
    trials: read.trialReads.map((trial) => buildTrialReport(trial, aggregate, read.variantViews)),
    scores: read.scoreRows.map(toEvalScoreView),
    artifacts: read.artifactRows.map(toEvalTrialArtifactView),
    aggregates: read.aggregateResult.aggregates,
    flaky: read.aggregateResult.flakyCases,
    pendingGrades: read.pendingGrades,
    diagnosis: read.experimentDiagnosis,
    warnings: read.warnings,
  };
  return EvalExperimentReportSchema.parse(report);
}
