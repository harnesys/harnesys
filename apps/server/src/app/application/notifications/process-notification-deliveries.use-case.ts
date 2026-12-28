import { Inject, Injectable, Logger } from '@harnesys/brix';
import { NOTIFICATION_PUSH_CHANNEL } from '@harnesys/contracts';
import { ActorDirectoryPort } from '../../domain/actor/actor-directory.port.ts';
import { ApprovalAuthorityPort } from '../../domain/approval/approval-authority.port.ts';
import { isActivePerson } from '../../domain/approval/approval-eligibility.ts';
import { ApprovalStorePort } from '../../domain/approval/approval-store.port.ts';
import type { NotificationDeliveryJob } from '../../domain/notifications/notification-delivery.ts';
import { NotificationDeliveryQueuePort } from '../../domain/notifications/notification-delivery-queue.port.ts';
import type { NotificationPreferenceRecord } from '../../domain/notifications/notification-preference.ts';
import { NotificationPreferenceStorePort } from '../../domain/notifications/notification-preference-store.port.ts';
import {
  buildPushDeliveryPayload,
  isPrunablePushFailureReason,
  isVapidPushRejection,
} from '../../domain/notifications/push-payload.ts';
import {
  PushSenderPort,
  type PushSendResult,
} from '../../domain/notifications/push-sender.port.ts';
import type { PushSubscriptionRecord } from '../../domain/notifications/push-subscription.ts';
import { PushSubscriptionStorePort } from '../../domain/notifications/push-subscription-store.port.ts';
import { normalizeUserDeliveryConfig } from '../../domain/notifications/user-delivery-config.ts';
import { UserNotificationChannelCatalogPort } from '../../domain/notifications/user-notification-channel-catalog.port.ts';
import { UserNotificationChannelDeliveryPort } from '../../domain/notifications/user-notification-channel-delivery.port.ts';
import { approvalDeliveryDropReason } from './approval-delivery.guard.ts';
import {
  loadSweepActor,
  NotificationUnreadService,
  type NotificationUnreadSweepCache,
} from './notification-unread.service.ts';

export const NOTIFICATION_DELIVERY_BATCH_LIMIT = 50;
export const NOTIFICATION_DELIVERY_RETRY_DELAYS_MS = [
  30_000, 120_000, 600_000, 1_800_000, 3_600_000,
] as const;

export interface NotificationDeliveryRunInput {
  orgId: string;
}

export interface NotificationDeliveryRunSummary {
  claimed: number;
  completed: number;
  rescheduled: number;
  dropped: number;
}

type DeliveryOutcome = 'completed' | 'rescheduled' | 'dropped';

interface WebPushBatch {
  pruneIds: string[];
  retryableReasons: string[];
}

@Injectable()
export class ProcessNotificationDeliveriesUseCase {
  private readonly log: Logger;

  constructor(
    private readonly preferences: NotificationPreferenceStorePort,
    private readonly subscriptions: PushSubscriptionStorePort,
    private readonly queue: NotificationDeliveryQueuePort,
    private readonly approvalStore: ApprovalStorePort,
    private readonly approvalAuthority: ApprovalAuthorityPort,
    private readonly actors: ActorDirectoryPort,
    private readonly unread: NotificationUnreadService,
    private readonly pushSender: PushSenderPort,
    private readonly catalog: UserNotificationChannelCatalogPort,
    private readonly addonDelivery: UserNotificationChannelDeliveryPort,
    @Inject(Logger) logger: Logger,
  ) {
    this.log = logger.child('notification-delivery');
  }

  async execute(input: NotificationDeliveryRunInput): Promise<NotificationDeliveryRunSummary> {
    const jobs = await this.queue.claimDue(
      input.orgId,
      new Date().toISOString(),
      NOTIFICATION_DELIVERY_BATCH_LIMIT,
    );
    const summary: NotificationDeliveryRunSummary = {
      claimed: jobs.length,
      completed: 0,
      rescheduled: 0,
      dropped: 0,
    };
    const cache = this.unread.createSweepCache();
    for (const job of jobs) {
      try {
        const renewed = await this.queue.renewLease(input.orgId, job.id, job.claimToken);
        if (!renewed) {
          this.log.warn(this.logContext(job), 'notification delivery lease is stale; skipping job');
          continue;
        }
        summary[await this.processJob(job, cache)] += 1;
      } catch (error) {
        const reason = errorMessage(error);
        this.log.warn(
          { ...this.logContext(job), attempts: job.attempts, error: reason },
          'notification delivery job failed unexpectedly',
        );
        try {
          summary[await this.retryOrDrop(job, reason)] += 1;
        } catch (retryError) {
          this.log.error(
            { ...this.logContext(job), error: errorMessage(retryError) },
            'notification delivery retry update failed',
          );
        }
      }
    }
    return summary;
  }

