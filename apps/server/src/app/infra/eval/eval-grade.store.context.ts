import { EvalBenchNotFound } from '../../domain/eval/eval.error.ts';
import { EvalGradeValidation } from '../../domain/eval/eval-lab.error.ts';
import type { OrgExecutor } from '../org-sqlite/org-executor.ts';
import { lockRow } from '../persistence/org-sql.ts';
import type { OrgSession } from '../persistence/persistence-provider.ts';

export interface GradeSubjectTrial {
  id: string;
  participantId: string;
  caseId: string;
  repeatIndex: number;
}

export interface GradeSubjectContext {
  trial: GradeSubjectTrial;
  suiteRaw: string | null;
}

export interface LoadGradeSubjectInput {
  orgId: string;
  benchId: string;
  trialId: string;
  runId: string;
  executor: OrgExecutor;
  session: OrgSession;
}

export async function loadGradeSubjectContext(
  input: LoadGradeSubjectInput,
): Promise<GradeSubjectContext> {
  const { orgId, benchId, trialId, runId, executor, session } = input;
  const bench = await lockRow(
    executor
      .selectFrom('eval_benches')
      .select(['id', 'suite_snapshot_json'])
      .where('org_id', '=', orgId)
      .where('id', '=', benchId),
    session,
  ).executeTakeFirst();
  if (bench === undefined) {
    throw new EvalBenchNotFound(benchId);
  }
  const trial = await executor
    .selectFrom('eval_trials')
    .select(['id', 'participant_id', 'case_id', 'repeat_index'])
    .where('org_id', '=', orgId)
    .where('bench_id', '=', benchId)
    .where('id', '=', trialId)
    .executeTakeFirst();
  if (trial === undefined) {
    throw new EvalGradeValidation('trial_not_found', { trialId, benchId });
  }
  const run = await executor
    .selectFrom('eval_runs')
    .select(['id', 'bench_id', 'trial_id', 'participant_id'])
    .where('org_id', '=', orgId)
    .where('id', '=', runId)
    .executeTakeFirst();
  if (run === undefined || run.bench_id !== benchId) {
    throw new EvalGradeValidation('run_not_found', { runId, benchId });
  }
  if (run.trial_id !== null && run.trial_id !== trialId) {
    throw new EvalGradeValidation('run_trial_mismatch', { runId, trialId });
  }
  if (run.participant_id !== trial.participant_id) {
    throw new EvalGradeValidation('run_participant_mismatch', { runId, trialId });
  }
  return {
    trial: {
      id: trial.id,
      participantId: trial.participant_id,
      caseId: trial.case_id,
      repeatIndex: trial.repeat_index,
    },
    suiteRaw: bench.suite_snapshot_json,
  };
}
