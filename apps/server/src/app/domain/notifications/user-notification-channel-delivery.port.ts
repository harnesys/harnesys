import type { NotificationDeliverySnapshot } from './notification-delivery.ts';

export interface UserNotificationChannelDeliveryInput {
  orgId: string;
  addonId: string;
  channelKind: string;
  recipient: Record<string, string>;
  snapshot: NotificationDeliverySnapshot;
}

export type UserNotificationChannelDeliveryResult =
  | { outcome: 'delivered'; retryable: false }
  | { outcome: 'failed'; retryable: boolean; reason?: string };

export abstract class UserNotificationChannelDeliveryPort {
  abstract deliver(
    input: UserNotificationChannelDeliveryInput,
  ): Promise<UserNotificationChannelDeliveryResult>;
}
