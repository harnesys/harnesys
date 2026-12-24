import { EVAL_DEFAULT_CASE_ID, resolveEvalCaseTurns } from '@harnesys/contracts';
import type {
  CancelEvalQueuedRunsFilter,
  DispatchedEvalRun,
  DispatchQueuedEvalRunInput,
  EvalBench,
  EvalExperimentCostSummary,
  EvalQueuedCancelCode,
} from '../../domain/eval/eval-bench.ts';
import type { EvalEventFrame, EvalStreamEvent } from '../../domain/eval/eval-events.ts';
import { type OrgExecutor, readExecutorFor, writeExecutorFor } from '../org-sqlite/org-executor.ts';
import { appendEventWithinTx } from './eval-bench.store.events.ts';
import { runRowToRecord } from './eval-bench.store.mapping.ts';
import {
  type EvalStoreDeps,
  loadBenchRecord,
  loadParticipants,
  recomputeBenchStatus,
} from './eval-bench.store.queries.ts';
import {
  casesOfBench,
  findCaseOfBench,
  queuedCancelMessage,
} from './eval-bench.store.trial-shared.ts';

interface QueuedCandidate {
  id: string;
  participantId: string;
  trialId: string;
  prompt: string;
  caseId: string;
  repeatIndex: number;
  createdAt: string;
  position: number;
  caseOrder: number;
}

function compareQueuedCandidates(left: QueuedCandidate, right: QueuedCandidate): number {
  if (left.position !== right.position) {
    return left.position - right.position;
  }
  if (left.caseOrder !== right.caseOrder) {
    return left.caseOrder - right.caseOrder;
  }
  if (left.repeatIndex !== right.repeatIndex) {
    return left.repeatIndex - right.repeatIndex;
  }
  if (left.createdAt !== right.createdAt) {
    return left.createdAt < right.createdAt ? -1 : 1;
  }
  return left.id < right.id ? -1 : 1;
}

export async function dispatchQueuedEvalRun(
  deps: EvalStoreDeps,
  orgId: string,
  benchId: string,
  input: DispatchQueuedEvalRunInput,
): Promise<DispatchedEvalRun | null> {
  if (!Number.isFinite(input.maxConcurrency) || input.maxConcurrency < 1) {
    return null;
  }
  return await deps.transactions.runInTransaction(
    orgId,
    () => dispatchQueuedRunWithin(deps, orgId, benchId, input),
    'eval dispatch queued run',
  );
}

async function dispatchQueuedRunWithin(
  deps: EvalStoreDeps,
  orgId: string,
  benchId: string,
  input: DispatchQueuedEvalRunInput,
): Promise<DispatchedEvalRun | null> {
  const session = await deps.provider.openOrg(orgId);
  const executor = writeExecutorFor(orgId);
  await deps.lockBench(executor, session, orgId, benchId);
  const bench = await loadBenchRecord(executor, orgId, benchId);
  const activeRows = await executor
    .selectFrom('eval_runs')
    .select(['id', 'participant_id'])
    .where('org_id', '=', orgId)
    .where('bench_id', '=', benchId)
    .where('status', 'in', ['pending', 'running'])
    .execute();
  if (activeRows.length >= Math.floor(input.maxConcurrency)) {
    return null;
  }
  const activeParticipants = new Set(activeRows.map((row) => row.participant_id));
  const candidate = await pickQueuedCandidate(executor, orgId, benchId, bench, activeParticipants);
  if (candidate === null) {
    return null;
  }
  const transitioned = await transitionQueuedRunToPending(executor, orgId, benchId, candidate.id);
  if (!transitioned) {
    return null;
  }
  await recomputeBenchStatus(executor, orgId, bench, input.now);
  const pinnedCase = findCaseOfBench(bench, candidate.caseId);
  return {
    runId: candidate.id,
    trialId: candidate.trialId,
    prompt: candidate.prompt,
    turns: pinnedCase?.turns ?? resolveEvalCaseTurns({ prompt: candidate.prompt }),
    caseId: candidate.caseId,
    repeatIndex: candidate.repeatIndex,
    workspace: pinnedCase?.workspace ?? { kind: 'none' },
    limits: pinnedCase?.limits ?? null,
  };
}

