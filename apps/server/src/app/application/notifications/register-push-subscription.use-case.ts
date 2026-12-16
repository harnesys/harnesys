import { randomBytes } from 'node:crypto';
import { ForbiddenException, Injectable } from '@harnesys/brix';
import type {
  RegisterPushSubscriptionBody,
  RegisterPushSubscriptionResponse,
} from '@harnesys/contracts';
import { DEFAULT_PUSH_NOTIFICATION_KINDS, NOTIFICATION_PUSH_CHANNEL } from '@harnesys/contracts';
import { authorize } from '../../domain/identity/authorize.ts';
import type { Principal } from '../../domain/identity/principal.ts';
import { NotificationPreferenceStorePort } from '../../domain/notifications/notification-preference-store.port.ts';
import { PushSubscriptionInvalid } from '../../domain/notifications/notification-settings.error.ts';
import { validatePushEndpoint } from '../../domain/notifications/push-endpoint.ts';
import {
  isValidPushSubscriptionAuth,
  isValidPushSubscriptionP256dh,
} from '../../domain/notifications/push-keys.ts';
import { PushSubscriptionStorePort } from '../../domain/notifications/push-subscription-store.port.ts';
import { OrgTransactionPort } from '../../domain/persistence/org-transaction.port.ts';
import { ActorDirectory } from '../actors/actor-directory.ts';
import { hashToken } from '../identity/hash-token.ts';
import { resolveNotificationSettingsActor } from './notification-settings.actor.ts';
import { toPushDevice } from './notification-settings.mapper.ts';

export interface RegisterPushSubscriptionInput {
  principal: Principal;
  orgId: string;
  body: RegisterPushSubscriptionBody;
}

@Injectable()
export class RegisterPushSubscriptionUseCase {
  constructor(
    private readonly actors: ActorDirectory,
    private readonly preferences: NotificationPreferenceStorePort,
    private readonly subscriptions: PushSubscriptionStorePort,
    private readonly transactions: OrgTransactionPort,
  ) {}

  async execute(input: RegisterPushSubscriptionInput): Promise<RegisterPushSubscriptionResponse> {
    if (!authorize(input.principal, 'desk.read', { orgId: input.orgId })) {
      throw new ForbiddenException('desk.read capability is required');
    }
    const actor = await resolveNotificationSettingsActor(this.actors, input.principal, input.orgId);
    const { subscription, deviceLabel } = input.body;
    const endpoint = validatePushEndpoint(subscription.endpoint.trim());
    if (!endpoint.ok) {
      throw new PushSubscriptionInvalid(endpoint.message, {
        field: 'subscription.endpoint',
        code: endpoint.code,
      });
    }
    const p256dh = subscription.keys.p256dh.trim();
    const auth = subscription.keys.auth.trim();
    if (!isValidPushSubscriptionP256dh(p256dh)) {
      throw new PushSubscriptionInvalid('push subscription p256dh key is invalid', {
        field: 'subscription.keys.p256dh',
      });
    }
    if (!isValidPushSubscriptionAuth(auth)) {
      throw new PushSubscriptionInvalid('push subscription auth key is invalid', {
        field: 'subscription.keys.auth',
      });
    }
    const rotateToken = randomBytes(32).toString('base64url');
    const rotateTokenHash = await hashToken(rotateToken);
    const record = await this.transactions.runInTransaction(
      input.orgId,
      async () => {
        const stored = await this.subscriptions.upsert(input.orgId, actor.id, {
          endpoint: endpoint.url.toString(),
          p256dh,
          auth,
          expirationTime: subscription.expirationTime,
          deviceLabel: deviceLabel ?? null,
          rotateTokenHash,
        });
        await this.preferences.insertIfAbsent(input.orgId, actor.id, {
          channel: NOTIFICATION_PUSH_CHANNEL,
          enabledKinds: DEFAULT_PUSH_NOTIFICATION_KINDS,
          config: {},
        });
        return stored;
      },
      'register push subscription',
    );
    return { device: toPushDevice(record), rotateToken };
  }
}
