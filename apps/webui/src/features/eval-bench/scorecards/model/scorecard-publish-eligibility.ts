import type { EvalExperimentReport } from '@harnesys/contracts';
import { EvalHashSchema } from '@harnesys/contracts';
import { isEvalLabExperiment } from '../../model/eval-format';

export interface ScorecardPublishEligibility {
  eligible: boolean;
  blockers: string[];
  hasValidHashes: boolean;
}

export interface ScorecardPublishCandidate {
  participantId: string;
  variantId: string;
  label: string;
  variantHash: string | null;
  graded: boolean;
}

function hasHash(value: string): boolean {
  return EvalHashSchema.safeParse(value).success;
}

export function scorecardPublishCandidates(
  report: EvalExperimentReport,
): ScorecardPublishCandidate[] {
  const candidates: ScorecardPublishCandidate[] = [];
  for (const participant of report.participants) {
    if (participant.target.kind !== 'variant') {
      continue;
    }
    const variantId = participant.target.variantId;
    const variant = report.variants.find((item) => item.id === variantId) ?? null;
    const graded = report.trials.some(
      (trial) =>
        trial.trial.participantId === participant.id &&
        (trial.scores.passed !== null ||
          trial.scores.score !== null ||
          trial.scores.criteria.some((criterion) => criterion.effective !== null)),
    );
    candidates.push({
      participantId: participant.id,
      variantId,
      label: variant?.name ?? participant.label,
      variantHash: variant?.hash ?? null,
      graded,
    });
  }
  return candidates;
}

export function scorecardPublishEligibility(
  report: EvalExperimentReport,
): ScorecardPublishEligibility {
  const blockers: string[] = [];
  if (report.bench.status !== 'completed') {
    blockers.push('Experiment must be completed before publishing a scorecard.');
  }
  if (!isEvalLabExperiment(report.bench, report.participants)) {
    blockers.push('Only lab experiments with variants and a pinned suite can publish scorecards.');
  }
  const suite = report.suite;
  if (!suite) {
    blockers.push('Experiment has no pinned suite version and hash.');
  } else if (!hasHash(suite.hash) || suite.suiteKey.trim().length === 0 || suite.version < 1) {
    blockers.push('Pinned suite hash or version is missing or invalid.');
  }
  if (report.variants.length === 0) {
    blockers.push('No variant snapshots are attached to this experiment.');
  } else if (report.variants.some((variant) => !hasHash(variant.hash))) {
    blockers.push('One or more variant snapshot hashes are missing or invalid.');
  }
  const candidates = scorecardPublishCandidates(report);
  if (candidates.length === 0) {
    blockers.push('No variant participant is available to publish.');
  } else if (!candidates.some((candidate) => candidate.graded)) {
    blockers.push('Run and grade at least one trial before publishing a scorecard.');
  }
  const hasValidHashes =
    Boolean(suite && hasHash(suite.hash)) &&
    report.variants.length > 0 &&
    report.variants.every((variant) => hasHash(variant.hash));
  return { eligible: blockers.length === 0, blockers, hasValidHashes };
}
