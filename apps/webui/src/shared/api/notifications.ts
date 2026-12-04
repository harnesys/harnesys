import type { NotificationChannel } from '@harnesys/contracts';
import { queryOptions } from '@tanstack/react-query';
import { apiJson } from './client';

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
