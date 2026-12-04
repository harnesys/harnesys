import { writeExecutorFor } from '../org-sqlite/org-executor.ts';
import { canLockRows } from '../persistence/org-sql.ts';
import type { PersistenceProvider } from '../persistence/persistence-provider.ts';
import { rowLocked } from '../persistence/row-lock.query.ts';

export async function lockThreadRowsForDeletion(
  provider: PersistenceProvider,
  orgId: string,
  agentId: string,
  threadIds: readonly string[],
): Promise<void> {
  const session = await provider.openOrg(orgId);
  if (!canLockRows(session)) {
    return;
  }
  const executor = writeExecutorFor(orgId, session);
  await rowLocked(
    executor
      .selectFrom('agents')
      .select('id')
      .where('org_id', '=', orgId)
      .where('id', '=', agentId),
    session,
  ).executeTakeFirst();
  if (threadIds.length === 0) {
    return;
  }
  await rowLocked(
    executor
      .selectFrom('threads')
      .select('id')
      .where('org_id', '=', orgId)
      .where('id', 'in', [...threadIds]),
    session,
  ).execute();
}
