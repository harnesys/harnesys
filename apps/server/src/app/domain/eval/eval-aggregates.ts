import type {
  EvalAggregateView,
  EvalDeterminism,
  EvalExperimentOptions,
  EvalFlakyCaseSummary,
  EvalRun,
} from '@harnesys/contracts';
import { buildEvalExperimentHints } from './eval-aggregate-hints.ts';
import {
  artifactStabilityOf,
  countsOf,
  distributionOf,
  evalTrialOutcome,
  groupTrialsByCase,
  metricsOf,
  passRateOf,
} from './eval-aggregate-math.ts';
import type {
  EvalAggregateBuildResult,
  EvalAggregateParticipantInput,
  StabilityCase,
} from './eval-aggregate-types.ts';

export { evalParticipantIsolation, evalTrialOutcome } from './eval-aggregate-math.ts';
export type {
  EvalAggregateBuildResult,
  EvalAggregateParticipantInput,
  EvalAggregateTrialInput,
  EvalTrialOutcome,
} from './eval-aggregate-types.ts';

function buildAggregate(input: EvalAggregateParticipantInput): {
  aggregate: EvalAggregateView;
  flakyCases: EvalFlakyCaseSummary[];
} {
  const outcomes = input.trials.map((trial) => evalTrialOutcome(trial.latestRun, trial.score));
  const counts = countsOf(outcomes);
  const numericScores = input.trials
    .map((trial) => trial.score.score)
    .filter((value): value is number => value !== null);
  const score = distributionOf(numericScores);
  const groups = groupTrialsByCase(input.trials);
  const orderedCases = [...groups.keys()].sort();
  const flakyCases: EvalFlakyCaseSummary[] = [];
  const stabilityCases: StabilityCase[] = [];
  let consistentCases = 0;
  let casesWithRepeats = 0;
  for (const caseId of orderedCases) {
    const trials = groups.get(caseId) ?? [];
    const caseOutcomes = trials.map((trial) => evalTrialOutcome(trial.latestRun, trial.score));
    const caseCounts = countsOf(caseOutcomes);
    const stable = caseOutcomes.every((outcome) => outcome === caseOutcomes[0]);
    const passRate = passRateOf(caseCounts);
    stabilityCases.push({
      caseId,
      outcomes: caseCounts,
      passRate,
      passVariance: passRate === null ? null : passRate * (1 - passRate),
      stable,
    });
    if (trials.length > 1) {
      casesWithRepeats += 1;
      if (stable) {
        consistentCases += 1;
      } else {
        flakyCases.push({
          participantId: input.participant.id,
          caseId,
          trialIds: trials.map((trial) => trial.trial.id),
        });
      }
    }
  }
  const latestRuns = input.trials
    .map((trial) => trial.latestRun)
    .filter((run): run is EvalRun => run !== null);
  const variantId =
    input.participant.target.kind === 'variant' ? input.participant.target.variantId : null;
  return {
    aggregate: {
      participantId: input.participant.id,
      variantId,
      label: input.participant.label,
      isolation: input.isolation,
      trialCount: input.trials.length,
      outcomes: counts,
      successRate: passRateOf(counts),
      score,
      stability: {
        consistentCases,
        casesWithRepeats,
        fraction: casesWithRepeats > 0 ? consistentCases / casesWithRepeats : null,
        cases: stabilityCases,
      },
      metrics: metricsOf(latestRuns),
      artifactStability: artifactStabilityOf(groups),
      flakyCases: flakyCases.map((entry) => ({
        caseId: entry.caseId,
        trialIds: entry.trialIds,
      })),
      hints: [],
    },
    flakyCases,
  };
}

export function buildEvalExperimentAggregates(
  participants: readonly EvalAggregateParticipantInput[],
): EvalAggregateBuildResult {
  const context = buildEvalExperimentHints(participants);
  const aggregates: EvalAggregateView[] = [];
  const flakyCases: EvalFlakyCaseSummary[] = [];
  for (const entry of participants) {
    const built = buildAggregate(entry);
    aggregates.push({
      ...built.aggregate,
      hints: context.byParticipant.get(entry.participant.id) ?? [],
    });
    flakyCases.push(...built.flakyCases);
  }
  return { aggregates, hints: context.hints, flakyCases };
}

export function buildEvalDeterminism(
  options: EvalExperimentOptions | null | undefined,
): EvalDeterminism {
  return {
    seed: options?.seed ?? null,
    temperature: options?.temperature ?? null,
    applied: false,
    note: 'recorded only; runtime does not expose seed/temperature',
  };
}
