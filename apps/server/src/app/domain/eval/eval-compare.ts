import type {
  EvalAggregateView,
  EvalCompareAggregateDelta,
  EvalCompareArtifactDiff,
  EvalCompareDivergence,
  EvalCompareParticipant,
  EvalCompareRow,
  EvalCompareTimeline,
  EvalCompareTrial,
  EvalCompareVariantsResponse,
  EvalEventFrame,
  EvalOutcomeCounts,
  EvalParticipant,
  EvalRun,
  EvalTrialArtifact,
  EvalTrialScoreSummary,
} from '@harnesys/contracts';
import { countsOf, evalParticipantIsolation, evalTrialOutcome } from './eval-aggregate-math.ts';
import { compareEvalArtifacts } from './eval-artifact-diff.ts';
import type { EvalTrialRecord } from './eval-bench.ts';
import { findFirstTimelineDivergence, summarizeEvalTrialTimeline } from './eval-timeline.ts';

export interface EvalCompareTrialInput {
  trial: EvalTrialRecord;
  latestRun: EvalRun | null;
  scoreSummary: EvalTrialScoreSummary;
  artifacts: readonly EvalTrialArtifact[];
  events: readonly EvalEventFrame[];
}

export interface EvalCompareParticipantInput {
  participant: EvalParticipant;
  variantHash: string | null;
  aggregate: EvalAggregateView;
  trials: readonly EvalCompareTrialInput[];
}

export interface EvalCompareInput {
  benchId: string;
  caseIds: readonly string[];
  entries: readonly EvalCompareParticipantInput[];
  warnings?: readonly string[];
}

function nullableDelta(left: number | null, right: number | null): number | null {
  if (left === null || right === null) {
    return null;
  }
  return left - right;
}

function participantOf(input: EvalCompareParticipantInput): EvalCompareParticipant {
  const target = input.participant.target;
  return {
    participantId: input.participant.id,
    label: input.participant.label,
    variantId: target.kind === 'variant' ? target.variantId : null,
    variantHash: input.variantHash,
    isolation: evalParticipantIsolation(input.participant),
  };
}

function trialOutcomeOf(trial: EvalCompareTrialInput) {
  return evalTrialOutcome(trial.latestRun, trial.scoreSummary);
}

function compareTrialOf(trial: EvalCompareTrialInput, participantId: string): EvalCompareTrial {
  return {
    trialId: trial.trial.id,
    participantId,
    repeatIndex: trial.trial.repeatIndex,
    outcome: trialOutcomeOf(trial),
    runStatus: trial.latestRun?.status ?? null,
    score: trial.scoreSummary.score,
    passed: trial.scoreSummary.passed,
  };
}

function outcomeCountsForTrials(trials: readonly EvalCompareTrialInput[]): EvalOutcomeCounts {
  return countsOf(trials.map(trialOutcomeOf));
}

function buildRows(
  caseIds: readonly string[],
  entries: readonly EvalCompareParticipantInput[],
): EvalCompareRow[] {
  return caseIds.map((caseId) => {
    const outcomesByParticipant: Record<string, EvalOutcomeCounts> = {};
    const trials: EvalCompareTrial[] = [];
    for (const entry of entries) {
      const caseTrials = entry.trials
        .filter((trial) => trial.trial.caseId === caseId)
        .sort((left, right) => left.trial.repeatIndex - right.trial.repeatIndex);
      outcomesByParticipant[entry.participant.id] = outcomeCountsForTrials(caseTrials);
      for (const trial of caseTrials) {
        trials.push(compareTrialOf(trial, entry.participant.id));
      }
    }
    return { caseId, outcomesByParticipant, trials };
  });
}

function aggregateDeltaOf(
  entry: EvalCompareParticipantInput,
  baseline: EvalCompareParticipantInput,
): EvalCompareAggregateDelta {
  const current = entry.aggregate;
  const base = baseline.aggregate;
  return {
    participantId: entry.participant.id,
    vsParticipantId: baseline.participant.id,
    successRateDelta: nullableDelta(current.successRate, base.successRate),
    scoreMeanDelta: nullableDelta(current.score?.mean ?? null, base.score?.mean ?? null),
    costDelta: nullableDelta(current.metrics.cost.usd, base.metrics.cost.usd),
    stepsDelta: nullableDelta(current.metrics.steps.mean, base.metrics.steps.mean),
    wallTimeMsDelta: nullableDelta(current.metrics.wallTimeMs.mean, base.metrics.wallTimeMs.mean),
    toolErrorsDelta: nullableDelta(current.metrics.toolErrors.mean, base.metrics.toolErrors.mean),
    artifactStabilityDelta: nullableDelta(
      current.artifactStability.manifestFraction,
      base.artifactStability.manifestFraction,
    ),
  };
}

