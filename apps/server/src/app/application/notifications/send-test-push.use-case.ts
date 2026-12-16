import { randomUUID } from 'node:crypto';
import { ForbiddenException, Inject, Injectable, Logger } from '@harnesys/brix';
import type { PushTestBody, PushTestResponse } from '@harnesys/contracts';
import { authorize } from '../../domain/identity/authorize.ts';
import type { Principal } from '../../domain/identity/principal.ts';
import {
  PushSubscriptionInvalid,
  PushSubscriptionNotFound,
} from '../../domain/notifications/notification-settings.error.ts';
import { NotificationStorePort } from '../../domain/notifications/notification-store.port.ts';
import { validatePushEndpoint } from '../../domain/notifications/push-endpoint.ts';
import {
  isPrunablePushFailureReason,
  isVapidPushRejection,
} from '../../domain/notifications/push-payload.ts';
import type {
  PushDeliveryPayload,
  PushSendResult,
} from '../../domain/notifications/push-sender.port.ts';
import { PushSenderPort } from '../../domain/notifications/push-sender.port.ts';
import type { PushSubscriptionRecord } from '../../domain/notifications/push-subscription.ts';
import { PushSubscriptionStorePort } from '../../domain/notifications/push-subscription-store.port.ts';
import { ActorDirectory } from '../actors/actor-directory.ts';
import { resolveNotificationSettingsActor } from './notification-settings.actor.ts';

export interface SendTestPushInput {
  principal: Principal;
  orgId: string;
  body: PushTestBody;
}

interface TestPushOutcome {
  sent: number;
  failed: number;
  prunedIds: string[];
}

@Injectable()
export class SendTestPushUseCase {
  private readonly log: Logger;

  constructor(
    private readonly actors: ActorDirectory,
    private readonly subscriptions: PushSubscriptionStorePort,
    private readonly notifications: NotificationStorePort,
    private readonly pushSender: PushSenderPort,
    @Inject(Logger) logger: Logger,
  ) {
    this.log = logger.child('notification-settings');
  }

  async execute(input: SendTestPushInput): Promise<PushTestResponse> {
    if (!authorize(input.principal, 'desk.read', { orgId: input.orgId })) {
      throw new ForbiddenException('desk.read capability is required');
    }
    const actor = await resolveNotificationSettingsActor(this.actors, input.principal, input.orgId);
    const stored = await this.subscriptions.listForActor(input.orgId, actor.id);
    const targets = resolveTargets(stored, input.body.endpoint);
    if (targets.length === 0) {
      return { sent: 0, failed: 0 };
    }
    const unread = await this.notifications.unreadCountForActor(input.orgId, actor.id);
    const payload = buildTestPayload(input.orgId, unread);
    const results = await Promise.allSettled(
      targets.map((subscription) => this.pushSender.send(subscription, payload)),
    );
    const outcome = this.settleResults(input.orgId, actor.id, targets, results);
    if (outcome.prunedIds.length > 0) {
      await this.subscriptions.deleteByIds(input.orgId, outcome.prunedIds);
    }
    return { sent: outcome.sent, failed: outcome.failed };
  }

  private settleResults(
    orgId: string,
    actorId: string,
    targets: readonly PushSubscriptionRecord[],
    results: readonly PromiseSettledResult<PushSendResult>[],
  ): TestPushOutcome {
    const outcome: TestPushOutcome = { sent: 0, failed: 0, prunedIds: [] };
    for (const [index, subscription] of targets.entries()) {
      const result = results[index];
      if (result === undefined) {
        outcome.failed += 1;
        continue;
      }
      if (result.status === 'rejected') {
        outcome.failed += 1;
        this.logRejected(orgId, actorId, subscription, result.reason);
        continue;
      }
      this.collectResult(orgId, actorId, subscription, result.value, outcome);
    }
    return outcome;
  }

  private collectResult(
    orgId: string,
    actorId: string,
    subscription: PushSubscriptionRecord,
    result: PushSendResult,
    outcome: TestPushOutcome,
  ): void {
    if (result.outcome === 'sent') {
      outcome.sent += 1;
      return;
    }
    outcome.failed += 1;
    if (result.outcome === 'expired') {
      outcome.prunedIds.push(subscription.id);
      this.log.info(
        { orgId, actorId, subscriptionId: subscription.id },
        'test push subscription expired and pruned',
      );
      return;
    }
    if (isPrunablePushFailureReason(result.reason)) {
      outcome.prunedIds.push(subscription.id);
      this.log.info(
        { orgId, actorId, subscriptionId: subscription.id },
        'test push subscription is permanently invalid and pruned',
      );
      return;
    }
    const vapidRejected = isVapidPushRejection(result.statusCode, result.reason);
    this.log.warn(
      {
        orgId,
        actorId,
        subscriptionId: subscription.id,
        statusCode: result.statusCode,
        retryable: result.retryable,
        reason: result.reason,
      },
      vapidRejected
        ? 'test push VAPID configuration rejected; check HARNESYS_VAPID_SUBJECT/PUBLIC_KEY/PRIVATE_KEY and PUBLIC_URL'
        : 'test push delivery failed',
    );
  }

  private logRejected(
    orgId: string,
    actorId: string,
    subscription: PushSubscriptionRecord,
    reason: unknown,
  ): void {
    this.log.warn(
      {
        orgId,
        actorId,
        subscriptionId: subscription.id,
        error: reason instanceof Error ? reason.message : String(reason),
      },
      'test push sender rejected unexpectedly',
    );
  }
}

function resolveTargets(
  stored: readonly PushSubscriptionRecord[],
  endpoint: string | undefined,
): PushSubscriptionRecord[] {
  if (endpoint === undefined) {
    return [...stored];
  }
  const validation = validatePushEndpoint(endpoint);
  if (!validation.ok) {
    throw new PushSubscriptionInvalid(validation.message, {
      field: 'endpoint',
      code: validation.code,
    });
  }
  const canonicalEndpoint = validation.url.toString();
  const match = stored.find((subscription) => subscription.endpoint === canonicalEndpoint);
  if (match === undefined) {
    throw new PushSubscriptionNotFound(endpoint);
  }
  return [match];
}

function buildTestPayload(orgId: string, unread: number): PushDeliveryPayload {
  const id = randomUUID();
  return {
    title: 'Harnesys test notification',
    body: 'Push notifications are working on this device.',
    tag: `harnesys-test-${id}`,
    data: {
      notificationId: `test-${id}`,
      orgId,
      kind: 'system',
      sourceKind: 'system',
      sourceId: null,
      url: `/o/${orgId}/`,
      unread,
    },
  };
}
