import { Inject, Injectable, Logger } from '@harnesys/brix';
import { isAddonError } from '@harnesys/sdk';
import { AddonException } from '../../domain/addons/errors.ts';
import { AddonCallPort } from '../../domain/addons/ports/addon-call.port.ts';
import { BindingRepositoryPort } from '../../domain/addons/ports/binding-repository.port.ts';
import { InstanceSupervisorPort } from '../../domain/addons/ports/instance-supervisor.port.ts';
import { OrgAddonRepositoryPort } from '../../domain/addons/ports/org-addon-repository.port.ts';
import type {
  UserNotificationChannelDeliveryInput,
  UserNotificationChannelDeliveryResult,
} from '../../domain/notifications/user-notification-channel-delivery.port.ts';
import { UserNotificationChannelDeliveryPort } from '../../domain/notifications/user-notification-channel-delivery.port.ts';
import { AddonNotificationChannelRegistry } from '../addons/families/notification/notification.family.ts';
import { deliverAddonChannel } from './addon-channel-delivery.ts';

const TITLE_FALLBACK = 'Harnesys notification';
const PERMANENT_ADDON_DELIVERY_REASONS: ReadonlySet<string> = new Set([
  'invalid_params',
  'invalid_response',
  'not_found',
  'permission_denied',
  'permission_revoked',
  'conflict',
  'unsupported',
  'incompatible_handlers',
  'account_failed',
  'migration_failed',
  'incompatible',
  'manifest_invalid',
  'quarantined',
]);

@Injectable()
export class UserNotificationChannelDeliveryAdapter extends UserNotificationChannelDeliveryPort {
  private readonly log: Logger;

  constructor(
    private readonly registry: AddonNotificationChannelRegistry,
    private readonly orgAddons: OrgAddonRepositoryPort,
    private readonly bindings: BindingRepositoryPort,
    private readonly supervisor: InstanceSupervisorPort,
    private readonly calls: AddonCallPort,
    @Inject(Logger) logger: Logger,
  ) {
    super();
    this.log = logger.child('user-notification-channel-delivery');
  }

  override async deliver(
    input: UserNotificationChannelDeliveryInput,
  ): Promise<UserNotificationChannelDeliveryResult> {
    const entry = this.registry.find(input.orgId, input.channelKind);
    if (entry === undefined) {
      this.log.warn(
        { orgId: input.orgId, channelKind: input.channelKind },
        'user notification channel is not registered',
      );
      return { outcome: 'failed', retryable: false, reason: 'channel_not_found' };
    }
    if (entry.descriptor.userDelivery === undefined) {
      this.log.warn(
        { orgId: input.orgId, channelKind: input.channelKind },
        'notification channel does not declare user delivery',
      );
      return { outcome: 'failed', retryable: false, reason: 'not_user_delivery_channel' };
    }
    const addonId = entry.owner.addonId;
    const snapshot = input.snapshot;
    const title = snapshot.title.trim() === '' ? TITLE_FALLBACK : snapshot.title.trim();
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
        channelKind: input.channelKind,
        recipient: input.recipient,
        title,
        text: snapshot.text,
        fields: snapshot.fields,
        event: {
          name: `notification.created:${snapshot.kind}`,
          occurredAt: snapshot.createdAt,
        },
        instanceId: snapshot.instanceId?.trim() ? snapshot.instanceId : snapshot.notificationId,
      },
    );
    if (outcome.outcome === 'delivered') {
      return { outcome: 'delivered', retryable: false };
    }
    if (outcome.outcome === 'not_connected') {
      this.log.warn(
        {
          orgId: input.orgId,
          channelKind: input.channelKind,
          addonId,
          state: outcome.state,
        },
        'user notification channel is not connected',
      );
      return { outcome: 'failed', retryable: false, reason: `channel_${outcome.state}` };
    }
    const reason = outcome.error instanceof Error ? outcome.error.message : String(outcome.error);
    const retryable = isRetryableAddonDeliveryError(outcome.error);
    this.log.warn(
      { orgId: input.orgId, channelKind: input.channelKind, addonId, error: reason, retryable },
      'user notification channel delivery failed',
    );
    return { outcome: 'failed', retryable, reason };
  }
}

function isRetryableAddonDeliveryError(error: unknown): boolean {
  if (isAddonError(error)) {
    return error.retryable;
  }
  if (error instanceof AddonException) {
    const retryable =
      readBooleanProperty(error, 'retryable') ?? readBooleanProperty(error.details, 'retryable');
    if (retryable !== null) {
      return retryable;
    }
    return !PERMANENT_ADDON_DELIVERY_REASONS.has(error.reason);
  }
  return true;
}

function readBooleanProperty(value: unknown, key: string): boolean | null {
  if (typeof value !== 'object' || value === null || !(key in value)) {
    return null;
  }
  const property = (value as Record<string, unknown>)[key];
  return typeof property === 'boolean' ? property : null;
}
