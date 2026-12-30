import type { InboxItem, NotificationRecord } from '@harnesys/contracts';
import type { InfiniteData, QueryClient } from '@tanstack/react-query';
import {
  type InboxQueryKeyParams,
  type InboxUnreadCounts,
  inboxScopeKey,
  NOTIFICATION_ITEM_PREFIX,
  patchInboxCounts,
} from '@/shared/api/inbox';

interface InboxPage {
  items: InboxItem[];
  unread: number;
  notificationUnread: number;
  nextCursor: string | null;
}

function toInboxItem(record: NotificationRecord): InboxItem {
  return {
    id: `${NOTIFICATION_ITEM_PREFIX}${record.id}`,
    kind: record.kind,
    title: record.title,
    text: record.text,
    fields: record.fields,
    sourceKind: record.sourceKind,
    sourceId: record.sourceId,
    actorId: record.recipientActorId,
    readAt: record.readAt,
    deliveredAt: record.deliveredAt,
    createdAt: record.createdAt,
    archivedAt: record.archivedAt,
    readOnly: record.recipientActorId === null,
  };
}

function matches(item: InboxItem, params: InboxQueryKeyParams): boolean {
  const archived = (item as InboxItem & { archivedAt?: string | null }).archivedAt != null;
  if (params.archived !== archived) {
    return false;
  }
  if (archived) {
    return params.kind === 'all' || params.kind === item.kind;
  }
  if (params.status === 'history') {
    return false;
  }
  return params.kind === 'all' || params.kind === item.kind;
}

function contains(items: readonly InboxItem[], id: string): boolean {
  return items.some((item) => item.id === id);
}

function isInfinite(data: unknown): data is InfiniteData<InboxPage> {
  return (
    typeof data === 'object' && data !== null && Array.isArray((data as { pages?: unknown }).pages)
  );
}

function isList(data: unknown): data is InboxPage {
  return (
    typeof data === 'object' && data !== null && Array.isArray((data as { items?: unknown }).items)
  );
}

function insertInfinite(data: InfiniteData<InboxPage>, item: InboxItem): unknown {
  const firstPage = data.pages[0];
  if (firstPage === undefined || contains(firstPage.items, item.id)) {
    return data;
  }
  return {
    ...data,
    pages: [{ ...firstPage, items: [item, ...firstPage.items] }, ...data.pages.slice(1)],
  };
}

function insertList(data: InboxPage, item: InboxItem): unknown {
  if (contains(data.items, item.id)) {
    return data;
  }
  return { ...data, items: [item, ...data.items] };
}

function insertCachedItem(queryClient: QueryClient, orgId: string, item: InboxItem): void {
  const queries = queryClient.getQueryCache().findAll({ queryKey: inboxScopeKey(orgId) });
  for (const query of queries) {
    const params = query.queryKey[2] as InboxQueryKeyParams;
    if (!matches(item, params)) {
      continue;
    }
    queryClient.setQueryData<unknown>(query.queryKey, (data: unknown) => {
      if (isInfinite(data)) {
        return insertInfinite(data, item);
      }
      if (isList(data)) {
        return insertList(data, item);
      }
      return data;
    });
  }
}

function cachedItems(data: unknown): InboxItem[] {
  if (isInfinite(data)) {
    return data.pages.flatMap((page) => page.items);
  }
  if (isList(data)) {
    return data.items;
  }
  return [];
}

function findCachedItem(
  queryClient: QueryClient,
  orgId: string,
  itemId: string,
): InboxItem | undefined {
  const queries = queryClient.getQueryCache().findAll({ queryKey: inboxScopeKey(orgId) });
  for (const query of queries) {
    const item = cachedItems(queryClient.getQueryData<unknown>(query.queryKey)).find(
      (candidate) => candidate.id === itemId,
    );
    if (item) {
      return item;
    }
  }
  return undefined;
}

function isUnreadNotification(item: InboxItem | undefined): item is InboxItem {
  return item !== undefined && item.kind !== 'approval' && !item.readOnly && item.readAt === null;
}

function isPersonalUnreadNotification(record: NotificationRecord): boolean {
  return record.recipientActorId !== null && record.readAt === null;
}

function patchUnreadNotificationRemoved(
  queryClient: QueryClient,
  orgId: string,
  itemId: string,
): void {
  const item = findCachedItem(queryClient, orgId, itemId);
  if (!isUnreadNotification(item)) {
    return;
  }
  patchInboxCounts(queryClient, orgId, (params, counts) => ({
    unread: matches(item, params) ? counts.unread - 1 : counts.unread,
    notificationUnread: counts.notificationUnread - 1,
  }));
}

export function applyNotificationRead(
  queryClient: QueryClient,
  orgId: string,
  itemId: string,
): void {
  patchUnreadNotificationRemoved(queryClient, orgId, itemId);
}

export function applyAllNotificationsRead(queryClient: QueryClient, orgId: string): void {
  patchInboxCounts(queryClient, orgId, (params, counts) => ({
    unread: unreadAfterReadAll(params, counts),
    notificationUnread: 0,
  }));
}

function unreadAfterReadAll(params: InboxQueryKeyParams, counts: InboxUnreadCounts): number {
  if (params.kind === 'all') {
    return counts.unread - counts.notificationUnread;
  }
  if (
    params.kind === 'approval' ||
    params.kind === 'memory_promotion' ||
    params.kind === 'skill_update'
  ) {
    return counts.unread;
  }
  return 0;
}

export function applyNotificationDeleted(
  queryClient: QueryClient,
  orgId: string,
  itemId: string,
): void {
  patchUnreadNotificationRemoved(queryClient, orgId, itemId);
}

export function applyNotificationCreated(
  queryClient: QueryClient,
  orgId: string,
  notification: NotificationRecord,
): void {
  if (notification.kind === 'skill_update') {
    return;
  }
  const item = toInboxItem(notification);
  if (isPersonalUnreadNotification(notification)) {
    patchInboxCounts(queryClient, orgId, (params, counts) => ({
      unread: matches(item, params) ? counts.unread + 1 : counts.unread,
      notificationUnread: counts.notificationUnread + 1,
    }));
  }
  insertCachedItem(queryClient, orgId, item);
}
