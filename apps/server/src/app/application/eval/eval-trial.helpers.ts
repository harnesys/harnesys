import { EvalInvalidState } from '../../domain/eval/eval.error.ts';
import type { EvalBenchAggregate, EvalRun, EvalTrialRecord } from '../../domain/eval/eval-bench.ts';

export function latestTrialOfParticipant(
  trials: readonly EvalTrialRecord[],
  participantId: string,
): EvalTrialRecord | null {
  const matching = trials.filter((trial) => trial.participantId === participantId);
  if (matching.length === 0) {
    return null;
  }
  return [...matching].sort((left, right) => {
    const byCreated = Date.parse(right.createdAt) - Date.parse(left.createdAt);
    if (byCreated !== 0 && Number.isFinite(byCreated)) {
      return byCreated;
    }
    if (left.repeatIndex !== right.repeatIndex) {
      return right.repeatIndex - left.repeatIndex;
    }
    return right.id.localeCompare(left.id);
  })[0] as EvalTrialRecord;
}

export function requireRunOfAggregate(aggregate: EvalBenchAggregate, runId: string): EvalRun {
  const run = aggregate.runs.find((item) => item.id === runId);
  if (run === undefined) {
    throw new EvalInvalidState('run_missing', { runId });
  }
  return run;
}
