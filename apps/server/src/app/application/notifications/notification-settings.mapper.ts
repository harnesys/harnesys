import type { PushDevice, UserNotificationChannel } from '@harnesys/contracts';
import { NOTIFICATION_PUSH_CHANNEL } from '@harnesys/contracts';
import type { NotificationPreferenceRecord } from '../../domain/notifications/notification-preference.ts';
import type { PushSubscriptionRecord } from '../../domain/notifications/push-subscription.ts';
import type { UserNotificationChannelDescriptor } from '../../domain/notifications/user-notification-channel.ts';

export function toUserNotificationChannel(
  descriptor: UserNotificationChannelDescriptor,
  preference: NotificationPreferenceRecord | null,
): UserNotificationChannel {
  return {
    kind: descriptor.kind,
    title: descriptor.title,
    ...(descriptor.description === undefined ? {} : { description: descriptor.description }),
    ...(descriptor.icon === undefined ? {} : { icon: descriptor.icon }),
    ...(descriptor.color === undefined ? {} : { color: descriptor.color }),
    source: descriptor.source,
    addonId: descriptor.addonId,
    configFields: descriptor.configFields,
    connection: descriptor.connection,
    enabledKinds: preference?.enabledKinds ?? [],
    config: descriptor.kind === NOTIFICATION_PUSH_CHANNEL ? {} : (preference?.config ?? {}),
    hasPreference: preference !== null,
  };
}

export function toPushDevice(record: PushSubscriptionRecord): PushDevice {
  return {
    id: record.id,
    endpoint: record.endpoint,
    deviceLabel: record.deviceLabel,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
  };
}
