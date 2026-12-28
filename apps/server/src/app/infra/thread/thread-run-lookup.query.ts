import type { Kysely, Transaction } from 'kysely';
import type { ThreadActiveRun } from '../../domain/thread/thread.ts';
import type { OrgDB } from '../persistence/schema/org-db.ts';
import { ACTIVE_RUN_STATUSES, toActiveRun } from './thread-active-run.mapping.ts';

type OrgExecutor = Kysely<OrgDB> | Transaction<OrgDB>;

export async function hasNonTerminalRuns(executor: OrgExecutor, orgId: string): Promise<boolean> {
  const row = await executor
    .selectFrom('runs')
    .select('run_id')
    .where('org_id', '=', orgId)
    .where('status', 'in', [...ACTIVE_RUN_STATUSES])
    .limit(1)
    .executeTakeFirst();
  return row !== undefined;
}

export async function listActiveRuns(
  executor: OrgExecutor,
  orgId: string,
): Promise<ThreadActiveRun[]> {
  const rows = await executor
    .selectFrom('runs')
    .innerJoin('threads', (join) =>
      join.onRef('threads.id', '=', 'runs.thread_id').onRef('threads.org_id', '=', 'runs.org_id'),
    )
    .selectAll('runs')
    .where('threads.org_id', '=', orgId)
    .where('runs.org_id', '=', orgId)
    .where('runs.parent_run_id', 'is', null)
    .where('runs.status', 'in', [...ACTIVE_RUN_STATUSES])
    .orderBy('runs.created_at', 'desc')
    .execute();
  const runs = rows.map(toActiveRun);
  return runs.filter(
    (run, index, all) => all.findIndex((item) => item.threadId === run.threadId) === index,
  );
}

export async function threadIdsWithRuns(
  executor: OrgExecutor,
  orgId: string,
): Promise<Set<string>> {
  const rows = await executor
    .selectFrom('runs')
    .innerJoin('threads', (join) =>
      join.onRef('threads.id', '=', 'runs.thread_id').onRef('threads.org_id', '=', 'runs.org_id'),
    )
    .select('runs.thread_id')
    .distinct()
    .where('threads.org_id', '=', orgId)
    .where('runs.org_id', '=', orgId)
    .execute();
  return new Set(rows.map((row) => row.thread_id));
}

export async function findActiveRun(
  executor: OrgExecutor,
  orgId: string,
  threadId: string,
): Promise<ThreadActiveRun | undefined> {
  const row = await executor
    .selectFrom('runs')
    .innerJoin('threads', (join) =>
      join.onRef('threads.id', '=', 'runs.thread_id').onRef('threads.org_id', '=', 'runs.org_id'),
    )
    .selectAll('runs')
    .where('threads.org_id', '=', orgId)
    .where('runs.org_id', '=', orgId)
    .where('runs.thread_id', '=', threadId)
    .where('runs.parent_run_id', 'is', null)
    .where('runs.status', 'in', [...ACTIVE_RUN_STATUSES])
    .orderBy('runs.created_at', 'desc')
    .limit(1)
    .executeTakeFirst();
  return row === undefined ? undefined : toActiveRun(row);
}
