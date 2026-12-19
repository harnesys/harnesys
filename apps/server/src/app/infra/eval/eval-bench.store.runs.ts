import { randomUUID } from 'node:crypto';
import { EVAL_DEFAULT_CASE_ID } from '@harnesys/contracts';
import { EvalInvalidState, EvalParticipantNotFound } from '../../domain/eval/eval.error.ts';
import type {
  AllocateEvalAttemptResult,
  EvalRun,
  EvalTrialRecord,
  SettleEvalRunResult,
} from '../../domain/eval/eval-bench.ts';
import type { EvalRunSettlement } from '../../domain/eval/eval-events.ts';
import { assertCanRetryParticipant } from '../../domain/eval/eval-policy.ts';
import type { EvalRunLink } from '../../domain/eval/eval-runner.port.ts';
import type { OrgExecutor } from '../org-sqlite/org-executor.ts';
import { writeExecutorFor } from '../org-sqlite/org-executor.ts';
import { isUniqueViolation } from '../persistence/db-constraint.ts';
import { evalVerdictNeedsReset, resetEvalVerdict } from './eval-bench.store.bench.ts';
import { assertRetryBudgetWithinTx, ensureExperimentClock } from './eval-bench.store.budget.ts';
import { runRowToRecord } from './eval-bench.store.mapping.ts';
import {
  benchIdForRun,
  type EvalStoreDeps,
  findActiveRunForParticipant,
  type InsertPendingEvalRunInput,
  insertPendingEvalRun,
  loadBenchRecord,
  loadLatestRunForParticipant,
  loadParticipants,
  loadRequiredBenchAggregate,
  loadRuns,
  recomputeBenchStatus,
} from './eval-bench.store.queries.ts';
import {
  insertTrialOrConflict,
  loadTrialRows,
  promptForTrial,
} from './eval-bench.store.trial-shared.ts';

export async function allocateEvalAttempt(
  deps: EvalStoreDeps,
  orgId: string,
  benchId: string,
  participantId: string,
): Promise<AllocateEvalAttemptResult> {
  return await deps.transactions.runInTransaction(
    orgId,
    async () => {
      const session = await deps.provider.openOrg(orgId);
      const executor = writeExecutorFor(orgId);
      await deps.lockBench(executor, session, orgId, benchId);
      const bench = await loadBenchRecord(executor, orgId, benchId);
      const participants = await loadParticipants(executor, orgId, benchId);
      if (!participants.some((item) => item.id === participantId)) {
        throw new EvalParticipantNotFound(participantId);
      }
      const activeRun = await findActiveRunForParticipant(executor, orgId, benchId, participantId);
      if (activeRun !== null) {
        throw new EvalInvalidState('run_active', { runId: activeRun.id, status: activeRun.status });
      }
      const latestRun = await loadLatestRunForParticipant(executor, orgId, benchId, participantId);
      assertCanRetryParticipant(bench, latestRun);
      const now = new Date().toISOString();
      const runs = await loadRuns(executor, orgId, benchId);
      const clock = await ensureExperimentClock(executor, orgId, bench, now);
      assertRetryBudgetWithinTx({ runCount: runs.length, bench, runs, clock, now });
      const trial = await ensureImplicitTrial(executor, orgId, benchId, participantId, now);
      const runId = randomUUID();
      await insertRunOrConflict(executor, {
        id: runId,
        orgId,
        benchId,
        participantId,
        attempt: (latestRun?.attempt ?? 0) + 1,
        prompt: promptForTrial(bench, trial.caseId),
        createdAt: now,
        trialId: trial.id,
        caseId: trial.caseId,
        repeatIndex: trial.repeatIndex,
      });
      if (evalVerdictNeedsReset(bench.verdict)) {
        await resetEvalVerdict(executor, orgId, benchId, now);
      }
      await recomputeBenchStatus(executor, orgId, bench, now);
      const snapshot = await loadRequiredBenchAggregate(executor, orgId, benchId);
      return { snapshot, runId };
    },
    'eval allocate attempt',
  );
}

export async function claimEvalRun(
  deps: EvalStoreDeps,
  orgId: string,
  runId: string,
  startedAt: string,
): Promise<EvalRun | null> {
  return await deps.transactions.runInTransaction(
    orgId,
    async () => {
      const session = await deps.provider.openOrg(orgId);
      const executor = writeExecutorFor(orgId);
      const benchId = await benchIdForRun(executor, orgId, runId);
      if (benchId === null) {
        return null;
      }
      if (!(await deps.lockBench(executor, session, orgId, benchId))) {
        return null;
      }
      const row = await executor
        .updateTable('eval_runs')
        .set({ status: 'running', started_at: startedAt })
        .where('org_id', '=', orgId)
        .where('id', '=', runId)
        .where('status', '=', 'pending')
        .returningAll()
        .executeTakeFirst();
      if (row === undefined) {
        return null;
      }
      const bench = await loadBenchRecord(executor, orgId, benchId);
      await recomputeBenchStatus(executor, orgId, bench, startedAt);
      return runRowToRecord(row);
    },
    'eval claim run',
  );
}

