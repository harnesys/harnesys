import { Injectable } from '@harnesys/brix';
import { NOTIFICATION_PUSH_CHANNEL } from '@harnesys/contracts';
import type { NotificationRecord } from '../../domain/notifications/notification.ts';
import type {
  NotificationDeliveryQueueEntry,
  NotificationDeliverySnapshot,
} from '../../domain/notifications/notification-delivery.ts';
import { NotificationDeliveryEnqueuerPort } from '../../domain/notifications/notification-delivery-enqueuer.port.ts';
import { NotificationDeliveryQueuePort } from '../../domain/notifications/notification-delivery-queue.port.ts';
import { NotificationPreferenceStorePort } from '../../domain/notifications/notification-preference-store.port.ts';
import { PushSubscriptionStorePort } from '../../domain/notifications/push-subscription-store.port.ts';

@Injectable()
export class NotificationDeliveryService extends NotificationDeliveryEnqueuerPort {
  constructor(
    private readonly preferences: NotificationPreferenceStorePort,
    private readonly subscriptions: PushSubscriptionStorePort,
    private readonly queue: NotificationDeliveryQueuePort,
  ) {
    super();
  }

  override async enqueue(orgId: string, notification: NotificationRecord): Promise<void> {
    const actorId = notification.recipientActorId;
    if (actorId === null) {
      return;
    }
    const preferences = await this.preferences.listForActor(orgId, actorId);
    const snapshot: NotificationDeliverySnapshot = {
      orgId,
      notificationId: notification.id,
      actorId,
      title: notification.title,
      text: notification.text,
      fields: notification.fields,
      kind: notification.kind,
      sourceKind: notification.sourceKind,
      sourceId: notification.sourceId,
      instanceId: notification.instanceId,
      createdAt: notification.createdAt,
    };
    const nextAttemptAt = new Date().toISOString();
    const entries: NotificationDeliveryQueueEntry[] = [];
    for (const preference of preferences) {
      if (!preference.enabledKinds.includes(notification.kind)) {
        continue;
      }
      if (preference.channel === NOTIFICATION_PUSH_CHANNEL) {
        const subscriptions = await this.subscriptions.listForActor(orgId, actorId);
        if (subscriptions.length === 0) {
          continue;
        }
      }
      entries.push({
        notificationId: notification.id,
        actorId,
        channel: preference.channel,
        snapshot,
        nextAttemptAt,
      });
    }
    if (entries.length > 0) {
      await this.queue.enqueue(orgId, entries);
    }
  }
}
