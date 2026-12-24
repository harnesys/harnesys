import { randomUUID } from 'node:crypto';
import { EvalInvalidState, EvalParticipantNotFound } from '../../domain/eval/eval.error.ts';
import type {
  AllocateEvalTrialAttemptResult,
  CreateEvalExperimentPlanInput,
  CreateEvalExperimentPlanResult,
  EvalBench,
  EvalExperimentPlanCase,
  EvalParticipant,
  EvalRun,
  EvalTrialRecord,
} from '../../domain/eval/eval-bench.ts';
import { assertExperimentPlanCaps } from '../../domain/eval/eval-lab-policy.ts';
import { assertCanRetryTrial, latestRunOfTrial } from '../../domain/eval/eval-policy.ts';
import { evalCasePromptText } from '../../domain/eval/eval-suite.ts';
import { type OrgExecutor, readExecutorFor, writeExecutorFor } from '../org-sqlite/org-executor.ts';
import { evalVerdictNeedsReset, resetEvalVerdict } from './eval-bench.store.bench.ts';
import {
  assertRetryBudgetWithinTx,
  type ExperimentClock,
  ensureExperimentClock,
} from './eval-bench.store.budget.ts';
import {
  type EvalStoreDeps,
  findActiveRunForParticipant,
  loadBenchRecord,
  loadParticipants,
  loadRequiredBenchAggregate,
  loadRuns,
  recomputeBenchStatus,
} from './eval-bench.store.queries.ts';
import {
  insertRunOrConflict,
  insertTrialOrConflict,
  loadTrialRows,
  maxAttemptsByParticipant,
  promptForTrial,
  trialRowToRecord,
} from './eval-bench.store.trial-shared.ts';

function trialKey(participantId: string, caseId: string, repeatIndex: number): string {
  return `${participantId}\u0000${caseId}\u0000${repeatIndex}`;
}

export async function getEvalTrials(
  deps: EvalStoreDeps,
  orgId: string,
  benchId: string,
): Promise<EvalTrialRecord[]> {
  const session = await deps.provider.openOrg(orgId);
  return await loadTrialRows(readExecutorFor(orgId, session), orgId, benchId);
}

interface PlanContext {
  orgId: string;
  benchId: string;
  now: string;
  bench: EvalBench;
  runs: EvalRun[];
  runCount: number;
  clock: ExperimentClock | null;
  trialByKey: Map<string, EvalTrialRecord>;
  trialIdsWithRuns: Set<string>;
  maxAttempt: Map<string, number>;
  rerun: boolean;
}

export async function createEvalExperimentPlan(
  deps: EvalStoreDeps,
  orgId: string,
  benchId: string,
  input: CreateEvalExperimentPlanInput,
): Promise<CreateEvalExperimentPlanResult> {
  return await deps.transactions.runInTransaction(
    orgId,
    () => createExperimentPlanWithin(deps, orgId, benchId, input),
    'eval create experiment plan',
  );
}

async function createExperimentPlanWithin(
  deps: EvalStoreDeps,
  orgId: string,
  benchId: string,
  input: CreateEvalExperimentPlanInput,
): Promise<CreateEvalExperimentPlanResult> {
  const session = await deps.provider.openOrg(orgId);
  const executor = writeExecutorFor(orgId);
  await deps.lockBench(executor, session, orgId, benchId);
  const bench = await loadBenchRecord(executor, orgId, benchId);
  const participants = await loadParticipants(executor, orgId, benchId);
  const targets = selectPlanParticipants(participants, input.participantIds);
  if (targets.length === 0) {
    return { runIds: [] };
  }
  assertExperimentPlanCaps({
    caseCount: input.cases.length,
    repeatCount: input.repeatCount,
    participantCount: targets.length,
    options: bench.options,
    budget: bench.budget,
  });
  const trials = await loadTrialRows(executor, orgId, benchId);
  const runs = await loadRuns(executor, orgId, benchId);
  const context: PlanContext = {
    orgId,
    benchId,
    now: input.now,
    bench,
    runs,
    runCount: runs.length,
    clock: null,
    trialByKey: new Map(
      trials.map((trial) => [
        trialKey(trial.participantId, trial.caseId, trial.repeatIndex),
        trial,
      ]),
    ),
    trialIdsWithRuns: new Set(
      runs.filter((run) => run.trialId !== null).map((run) => run.trialId as string),
    ),
    maxAttempt: maxAttemptsByParticipant(runs),
    rerun: input.rerun === true,
  };
  const runIds: string[] = [];
  for (const participant of targets) {
    for (const caseItem of input.cases) {
      for (let repeatIndex = 1; repeatIndex <= input.repeatCount; repeatIndex += 1) {
        const runId = await planTrialRun(executor, context, participant.id, caseItem, repeatIndex);
        if (runId !== null) {
          runIds.push(runId);
        }
      }
    }
  }
  if (runIds.length > 0 && evalVerdictNeedsReset(bench.verdict)) {
    await resetEvalVerdict(executor, orgId, benchId, input.now);
  }
  await recomputeBenchStatus(executor, orgId, bench, input.now);
  return { runIds };
}

