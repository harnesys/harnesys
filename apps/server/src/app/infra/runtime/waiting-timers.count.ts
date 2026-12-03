import { readExecutorFor } from '../org-sqlite/org-executor.ts';
import type { PersistenceProvider } from '../persistence/persistence-provider.ts';

export async function countWaitingTimersOf(
  provider: PersistenceProvider,
  orgId: string,
): Promise<number> {
  const session = await provider.openOrg(orgId);
  const row = await readExecutorFor(orgId, session)
    .selectFrom('runs')
    .select((eb) => eb.fn.countAll<number>().as('count'))
    .where('org_id', '=', orgId)
    .where('status', '=', 'waiting')
    .where('wait_fire_at', 'is not', null)
    .executeTakeFirst();
  return Number(row?.count ?? 0);
}