async function pickQueuedCandidate(
  executor: OrgExecutor,
  orgId: string,
  benchId: string,
  bench: EvalBench,
  activeParticipants: ReadonlySet<string>,
): Promise<QueuedCandidate | null> {
  const queuedRows = await executor
    .selectFrom('eval_runs')
    .selectAll()
    .where('org_id', '=', orgId)
    .where('bench_id', '=', benchId)
    .where('status', '=', 'queued')
    .execute();
  if (queuedRows.length === 0) {
    return null;
  }
  const participants = await loadParticipants(executor, orgId, benchId);
  const positionById = new Map(participants.map((item, index) => [item.id, index] as const));
  const cases = casesOfBench(bench);
  const caseOrder = new Map(cases.map((item, index) => [item.id, index] as const));
  const candidates: QueuedCandidate[] = [];
  for (const row of queuedRows) {
    if (row.trial_id === null || activeParticipants.has(row.participant_id)) {
      continue;
    }
    const position = positionById.get(row.participant_id);
    if (position === undefined) {
      continue;
    }
    const caseId = row.case_id ?? EVAL_DEFAULT_CASE_ID;
    candidates.push({
      id: row.id,
      participantId: row.participant_id,
      trialId: row.trial_id,
      prompt: row.prompt,
      caseId,
      repeatIndex: row.repeat_index ?? 1,
      createdAt: row.created_at,
      position,
      caseOrder: caseOrder.get(caseId) ?? Number.MAX_SAFE_INTEGER,
    });
  }
  candidates.sort(compareQueuedCandidates);
  return candidates[0] ?? null;
}

async function transitionQueuedRunToPending(
  executor: OrgExecutor,
  orgId: string,
  benchId: string,
  runId: string,
): Promise<boolean> {
  const updated = await executor
    .updateTable('eval_runs')
    .set({ status: 'pending' })
    .where('org_id', '=', orgId)
    .where('bench_id', '=', benchId)
    .where('id', '=', runId)
    .where('status', '=', 'queued')
    .returning('id')
    .executeTakeFirst();
  return updated !== undefined;
}

export interface CancelQueuedRunsOutcome {
  count: number;
  frames: EvalEventFrame[];
}

function queuedCancelEvent(code: EvalQueuedCancelCode): EvalStreamEvent {
  if (code === 'budget_exceeded') {
    return { type: 'run.cancelled', reason: 'budget_exceeded' };
  }
  if (code === 'server_restarted') {
    return { type: 'run.cancelled', reason: 'server_restarted' };
  }
  return { type: 'run.cancelled', reason: 'user_cancel' };
}

export async function cancelEvalQueuedRuns(
  deps: EvalStoreDeps,
  orgId: string,
  benchId: string,
  filter: CancelEvalQueuedRunsFilter | null,
  code: EvalQueuedCancelCode,
): Promise<CancelQueuedRunsOutcome> {
  return await deps.transactions.runInTransaction(
    orgId,
    async () => {
      const session = await deps.provider.openOrg(orgId);
      const executor = writeExecutorFor(orgId);
      await deps.lockBench(executor, session, orgId, benchId);
      const bench = await loadBenchRecord(executor, orgId, benchId);
      const now = new Date().toISOString();
      let query = executor
        .updateTable('eval_runs')
        .set({
          status: 'cancelled',
          ended_at: now,
          wall_time_ms: 0,
          final_text: null,
          error_code: code,
          error_message: queuedCancelMessage(code),
        })
        .where('org_id', '=', orgId)
        .where('bench_id', '=', benchId)
        .where('status', '=', 'queued');
      if (filter?.participantId !== undefined) {
        query = query.where('participant_id', '=', filter.participantId);
      }
      if (filter?.trialId !== undefined) {
        query = query.where('trial_id', '=', filter.trialId);
      }
      const rows = await query.returningAll().execute();
      rows.sort((left, right) => {
        if (left.id === right.id) {
          return 0;
        }
        return left.id < right.id ? -1 : 1;
      });
      const frames: EvalEventFrame[] = [];
      for (const row of rows) {
        const run = runRowToRecord(row);
        const frame = await appendEventWithinTx(executor, orgId, benchId, {
          run,
          event: queuedCancelEvent(code),
          at: now,
          stats: { ...run.stats, wallTimeMs: 0 },
        });
        frames.push(frame);
      }
      if (rows.length > 0) {
        await recomputeBenchStatus(executor, orgId, bench, now);
      }
      return { count: rows.length, frames };
    },
    'eval cancel queued runs',
  );
}

export async function summarizeEvalExperimentCost(
  deps: EvalStoreDeps,
  orgId: string,
  benchId: string,
): Promise<EvalExperimentCostSummary> {
  const session = await deps.provider.openOrg(orgId);
  const rows = await readExecutorFor(orgId, session)
    .selectFrom('eval_runs')
    .select(['cost_usd', 'cost_basis'])
    .where('org_id', '=', orgId)
    .where('bench_id', '=', benchId)
    .where('status', 'in', ['completed', 'failed', 'cancelled', 'timed_out'])
    .execute();
  let knownCostUsd = 0;
  let hasUnavailableCost = false;
  for (const row of rows) {
    if (
      (row.cost_basis === 'actual' || row.cost_basis === 'notional') &&
      typeof row.cost_usd === 'number' &&
      Number.isFinite(row.cost_usd)
    ) {
      knownCostUsd += row.cost_usd;
    } else {
      hasUnavailableCost = true;
    }
  }
  return { knownCostUsd, hasUnavailableCost };
}