function latestTrialForCase(
  entry: EvalCompareParticipantInput,
  caseId: string,
): EvalCompareTrialInput | null {
  const candidates = entry.trials
    .filter((trial) => trial.trial.caseId === caseId)
    .sort((left, right) => {
      if (left.trial.repeatIndex !== right.trial.repeatIndex) {
        return right.trial.repeatIndex - left.trial.repeatIndex;
      }
      if (left.trial.createdAt !== right.trial.createdAt) {
        return right.trial.createdAt.localeCompare(left.trial.createdAt);
      }
      return right.trial.id.localeCompare(left.trial.id);
    });
  return candidates[0] ?? null;
}

function buildTimelines(entries: readonly EvalCompareParticipantInput[]): EvalCompareTimeline[] {
  const timelines: EvalCompareTimeline[] = [];
  for (const entry of entries) {
    const sortedTrials = [...entry.trials].sort((left, right) => {
      if (left.trial.caseId !== right.trial.caseId) {
        return left.trial.caseId.localeCompare(right.trial.caseId);
      }
      return left.trial.repeatIndex - right.trial.repeatIndex;
    });
    for (const trial of sortedTrials) {
      timelines.push({
        caseId: trial.trial.caseId,
        participantId: entry.participant.id,
        trialId: trial.trial.id,
        repeatIndex: trial.trial.repeatIndex,
        timeline: summarizeEvalTrialTimeline(trial.events),
      });
    }
  }
  return timelines;
}

function buildPairComparisons(
  caseIds: readonly string[],
  entries: readonly EvalCompareParticipantInput[],
): { divergences: EvalCompareDivergence[]; artifactDiffs: EvalCompareArtifactDiff[] } {
  const divergences: EvalCompareDivergence[] = [];
  const artifactDiffs: EvalCompareArtifactDiff[] = [];
  const baseline = entries[0];
  if (baseline === undefined) {
    return { divergences, artifactDiffs };
  }
  for (const caseId of caseIds) {
    const baseTrial = latestTrialForCase(baseline, caseId);
    if (baseTrial === null) {
      continue;
    }
    for (const entry of entries.slice(1)) {
      const otherTrial = latestTrialForCase(entry, caseId);
      if (otherTrial === null) {
        continue;
      }
      divergences.push({
        caseId,
        baseParticipantId: baseline.participant.id,
        baseTrialId: baseTrial.trial.id,
        otherParticipantId: entry.participant.id,
        otherTrialId: otherTrial.trial.id,
        divergence: findFirstTimelineDivergence(baseTrial.events, otherTrial.events),
      });
      artifactDiffs.push({
        caseId,
        baseParticipantId: baseline.participant.id,
        baseTrialId: baseTrial.trial.id,
        otherParticipantId: entry.participant.id,
        otherTrialId: otherTrial.trial.id,
        diff: compareEvalArtifacts(baseTrial.artifacts, otherTrial.artifacts),
      });
    }
  }
  return { divergences, artifactDiffs };
}

function buildNotes(
  entries: readonly EvalCompareParticipantInput[],
  warnings: readonly string[],
): string[] {
  const notes: string[] = [];
  const baseline = entries[0];
  if (baseline === undefined) {
    notes.push('No participants selected for comparison.');
  } else if (entries.length === 1) {
    notes.push(
      `Baseline: "${baseline.participant.label}" (${baseline.participant.id}); select at least two participants for deltas.`,
    );
  } else {
    notes.push(`Baseline: "${baseline.participant.label}" (${baseline.participant.id}).`);
  }
  notes.push('Timelines and artifact diffs compare the latest repeat per participant and case.');
  for (const warning of warnings) {
    notes.push(`Warning: ${warning}`);
  }
  return notes;
}

export function buildEvalVariantComparison(input: EvalCompareInput): EvalCompareVariantsResponse {
  const baseline = input.entries[0] ?? null;
  const rows = buildRows(input.caseIds, input.entries);
  const aggregateDeltas =
    baseline === null
      ? []
      : input.entries.slice(1).map((entry) => aggregateDeltaOf(entry, baseline));
  const pairComparisons = buildPairComparisons(input.caseIds, input.entries);
  return {
    benchId: input.benchId,
    baselineParticipantId: baseline?.participant.id ?? null,
    participants: input.entries.map(participantOf),
    rows,
    aggregateDeltas,
    timelines: buildTimelines(input.entries),
    divergences: pairComparisons.divergences,
    artifactDiffs: pairComparisons.artifactDiffs,
    notes: buildNotes(input.entries, input.warnings ?? []),
  };
}
