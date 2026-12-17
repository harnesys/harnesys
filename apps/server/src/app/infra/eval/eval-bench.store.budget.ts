import type { EvalBench, EvalRun } from '../../domain/eval/eval-bench.ts';
import { assertEvalRetryBudget } from '../../domain/eval/eval-lab-policy.ts';
import type { OrgExecutor } from '../org-sqlite/org-executor.ts';

export interface ExperimentClock {
  startedAt: string | null;
  deadlineAt: string | null;
}

function deadlineFrom(startedAt: string, maxDurationMs: number | undefined): string | null {
  if (maxDurationMs === undefined) {
    return null;
  }
  return new Date(Date.parse(startedAt) + maxDurationMs).toISOString();
}

export async function ensureExperimentClock(
  executor: OrgExecutor,
  orgId: string,
  bench: EvalBench,
  now: string,
): Promise<ExperimentClock> {
  const maxDurationMs = bench.budget?.maxDurationMs;
  if (bench.startedAt === null) {
    const startedAt = now;
    const deadlineAt = deadlineFrom(startedAt, maxDurationMs);
    await executor
      .updateTable('eval_benches')
      .set({ started_at: startedAt, deadline_at: deadlineAt })
      .where('org_id', '=', orgId)
      .where('id', '=', bench.id)
      .where('started_at', 'is', null)
      .execute();
    return { startedAt, deadlineAt };
  }
  if (bench.deadlineAt === null && maxDurationMs !== undefined) {
    const deadlineAt = deadlineFrom(bench.startedAt, maxDurationMs);
    await executor
      .updateTable('eval_benches')
      .set({ deadline_at: deadlineAt })
      .where('org_id', '=', orgId)
      .where('id', '=', bench.id)
      .where('deadline_at', 'is', null)
      .execute();
    return { startedAt: bench.startedAt, deadlineAt };
  }
  return { startedAt: bench.startedAt, deadlineAt: bench.deadlineAt };
}

export function knownCostOfRuns(runs: readonly EvalRun[]): number {
  let total = 0;
  for (const run of runs) {
    if (
      run.status !== 'completed' &&
      run.status !== 'failed' &&
      run.status !== 'cancelled' &&
      run.status !== 'timed_out'
    ) {
      continue;
    }
    if (
      (run.stats.costBasis === 'actual' || run.stats.costBasis === 'notional') &&
      typeof run.stats.costUsd === 'number' &&
      Number.isFinite(run.stats.costUsd)
    ) {
      total += run.stats.costUsd;
    }
  }
  return total;
}

export function assertRetryBudgetWithinTx(input: {
  runCount: number;
  bench: EvalBench;
  runs: readonly EvalRun[];
  clock: ExperimentClock;
  now: string;
}): void {
  assertEvalRetryBudget({
    nextRunCount: input.runCount + 1,
    budget: input.bench.budget ?? {},
    deadlineAt: input.clock.deadlineAt,
    now: input.now,
    knownCostUsd: knownCostOfRuns(input.runs),
  });
}

export async function markExperimentCostUnverified(
  executor: OrgExecutor,
  orgId: string,
  benchId: string,
): Promise<void> {
  await executor
    .updateTable('eval_benches')
    .set({ cost_cap_unverified: 1 })
    .where('org_id', '=', orgId)
    .where('id', '=', benchId)
    .where('cost_cap_unverified', '=', 0)
    .execute();
}
