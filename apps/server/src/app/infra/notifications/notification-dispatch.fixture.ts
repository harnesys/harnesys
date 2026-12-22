import { NotificationService } from '../../application/notifications/notification.service.ts';
import type { NotificationDispatchInput } from '../../domain/addons/ports/notification-dispatch.port.ts';
import type {
  NotificationAppendInput,
  NotificationAppendResult,
  NotificationRecord,
  NotificationUnreadSummary,
} from '../../domain/notifications/notification.ts';
import { NotificationDeliveryEnqueuerPort } from '../../domain/notifications/notification-delivery-enqueuer.port.ts';
import type { NotificationEvent } from '../../domain/notifications/notification-events.port.ts';
import { NotificationEventsPort } from '../../domain/notifications/notification-events.port.ts';
import { NotificationStorePort } from '../../domain/notifications/notification-store.port.ts';
import { AddonNotificationChannelRegistry } from '../addons/families/notification/notification.family.ts';
import { FakeAddonCallPort, FakeLogger, OWNER } from '../addons/families/testing/fakes.ts';
import {
  FakeBindingRepository,
  FakeInstanceSupervisor,
  FakeOrgAddonRepository,
} from '../addons/families/testing/repo-fakes.ts';
import { directTransactions } from '../persistence/transaction/org-transaction.fixture.ts';
import { NotificationChannelCatalogAdapter } from './notification-channel-catalog.adapter.ts';
import { NotificationDispatchAdapter } from './notification-dispatch.adapter.ts';
import { UserNotificationChannelCatalogAdapter } from './user-notification-channel-catalog.adapter.ts';
import { UserNotificationChannelDeliveryAdapter } from './user-notification-channel-delivery.adapter.ts';

export { OWNER };

export class RecordingStore extends NotificationStorePort {
  readonly appended: Array<{ orgId: string; input: NotificationAppendInput }> = [];

  override async append(
    orgId: string,
    input: NotificationAppendInput,
  ): Promise<NotificationAppendResult> {
    this.appended.push({ orgId, input });
    return {
      record: {
        id: crypto.randomUUID(),
        orgId,
        channel: input.channel,
        title: input.title,
        text: input.text,
        fields: input.fields,
        readAt: null,
        createdAt: new Date().toISOString(),
        instanceId: input.instanceId,
        recipientActorId: input.recipientActorId ?? null,
        kind: input.kind ?? 'system',
        sourceKind: input.sourceKind ?? null,
        sourceId: input.sourceId ?? null,
        deliveredAt: null,
        archivedAt: null,
      },
      created: true,
    };
  }
  override async list(): Promise<NotificationRecord[]> {
    return [];
  }
  override async listForActor(): Promise<NotificationRecord[]> {
    return [];
  }
  override async markRead(): Promise<NotificationRecord | null> {
    return null;
  }
  override async markReadForActor(): Promise<NotificationRecord | null> {
    return null;
  }
  override async markDeliveredForActor(): Promise<number> {
    return 0;
  }
  override async markAllReadForActor(): Promise<number> {
    return 0;
  }
  override async deleteForActor(): Promise<boolean> {
    return false;
  }
  override async archiveForActor(): Promise<NotificationRecord | null> {
    return null;
  }
  override async unreadCount(): Promise<number> {
    return 0;
  }
  override async unreadCountForActor(): Promise<number> {
    return 0;
  }
  override async unreadSummaryForActor(): Promise<NotificationUnreadSummary> {
    return { unread: 0, assignments: 0, mentions: 0 };
  }
}

export class RecordingEvents extends NotificationEventsPort {
  readonly emitted: NotificationEvent[] = [];

  override subscribe(): () => void {
    return () => {};
  }
  override emit(_orgId: string, event: NotificationEvent): void {
    this.emitted.push(event);
  }
}

export class NullNotificationDeliveryEnqueuer extends NotificationDeliveryEnqueuerPort {
  override async enqueue(): Promise<void> {}
}

export const TELEGRAM_DESCRIPTOR = {
  kind: 'telegram',
  title: 'Telegram',
  connection: 'telegram-bot',
  configFields: [{ key: 'chatId', label: 'Chat id', type: 'text' as const, required: true }],
};

export const USER_DELIVERY_DESCRIPTOR = {
  kind: 'telegram-user',
  title: 'Telegram',
  description: 'Send Telegram messages',
  connection: 'telegram-bot',
  configFields: [
    { key: 'triggerChatId', label: 'Trigger chat', type: 'text' as const, required: true },
  ],
  userDelivery: {
    configFields: [{ key: 'chatId', label: 'Chat id', type: 'text' as const, required: true }],
  },
};

export const WEBHOOK_DESCRIPTOR = {
  kind: 'webhook',
  title: 'Webhook',
  configFields: [{ key: 'url', label: 'URL', type: 'url' as const, required: true }],
};

export function buildDispatchHarness() {
  const registry = new AddonNotificationChannelRegistry();
  const store = new RecordingStore();
  const events = new RecordingEvents();
  const orgAddons = new FakeOrgAddonRepository();
  const bindings = new FakeBindingRepository();
  const supervisor = new FakeInstanceSupervisor();
  const calls = new FakeAddonCallPort();
  const notifications = new NotificationService(
    store,
    events,
    new FakeLogger(),
    directTransactions(),
    new NullNotificationDeliveryEnqueuer(),
  );
  const adapter = new NotificationDispatchAdapter(
    notifications,
    registry,
    orgAddons,
    bindings,
    supervisor,
    calls,
    new FakeLogger(),
  );
  const catalog = new NotificationChannelCatalogAdapter(registry, orgAddons, bindings);
  const userCatalog = new UserNotificationChannelCatalogAdapter(registry, orgAddons, bindings);
  const userDelivery = new UserNotificationChannelDeliveryAdapter(
    registry,
    orgAddons,
    bindings,
    supervisor,
    calls,
    new FakeLogger(),
  );
  void orgAddons.upsert({
    orgId: OWNER.orgId,
    addonId: OWNER.addonId,
    version: OWNER.version,
    enabled: true,
    grantsJson: '[]',
    grantsDigest: 'd',
    configJson: '{}',
    health: 'running',
    lastError: null,
    createdAt: 't0',
    updatedAt: 't0',
  });
  return {
    adapter,
    catalog,
    userCatalog,
    userDelivery,
    registry,
    store,
    events,
    orgAddons,
    bindings,
    supervisor,
    calls,
  };
}

export function dispatchInput(
  overrides?: Partial<NotificationDispatchInput>,
): NotificationDispatchInput {
  return {
    orgId: OWNER.orgId,
    instanceId: 'inst-1',
    channel: 'inbox',
    recipient: {},
    title: 'Build failed',
    text: 'run 42 broke',
    fields: [{ label: 'CI', value: 'fail' }],
    event: { name: 'platform:runs:failed', occurredAt: 'now' },
    ...(overrides ?? {}),
  };
}
