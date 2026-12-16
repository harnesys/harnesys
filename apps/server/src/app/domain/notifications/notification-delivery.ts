import type { NotificationField } from '@harnesys/contracts';
import type { NotificationKind, NotificationSourceKind } from './notification.ts';

export interface NotificationDeliverySnapshot {
  orgId: string;
  notificationId: string;
  actorId: string;
  title: string;
  text: string;
  fields: NotificationField[];
  kind: NotificationKind;
  sourceKind: NotificationSourceKind | null;
  sourceId: string | null;
  instanceId: string | null;
  createdAt: string;
}

export interface NotificationDeliveryQueueEntry {
  notificationId: string | null;
  deliveryKey: string;
  actorId: string;
  channel: string;
  snapshot: NotificationDeliverySnapshot;
  nextAttemptAt: string;
}

export interface NotificationDeliveryJob {
  orgId: string;
  id: string;
  notificationId: string | null;
  deliveryKey: string;
  actorId: string;
  channel: string;
  snapshot: NotificationDeliverySnapshot;
  attempts: number;
  nextAttemptAt: string;
  lockedUntil: string;
  claimToken: string;
  lastError: string | null;
  createdAt: string;
}

export interface NotificationDeliveryRescheduleInput {
  nextAttemptAt: string;
  lastError: string | null;
}
