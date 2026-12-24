import {
  EVAL_DEFAULT_CASE_ID,
  type EvalBenchSnapshot,
  type EvalExperimentView,
  type EvalIsolationKind,
  type EvalRunView,
  resolveEvalCaseTurns,
} from '@harnesys/contracts';
import {
  EvalBenchNotFound,
  EvalInvalidState,
  EvalParticipantNotFound,
} from '../../domain/eval/eval.error.ts';
import { evalParticipantIsolation } from '../../domain/eval/eval-aggregates.ts';
import type {
  EvalBench,
  EvalBenchAggregate,
  EvalParticipant,
  EvalRun,
} from '../../domain/eval/eval-bench.ts';
import { resolveEffectiveEvalMemoryPolicy } from '../../domain/eval/eval-memory-isolation.ts';
import type { EvalRepositoryPort } from '../../domain/eval/eval-repository.port.ts';
import type { EvalRunnerStartRequest } from '../../domain/eval/eval-runner.port.ts';
import {
  promptTextOfEvalTurns,
  resolveEffectiveSuiteCases,
  resolveEvalCaseTimeoutMs,
} from '../../domain/eval/eval-suite.ts';
import type { UserPrincipal } from '../../domain/identity/principal.ts';

export async function loadEvalAggregate(
  repository: EvalRepositoryPort,
  orgId: string,
  benchId: string,
): Promise<EvalBenchAggregate> {
  const aggregate = await repository.getBenchAggregate(orgId, benchId);
  if (aggregate === null) {
    throw new EvalBenchNotFound(benchId);
  }
  return aggregate;
}

export function requireEvalParticipant(
  aggregate: EvalBenchAggregate,
  participantId: string,
): EvalParticipant {
  const participant = aggregate.participants.find((item) => item.id === participantId);
  if (participant === undefined) {
    throw new EvalParticipantNotFound(participantId);
  }
  return participant;
}

export function toEvalRunView(run: EvalRun): EvalRunView {
  return {
    id: run.id,
    attempt: run.attempt,
    status: run.status,
    prompt: run.prompt,
    trialId: run.trialId ?? null,
    caseId: run.caseId ?? null,
    repeatIndex: run.repeatIndex ?? 1,
    startedAt: run.startedAt,
    endedAt: run.endedAt,
    wallTimeMs: run.wallTimeMs,
    stats: run.stats,
    finalText: run.finalText,
    error: run.error,
    threadId: run.threadId,
    threadRunId: run.threadRunId,
    createdAt: run.createdAt,
  };
}

export type EvalExperimentRunStartRequest = EvalRunnerStartRequest & {
  repeatIndex?: number;
  timeoutMs?: number;
};

export interface RunStartRequestOverrides {
  trialId?: string | null;
  caseId?: string | null;
  repeatIndex?: number;
}

function caseRequestDataOf(
  aggregate: EvalBenchAggregate,
  run: EvalRun,
  caseId: string | undefined,
): Pick<EvalExperimentRunStartRequest, 'prompt' | 'turns' | 'timeoutMs' | 'limits' | 'memory'> {
  const cases = resolveEffectiveSuiteCases(aggregate.bench.suite, aggregate.bench.prompt);
  const pinnedCase = cases.find((item) => item.id === (caseId ?? EVAL_DEFAULT_CASE_ID)) ?? null;
  const turns =
    pinnedCase === null
      ? resolveEvalCaseTurns({ prompt: run.prompt })
      : resolveEvalCaseTurns(pinnedCase);
  const prompt = turns.length > 0 ? promptTextOfEvalTurns(turns) : run.prompt;
  const limits = pinnedCase?.limits ?? undefined;
  const memory = resolveEffectiveEvalMemoryPolicy(aggregate.bench.suite, pinnedCase);
  const deadlineMs =
    aggregate.bench.deadlineAt === null ? null : Date.parse(aggregate.bench.deadlineAt);
  const remainingMs =
    deadlineMs !== null && Number.isFinite(deadlineMs) ? deadlineMs - Date.now() : null;
  return {
    prompt,
    turns,
    timeoutMs: resolveEvalCaseTimeoutMs(limits, remainingMs),
    memory,
    ...(limits === undefined ? {} : { limits }),
  };
}

export function runStartRequestOf(
  aggregate: EvalBenchAggregate,
  runId: string,
  principal: UserPrincipal,
  overrides?: RunStartRequestOverrides,
): EvalExperimentRunStartRequest {
  const run = aggregate.runs.find((item) => item.id === runId);
  if (run === undefined) {
    throw new EvalInvalidState('run_missing', { runId });
  }
  const participant = aggregate.participants.find((item) => item.id === run.participantId);
  if (participant === undefined) {
    throw new EvalInvalidState('participant_missing', { runId });
  }
  const trialId = overrides?.trialId ?? run.trialId ?? undefined;
  const caseId = overrides?.caseId ?? run.caseId ?? undefined;
  const repeatIndex = overrides?.repeatIndex ?? run.repeatIndex ?? 1;
  const external = participant.target.kind === 'external' ? participant.target : null;
  const caseData = caseRequestDataOf(aggregate, run, caseId);
  return {
    orgId: run.orgId,
    benchId: run.benchId,
    participantId: participant.id,
    runId: run.id,
    attempt: run.attempt,
    ...caseData,
    principal,
    target: participant.target,
    label: participant.label,
    benchTitle: aggregate.bench.title,
    ...(participant.target.kind === 'variant' ? { variantId: participant.target.variantId } : {}),
    ...(external?.model === undefined ? {} : { model: external.model }),
    ...(external?.effort === undefined ? {} : { effort: external.effort }),
    ...(external?.variant === undefined ? {} : { variant: external.variant }),
    ...(trialId === undefined ? {} : { trialId }),
    ...(caseId === undefined ? {} : { caseId }),
    repeatIndex,
  };
}

