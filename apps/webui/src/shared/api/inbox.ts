import type {
  InboxItemKind,
  InboxListResponse,
  InboxReadAllResponse,
  InboxStatus,
} from '@harnesys/contracts';
import {
  type InfiniteData,
  infiniteQueryOptions,
  type QueryClient,
  queryOptions,
} from '@tanstack/react-query';
import { apiJson } from './client';

export const NOTIFICATION_ITEM_PREFIX = 'notification:';
export const APPROVAL_ITEM_PREFIX = 'approval:';

export const inboxQueryKey = ['inbox'] as const;

export interface InboxQueryParams {
  kind?: InboxItemKind;
  status?: InboxStatus;
  limit?: number;
  archived?: boolean;
}

export interface InboxQueryKeyParams {
  kind: InboxItemKind | 'all';
  status: InboxStatus;
  limit: number | null;
  archived: boolean;
}

export function inboxScopeKey(orgId: string) {
  return [...inboxQueryKey, orgId] as const;
}

export function inboxQueryKeyFor(orgId: string, params: InboxQueryParams) {
  const keyParams: InboxQueryKeyParams = {
    kind: params.kind ?? 'all',
    status: params.status ?? 'unread',
    limit: params.limit ?? null,
    archived: params.archived === true,
  };
  return [...inboxScopeKey(orgId), keyParams] as const;
}

function inboxBase(orgId: string) {
  return `/api/orgs/${encodeURIComponent(orgId)}/inbox`;
}

function inboxSearch(params: InboxQueryParams, cursor?: string | null): string {
  const search = new URLSearchParams();
  if (params.kind !== undefined) {
    search.set('kind', params.kind);
  }
  if (params.status !== undefined) {
    search.set('status', params.status);
  }
  if (params.limit !== undefined) {
    search.set('limit', String(params.limit));
  }
  if (params.archived) {
    search.set('archived', 'true');
  }
  if (cursor) {
    search.set('cursor', cursor);
  }
  return search.toString();
}

export function listInboxItems(
  orgId: string,
  params: InboxQueryParams = {},
  cursor?: string | null,
): Promise<InboxListResponse> {
  const search = inboxSearch(params, cursor);
  return apiJson<InboxListResponse>(`${inboxBase(orgId)}${search ? `?${search}` : ''}`);
}

export function inboxQuery(orgId: string, params: InboxQueryParams = {}) {
  return queryOptions({
    queryKey: inboxQueryKeyFor(orgId, params),
    queryFn: () => listInboxItems(orgId, params),
    enabled: Boolean(orgId),
  });
}

export function inboxInfiniteQuery(orgId: string, params: InboxQueryParams = {}) {
  return infiniteQueryOptions({
    queryKey: inboxQueryKeyFor(orgId, params),
    queryFn: ({ pageParam }) => listInboxItems(orgId, params, pageParam),
    initialPageParam: null as string | null,
    getNextPageParam: (lastPage) => lastPage.nextCursor,
    enabled: Boolean(orgId),
  });
}

function isInboxPage(data: unknown): data is InboxListResponse {
  return (
    typeof data === 'object' && data !== null && Array.isArray((data as { items?: unknown }).items)
  );
}

function isInboxInfinite(data: unknown): data is InfiniteData<InboxListResponse> {
  return (
    typeof data === 'object' && data !== null && Array.isArray((data as { pages?: unknown }).pages)
  );
}

export interface InboxUnreadCounts {
  unread: number;
  notificationUnread: number;
}

export function patchInboxCounts(
  queryClient: QueryClient,
  orgId: string,
  update: (params: InboxQueryKeyParams, current: InboxUnreadCounts) => InboxUnreadCounts,
): void {
  const queries = queryClient.getQueryCache().findAll({ queryKey: inboxScopeKey(orgId) });
  for (const query of queries) {
    const params = query.queryKey[2] as InboxQueryKeyParams;
    queryClient.setQueryData<unknown>(query.queryKey, (data: unknown) => {
      if (isInboxInfinite(data)) {
        const firstPage = data.pages[0];
        if (firstPage === undefined) {
          return data;
        }
        const next = update(params, {
          unread: firstPage.unread,
          notificationUnread: firstPage.notificationUnread,
        });
        const unread = Math.max(0, next.unread);
        const notificationUnread = Math.max(0, next.notificationUnread);
        if (unread === firstPage.unread && notificationUnread === firstPage.notificationUnread) {
          return data;
        }
        return {
          ...data,
          pages: [{ ...firstPage, unread, notificationUnread }, ...data.pages.slice(1)],
        };
      }
      if (isInboxPage(data)) {
        const next = update(params, {
          unread: data.unread,
          notificationUnread: data.notificationUnread,
        });
        const unread = Math.max(0, next.unread);
        const notificationUnread = Math.max(0, next.notificationUnread);
        if (unread === data.unread && notificationUnread === data.notificationUnread) {
          return data;
        }
        return { ...data, unread, notificationUnread };
      }
      return data;
    });
  }
}

export function notificationIdOf(itemId: string): string {
  if (itemId.startsWith(NOTIFICATION_ITEM_PREFIX)) {
    return itemId.slice(NOTIFICATION_ITEM_PREFIX.length);
  }
  return itemId;
}

export function markInboxNotificationRead(orgId: string, itemId: string): Promise<void> {
  const id = notificationIdOf(itemId);
  return apiJson<void>(`${inboxBase(orgId)}/notifications/${encodeURIComponent(id)}/read`, {
    method: 'POST',
  });
}

export function markAllInboxRead(orgId: string): Promise<InboxReadAllResponse> {
  return apiJson<InboxReadAllResponse>(`${inboxBase(orgId)}/read-all`, { method: 'POST' });
}

export function deleteInboxNotification(orgId: string, itemId: string): Promise<void> {
  const id = notificationIdOf(itemId);
  return apiJson<void>(`${inboxBase(orgId)}/notifications/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
}

export function setInboxNotificationArchived(
  orgId: string,
  itemId: string,
  archived: boolean,
): Promise<void> {
  const id = notificationIdOf(itemId);
  const action = archived ? 'archive' : 'unarchive';
  return apiJson<void>(`${inboxBase(orgId)}/notifications/${encodeURIComponent(id)}/${action}`, {
    method: 'POST',
  });
}

export function setInboxApprovalArchived(
  orgId: string,
  approvalId: string,
  archived: boolean,
): Promise<void> {
  const action = archived ? 'archive' : 'unarchive';
  return apiJson<void>(
    `${inboxBase(orgId)}/approvals/${encodeURIComponent(approvalId)}/${action}`,
    { method: 'POST' },
  );
}

export function inboxApprovalId(itemId: string): string {
  return itemId.startsWith(APPROVAL_ITEM_PREFIX)
    ? itemId.slice(APPROVAL_ITEM_PREFIX.length)
    : itemId;
}
