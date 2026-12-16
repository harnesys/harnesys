import type {
  NotificationSettingsResponse,
  PushTestBody,
  PushTestResponse,
  RegisterPushSubscriptionBody,
  RegisterPushSubscriptionResponse,
  UnregisterPushSubscriptionBody,
  UpdateUserNotificationChannelBody,
  UserNotificationChannel,
} from '@harnesys/contracts';
import { type QueryClient, queryOptions } from '@tanstack/react-query';
import { apiJson } from './client';

export type NotificationChannelUpdateResponse =
  | NotificationSettingsResponse
  | UserNotificationChannel;

function notificationSettingsBase(orgId: string) {
  return `/api/orgs/${encodeURIComponent(orgId)}/notifications`;
}

export function notificationSettingsQueryKey(orgId: string) {
  return ['notification-settings', orgId] as const;
}

export function fetchNotificationSettings(orgId: string): Promise<NotificationSettingsResponse> {
  return apiJson<NotificationSettingsResponse>(`${notificationSettingsBase(orgId)}/settings`);
}

export function notificationSettingsQuery(orgId: string) {
  return queryOptions({
    queryKey: notificationSettingsQueryKey(orgId),
    queryFn: () => fetchNotificationSettings(orgId),
    enabled: Boolean(orgId),
  });
}

export function updateNotificationChannel(
  orgId: string,
  kind: string,
  body: UpdateUserNotificationChannelBody,
): Promise<NotificationChannelUpdateResponse> {
  return apiJson<NotificationChannelUpdateResponse>(
    `${notificationSettingsBase(orgId)}/settings/channels/${encodeURIComponent(kind)}`,
    { method: 'PUT', body: JSON.stringify(body) },
  );
}

export function applyNotificationChannelUpdate(
  queryClient: QueryClient,
  orgId: string,
  kind: string,
  response: NotificationChannelUpdateResponse,
): UserNotificationChannel | null {
  if ('channels' in response) {
    queryClient.setQueryData<NotificationSettingsResponse>(
      notificationSettingsQueryKey(orgId),
      response,
    );
    return response.channels.find((channel) => channel.kind === kind) ?? null;
  }
  queryClient.setQueryData<NotificationSettingsResponse>(
    notificationSettingsQueryKey(orgId),
    (current) =>
      current === undefined
        ? current
        : {
            ...current,
            channels: current.channels.map((channel) =>
              channel.kind === kind ? response : channel,
            ),
          },
  );
  return response;
}

export function registerPushSubscription(
  orgId: string,
  body: RegisterPushSubscriptionBody,
): Promise<RegisterPushSubscriptionResponse> {
  return apiJson<RegisterPushSubscriptionResponse>(
    `${notificationSettingsBase(orgId)}/push/subscriptions`,
    { method: 'POST', body: JSON.stringify(body) },
  );
}

export function unregisterPushSubscription(
  orgId: string,
  body: UnregisterPushSubscriptionBody,
): Promise<void> {
  return apiJson<void>(`${notificationSettingsBase(orgId)}/push/subscriptions`, {
    method: 'DELETE',
    body: JSON.stringify(body),
  });
}

export function sendPushTest(orgId: string, body: PushTestBody): Promise<PushTestResponse> {
  return apiJson<PushTestResponse>(`${notificationSettingsBase(orgId)}/push/test`, {
    method: 'POST',
    body: JSON.stringify(body),
  });
}
