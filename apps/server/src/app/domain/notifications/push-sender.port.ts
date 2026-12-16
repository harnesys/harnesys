import type { NotificationKind, NotificationSourceKind } from './notification.ts';
import type { PushSubscriptionRecord } from './push-subscription.ts';

export interface PushNotificationData {
  notificationId: string;
  orgId: string;
  kind: NotificationKind;
  sourceKind: NotificationSourceKind | null;
  sourceId: string | null;
  url: string;
  unread: number;
}

export interface PushDeliveryPayload {
  title: string;
  body: string;
  tag: string;
  data: PushNotificationData;
}

export type PushSendResult =
  | { outcome: 'sent'; retryable: false }
  | { outcome: 'expired'; retryable: false }
  | { outcome: 'failed'; retryable: boolean; statusCode?: number; reason?: string };

export abstract class PushSenderPort {
  abstract send(
    subscription: PushSubscriptionRecord,
    payload: PushDeliveryPayload,
  ): Promise<PushSendResult>;

  abstract vapidPublicKey(): string;
}