  private async processJob(
    job: NotificationDeliveryJob,
    cache: NotificationUnreadSweepCache,
  ): Promise<DeliveryOutcome> {
    const actor = await loadSweepActor(this.actors, job.orgId, job.actorId, cache);
    if (actor === null || !isActivePerson(actor)) {
      await this.dropJob(job, 'actor_not_active');
      return 'dropped';
    }
    const dropReason = await approvalDeliveryDropReason(
      this.approvalStore,
      this.approvalAuthority,
      this.actors,
      job,
      cache,
    );
    if (dropReason !== null) {
      await this.dropJob(job, dropReason);
      return 'dropped';
    }
    const preference = await this.preferences.get(job.orgId, job.actorId, job.channel);
    if (preference === null || !preference.enabledKinds.includes(job.snapshot.kind)) {
      await this.dropJob(job, 'preference_disabled');
      return 'dropped';
    }
    if (job.channel === NOTIFICATION_PUSH_CHANNEL) {
      return await this.processWebPush(job, cache);
    }
    return await this.processAddonChannel(job, preference);
  }

  private async processWebPush(
    job: NotificationDeliveryJob,
    cache: NotificationUnreadSweepCache,
  ): Promise<DeliveryOutcome> {
    const subscriptions = await this.subscriptions.listForActor(job.orgId, job.actorId);
    if (subscriptions.length === 0) {
      await this.dropJob(job, 'no_push_subscriptions');
      return 'dropped';
    }
    const unread = await this.unread.forActor(job.orgId, job.actorId, cache);
    const payload = buildPushDeliveryPayload({ snapshot: job.snapshot, unread });
    const results = await Promise.allSettled(
      subscriptions.map((subscription) => this.pushSender.send(subscription, payload)),
    );
    const batch: WebPushBatch = { pruneIds: [], retryableReasons: [] };
    for (const [index, subscription] of subscriptions.entries()) {
      const settled = results[index];
      if (settled !== undefined) {
        this.collectWebPushResult(job, subscription, settled, batch);
      }
    }
    if (batch.pruneIds.length > 0) {
      await this.subscriptions.deleteByIds(job.orgId, batch.pruneIds);
    }
    if (batch.retryableReasons.length > 0) {
      return await this.retryOrDrop(job, batch.retryableReasons.join('; '));
    }
    await this.completeJob(job);
    return 'completed';
  }

  private collectWebPushResult(
    job: NotificationDeliveryJob,
    subscription: PushSubscriptionRecord,
    settled: PromiseSettledResult<PushSendResult>,
    batch: WebPushBatch,
  ): void {
    if (settled.status === 'rejected') {
      const reason = errorMessage(settled.reason);
      batch.retryableReasons.push(reason);
      this.log.warn(
        { ...this.logContext(job), subscriptionId: subscription.id, error: reason },
        'web push sender rejected unexpectedly',
      );
      return;
    }
    const result = settled.value;
    if (result.outcome === 'sent') {
      return;
    }
    if (result.outcome === 'expired') {
      batch.pruneIds.push(subscription.id);
      this.log.info(
        { ...this.logContext(job), subscriptionId: subscription.id },
        'web push subscription expired and pruned',
      );
      return;
    }
    if (result.retryable) {
      const reason = result.reason ?? `http_${result.statusCode ?? 'unknown'}`;
      batch.retryableReasons.push(reason);
      this.log.warn(
        {
          ...this.logContext(job),
          subscriptionId: subscription.id,
          statusCode: result.statusCode,
          error: reason,
        },
        'web push delivery retryable failure',
      );
      return;
    }
    const pruned = isPrunablePushFailureReason(result.reason);
    if (pruned) {
      batch.pruneIds.push(subscription.id);
    }
    const vapidRejected = isVapidPushRejection(result.statusCode, result.reason);
    let message = 'web push delivery failed permanently';
    if (vapidRejected) {
      message =
        'web push VAPID configuration rejected; check HARNESYS_VAPID_SUBJECT/PUBLIC_KEY/PRIVATE_KEY and PUBLIC_URL';
    } else if (pruned) {
      message = 'web push subscription is permanently invalid and pruned';
    }
    this.log.warn(
      {
        ...this.logContext(job),
        subscriptionId: subscription.id,
        statusCode: result.statusCode,
        reason: result.reason,
        pruned,
      },
      message,
    );
  }

