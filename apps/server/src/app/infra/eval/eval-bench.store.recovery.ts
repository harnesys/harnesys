import type { EvalEventFrame } from '../../domain/eval/eval-events.ts';
import type { OrgExecutor } from '../org-sqlite/org-executor.ts';
import { writeExecutorFor } from '../org-sqlite/org-executor.ts';
import type { OrgSession } from '../persistence/persistence-provider.ts';
import { appendEventWithinTx } from './eval-bench.store.events.ts';
import { runRowToRecord } from './eval-bench.store.mapping.ts';
import {
  type EvalStoreDeps,
  loadBenchRecord,
  recomputeBenchStatus,
} from './eval-bench.store.queries.ts';

interface OrphanSettlement {
  settled: number;
  affectedBenchIds: string[];
  frames: EvalEventFrame[];
}

export interface RecoverOrphanRunsOutcome {
  settled: number;
  frames: EvalEventFrame[];
}

export async function recoverEvalOrphanRuns(
  deps: EvalStoreDeps,
  orgId: string,
): Promise<RecoverOrphanRunsOutcome> {
  return await deps.transactions.runInTransaction(
    orgId,
    async () => {
      const session = await deps.provider.openOrg(orgId);
      const executor = writeExecutorFor(orgId);
      const benchIds = await activeBenchIds(executor, orgId);
      if (benchIds.length === 0) {
        return { settled: 0, frames: [] };
      }
      const lockedBenchIds = await lockActiveBenches(deps, executor, session, orgId, benchIds);
      if (lockedBenchIds.length === 0) {
        return { settled: 0, frames: [] };
      }
      const now = new Date().toISOString();
      const outcome = await settleOrphanRuns(executor, orgId, lockedBenchIds, now);
      for (const benchId of outcome.affectedBenchIds) {
        const bench = await loadBenchRecord(executor, orgId, benchId);
        await recomputeBenchStatus(executor, orgId, bench, now);
      }
      return { settled: outcome.settled, frames: outcome.frames };
    },
    'eval recover orphan runs',
  );
}

async function activeBenchIds(executor: OrgExecutor, orgId: string): Promise<string[]> {
  const activeBenches = await executor
    .selectFrom('eval_runs')
    .select(['id', 'bench_id'])
    .where('org_id', '=', orgId)
    .where('status', 'in', ['pending', 'running', 'queued'])
    .execute();
  return [...new Set(activeBenches.map((row) => row.bench_id))].sort();
}

async function lockActiveBenches(
  deps: EvalStoreDeps,
  executor: OrgExecutor,
  session: OrgSession,
  orgId: string,
  benchIds: string[],
): Promise<string[]> {
  const locked: string[] = [];
  for (const benchId of benchIds) {
    if (await deps.lockBench(executor, session, orgId, benchId)) {
      locked.push(benchId);
    }
  }
  return locked;
}

async function settleOrphanRuns(
  executor: OrgExecutor,
  orgId: string,
  benchIds: string[],
  now: string,
): Promise<OrphanSettlement> {
  const activeRuns = await executor
    .selectFrom('eval_runs')
    .selectAll()
    .where('org_id', '=', orgId)
    .where('bench_id', 'in', benchIds)
    .where('status', 'in', ['pending', 'running'])
    .orderBy('id', 'asc')
    .execute();
  const affected = new Set<string>();
  const frames: EvalEventFrame[] = [];
  let settled = 0;
  for (const run of activeRuns) {
    const updated = await executor
      .updateTable('eval_runs')
      .set({
        status: 'failed',
        ended_at: now,
        wall_time_ms: elapsedWallTime(run.started_at, now),
        final_text: null,
        error_code: 'server_restarted',
        error_message: 'Server restarted while the run was in progress',
      })
      .where('org_id', '=', orgId)
      .where('id', '=', run.id)
      .where('status', 'in', ['pending', 'running'])
      .returningAll()
      .executeTakeFirst();
    if (updated !== undefined) {
      settled += 1;
      affected.add(run.bench_id);
      frames.push(
        await appendEventWithinTx(executor, orgId, run.bench_id, {
          run: runRowToRecord(updated),
          event: {
            type: 'run.failed',
            code: 'server_restarted',
            message: 'Server restarted while the run was in progress',
          },
          at: now,
        }),
      );
    }
  }
  const queuedRuns = await executor
    .selectFrom('eval_runs')
    .selectAll()
    .where('org_id', '=', orgId)
    .where('bench_id', 'in', benchIds)
    .where('status', '=', 'queued')
    .orderBy('id', 'asc')
    .execute();
  for (const run of queuedRuns) {
    const updated = await executor
      .updateTable('eval_runs')
      .set({
        status: 'cancelled',
        ended_at: now,
        wall_time_ms: 0,
        final_text: null,
        error_code: 'server_restarted',
        error_message: 'Server restarted while the run was queued',
      })
      .where('org_id', '=', orgId)
      .where('id', '=', run.id)
      .where('status', '=', 'queued')
      .returningAll()
      .executeTakeFirst();
    if (updated !== undefined) {
      settled += 1;
      affected.add(run.bench_id);
      const record = runRowToRecord(updated);
      frames.push(
        await appendEventWithinTx(executor, orgId, run.bench_id, {
          run: record,
          event: { type: 'run.cancelled', reason: 'server_restarted' },
          at: now,
          stats: { ...record.stats, wallTimeMs: 0 },
        }),
      );
    }
  }
  return { settled, affectedBenchIds: [...affected].sort(), frames };
}

function elapsedWallTime(startedAt: string | null, endedAt: string): number {
  if (startedAt === null) {
    return 0;
  }
  const startMs = Date.parse(startedAt);
  const endMs = Date.parse(endedAt);
  if (!Number.isFinite(startMs) || !Number.isFinite(endMs)) {
    return 0;
  }
  return Math.max(0, endMs - startMs);
}
