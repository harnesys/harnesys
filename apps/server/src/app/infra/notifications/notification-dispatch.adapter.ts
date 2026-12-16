import { Inject, Injectable, Logger } from '@harnesys/brix';
import { NotificationService } from '../../application/notifications/notification.service.ts';
import { AddonCallPort } from '../../domain/addons/ports/addon-call.port.ts';
import { BindingRepositoryPort } from '../../domain/addons/ports/binding-repository.port.ts';
import { InstanceSupervisorPort } from '../../domain/addons/ports/instance-supervisor.port.ts';
import type { NotificationDispatchInput } from '../../domain/addons/ports/notification-dispatch.port.ts';
import { NotificationDispatchPort } from '../../domain/addons/ports/notification-dispatch.port.ts';
import { OrgAddonRepositoryPort } from '../../domain/addons/ports/org-addon-repository.port.ts';
import { INBOX_CHANNEL } from '../../domain/notifications/notification.ts';
import { AddonNotificationChannelRegistry } from '../addons/families/notification/notification.family.ts';
import { deliverAddonChannel } from './addon-channel-delivery.ts';
import { channelConnectionFix } from './channel-connection.ts';

@Injectable()
export class NotificationDispatchAdapter extends NotificationDispatchPort {
  private readonly logger: Logger;

  constructor(
    private readonly notifications: NotificationService,
    private readonly registry: AddonNotificationChannelRegistry,
    private readonly orgAddons: OrgAddonRepositoryPort,
    private readonly bindings: BindingRepositoryPort,
    private readonly supervisor: InstanceSupervisorPort,
    private readonly calls: AddonCallPort,
    @Inject(Logger) logger: Logger,
  ) {
    super();
    this.logger = logger.child('notifications-dispatch');
  }

  override async deliver(input: NotificationDispatchInput): Promise<'notified' | 'failed'> {
    if (input.channel === INBOX_CHANNEL) {
      return await this.deliverInbox(input);
    }
    const entry = this.registry.find(input.orgId, input.channel);
    if (entry === undefined) {
      this.logger.warn(
        { orgId: input.orgId, instanceId: input.instanceId, channel: input.channel },
        `unknown notification channel: ${input.channel} — valid channels: ${this.validChannels(input.orgId)}; connect the channel add-on first if it is missing`,
      );
      return 'failed';
    }
    const addonId = entry.owner.addonId;
    const outcome = await deliverAddonChannel(
      {
        orgAddons: this.orgAddons,
        bindings: this.bindings,
        supervisor: this.supervisor,
        calls: this.calls,
      },
      {
        orgId: input.orgId,
        addonId,
        connection: entry.descriptor.connection,
        channelKind: input.channel,
        recipient: input.recipient,
        title: input.title,
        text: input.text,
        fields: input.fields,
        event: input.event,
        instanceId: input.instanceId,
      },
    );
    if (outcome.outcome === 'not_connected') {
      this.logger.warn(
        {
          orgId: input.orgId,
          instanceId: input.instanceId,
          channel: input.channel,
          state: outcome.state,
        },
        `notification channel ${input.channel} is not ready: ${channelConnectionFix(
          addonId,
          entry.descriptor.connection,
          outcome.state,
        )}; the fire stays failed until the channel is connected`,
      );
      return 'failed';
    }
    if (outcome.outcome === 'failed') {
      this.logger.warn(
        {
          orgId: input.orgId,
          instanceId: input.instanceId,
          channel: input.channel,
          addonId,
          error: outcome.error instanceof Error ? outcome.error.message : String(outcome.error),
        },
        `notification channel ${input.channel} deliver failed via add-on ${addonId}; check the add-on runtime and retry the fire`,
      );
      return 'failed';
    }
    return 'notified';
  }

  private async deliverInbox(input: NotificationDispatchInput): Promise<'notified' | 'failed'> {
    const result = await this.notifications.notify({
      orgId: input.orgId,
      kind: 'system',
      sourceKind: 'system',
      sourceId: input.deliveryKey ?? `${input.event.name}:${input.event.occurredAt}`,
      title: input.title,
      text: input.text,
      fields: input.fields,
      instanceId: input.instanceId,
      recipientActorIds: input.recipientActorIds ?? [],
    });
    return result.delivered + result.duplicates > 0 ? 'notified' : 'failed';
  }

  private validChannels(orgId: string): string {
    const kinds = [
      INBOX_CHANNEL,
      ...this.registry.list(orgId).map((entry) => entry.descriptor.kind),
    ];
    return kinds.join(', ');
  }
}
