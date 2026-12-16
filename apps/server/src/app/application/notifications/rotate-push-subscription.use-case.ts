import { randomBytes } from 'node:crypto';
import { Injectable } from '@harnesys/brix';
import type { PushSubscriptionInput, RotatePushSubscriptionResponse } from '@harnesys/contracts';
import { OrgMachineStore } from '../../domain/machine/org-machine-store.port.ts';
import {
  PushSubscriptionInvalid,
  PushSubscriptionRotationInvalid,
} from '../../domain/notifications/notification-settings.error.ts';
import { validatePushEndpoint } from '../../domain/notifications/push-endpoint.ts';
import {
  isValidPushSubscriptionAuth,
  isValidPushSubscriptionP256dh,
} from '../../domain/notifications/push-keys.ts';
import { PushSubscriptionStorePort } from '../../domain/notifications/push-subscription-store.port.ts';
import { hashToken } from '../identity/hash-token.ts';

export interface RotatePushSubscriptionInput {
  orgId: string;
  token: string;
  subscription: PushSubscriptionInput;
}

@Injectable()
export class RotatePushSubscriptionUseCase {
  constructor(
    private readonly orgs: OrgMachineStore,
    private readonly subscriptions: PushSubscriptionStorePort,
  ) {}

  async execute(input: RotatePushSubscriptionInput): Promise<RotatePushSubscriptionResponse> {
    const { subscription } = input;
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
    if (!this.orgs.list().some((entry) => entry.orgId === input.orgId)) {
      throw new PushSubscriptionRotationInvalid();
    }
    const oldHash = await hashToken(input.token);
    const rotateToken = randomBytes(32).toString('base64url');
    const rotateTokenHash = await hashToken(rotateToken);
    const rotated = await this.subscriptions.rotateByTokenHash(input.orgId, oldHash, {
      endpoint: endpoint.url.toString(),
      p256dh,
      auth,
      expirationTime: subscription.expirationTime,
      rotateTokenHash,
    });
    if (rotated === null) {
      throw new PushSubscriptionRotationInvalid();
    }
    return { rotateToken };
  }
}
