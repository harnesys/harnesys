import type { InboxItem, NotificationRecord } from '@harnesys/contracts';
import type { InfiniteData, QueryClient } from '@tanstack/react-query';
import {
  type InboxQueryKeyParams,
  inboxScopeKey,
  NOTIFICATION_ITEM_PREFIX,
  patchInboxNotificationUnread,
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
    readOnly: record.recipientActorId === null,
  };
}

function matches(item: InboxItem, params: InboxQueryKeyParams): boolean {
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

function patchInfiniteCreated(
  data: InfiniteData<InboxPage>,
  item: InboxItem,
  includeItem: boolean,
  incrementsUnread: boolean,
): unknown {
  const firstPage = data.pages[0];
  if (firstPage === undefined) {
    return data;
  }
  if (includeItem && contains(firstPage.items, item.id)) {
    return data;
  }
  const notificationUnread = incrementsUnread
    ? (firstPage.notificationUnread ?? 0) + 1
    : firstPage.notificationUnread;
  if (!includeItem) {
    if (!incrementsUnread) {
      return data;
    }
    return {
      ...data,
      pages: [{ ...firstPage, notificationUnread }, ...data.pages.slice(1)],
    };
  }
  return {
    ...data,
    pages: [
      {
        ...firstPage,
        items: [item, ...firstPage.items],
        unread: incrementsUnread ? firstPage.unread + 1 : firstPage.unread,
        notificationUnread,
      },
      ...data.pages.slice(1),
    ],
  };
}

function patchListCreated(
  data: InboxPage,
  item: InboxItem,
  includeItem: boolean,
  incrementsUnread: boolean,
): unknown {
  if (includeItem && contains(data.items, item.id)) {
    return data;
  }
  if (!includeItem) {
    if (!incrementsUnread) {
      return data;
    }
    return {
      ...data,
      notificationUnread: (data.notificationUnread ?? 0) + 1,
    };
  }
  return {
    ...data,
    items: [item, ...data.items],
    unread: incrementsUnread ? data.unread + 1 : data.unread,
    notificationUnread: incrementsUnread
      ? (data.notificationUnread ?? 0) + 1
      : (data.notificationUnread ?? 0),
  };
}

function patchCreatedData(
  data: unknown,
  item: InboxItem,
  includeItem: boolean,
  incrementsUnread: boolean,
): unknown {
  if (isInfinite(data)) {
    return patchInfiniteCreated(data, item, includeItem, incrementsUnread);
  }
  if (isList(data)) {
    return patchListCreated(data, item, includeItem, incrementsUnread);
  }
  return data;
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

function isUnreadNotification(item: InboxItem | undefined): boolean {
  return item !== undefined && item.kind !== 'approval' && !item.readOnly && item.readAt === null;
}

function isPersonalUnreadNotification(record: NotificationRecord): boolean {
  return record.recipientActorId !== null && record.readAt === null;
}

export function applyNotificationRead(
  queryClient: QueryClient,
  orgId: string,
  itemId: string,
): void {
  const item = findCachedItem(queryClient, orgId, itemId);
  if (!isUnreadNotification(item)) {
    return;
  }
  patchInboxNotificationUnread(queryClient, orgId, (current) => current - 1);
}

export function applyAllNotificationsRead(queryClient: QueryClient, orgId: string): void {
  patchInboxNotificationUnread(queryClient, orgId, () => 0);
}

export function applyNotificationDeleted(
  queryClient: QueryClient,
  orgId: string,
  itemId: string,
): void {
  const item = findCachedItem(queryClient, orgId, itemId);
  if (!isUnreadNotification(item)) {
    return;
  }
  patchInboxNotificationUnread(queryClient, orgId, (current) => current - 1);
}

export function applyNotificationCreated(
  queryClient: QueryClient,
  orgId: string,
  notification: NotificationRecord,
): void {
  const item = toInboxItem(notification);
  const incrementsUnread = isPersonalUnreadNotification(notification);
  const queries = queryClient.getQueryCache().findAll({ queryKey: inboxScopeKey(orgId) });
  for (const query of queries) {
    const params = query.queryKey[2] as InboxQueryKeyParams;
    const includeItem = matches(item, params);
    if (!includeItem && !incrementsUnread) {
      continue;
    }
    queryClient.setQueryData<unknown>(query.queryKey, (data: unknown) =>
      patchCreatedData(data, item, includeItem, incrementsUnread),
    );
  }
}
