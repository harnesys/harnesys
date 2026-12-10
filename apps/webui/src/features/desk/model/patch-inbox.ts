import type { InboxItem, NotificationRecord } from '@harnesys/contracts';
import type { InfiniteData, QueryClient } from '@tanstack/react-query';
import {
  type InboxQueryKeyParams,
  inboxScopeKey,
  NOTIFICATION_ITEM_PREFIX,
} from '@/shared/api/inbox';

interface InboxPage {
  items: InboxItem[];
  unread: number;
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

function patchData(data: unknown, item: InboxItem): unknown {
  if (isInfinite(data)) {
    const firstPage = data.pages[0];
    if (firstPage === undefined || contains(firstPage.items, item.id)) {
      return data;
    }
    return {
      ...data,
      pages: [
        { ...firstPage, items: [item, ...firstPage.items], unread: firstPage.unread + 1 },
        ...data.pages.slice(1),
      ],
    };
  }
  if (isList(data)) {
    if (contains(data.items, item.id)) {
      return data;
    }
    return { ...data, items: [item, ...data.items], unread: data.unread + 1 };
  }
  return data;
}

export function applyNotificationCreated(
  queryClient: QueryClient,
  orgId: string,
  notification: NotificationRecord,
): void {
  const item = toInboxItem(notification);
  const queries = queryClient.getQueryCache().findAll({ queryKey: inboxScopeKey(orgId) });
  for (const query of queries) {
    const params = query.queryKey[2] as InboxQueryKeyParams;
    if (!matches(item, params)) {
      continue;
    }
    queryClient.setQueryData<unknown>(query.queryKey, (data: unknown) => patchData(data, item));
  }
}
