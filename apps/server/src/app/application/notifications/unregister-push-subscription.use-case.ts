import { ForbiddenException, Injectable } from '@harnesys/brix';
import type { UnregisterPushSubscriptionBody } from '@harnesys/contracts';
import { authorize } from '../../domain/identity/authorize.ts';
import type { Principal } from '../../domain/identity/principal.ts';
import { PushSubscriptionStorePort } from '../../domain/notifications/push-subscription-store.port.ts';
import { ActorDirectory } from '../actors/actor-directory.ts';
import { resolveNotificationSettingsActor } from './notification-settings.actor.ts';

export interface UnregisterPushSubscriptionInput {
  principal: Principal;
  orgId: string;
  body: UnregisterPushSubscriptionBody;
}

@Injectable()
export class UnregisterPushSubscriptionUseCase {
  constructor(
    private readonly actors: ActorDirectory,
    private readonly subscriptions: PushSubscriptionStorePort,
  ) {}

  async execute(input: UnregisterPushSubscriptionInput): Promise<void> {
    if (!authorize(input.principal, 'desk.read', { orgId: input.orgId })) {
      throw new ForbiddenException('desk.read capability is required');
    }
    const actor = await resolveNotificationSettingsActor(this.actors, input.principal, input.orgId);
    await this.subscriptions.deleteByEndpoint(input.orgId, actor.id, input.body.endpoint);
  }
}
