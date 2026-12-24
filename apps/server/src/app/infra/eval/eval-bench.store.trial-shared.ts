import {
  EVAL_DEFAULT_CASE_ID,
  type EvalCase,
  type EvalTurn,
  resolveEvalCaseTurns,
} from '@harnesys/contracts';
import type { Selectable } from 'kysely';
import { EvalInvalidState, EvalValidation } from '../../domain/eval/eval.error.ts';
import type {
  EvalBench,
  EvalCaseLimits,
  EvalCaseWorkspace,
  EvalQueuedCancelCode,
  EvalRun,
  EvalTrialRecord,
} from '../../domain/eval/eval-bench.ts';
import { promptTextOfEvalTurns } from '../../domain/eval/eval-suite.ts';
import type { OrgExecutor } from '../org-sqlite/org-executor.ts';
import { isUniqueViolation } from '../persistence/db-constraint.ts';
import type { EvalTrialsTable } from '../persistence/schema/org-db.eval-lab.ts';
import {
  type InsertPendingEvalRunInput,
  insertPendingEvalRun,
} from './eval-bench.store.queries.ts';

export type TrialRow = Selectable<EvalTrialsTable>;

export interface PinnedCase {
  id: string;
  prompt: string;
  turns: EvalTurn[];
  workspace: EvalCaseWorkspace;
  limits: EvalCaseLimits | null;
}

function pinnedCaseOf(
  id: string,
  item: Pick<EvalCase, 'prompt' | 'turns'>,
  workspace: EvalCaseWorkspace,
  limits: EvalCaseLimits | null,
): PinnedCase {
  const turns = resolveEvalCaseTurns(item);
  return {
    id,
    prompt: promptTextOfEvalTurns(turns),
    turns,
    workspace,
    limits,
  };
}

export function trialRowToRecord(row: TrialRow): EvalTrialRecord {
  return {
    orgId: row.org_id,
    id: row.id,
    benchId: row.bench_id,
    participantId: row.participant_id,
    caseId: row.case_id,
    repeatIndex: row.repeat_index,
    createdAt: row.created_at,
  };
}

export async function loadTrialRows(
  executor: OrgExecutor,
  orgId: string,
  benchId: string,
): Promise<EvalTrialRecord[]> {
  const rows = await executor
    .selectFrom('eval_trials')
    .selectAll()
    .where('org_id', '=', orgId)
    .where('bench_id', '=', benchId)
    .orderBy('created_at', 'asc')
    .orderBy('id', 'asc')
    .execute();
  return rows.map((row) => trialRowToRecord(row));
}

export function casesOfBench(bench: EvalBench): PinnedCase[] {
  if (bench.suite === null) {
    return [pinnedCaseOf(EVAL_DEFAULT_CASE_ID, { prompt: bench.prompt }, { kind: 'none' }, null)];
  }
  return bench.suite.definition.cases.map((item) =>
    pinnedCaseOf(item.id, item, item.workspace, item.limits ?? null),
  );
}

export function findCaseOfBench(bench: EvalBench, caseId: string): PinnedCase | null {
  return casesOfBench(bench).find((item) => item.id === caseId) ?? null;
}

export function promptForTrial(bench: EvalBench, caseId: string): string {
  if (bench.suite === null) {
    return bench.prompt;
  }
  const item = findCaseOfBench(bench, caseId);
  if (item === null) {
    throw new EvalValidation('case_snapshot_missing', { benchId: bench.id, caseId });
  }
  return item.prompt;
}

export function maxAttemptsByParticipant(runs: readonly EvalRun[]): Map<string, number> {
  const result = new Map<string, number>();
  for (const run of runs) {
    result.set(run.participantId, Math.max(result.get(run.participantId) ?? 0, run.attempt));
  }
  return result;
}

export async function insertRunOrConflict(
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

export async function insertTrialOrConflict(
  executor: OrgExecutor,
  values: TrialRow,
): Promise<void> {
  try {
    await executor.insertInto('eval_trials').values(values).execute();
  } catch (error) {
    if (isUniqueViolation(error)) {
      throw new EvalInvalidState('trial_conflict', {
        benchId: values.bench_id,
        participantId: values.participant_id,
        caseId: values.case_id,
        repeatIndex: values.repeat_index,
      });
    }
    throw error;
  }
}

export function queuedCancelMessage(code: EvalQueuedCancelCode): string {
  if (code === 'budget_exceeded') {
    return 'Experiment budget exceeded';
  }
  if (code === 'server_restarted') {
    return 'Server restarted while the run was queued';
  }
  return 'Run cancelled by user';
}
