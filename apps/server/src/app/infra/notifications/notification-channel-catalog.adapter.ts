import { Injectable } from '@harnesys/brix';
import { BindingRepositoryPort } from '../../domain/addons/ports/binding-repository.port.ts';
import type { NotificationChannelDescriptor } from '../../domain/addons/ports/notification-channel-catalog.port.ts';
import { NotificationChannelCatalogPort } from '../../domain/addons/ports/notification-channel-catalog.port.ts';
import { OrgAddonRepositoryPort } from '../../domain/addons/ports/org-addon-repository.port.ts';
import { INBOX_CHANNEL, INBOX_CHANNEL_OWNER } from '../../domain/notifications/notification.ts';
import { AddonNotificationChannelRegistry } from '../addons/families/notification/notification.family.ts';
import { l10nText } from '../addons/families/shared.ts';
import { channelConnectionState } from './channel-connection.ts';
import { mapChannelFields } from './channel-fields.ts';

@Injectable()
export class NotificationChannelCatalogAdapter extends NotificationChannelCatalogPort {
  constructor(
    private readonly registry: AddonNotificationChannelRegistry,
    private readonly orgAddons: OrgAddonRepositoryPort,
    private readonly bindings: BindingRepositoryPort,
  ) {
    super();
  }

  override async channels(orgId: string): Promise<NotificationChannelDescriptor[]> {
    const channels: NotificationChannelDescriptor[] = [inboxChannel()];
    for (const entry of this.registry.list(orgId)) {
      const state = await channelConnectionState(
        orgId,
        entry.owner.addonId,
        entry.descriptor.connection,
        this.orgAddons,
        this.bindings,
      );
      channels.push({
        addonId: entry.owner.addonId,
        kind: entry.descriptor.kind,
        title: l10nText(entry.descriptor.title),
        ...(entry.descriptor.description === undefined
          ? {}
          : { description: l10nText(entry.descriptor.description) }),
        ...(entry.descriptor.icon === undefined ? {} : { icon: entry.descriptor.icon }),
        ...(entry.descriptor.color === undefined ? {} : { color: entry.descriptor.color }),
        configFields: mapChannelFields(entry.descriptor.configFields),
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

function inboxChannel(): NotificationChannelDescriptor {
  return {
    addonId: INBOX_CHANNEL_OWNER,
    kind: INBOX_CHANNEL,
    title: 'Inbox',
    description: 'Stored in the org inbox and shown in the web UI bell',
    icon: 'bell',
    configFields: [],
    connection: { required: false, connected: true },
  };
}