  private async processAddonChannel(
    job: NotificationDeliveryJob,
    preference: NotificationPreferenceRecord,
  ): Promise<DeliveryOutcome> {
    const channels = await this.catalog.list(job.orgId);
    const descriptor = channels.find((channel) => channel.kind === job.channel);
    if (descriptor === undefined || descriptor.addonId === null) {
      await this.dropJob(job, 'channel_unavailable');
      return 'dropped';
    }
    if (!descriptor.connection.connected) {
      await this.dropJob(job, 'channel_disconnected');
      return 'dropped';
    }
    const normalized = normalizeUserDeliveryConfig(descriptor.configFields, preference.config);
    if (normalized.issues.length > 0) {
      this.log.warn(
        { ...this.logContext(job), issues: normalized.issues },
        'user notification channel config is invalid',
      );
      await this.dropJob(job, 'invalid_config');
      return 'dropped';
    }
    const result = await this.addonDelivery.deliver({
      orgId: job.orgId,
      addonId: descriptor.addonId,
      channelKind: job.channel,
      recipient: normalized.value,
      snapshot: job.snapshot,
    });
    if (result.outcome === 'delivered') {
      await this.completeJob(job);
      return 'completed';
    }
    if (result.retryable) {
      return await this.retryOrDrop(job, result.reason ?? 'addon_delivery_failed');
    }
    this.log.warn(
      { ...this.logContext(job), reason: result.reason },
      'user notification channel delivery failed permanently',
    );
    await this.dropJob(job, result.reason ?? 'addon_delivery_failed');
    return 'dropped';
  }

  private async retryOrDrop(
    job: NotificationDeliveryJob,
    reason: string,
  ): Promise<DeliveryOutcome> {
    const delayMs = NOTIFICATION_DELIVERY_RETRY_DELAYS_MS[job.attempts - 1];
    if (delayMs === undefined) {
      this.log.error(
        { ...this.logContext(job), attempts: job.attempts, error: reason },
        'notification delivery failed permanently',
      );
      await this.dropJob(job, reason);
      return 'dropped';
    }
    const nextAttemptAt = new Date(Date.now() + delayMs).toISOString();
    const updated = await this.queue.reschedule(job.orgId, job.id, job.claimToken, {
      nextAttemptAt,
      lastError: reason,
    });
    if (!updated) {
      this.log.warn(this.logContext(job), 'notification delivery reschedule lost claim');
      return 'rescheduled';
    }
    this.log.warn(
      { ...this.logContext(job), attempts: job.attempts, nextAttemptAt, error: reason },
      'notification delivery rescheduled',
    );
    return 'rescheduled';
  }

  private async completeJob(job: NotificationDeliveryJob): Promise<void> {
    const completed = await this.queue.complete(job.orgId, job.id, job.claimToken);
    if (!completed) {
      this.log.warn(this.logContext(job), 'notification delivery complete lost claim');
    }
  }

  private async dropJob(job: NotificationDeliveryJob, reason: string): Promise<void> {
    const dropped = await this.queue.drop(job.orgId, job.id, job.claimToken, reason);
    if (!dropped) {
      this.log.warn(this.logContext(job), 'notification delivery drop lost claim');
      return;
    }
    this.log.info({ ...this.logContext(job), reason }, 'notification delivery job dropped');
  }

  private logContext(job: NotificationDeliveryJob) {
    return {
      orgId: job.orgId,
      jobId: job.id,
      notificationId: job.notificationId,
      deliveryKey: job.deliveryKey,
      channel: job.channel,
      actorId: job.actorId,
    };
  }
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
