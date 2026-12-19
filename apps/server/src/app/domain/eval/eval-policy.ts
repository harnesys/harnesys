import {
  EVAL_MAX_NOTES_CHARS,
  EVAL_MAX_PROMPT_CHARS,
  EVAL_MAX_TITLE_CHARS,
  EvalParticipantTargetSchema,
} from '@harnesys/contracts';
import {
  EvalInvalidState,
  EvalParticipantLimit,
  EvalValidation,
  EvalVerdictInvalid,
} from './eval.error.ts';
import type {
  EvalBench,
  EvalBenchStatus,
  EvalParticipant,
  EvalParticipantTarget,
  EvalRun,
  EvalRunStatus,
  EvalTerminalRunStatus,
  EvalVerdictDraft,
} from './eval-bench.ts';

export { EVAL_MAX_NOTES_CHARS, EVAL_MAX_PROMPT_CHARS, EVAL_MAX_TITLE_CHARS };

export const EVAL_RUN_TIMEOUT_MS = 15 * 60_000;
export const EVAL_CANCEL_GRACE_MS = 5_000;
export const EVAL_SETTLE_RETRY_ATTEMPTS = 3;
export const EVAL_SETTLE_RETRY_DELAY_MS = 200;
export const EVAL_EVENT_REPLAY_PAGE = 500;
export const EVAL_HUB_MAX_FRAMES = 4096;
export const EVAL_HUB_MAX_BYTES = 8 * 1024 * 1024;
export const EVAL_PANE_MAX_AGE_MS = 24 * 60 * 60_000;

export function isEvalRunActive(status: EvalRunStatus): boolean {
  return status === 'pending' || status === 'running';
}

export function isEvalRunQueued(status: EvalRunStatus): boolean {
  return status === 'queued';
}

export function isEvalRunTerminal(status: EvalRunStatus): status is EvalTerminalRunStatus {
  return (
    status === 'completed' ||
    status === 'failed' ||
    status === 'cancelled' ||
    status === 'timed_out'
  );
}

function assertBenchNotRunning(bench: EvalBench): void {
  if (bench.status === 'running') {
    throw new EvalInvalidState('bench_running', { benchId: bench.id });
  }
}

export function assertBenchNotArchived(bench: EvalBench): void {
  if ((bench.archivedAt ?? null) !== null) {
    throw new EvalInvalidState('bench_archived', { benchId: bench.id });
  }
}

export function assertCanArchiveBench(bench: EvalBench): void {
  assertBenchNotRunning(bench);
}

export function assertEvalParticipantTargetValid(target: EvalParticipantTarget): void {
  if (target.kind === 'agent') {
    if (target.agentId.trim().length === 0) {
      throw new EvalValidation('agent_id_required');
    }
    return;
  }
  if (target.kind === 'variant') {
    if (target.variantId.trim().length === 0) {
      throw new EvalValidation('variant_id_required');
    }
    return;
  }
  if (target.runnerId.trim().length === 0) {
    throw new EvalValidation('runner_id_required');
  }
  const parsed = EvalParticipantTargetSchema.safeParse(target);
  if (!parsed.success) {
    throw new EvalValidation('invalid_external_runner_options', {
      issues: parsed.error.issues,
    });
  }
}

export function assertCanAddParticipant(
  bench: EvalBench,
  _participants: readonly EvalParticipant[],
  target: EvalParticipantTarget,
): void {
  assertBenchNotArchived(bench);
  assertBenchNotRunning(bench);
  assertEvalParticipantTargetValid(target);
}

export function assertCanUpdateParticipant(
  bench: EvalBench,
  participant: EvalParticipant,
  runCount: number,
  target: EvalParticipantTarget,
): void {
  assertBenchNotArchived(bench);
  assertBenchNotRunning(bench);
  if (participant.benchId !== bench.id) {
    throw new EvalValidation('participant_bench_mismatch', { participantId: participant.id });
  }
  if (runCount !== 0) {
    throw new EvalParticipantLimit('participant_run_limit', {
      participantId: participant.id,
      runCount,
    });
  }
  assertEvalParticipantTargetValid(target);
}

export function assertCanRemoveParticipant(
  bench: EvalBench,
  participant: EvalParticipant,
  runCount: number,
): void {
  assertBenchNotArchived(bench);
  assertBenchNotRunning(bench);
  if (participant.benchId !== bench.id) {
    throw new EvalValidation('participant_bench_mismatch', { participantId: participant.id });
  }
  if (runCount !== 0) {
    throw new EvalParticipantLimit('participant_run_limit', {
      participantId: participant.id,
      runCount,
    });
  }
}

export function assertCanStartBench(
  bench: EvalBench,
  participants: readonly EvalParticipant[],
): void {
  assertBenchNotArchived(bench);
  assertBenchNotRunning(bench);
  if (participants.length === 0) {
    throw new EvalInvalidState('no_participants', { benchId: bench.id });
  }
}