interface TrialState {
  latest: EvalRun;
}

function trialStatesForParticipant(
  participant: EvalParticipant,
  runs: readonly EvalRun[],
): TrialState[] {
  const byTrial = new Map<string, EvalRun[]>();
  for (const run of runs) {
    if (run.participantId !== participant.id) {
      continue;
    }
    const key = run.trialId ?? `legacy:${participant.id}`;
    const list = byTrial.get(key) ?? [];
    list.push(run);
    byTrial.set(key, list);
  }
  return [...byTrial.values()].map((attempts) => {
    const sorted = [...attempts].sort((left, right) => left.attempt - right.attempt);
    return { latest: sorted[sorted.length - 1] as EvalRun };
  });
}

export function isLabExperiment(
  bench: EvalBench,
  participants: readonly EvalParticipant[],
): boolean {
  if ((bench.repeatCount ?? 1) > 1 || (bench.suite ?? null) !== null) {
    return true;
  }
  return participants.some((participant) => participant.target.kind === 'variant');
}

interface ExperimentTotals {
  trialCount: number;
  completedTrialCount: number;
  runningTrialCount: number;
  queuedTrialCount: number;
  failedTrialCount: number;
}

function tallyTrialStatuses(trials: readonly TrialState[], totals: ExperimentTotals): number {
  let completed = 0;
  for (const trial of trials) {
    const status = trial.latest.status;
    if (status === 'completed') {
      completed += 1;
      totals.completedTrialCount += 1;
    } else if (status === 'failed' || status === 'timed_out' || status === 'cancelled') {
      totals.failedTrialCount += 1;
    } else if (status === 'pending' || status === 'running') {
      totals.runningTrialCount += 1;
    } else if (status === 'queued') {
      totals.queuedTrialCount += 1;
    }
  }
  totals.trialCount += trials.length;
  return completed;
}

interface ExperimentParticipantView {
  participantId: string;
  label: string;
  variantId: string | null;
  variantHash: string | null;
  isolation: EvalIsolationKind;
  trialCount: number;
  completedTrialCount: number;
  queuedRunCount: number;
  activeRunCount: number;
}

function experimentParticipantView(
  aggregate: EvalBenchAggregate,
  participant: EvalParticipant,
  totals: ExperimentTotals,
  variantIds: Set<string>,
): ExperimentParticipantView {
  const participantRuns = aggregate.runs.filter((run) => run.participantId === participant.id);
  const trials = trialStatesForParticipant(participant, aggregate.runs);
  const completed = tallyTrialStatuses(trials, totals);
  const variantId = participant.target.kind === 'variant' ? participant.target.variantId : null;
  if (variantId !== null) {
    variantIds.add(variantId);
  }
  return {
    participantId: participant.id,
    label: participant.label,
    variantId,
    variantHash: variantId === null ? null : (aggregate.variantHashes?.[variantId] ?? null),
    isolation: evalParticipantIsolation(participant),
    trialCount: trials.length,
    completedTrialCount: completed,
    queuedRunCount: participantRuns.filter((run) => run.status === 'queued').length,
    activeRunCount: participantRuns.filter(
      (run) => run.status === 'pending' || run.status === 'running',
    ).length,
  };
}

function experimentViewOf(aggregate: EvalBenchAggregate): EvalExperimentView | null {
  if (!isLabExperiment(aggregate.bench, aggregate.participants)) {
    return null;
  }
  const ordered = [...aggregate.participants].sort((left, right) => left.position - right.position);
  const variantIds = new Set<string>();
  const totals: ExperimentTotals = {
    trialCount: 0,
    completedTrialCount: 0,
    runningTrialCount: 0,
    queuedTrialCount: 0,
    failedTrialCount: 0,
  };
  const participants = ordered.map((participant) =>
    experimentParticipantView(aggregate, participant, totals, variantIds),
  );
  return {
    variantCount: variantIds.size,
    trialCount: totals.trialCount,
    completedTrialCount: totals.completedTrialCount,
    runningTrialCount: totals.runningTrialCount,
    queuedTrialCount: totals.queuedTrialCount,
    failedTrialCount: totals.failedTrialCount,
    participants,
  };
}

export function toEvalBenchSnapshot(aggregate: EvalBenchAggregate): EvalBenchSnapshot {
  const runsByParticipant = new Map<string, EvalRun[]>();
  for (const run of aggregate.runs) {
    const list = runsByParticipant.get(run.participantId) ?? [];
    list.push(run);
    runsByParticipant.set(run.participantId, list);
  }
  const participants = [...aggregate.participants]
    .sort((left, right) => left.position - right.position)
    .map((participant) => {
      const runs = [...(runsByParticipant.get(participant.id) ?? [])].sort(
        (left, right) => left.attempt - right.attempt,
      );
      const runViews = runs.map(toEvalRunView);
      return {
        id: participant.id,
        position: participant.position,
        target: participant.target,
        label: participant.label,
        createdAt: participant.createdAt,
        latestRun: runViews.at(-1) ?? null,
        runs: runViews,
      };
    });
  return {
    bench: aggregate.bench,
    participants,
    verdict: aggregate.bench.verdict,
    lastEventSeq: aggregate.lastEventSeq,
    experiment: experimentViewOf(aggregate),
  };
}
