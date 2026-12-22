import type { NotificationRecord } from '../../domain/notifications/notification.ts';
import { orgTransactions } from '../../domain/persistence/transaction-context.ts';
import type { PersistenceProvider } from '../persistence/persistence-provider.ts';
import { rowToRecord } from './notification.store.mapping.ts';
import { writeExecutorFor } from './org-executor.ts';

export async function archiveNotificationForActor(
  provider: PersistenceProvider,
  orgId: string,
  id: string,
  actorId: string,
  archived: boolean,
): Promise<NotificationRecord | null> {
  return await orgTransactions().runInTransaction(
    orgId,
    async () => {
      await provider.openOrg(orgId);
      const executor = writeExecutorFor(orgId);
      const row = await executor
        .selectFrom('notifications')
        .selectAll()
        .where('org_id', '=', orgId)
        .where('id', '=', id)
        .where((eb) =>
          eb.or([eb('recipient_actor_id', '=', actorId), eb('recipient_actor_id', 'is', null)]),
        )
        .executeTakeFirst();
      if (row === undefined) {
        return null;
      }
      const archivedAt = archived ? (row.archived_at ?? new Date().toISOString()) : null;
      if (archivedAt === row.archived_at) {
        return rowToRecord(row);
      }
      await executor
        .updateTable('notifications')
        .set({ archived_at: archivedAt })
        .where('org_id', '=', orgId)
        .where('id', '=', id)
        .execute();
      return { ...rowToRecord(row), archivedAt };
    },
    'notification archive',
  );
}
