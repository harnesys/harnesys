import { ForbiddenException, Injectable } from '@harnesys/brix';
import type { NotificationSettingsResponse, UserNotificationChannel } from '@harnesys/contracts';
import { authorize } from '../../domain/identity/authorize.ts';
import type { Principal } from '../../domain/identity/principal.ts';
import type { NotificationPreferenceRecord } from '../../domain/notifications/notification-preference.ts';
import { NotificationPreferenceStorePort } from '../../domain/notifications/notification-preference-store.port.ts';
import { PushSenderPort } from '../../domain/notifications/push-sender.port.ts';
import { PushSubscriptionStorePort } from '../../domain/notifications/push-subscription-store.port.ts';
import { UserNotificationChannelCatalogPort } from '../../domain/notifications/user-notification-channel-catalog.port.ts';
import { ActorDirectory } from '../actors/actor-directory.ts';
import { resolveNotificationSettingsActor } from './notification-settings.actor.ts';
import { toPushDevice, toUserNotificationChannel } from './notification-settings.mapper.ts';

export interface GetNotificationSettingsInput {
  principal: Principal;
  orgId: string;
}

@Injectable()
export class GetNotificationSettingsUseCase {
  constructor(
    private readonly actors: ActorDirectory,
    private readonly catalog: UserNotificationChannelCatalogPort,
    private readonly preferences: NotificationPreferenceStorePort,
    private readonly subscriptions: PushSubscriptionStorePort,
    private readonly pushSender: PushSenderPort,
  ) {}

  async execute(input: GetNotificationSettingsInput): Promise<NotificationSettingsResponse> {
    if (!authorize(input.principal, 'desk.read', { orgId: input.orgId })) {
      throw new ForbiddenException('desk.read capability is required');
    }
    const actor = await resolveNotificationSettingsActor(this.actors, input.principal, input.orgId);
    const [descriptors, preferences, subscriptions] = await Promise.all([
      this.catalog.list(input.orgId),
      this.preferences.listForActor(input.orgId, actor.id),
      this.subscriptions.listForActor(input.orgId, actor.id),
    ]);
    const preferencesByChannel = new Map<string, NotificationPreferenceRecord>(
      preferences.map((preference) => [preference.channel, preference]),
    );
    const channels: UserNotificationChannel[] = descriptors.map((descriptor) =>
      toUserNotificationChannel(descriptor, preferencesByChannel.get(descriptor.kind) ?? null),
    );
    return {
      channels,
      push: {
        vapidPublicKey: this.pushSender.vapidPublicKey(),
        devices: subscriptions.map(toPushDevice),
      },
    };
  }
}
