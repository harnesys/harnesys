import { describe, expect, test } from 'bun:test';
import { NotificationService } from '../../application/notifications/notification.service.ts';
import { AddonException } from '../../domain/addons/errors.ts';
import type { NotificationDispatchInput } from '../../domain/addons/ports/notification-dispatch.port.ts';
import type {
  NotificationAppendInput,
  NotificationAppendResult,
  NotificationRecord,
  NotificationUnreadSummary,
} from '../../domain/notifications/notification.ts';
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

class RecordingStore extends NotificationStorePort {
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

class RecordingEvents extends NotificationEventsPort {
  readonly emitted: NotificationEvent[] = [];

  override subscribe(): () => void {
    return () => {};
  }
  override emit(_orgId: string, event: NotificationEvent): void {
    this.emitted.push(event);
  }
}

const TELEGRAM_DESCRIPTOR = {
  kind: 'telegram',
  title: 'Telegram',
  connection: 'telegram-bot',
  configFields: [{ key: 'chatId', label: 'Chat id', type: 'text' as const, required: true }],
};

const WEBHOOK_DESCRIPTOR = {
  kind: 'webhook',
  title: 'Webhook',
  configFields: [{ key: 'url', label: 'URL', type: 'url' as const, required: true }],
};

function build() {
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
  return { adapter, catalog, registry, store, events, orgAddons, bindings, supervisor, calls };
}

function dispatchInput(overrides?: Partial<NotificationDispatchInput>): NotificationDispatchInput {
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

describe('NotificationDispatchAdapter', () => {
  test('inbox delivers through NotificationService as an org notice and emits', async () => {
    const { adapter, store, events } = build();
    const outcome = await adapter.deliver(dispatchInput());
    expect(outcome).toBe('notified');
    expect(store.appended).toHaveLength(1);
    expect(store.appended[0]).toMatchObject({
      orgId: OWNER.orgId,
      input: {
        channel: 'inbox',
        title: 'Build failed',
        instanceId: 'inst-1',
        kind: 'system',
        sourceKind: 'system',
      },
    });
    expect(store.appended[0]?.input.recipientActorId).toBeNull();
    expect(events.emitted).toHaveLength(1);
  });

  test('inbox fans out personal notifications to the resolved recipients', async () => {
    const { adapter, store } = build();
    const outcome = await adapter.deliver(
      dispatchInput({ recipientActorIds: ['actor-1', 'actor-2'] }),
    );
    expect(outcome).toBe('notified');
    expect(store.appended.map((row) => row.input.recipientActorId)).toEqual(['actor-1', 'actor-2']);
  });

  test('addon channel runs ensureRunning with a notification reason and delivers via RPC', async () => {
    const { adapter, registry, supervisor, calls } = build();
    registry.register(OWNER, WEBHOOK_DESCRIPTOR);
    const outcome = await adapter.deliver(
      dispatchInput({ channel: 'webhook', recipient: { url: 'https://hook.test' } }),
    );
    expect(outcome).toBe('notified');
    expect(supervisor.ensureCalls).toContain('notification:webhook');
    expect(calls.calls).toHaveLength(1);
    expect(calls.calls[0]).toMatchObject({
      method: 'notification.deliver',
      params: {
        channelKind: 'webhook',
        recipient: { url: 'https://hook.test' },
        event: { name: 'platform:runs:failed', occurredAt: 'now' },
        instanceId: 'inst-1',
      },
      opts: { timeoutMs: 10_000 },
    });
  });

  test('an RPC failure reports failed without throwing', async () => {
    const { adapter, registry, calls } = build();
    registry.register(OWNER, WEBHOOK_DESCRIPTOR);
    calls.failOnce(new Error('addon crashed'));
    const outcome = await adapter.deliver(
      dispatchInput({ channel: 'webhook', recipient: { url: 'https://hook.test' } }),
    );
    expect(outcome).toBe('failed');
  });

  test('a channel whose binding is connected delivers via RPC', async () => {
    const { adapter, registry, calls, bindings } = build();
    registry.register(OWNER, TELEGRAM_DESCRIPTOR);
    void bindings.add({
      orgId: OWNER.orgId,
      addonId: OWNER.addonId,
      connectionId: 'telegram-bot',
      accountId: 'acc-1',
      createdAt: 'now',
    });
    const outcome = await adapter.deliver(
      dispatchInput({ channel: 'telegram', recipient: { chatId: '123' } }),
    );
    expect(outcome).toBe('notified');
    expect(calls.calls[0]?.params).toMatchObject({ channelKind: 'telegram' });
  });

  test('a channel whose add-on connection is unbound reports failed and skips the RPC', async () => {
    const { adapter, registry, calls } = build();
    registry.register(OWNER, TELEGRAM_DESCRIPTOR);
    const outcome = await adapter.deliver(
      dispatchInput({ channel: 'telegram', recipient: { chatId: '123' } }),
    );
    expect(outcome).toBe('failed');
    expect(calls.calls).toHaveLength(0);
  });

  test('a channel kind missing from the registry reports failed', async () => {
    const { adapter } = build();
    const outcome = await adapter.deliver(dispatchInput({ channel: 'telegram' }));
    expect(outcome).toBe('failed');
  });

  test('duplicate channel kinds from different add-ons are rejected at registration', () => {
    const { registry } = build();
    registry.register(OWNER, { ...WEBHOOK_DESCRIPTOR });
    expect(() =>
      registry.register(
        { orgId: OWNER.orgId, addonId: 'other.addon', version: '1.0.0' },
        { ...WEBHOOK_DESCRIPTOR },
      ),
    ).toThrow(AddonException);
    try {
      registry.register(
        { orgId: OWNER.orgId, addonId: 'other.addon', version: '1.0.0' },
        { ...WEBHOOK_DESCRIPTOR },
      );
      expect.unreachable();
    } catch (error) {
      expect(error).toBeInstanceOf(AddonException);
      expect((error as AddonException).message).toContain(
        'channel kind already registered by add-on acme.test',
      );
    }
  });
});

describe('NotificationChannelCatalogAdapter', () => {
  test('lists inbox always plus registry channels with connection state', async () => {
    const { catalog, registry } = build();
    registry.register(OWNER, TELEGRAM_DESCRIPTOR);
    registry.register(OWNER, WEBHOOK_DESCRIPTOR);
    const channels = await catalog.channels(OWNER.orgId);
    expect(channels.map((channel) => channel.kind)).toEqual(['inbox', 'telegram', 'webhook']);
    const inbox = channels[0];
    expect(inbox?.connection).toEqual({ required: false, connected: true });
    const telegram = channels[1];
    expect(telegram?.connection).toEqual({
      required: true,
      connected: false,
      label: 'telegram-bot',
    });
    expect(telegram?.addonId).toBe(OWNER.addonId);
    expect(telegram?.configFields.map((field) => field.key)).toEqual(['chatId']);
    const webhook = channels[2];
    expect(webhook?.connection.required).toBe(false);
    expect(webhook?.connection.connected).toBe(true);
  });
});
