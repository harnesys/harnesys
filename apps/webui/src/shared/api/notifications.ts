import type { NotificationChannel, NotificationListResponse } from '@harnesys/contracts';
import { queryOptions } from '@tanstack/react-query';
import { apiJson } from './client';

export const NOTIFICATIONS_LIST_LIMIT = 50;

function notificationsBase(orgId: string) {
  return `/api/orgs/${encodeURIComponent(orgId)}/notifications`;
}

export function notificationsQueryKey(orgId: string) {
  return ['notifications', orgId] as const;
}

/**
 * Notification list query. The `unread` count in the response is org-wide,
 * so the bell reuses the same shape with a minimal limit.
 */
export function notificationsQuery(
  orgId: string,
  options: { unread?: boolean; limit?: number } = {},
) {
  const params = {
    unread: options.unread ?? false,
    limit: options.limit ?? NOTIFICATIONS_LIST_LIMIT,
  };
  return queryOptions({
    queryKey: [...notificationsQueryKey(orgId), params] as const,
    queryFn: () => {
      const search = new URLSearchParams({ limit: String(params.limit) });
      if (params.unread) {
        search.set('unread', 'true');
      }
      return apiJson<NotificationListResponse>(`${notificationsBase(orgId)}?${search.toString()}`);
    },
    enabled: Boolean(orgId),
  });
}

export function markNotificationRead(orgId: string, id: string): Promise<void> {
  return apiJson<void>(`${notificationsBase(orgId)}/${encodeURIComponent(id)}/read`, {
    method: 'POST',
  });
}

/**
 * Channel descriptor as served by the catalog: the contract type plus the
 * owning add-on id the response carries for settings deep-links.
 */
export interface NotificationChannelView extends NotificationChannel {
  addonId?: string;
}

export interface NotificationChannelListBody {
  items: NotificationChannelView[];
}

function notificationChannelsBase(orgId: string) {
  return `/api/orgs/${encodeURIComponent(orgId)}/notification-channels`;
}

export function notificationChannelsQueryKey(orgId: string) {
  return ['notification-channels', orgId] as const;
}

export function notificationChannelsQuery(orgId: string) {
  return queryOptions({
    queryKey: notificationChannelsQueryKey(orgId),
    queryFn: () => apiJson<NotificationChannelListBody>(notificationChannelsBase(orgId)),
    enabled: Boolean(orgId),
  });
}
