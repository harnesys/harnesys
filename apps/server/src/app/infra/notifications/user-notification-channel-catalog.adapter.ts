import { Injectable } from '@harnesys/brix';
import { NOTIFICATION_PUSH_CHANNEL } from '@harnesys/contracts';
import { BindingRepositoryPort } from '../../domain/addons/ports/binding-repository.port.ts';
import { OrgAddonRepositoryPort } from '../../domain/addons/ports/org-addon-repository.port.ts';
import type { UserNotificationChannelDescriptor } from '../../domain/notifications/user-notification-channel.ts';
import { UserNotificationChannelCatalogPort } from '../../domain/notifications/user-notification-channel-catalog.port.ts';
import { AddonNotificationChannelRegistry } from '../addons/families/notification/notification.family.ts';
import { l10nText } from '../addons/families/shared.ts';
import { channelConnectionState } from './channel-connection.ts';
import { mapChannelFields } from './channel-fields.ts';

@Injectable()
export class UserNotificationChannelCatalogAdapter extends UserNotificationChannelCatalogPort {
  constructor(
    private readonly registry: AddonNotificationChannelRegistry,
    private readonly orgAddons: OrgAddonRepositoryPort,
    private readonly bindings: BindingRepositoryPort,
  ) {
    super();
  }

  override async list(orgId: string): Promise<UserNotificationChannelDescriptor[]> {
    const channels: UserNotificationChannelDescriptor[] = [webPushChannel()];
    for (const entry of this.registry.list(orgId)) {
      const userDelivery = entry.descriptor.userDelivery;
      if (userDelivery === undefined) {
        continue;
      }
      const state = await channelConnectionState(
        orgId,
        entry.owner.addonId,
        entry.descriptor.connection,
        this.orgAddons,
        this.bindings,
      );
      channels.push({
        kind: entry.descriptor.kind,
        title: l10nText(entry.descriptor.title),
        ...(entry.descriptor.description === undefined
          ? {}
          : { description: l10nText(entry.descriptor.description) }),
        ...(entry.descriptor.icon === undefined ? {} : { icon: entry.descriptor.icon }),
        ...(entry.descriptor.color === undefined ? {} : { color: entry.descriptor.color }),
        source: 'addon',
        addonId: entry.owner.addonId,
        configFields: mapChannelFields(userDelivery.configFields),
        connection: {
          required: entry.descriptor.connection !== undefined,
          connected: state === 'connected',
          ...(entry.descriptor.connection === undefined
            ? {}
            : { label: entry.descriptor.connection }),
        },
      });
    }
    return channels;
  }
}

function webPushChannel(): UserNotificationChannelDescriptor {
  return {
    kind: NOTIFICATION_PUSH_CHANNEL,
    title: 'Push notifications',
    source: 'core',
    addonId: null,
    configFields: [],
    connection: { required: false, connected: true },
  };
}
