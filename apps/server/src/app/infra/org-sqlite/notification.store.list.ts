import {
  NOTIFICATION_LIST_DEFAULT_LIMIT,
  NOTIFICATION_LIST_MAX_LIMIT,
  type NotificationListFilter,
} from '../../domain/notifications/notification.ts';
import type { NotificationRow, OrgExecutor } from './notification.store.mapping.ts';

export async function queryNotifications(
  executor: OrgExecutor,
  orgId: string,
  actorId: string | null,
  filter: NotificationListFilter,
): Promise<NotificationRow[]> {
  const limit = Math.min(
    filter.limit ?? NOTIFICATION_LIST_DEFAULT_LIMIT,
    NOTIFICATION_LIST_MAX_LIMIT,
  );
  let query = executor.selectFrom('notifications').selectAll().where('org_id', '=', orgId);
  query =
    actorId === null
      ? query.where('recipient_actor_id', 'is', null)
      : query.where((eb) =>
          eb.or([eb('recipient_actor_id', '=', actorId), eb('recipient_actor_id', 'is', null)]),
        );
  if (filter.unread === true) {
    query = query.where('read_at', 'is', null);
  }
  if (filter.archived === true) {
    query = query.where('archived_at', 'is not', null);
  } else {
    query = query.where('archived_at', 'is', null);
  }
  if (filter.kind !== undefined) {
    query = query.where('kind', '=', filter.kind);
  }
  if (filter.cursor !== undefined) {
    const cursor = filter.cursor;
    query = query.where((eb) =>
      eb.or([
        eb('created_at', '<', cursor.createdAt),
        eb.and([eb('created_at', '=', cursor.createdAt), eb('id', '<', cursor.id)]),
      ]),
    );
  }
  return await query.orderBy('created_at', 'desc').orderBy('id', 'desc').limit(limit).execute();
}
