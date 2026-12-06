import { RUN_TERMINAL_STATUSES } from 'harnesys';
import { sql } from 'kysely';
import type { RunWriteExecutor } from './run-append-context.ts';

export async function refreshThreadRunLocators(
  executor: RunWriteExecutor,
  orgId: string,
  threadId: string,
): Promise<void> {
  const runs = await executor
    .selectFrom('runs')
    .select(['run_id', 'parent_run_id', 'status'])
    .where('org_id', '=', orgId)
    .where('thread_id', '=', threadId)
    .execute();
  if (runs.length === 0) {
    return;
  }
  const stats = await sql<{ run_id: string; start_seq: number; end_seq: number }>`
    SELECT run_id, MIN(thread_seq) AS start_seq, MAX(thread_seq) AS end_seq
    FROM run_events
    WHERE org_id = ${orgId} AND thread_id = ${threadId} AND run_id IS NOT NULL
    GROUP BY run_id
  `.execute(executor);
  const byRun = new Map(stats.rows.map((row) => [row.run_id, row]));
  const parentById = new Map(runs.map((run) => [run.run_id, run.parent_run_id]));
  for (const run of runs) {
    const stat = byRun.get(run.run_id);
    await executor
      .updateTable('runs')
      .set({
        start_thread_seq: stat?.start_seq ?? 0,
        end_thread_seq:
          stat !== undefined && RUN_TERMINAL_STATUSES.has(run.status) ? stat.end_seq : null,
        root_run_id: rootRunIdIn(parentById, run.run_id),
      })
      .where('org_id', '=', orgId)
      .where('run_id', '=', run.run_id)
      .execute();
  }
}

function rootRunIdIn(parentById: ReadonlyMap<string, string | null>, runId: string): string {
  let current = runId;
  const visited = new Set([runId]);
  for (;;) {
    const parent = parentById.get(current);
    if (parent === undefined || parent === null || !parentById.has(parent)) {
      return current;
    }
    if (visited.has(parent)) {
      return parent;
    }
    visited.add(parent);
    current = parent;
  }
}
