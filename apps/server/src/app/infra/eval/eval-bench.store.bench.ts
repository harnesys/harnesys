import {
  EvalExperimentBudgetSchema,
  EvalExperimentOptionsSchema,
  EvalExperimentOriginSchema,
  EvalPinnedSuiteSchema,
  EvalRepeatCountSchema,
} from '@harnesys/contracts';
import { EvalValidation } from '../../domain/eval/eval.error.ts';
import type {
  CreateEvalBenchInput,
  EvalBenchAggregate,
  EvalVerdictInput,
  UpdateEvalBenchInput,
} from '../../domain/eval/eval-bench.ts';
import {
  assertCanDeleteBench,
  assertCanResetBench,
  assertCanSetVerdict,
  assertCanUpdateBench,
  assertVerdictValid,
  latestRunsByParticipant,
} from '../../domain/eval/eval-policy.ts';
import { type OrgExecutor, writeExecutorFor } from '../org-sqlite/org-executor.ts';
import {
  countRunsForBench,
  type EvalStoreDeps,
  loadBenchRecord,
  loadParticipants,
  loadRequiredBenchAggregate,
  loadRuns,
} from './eval-bench.store.queries.ts';

function validateCreateBenchInput(input: CreateEvalBenchInput): void {
  const repeat = EvalRepeatCountSchema.safeParse(input.repeatCount ?? 1);
  if (!repeat.success) {
    throw new EvalValidation('bench_repeat_invalid', { issues: repeat.error.issues });
  }
  if (input.suite !== undefined && input.suite !== null) {
    const suite = EvalPinnedSuiteSchema.safeParse(input.suite);
    if (!suite.success) {
      throw new EvalValidation('bench_suite_invalid', { issues: suite.error.issues });
    }
  }
  const options = EvalExperimentOptionsSchema.safeParse(input.options ?? {});
  if (!options.success) {
    throw new EvalValidation('bench_options_invalid', { issues: options.error.issues });
  }
  const budget = EvalExperimentBudgetSchema.safeParse(input.budget ?? {});
  if (!budget.success) {
    throw new EvalValidation('bench_budget_invalid', { issues: budget.error.issues });
  }
  if (input.origin !== undefined) {
    const origin = EvalExperimentOriginSchema.safeParse(input.origin);
    if (!origin.success) {
      throw new EvalValidation('bench_origin_invalid', { issues: origin.error.issues });
    }
  }
}

export async function createEvalBench(
  deps: EvalStoreDeps,
  orgId: string,
  input: CreateEvalBenchInput,
): Promise<EvalBenchAggregate> {
  validateCreateBenchInput(input);
  return await deps.transactions.runInTransaction(
    orgId,
    async () => {
      await deps.provider.openOrg(orgId);
      const executor = writeExecutorFor(orgId);
      await executor
        .insertInto('eval_benches')
        .values({
          org_id: orgId,
          id: input.id,
          title: input.title,
          prompt: input.prompt,
          status: 'draft',
          next_event_seq: 0,
          verdict_outcome: 'pending',
          verdict_winner_participant_id: null,
          verdict_notes: '',
          verdict_updated_at: null,
          created_by_user_id: input.createdByUserId,
          created_at: input.createdAt,
          updated_at: input.createdAt,
          completed_at: null,
          repeat_count: input.repeatCount ?? 1,
          suite_snapshot_json:
            input.suite === undefined || input.suite === null ? null : JSON.stringify(input.suite),
          options_json: JSON.stringify(input.options ?? {}),
          budget_json: JSON.stringify(input.budget ?? {}),
          origin_kind: input.origin?.kind ?? 'user',
          origin_agent_id: input.origin?.agentId ?? null,
          origin_thread_id: input.origin?.threadId ?? null,
          origin_run_id: input.origin?.runId ?? null,
          iteration_of_bench_id: input.iterationOfBenchId ?? null,
          started_at: null,
          deadline_at: null,
          cost_cap_unverified: 0,
          archived_at: null,
        })
        .execute();
      return await loadRequiredBenchAggregate(executor, orgId, input.id);
    },
    'eval create bench',
  );
}

export async function updateEvalBench(
  deps: EvalStoreDeps,
  orgId: string,
  benchId: string,
  input: UpdateEvalBenchInput,
): Promise<EvalBenchAggregate> {
  return await deps.transactions.runInTransaction(
    orgId,
    async () => {
      const session = await deps.provider.openOrg(orgId);
      const executor = writeExecutorFor(orgId);
      await deps.lockBench(executor, session, orgId, benchId);
      const bench = await loadBenchRecord(executor, orgId, benchId);
      const runCount = await countRunsForBench(executor, orgId, benchId);
      assertCanUpdateBench(bench, runCount, input);
      await executor
        .updateTable('eval_benches')
        .set({
          ...(input.title === undefined ? {} : { title: input.title }),
          ...(input.prompt === undefined ? {} : { prompt: input.prompt }),
          updated_at: input.updatedAt,
        })
        .where('org_id', '=', orgId)
        .where('id', '=', benchId)
        .execute();
      return await loadRequiredBenchAggregate(executor, orgId, benchId);
    },
    'eval update bench',
  );
}