function selectPlanParticipants(
  participants: EvalParticipant[],
  participantIds: readonly string[] | undefined,
): EvalParticipant[] {
  if (participantIds === undefined) {
    return participants;
  }
  const byId = new Map(participants.map((item) => [item.id, item] as const));
  return participantIds.map((participantId) => {
    const participant = byId.get(participantId);
    if (participant === undefined) {
      throw new EvalParticipantNotFound(participantId);
    }
    return participant;
  });
}

async function planTrialRun(
  executor: OrgExecutor,
  context: PlanContext,
  participantId: string,
  caseItem: EvalExperimentPlanCase,
  repeatIndex: number,
): Promise<string | null> {
  const key = trialKey(participantId, caseItem.id, repeatIndex);
  let trial = context.trialByKey.get(key);
  if (trial !== undefined && context.trialIdsWithRuns.has(trial.id) && !context.rerun) {
    return null;
  }
  if (trial === undefined) {
    trial = await createTrialRow(executor, context, participantId, caseItem.id, repeatIndex);
    context.trialByKey.set(key, trial);
  }
  const attempt = (context.maxAttempt.get(participantId) ?? 0) + 1;
  context.maxAttempt.set(participantId, attempt);
  context.clock ??= await ensureExperimentClock(
    executor,
    context.orgId,
    context.bench,
    context.now,
  );
  assertRetryBudgetWithinTx({
    runCount: context.runCount,
    bench: context.bench,
    runs: context.runs,
    clock: context.clock,
    now: context.now,
  });
  context.runCount += 1;
  const runId = randomUUID();
  await insertRunOrConflict(executor, {
    id: runId,
    orgId: context.orgId,
    benchId: context.benchId,
    participantId,
    attempt,
    prompt: evalCasePromptText(caseItem),
    createdAt: context.now,
    trialId: trial.id,
    caseId: trial.caseId,
    repeatIndex: trial.repeatIndex,
    status: 'queued',
  });
  context.trialIdsWithRuns.add(trial.id);
  return runId;
}

async function createTrialRow(
  executor: OrgExecutor,
  context: PlanContext,
  participantId: string,
  caseId: string,
  repeatIndex: number,
): Promise<EvalTrialRecord> {
  const trial: EvalTrialRecord = {
    orgId: context.orgId,
    id: randomUUID(),
    benchId: context.benchId,
    participantId,
    caseId,
    repeatIndex,
    createdAt: context.now,
  };
  await insertTrialOrConflict(executor, {
    org_id: trial.orgId,
    id: trial.id,
    bench_id: trial.benchId,
    participant_id: trial.participantId,
    case_id: trial.caseId,
    repeat_index: trial.repeatIndex,
    created_at: trial.createdAt,
  });
  return trial;
}

export async function allocateEvalTrialAttempt(
  deps: EvalStoreDeps,
  orgId: string,
  benchId: string,
  trialId: string,
): Promise<AllocateEvalTrialAttemptResult> {
  return await deps.transactions.runInTransaction(
    orgId,
    async () => {
      const session = await deps.provider.openOrg(orgId);
      const executor = writeExecutorFor(orgId);
      await deps.lockBench(executor, session, orgId, benchId);
      const bench = await loadBenchRecord(executor, orgId, benchId);
      const participants = await loadParticipants(executor, orgId, benchId);
      const trialRow = await executor
        .selectFrom('eval_trials')
        .selectAll()
        .where('org_id', '=', orgId)
        .where('bench_id', '=', benchId)
        .where('id', '=', trialId)
        .executeTakeFirst();
      if (trialRow === undefined) {
        throw new EvalInvalidState('trial_not_found', { benchId, trialId });
      }
      const trial = trialRowToRecord(trialRow);
      if (!participants.some((item) => item.id === trial.participantId)) {
        throw new EvalParticipantNotFound(trial.participantId);
      }
      const activeRun = await findActiveRunForParticipant(
        executor,
        orgId,
        benchId,
        trial.participantId,
      );
      if (activeRun !== null) {
        throw new EvalInvalidState('run_active', {
          runId: activeRun.id,
          status: activeRun.status,
        });
      }
      const runs = await loadRuns(executor, orgId, benchId);
      assertCanRetryTrial(bench, latestRunOfTrial(runs, trialId));
      const prompt = promptForTrial(bench, trial.caseId);
      const attempt = maxAttemptsByParticipant(runs).get(trial.participantId) ?? 0;
      const runId = randomUUID();
      const now = new Date().toISOString();
      const clock = await ensureExperimentClock(executor, orgId, bench, now);
      assertRetryBudgetWithinTx({ runCount: runs.length, bench, runs, clock, now });
      await insertRunOrConflict(executor, {
        id: runId,
        orgId,
        benchId,
        participantId: trial.participantId,
        attempt: attempt + 1,
        prompt,
        createdAt: now,
        trialId: trial.id,
        caseId: trial.caseId,
        repeatIndex: trial.repeatIndex,
        status: 'queued',
      });
      if (evalVerdictNeedsReset(bench.verdict)) {
        await resetEvalVerdict(executor, orgId, benchId, now);
      }
      await recomputeBenchStatus(executor, orgId, bench, now);
      const snapshot = await loadRequiredBenchAggregate(executor, orgId, benchId);
      return { snapshot, runId };
    },
    'eval allocate trial attempt',
  );
}
