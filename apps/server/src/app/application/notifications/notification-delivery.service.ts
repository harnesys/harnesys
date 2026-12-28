import { Inject, Injectable, Logger } from '@harnesys/brix';
import { NOTIFICATION_PUSH_CHANNEL } from '@harnesys/contracts';
import type { ActorRecord } from '../../domain/actor/actor.ts';
import { ActorDirectoryPort } from '../../domain/actor/actor-directory.port.ts';
import { isActivePerson } from '../../domain/approval/approval-eligibility.ts';
import type { ApprovalDeliveryInput } from '../../domain/notifications/approval-notification-delivery.port.ts';
import type { NotificationRecord } from '../../domain/notifications/notification.ts';
import type {
  NotificationDeliveryQueueEntry,
  NotificationDeliverySnapshot,
} from '../../domain/notifications/notification-delivery.ts';
import { NotificationDeliveryEnqueuerPort } from '../../domain/notifications/notification-delivery-enqueuer.port.ts';
import { NotificationDeliveryQueuePort } from '../../domain/notifications/notification-delivery-queue.port.ts';
import { NotificationPreferenceStorePort } from '../../domain/notifications/notification-preference-store.port.ts';
import { PushSubscriptionStorePort } from '../../domain/notifications/push-subscription-store.port.ts';

export const NOTIFICATION_ORG_NOTICE_DELIVERY_MAX_RECIPIENTS = 100;

interface EnqueueActorInput {
  orgId: string;
  actorId: string;
  actor?: ActorRecord | null;
  deliveryKey: string;
  notificationId: string | null;
  snapshot: NotificationDeliverySnapshot;
  nextAttemptAt: string;
}

@Injectable()
export class NotificationDeliveryService extends NotificationDeliveryEnqueuerPort {
  private readonly log: Logger;

  constructor(
    private readonly preferences: NotificationPreferenceStorePort,
    private readonly subscriptions: PushSubscriptionStorePort,
    private readonly queue: NotificationDeliveryQueuePort,
    private readonly actors: ActorDirectoryPort,
    @Inject(Logger) logger: Logger,
  ) {
    super();
    this.log = logger.child('notification-delivery');
  }

  override async enqueue(orgId: string, notification: NotificationRecord): Promise<void> {
    const deliveryKey = `notification:${notification.id}`;
    const nextAttemptAt = new Date().toISOString();
    const entries =
      notification.recipientActorId === null
        ? await this.enqueueOrgNotice(orgId, notification, deliveryKey, nextAttemptAt)
        : await this.enqueueActor({
            orgId,
            actorId: notification.recipientActorId,
            deliveryKey,
            notificationId: notification.id,
            snapshot: this.notificationSnapshot(orgId, notification, notification.recipientActorId),
            nextAttemptAt,
          });
    if (entries.length > 0) {
      await this.queue.enqueue(orgId, entries);
    }
  }

  async enqueueApproval(orgId: string, input: ApprovalDeliveryInput): Promise<void> {
    const deliveryKey = `approval:${input.approvalId}`;
    const nextAttemptAt = new Date().toISOString();
    const entries: NotificationDeliveryQueueEntry[] = [];
    for (const actorId of new Set(input.recipientActorIds)) {
      const snapshot: NotificationDeliverySnapshot = {
        orgId,
        notificationId: input.approvalId,
        actorId,
        title: input.title,
        text: input.text,
        fields: [],
        kind: 'approval',
        sourceKind: 'approval',
        sourceId: input.approvalId,
        instanceId: null,
        createdAt: input.createdAt,
      };
      entries.push(
        ...(await this.enqueueActor({
          orgId,
          actorId,
          deliveryKey,
          notificationId: null,
          snapshot,
          nextAttemptAt,
        })),
      );
    }
    if (entries.length > 0) {
      await this.queue.enqueue(orgId, entries);
    }
  }

  private async enqueueOrgNotice(
    orgId: string,
    notification: NotificationRecord,
    deliveryKey: string,
    nextAttemptAt: string,
  ): Promise<NotificationDeliveryQueueEntry[]> {
    const activeUsers = activeUserActors(await this.actors.listAll(orgId));
    const entries: NotificationDeliveryQueueEntry[] = [];
    let selected = 0;
    for (const [index, actor] of activeUsers.entries()) {
      const actorEntries = await this.enqueueActor({
        orgId,
        actorId: actor.id,
        actor,
        deliveryKey,
        notificationId: notification.id,
        snapshot: this.notificationSnapshot(orgId, notification, actor.id),
        nextAttemptAt,
      });
      if (actorEntries.length === 0) {
        continue;
      }
      entries.push(...actorEntries);
      selected += 1;
      if (selected >= NOTIFICATION_ORG_NOTICE_DELIVERY_MAX_RECIPIENTS) {
        if (index + 1 < activeUsers.length) {
          this.log.warn(
            {
              orgId,
              notificationId: notification.id,
              requested: activeUsers.length,
              selected,
            },
            'notification.org_notice.delivery_truncated',
          );
        }
        break;
      }
    }
    return entries;
  }

  private async enqueueActor(input: EnqueueActorInput): Promise<NotificationDeliveryQueueEntry[]> {
    const { orgId, actorId, deliveryKey, notificationId, snapshot, nextAttemptAt } = input;
    const actor =
      input.actor !== undefined ? input.actor : await this.actors.findById(orgId, actorId);
    if (!isActivePerson(actor)) {
      return [];
    }
    const preferences = await this.preferences.listForActor(orgId, actorId);
    const matching = preferences.filter((preference) =>
      preference.enabledKinds.includes(snapshot.kind),
    );
    if (matching.length === 0) {
      return [];
    }
    let hasPushSubscriptions: boolean | null = null;
    const entries: NotificationDeliveryQueueEntry[] = [];
    for (const preference of matching) {
      if (preference.channel === NOTIFICATION_PUSH_CHANNEL) {
        if (hasPushSubscriptions === null) {
          hasPushSubscriptions = (await this.subscriptions.listForActor(orgId, actorId)).length > 0;
        }
        if (!hasPushSubscriptions) {
          continue;
        }
      }
      entries.push({
        notificationId,
        deliveryKey,
        actorId,
        channel: preference.channel,
        snapshot,
        nextAttemptAt,
      });
    }
    return entries;
  }

  private notificationSnapshot(
    orgId: string,
    notification: NotificationRecord,
    actorId: string,
  ): NotificationDeliverySnapshot {
    return {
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
  }
}

function activeUserActors(actors: readonly ActorRecord[]): ActorRecord[] {
  const seen = new Set<string>();
  const selected: ActorRecord[] = [];
  for (const actor of actors) {
    if (!isActivePerson(actor) || seen.has(actor.id)) {
      continue;
    }
    seen.add(actor.id);
    selected.push(actor);
  }
  return selected;
}