export async function linkEvalRun(
  deps: EvalStoreDeps,
  orgId: string,
  runId: string,
  link: EvalRunLink,
): Promise<string | null> {
  return await deps.transactions.runInTransaction(
    orgId,
    async () => {
      const session = await deps.provider.openOrg(orgId);
      const executor = writeExecutorFor(orgId);
      const benchId = await benchIdForRun(executor, orgId, runId);
      if (benchId === null) {
        return null;
      }
      if (!(await deps.lockBench(executor, session, orgId, benchId))) {
        return null;
      }
      await executor
        .updateTable('eval_runs')
        .set({ thread_id: link.threadId, thread_run_id: link.threadRunId })
        .where('org_id', '=', orgId)
        .where('id', '=', runId)
        .execute();
      return benchId;
    },
    'eval link run',
  );
}

export async function settleEvalRun(
  deps: EvalStoreDeps,
  orgId: string,
  runId: string,
  settlement: EvalRunSettlement,
): Promise<SettleEvalRunResult | null> {
  return await deps.transactions.runInTransaction(
    orgId,
    async () => {
      const session = await deps.provider.openOrg(orgId);
      const executor = writeExecutorFor(orgId);
      const benchId = await benchIdForRun(executor, orgId, runId);
      if (benchId === null) {
        return null;
      }
      if (!(await deps.lockBench(executor, session, orgId, benchId))) {
        return null;
      }
      const row = await executor
        .updateTable('eval_runs')
        .set({
          status: settlement.status,
          ended_at: settlement.endedAt,
          wall_time_ms: settlement.wallTimeMs,
          steps: settlement.stats.steps,
          tool_calls: settlement.stats.toolCalls,
          tool_errors: settlement.stats.toolErrors,
          input_tokens: settlement.stats.inputTokens,
          output_tokens: settlement.stats.outputTokens,
          cache_read_tokens: settlement.stats.cacheReadTokens,
          cache_write_tokens: settlement.stats.cacheWriteTokens,
          reasoning_tokens: settlement.stats.reasoningTokens,
          cost_usd: settlement.stats.costUsd,
          cost_basis: settlement.stats.costBasis,
          final_text: settlement.finalText,
          error_code: settlement.error?.code ?? null,
          error_message: settlement.error?.message ?? null,
          thread_id: settlement.threadId,
          thread_run_id: settlement.threadRunId,
        })
        .where('org_id', '=', orgId)
        .where('id', '=', runId)
        .where('status', 'in', ['pending', 'running'])
        .returningAll()
        .executeTakeFirst();
      if (row === undefined) {
        return null;
      }
      const bench = await loadBenchRecord(executor, orgId, benchId);
      const benchStatus = await recomputeBenchStatus(executor, orgId, bench, settlement.endedAt);
      return { run: runRowToRecord(row), benchStatus };
    },
    'eval settle run',
  );
}

async function ensureImplicitTrial(
  executor: OrgExecutor,
  orgId: string,
  benchId: string,
  participantId: string,
  now: string,
): Promise<EvalTrialRecord> {
  const trials = await loadTrialRows(executor, orgId, benchId);
  const existing = trials.find(
    (trial) =>
      trial.participantId === participantId &&
      trial.caseId === EVAL_DEFAULT_CASE_ID &&
      trial.repeatIndex === 1,
  );
  if (existing !== undefined) {
    return existing;
  }
  const trial: EvalTrialRecord = {
    orgId,
    id: randomUUID(),
    benchId,
    participantId,
    caseId: EVAL_DEFAULT_CASE_ID,
    repeatIndex: 1,
    createdAt: now,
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

async function insertRunOrConflict(
  executor: OrgExecutor,
  input: InsertPendingEvalRunInput,
): Promise<void> {
  try {
    await insertPendingEvalRun(executor, input);
  } catch (error) {
    if (isUniqueViolation(error)) {
      throw new EvalInvalidState('run_allocation_conflict', {
        benchId: input.benchId,
        participantId: input.participantId,
      });
    }
    throw error;
  }
}
