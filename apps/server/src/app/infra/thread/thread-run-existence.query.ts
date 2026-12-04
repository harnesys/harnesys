import type { Kysely, Transaction } from 'kysely';
import type { OrgDB } from '../persistence/schema/org-db.ts';

type OrgExecutor = Kysely<OrgDB> | Transaction<OrgDB>;

export async function threadHasRunsRow(
  executor: OrgExecutor,
  orgId: string,
  threadId: string,
): Promise<boolean> {
  const row = await executor
    .selectFrom('runs')
    .innerJoin('threads', (join) =>
      join.onRef('threads.id', '=', 'runs.thread_id').onRef('threads.org_id', '=', 'runs.org_id'),
    )
    .select('runs.run_id')
    .where('threads.org_id', '=', orgId)
    .where('runs.org_id', '=', orgId)
    .where('runs.thread_id', '=', threadId)
    .limit(1)
    .executeTakeFirst();
  return row !== undefined;
}
