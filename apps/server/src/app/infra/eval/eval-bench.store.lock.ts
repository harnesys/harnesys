import type { OrgExecutor } from '../org-sqlite/org-executor.ts';
import { lockRow } from '../persistence/org-sql.ts';
import type { OrgSession } from '../persistence/persistence-provider.ts';

export async function lockEvalBench(
  executor: OrgExecutor,
  session: OrgSession,
  orgId: string,
  benchId: string,
): Promise<boolean> {
  const row = await lockRow(
    executor
      .selectFrom('eval_benches')
      .select('id')
      .where('org_id', '=', orgId)
      .where('id', '=', benchId),
    session,
  ).executeTakeFirst();
  return row !== undefined;
}