export async function setEvalVerdict(
  deps: EvalStoreDeps,
  orgId: string,
  benchId: string,
  verdict: EvalVerdictInput,
): Promise<EvalBenchAggregate> {
  return await deps.transactions.runInTransaction(
    orgId,
    async () => {
      const session = await deps.provider.openOrg(orgId);
      const executor = writeExecutorFor(orgId);
      await deps.lockBench(executor, session, orgId, benchId);
      const bench = await loadBenchRecord(executor, orgId, benchId);
      assertCanSetVerdict(bench);
      const participants = await loadParticipants(executor, orgId, benchId);
      const runs = await loadRuns(executor, orgId, benchId);
      assertVerdictValid(
        verdict,
        participants.map((item) => item.id),
        latestRunsByParticipant(participants, runs),
      );
      await executor
        .updateTable('eval_benches')
        .set({
          verdict_outcome: verdict.outcome,
          verdict_winner_participant_id: verdict.winnerParticipantId,
          verdict_notes: verdict.notes,
          verdict_updated_at: verdict.updatedAt,
          updated_at: verdict.updatedAt,
        })
        .where('org_id', '=', orgId)
        .where('id', '=', benchId)
        .execute();
      return await loadRequiredBenchAggregate(executor, orgId, benchId);
    },
    'eval set verdict',
  );
}

export async function resetEvalBench(
  deps: EvalStoreDeps,
  orgId: string,
  benchId: string,
): Promise<EvalBenchAggregate> {
  const now = new Date().toISOString();
  return await deps.transactions.runInTransaction(
    orgId,
    async () => {
      const session = await deps.provider.openOrg(orgId);
      const executor = writeExecutorFor(orgId);
      await deps.lockBench(executor, session, orgId, benchId);
      const bench = await loadBenchRecord(executor, orgId, benchId);
      assertCanResetBench(bench);
      await executor
        .deleteFrom('eval_events')
        .where('org_id', '=', orgId)
        .where('bench_id', '=', benchId)
        .execute();
      await executor
        .deleteFrom('eval_scores')
        .where('org_id', '=', orgId)
        .where('bench_id', '=', benchId)
        .execute();
      await executor
        .deleteFrom('eval_trial_artifacts')
        .where('org_id', '=', orgId)
        .where('bench_id', '=', benchId)
        .execute();
      await executor
        .deleteFrom('eval_runs')
        .where('org_id', '=', orgId)
        .where('bench_id', '=', benchId)
        .execute();
      await executor
        .deleteFrom('eval_trials')
        .where('org_id', '=', orgId)
        .where('bench_id', '=', benchId)
        .execute();
      await executor
        .updateTable('eval_benches')
        .set({
          status: 'draft',
          completed_at: null,
          next_event_seq: 0,
          verdict_outcome: 'pending',
          verdict_winner_participant_id: null,
          verdict_updated_at: null,
          started_at: null,
          deadline_at: null,
          cost_cap_unverified: 0,
          updated_at: now,
        })
        .where('org_id', '=', orgId)
        .where('id', '=', benchId)
        .execute();
      return await loadRequiredBenchAggregate(executor, orgId, benchId);
    },
    'eval reset bench',
  );
}

export async function deleteEvalBench(
  deps: EvalStoreDeps,
  orgId: string,
  benchId: string,
): Promise<void> {
  await deps.transactions.runInTransaction(
    orgId,
    async () => {
      const session = await deps.provider.openOrg(orgId);
      const executor = writeExecutorFor(orgId);
      await deps.lockBench(executor, session, orgId, benchId);
      const bench = await loadBenchRecord(executor, orgId, benchId);
      assertCanDeleteBench(bench);
      await executor
        .deleteFrom('eval_events')
        .where('org_id', '=', orgId)
        .where('bench_id', '=', benchId)
        .execute();
      await executor
        .deleteFrom('eval_scores')
        .where('org_id', '=', orgId)
        .where('bench_id', '=', benchId)
        .execute();
      await executor
        .deleteFrom('eval_trial_artifacts')
        .where('org_id', '=', orgId)
        .where('bench_id', '=', benchId)
        .execute();
      await executor
        .deleteFrom('eval_runs')
        .where('org_id', '=', orgId)
        .where('bench_id', '=', benchId)
        .execute();
      await executor
        .deleteFrom('eval_trials')
        .where('org_id', '=', orgId)
        .where('bench_id', '=', benchId)
        .execute();
      await executor
        .deleteFrom('eval_participants')
        .where('org_id', '=', orgId)
        .where('bench_id', '=', benchId)
        .execute();
      await executor
        .deleteFrom('eval_benches')
        .where('org_id', '=', orgId)
        .where('id', '=', benchId)
        .execute();
    },
    'eval delete bench',
  );
}

export function evalVerdictNeedsReset(verdict: {
  outcome: string;
  winnerParticipantId: string | null;
  notes: string;
}): boolean {
  return (
    verdict.outcome !== 'pending' ||
    verdict.winnerParticipantId !== null ||
    verdict.notes.length > 0
  );
}

export function evalVerdictResetPatch(now: string) {
  return {
    verdict_outcome: 'pending' as const,
    verdict_winner_participant_id: null,
    verdict_notes: '',
    verdict_updated_at: null,
    updated_at: now,
  };
}

export async function resetEvalVerdict(
  executor: OrgExecutor,
  orgId: string,
  benchId: string,
  now: string,
): Promise<void> {
  await executor
    .updateTable('eval_benches')
    .set(evalVerdictResetPatch(now))
    .where('org_id', '=', orgId)
    .where('id', '=', benchId)
    .execute();
}