export function assertCanRetryParticipant(bench: EvalBench, latestRun: EvalRun | null): void {
  assertBenchNotArchived(bench);
  if (latestRun === null) {
    throw new EvalInvalidState('no_previous_run', { benchId: bench.id });
  }
  if (!isEvalRunTerminal(latestRun.status)) {
    throw new EvalInvalidState('run_active', { runId: latestRun.id, status: latestRun.status });
  }
}

export function latestRunOfParticipant(
  runs: readonly EvalRun[],
  participantId: string,
): EvalRun | null {
  let latest: EvalRun | null = null;
  for (const run of runs) {
    if (run.participantId !== participantId) {
      continue;
    }
    if (latest === null || run.attempt > latest.attempt) {
      latest = run;
    }
  }
  return latest;
}

export function latestRunOfTrial(runs: readonly EvalRun[], trialId: string): EvalRun | null {
  let latest: EvalRun | null = null;
  for (const run of runs) {
    if (run.trialId !== trialId) {
      continue;
    }
    if (latest === null || run.attempt > latest.attempt) {
      latest = run;
    }
  }
  return latest;
}

export function assertCanRetryTrial(bench: EvalBench, latestRun: EvalRun | null): void {
  assertCanRetryParticipant(bench, latestRun);
}

export function latestRunsByParticipant(
  participants: readonly EvalParticipant[],
  runs: readonly EvalRun[],
): Map<string, EvalRun | null> {
  return new Map(
    participants.map((participant) => [
      participant.id,
      latestRunOfParticipant(runs, participant.id),
    ]),
  );
}

export function assertCanSetVerdict(bench: EvalBench): void {
  assertBenchNotArchived(bench);
  if (bench.status !== 'completed') {
    throw new EvalInvalidState('bench_not_completed', {
      benchId: bench.id,
      status: bench.status,
    });
  }
}

export function assertVerdictValid(
  verdict: EvalVerdictDraft,
  participantIds: readonly string[],
  latestRunsByParticipant: ReadonlyMap<string, EvalRun | null>,
): void {
  if (verdict.notes.length > EVAL_MAX_NOTES_CHARS) {
    throw new EvalValidation('verdict_notes_too_long', { limit: EVAL_MAX_NOTES_CHARS });
  }
  if (verdict.outcome === 'winner') {
    if (verdict.winnerParticipantId === null) {
      throw new EvalVerdictInvalid('verdict_winner_required');
    }
    if (!participantIds.includes(verdict.winnerParticipantId)) {
      throw new EvalVerdictInvalid('verdict_winner_not_participant', {
        participantId: verdict.winnerParticipantId,
      });
    }
    const run = latestRunsByParticipant.get(verdict.winnerParticipantId) ?? null;
    if (run === null || run.status !== 'completed') {
      throw new EvalVerdictInvalid('verdict_winner_not_completed', {
        participantId: verdict.winnerParticipantId,
        status: run?.status ?? null,
      });
    }
    return;
  }
  if (verdict.winnerParticipantId !== null) {
    throw new EvalVerdictInvalid('verdict_winner_not_allowed', { outcome: verdict.outcome });
  }
}

export function deriveBenchStatus(
  participants: readonly EvalParticipant[],
  runs: readonly EvalRun[],
): EvalBenchStatus {
  if (runs.some((run) => isEvalRunActive(run.status) || isEvalRunQueued(run.status))) {
    return 'running';
  }
  if (participants.length === 0) {
    return 'draft';
  }
  const participantIdsWithTerminalRuns = new Set(
    runs.filter((run) => isEvalRunTerminal(run.status)).map((run) => run.participantId),
  );
  return participants.every((participant) => participantIdsWithTerminalRuns.has(participant.id))
    ? 'completed'
    : 'draft';
}

export function assertCanUpdateBench(
  bench: EvalBench,
  runCount: number,
  input: { title?: string; prompt?: string },
): void {
  assertBenchNotArchived(bench);
  assertBenchNotRunning(bench);
  if (input.prompt === undefined) {
    return;
  }
  if (bench.suite !== null) {
    throw new EvalValidation('suite_prompt_immutable', { benchId: bench.id });
  }
  if (bench.status !== 'draft' || runCount !== 0) {
    throw new EvalInvalidState('prompt_edit_locked', {
      benchId: bench.id,
      status: bench.status,
      runCount,
    });
  }
}

export function assertCanResetBench(bench: EvalBench): void {
  assertBenchNotArchived(bench);
  assertBenchNotRunning(bench);
}

export function assertCanDeleteBench(bench: EvalBench): void {
  assertBenchNotRunning(bench);
}
