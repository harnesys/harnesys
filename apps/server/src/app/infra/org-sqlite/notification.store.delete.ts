import { orgTransactions } from '../../domain/persistence/transaction-context.ts';
import type { PersistenceProvider } from '../persistence/persistence-provider.ts';
import { writeExecutorFor } from './org-executor.ts';

export async function deleteNotificationForActor(
  provider: PersistenceProvider,
  orgId: string,
  id: string,
  actorId: string,
): Promise<boolean> {
  return await orgTransactions().runInTransaction(
    orgId,
    async () => {
      await provider.openOrg(orgId);
      const result = await writeExecutorFor(orgId)
        .deleteFrom('notifications')
        .where('org_id', '=', orgId)
        .where('id', '=', id)
        .where((eb) =>
          eb.or([eb('recipient_actor_id', '=', actorId), eb('recipient_actor_id', 'is', null)]),
        )
        .executeTakeFirst();
      return Number(result.numDeletedRows ?? 0) > 0;
    },
    'notification delete',
  );
}
