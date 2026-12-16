import { ForbiddenException, Injectable } from '@harnesys/brix';
import type {
  UpdateUserNotificationChannelBody,
  UserNotificationChannel,
} from '@harnesys/contracts';
import { authorize } from '../../domain/identity/authorize.ts';
import type { Principal } from '../../domain/identity/principal.ts';
import { NotificationPreferenceStorePort } from '../../domain/notifications/notification-preference-store.port.ts';
import {
  NotificationChannelConfigInvalid,
  NotificationChannelNotFound,
} from '../../domain/notifications/notification-settings.error.ts';
import { normalizeUserDeliveryConfig } from '../../domain/notifications/user-delivery-config.ts';
import { UserNotificationChannelCatalogPort } from '../../domain/notifications/user-notification-channel-catalog.port.ts';
import { ActorDirectory } from '../actors/actor-directory.ts';
import { resolveNotificationSettingsActor } from './notification-settings.actor.ts';
import { toUserNotificationChannel } from './notification-settings.mapper.ts';

export interface UpdateNotificationChannelInput {
  principal: Principal;
  orgId: string;
  kind: string;
  body: UpdateUserNotificationChannelBody;
}

@Injectable()
export class UpdateNotificationChannelUseCase {
  constructor(
    private readonly actors: ActorDirectory,
    private readonly catalog: UserNotificationChannelCatalogPort,
    private readonly preferences: NotificationPreferenceStorePort,
  ) {}

  async execute(input: UpdateNotificationChannelInput): Promise<UserNotificationChannel> {
    if (!authorize(input.principal, 'desk.read', { orgId: input.orgId })) {
      throw new ForbiddenException('desk.read capability is required');
    }
    const actor = await resolveNotificationSettingsActor(this.actors, input.principal, input.orgId);
    const channel = (await this.catalog.list(input.orgId)).find(
      (descriptor) => descriptor.kind === input.kind,
    );
    if (channel === undefined) {
      throw new NotificationChannelNotFound(input.kind);
    }
    const normalized = normalizeUserDeliveryConfig(channel.configFields, input.body.config);
    if (normalized.issues.length > 0) {
      throw new NotificationChannelConfigInvalid(input.kind, normalized.issues);
    }
    const preference = await this.preferences.upsert(input.orgId, actor.id, {
      channel: input.kind,
      enabledKinds: [...new Set(input.body.enabledKinds)],
      config: normalized.value,
    });
    return toUserNotificationChannel(channel, preference);
  }
}
