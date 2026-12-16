import { describe, expect, test } from 'bun:test';
import { AddonException } from '../../domain/addons/errors.ts';
import type { NotificationDeliverySnapshot } from '../../domain/notifications/notification-delivery.ts';
import {
  buildDispatchHarness as build,
  dispatchInput,
  OWNER,
  TELEGRAM_DESCRIPTOR,
  USER_DELIVERY_DESCRIPTOR,
  WEBHOOK_DESCRIPTOR,
} from './notification-dispatch.fixture.ts';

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

  test('reserved core channel kinds are rejected at registration', () => {
    const { registry } = build();
    for (const kind of ['inbox', 'web-push']) {
      expect(() => registry.register(OWNER, { ...WEBHOOK_DESCRIPTOR, kind })).toThrow(
        AddonException,
      );
      try {
        registry.register(OWNER, { ...WEBHOOK_DESCRIPTOR, kind });
        expect.unreachable();
      } catch (error) {
        expect((error as AddonException).message).toContain('reserved for core notifications');
      }
    }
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

function snapshotOf(
  overrides?: Partial<NotificationDeliverySnapshot>,
): NotificationDeliverySnapshot {
  return {
    orgId: OWNER.orgId,
    notificationId: 'notif-1',
    actorId: 'actor-1',
    title: '  ',
    text: 'Build failed',
    fields: [{ label: 'CI', value: 'fail' }],
    kind: 'assignment',
    sourceKind: 'issue',
    sourceId: 'issue-1',
    instanceId: null,
    createdAt: '2026-01-01T00:00:00.000Z',
    ...(overrides ?? {}),
  };
}

describe('UserNotificationChannelCatalogAdapter', () => {
  test('lists web-push plus add-on descriptors declaring userDelivery with normalized fields', async () => {
    const { userCatalog, registry, bindings } = build();
    registry.register(OWNER, TELEGRAM_DESCRIPTOR);
    registry.register(OWNER, USER_DELIVERY_DESCRIPTOR);
    await bindings.add({
      orgId: OWNER.orgId,
      addonId: OWNER.addonId,
      connectionId: 'telegram-bot',
      accountId: 'acc-1',
      createdAt: 'now',
    });
    const channels = await userCatalog.list(OWNER.orgId);
    expect(channels.map((channel) => channel.kind)).toEqual(['web-push', 'telegram-user']);
    const push = channels[0];
    expect(push).toMatchObject({
      kind: 'web-push',
      title: 'Push notifications',
      source: 'core',
      addonId: null,
      configFields: [],
      connection: { required: false, connected: true },
    });
    const telegram = channels[1];
    expect(telegram).toMatchObject({
      kind: 'telegram-user',
      title: 'Telegram',
      description: 'Send Telegram messages',
      source: 'addon',
      addonId: OWNER.addonId,
      connection: { required: true, connected: true, label: 'telegram-bot' },
    });
    expect(telegram?.configFields.map((field) => field.key)).toEqual(['chatId']);
  });
});

describe('UserNotificationChannelDeliveryAdapter', () => {
  test('delivers the normalized protocol payload through notification.deliver', async () => {
    const { userDelivery, registry, supervisor, calls, bindings } = build();
    registry.register(OWNER, USER_DELIVERY_DESCRIPTOR);
    await bindings.add({
      orgId: OWNER.orgId,
      addonId: OWNER.addonId,
      connectionId: 'telegram-bot',
      accountId: 'acc-1',
      createdAt: 'now',
    });
    const result = await userDelivery.deliver({
      orgId: OWNER.orgId,
      addonId: OWNER.addonId,
      channelKind: 'telegram-user',
      recipient: { chatId: '42' },
      snapshot: snapshotOf(),
    });
    expect(result).toEqual({ outcome: 'delivered', retryable: false });
    expect(supervisor.ensureCalls).toContain('notification:telegram-user');
    expect(calls.calls).toHaveLength(1);
    expect(calls.calls[0]).toMatchObject({
      method: 'notification.deliver',
      params: {
        channelKind: 'telegram-user',
        recipient: { chatId: '42' },
        title: 'Harnesys notification',
        text: 'Build failed',
        fields: [{ label: 'CI', value: 'fail' }],
        event: {
          name: 'notification.created:assignment',
          occurredAt: '2026-01-01T00:00:00.000Z',
        },
        instanceId: 'notif-1',
      },
      opts: { timeoutMs: 10_000 },
    });
  });

  test('classifies permanent addon errors as non-retryable and timeout/unavailable as retryable', async () => {
    const { userDelivery, registry, calls, bindings } = build();
    registry.register(OWNER, USER_DELIVERY_DESCRIPTOR);
    await bindings.add({
      orgId: OWNER.orgId,
      addonId: OWNER.addonId,
      connectionId: 'telegram-bot',
      accountId: 'acc-1',
      createdAt: 'now',
    });
    calls.failOnce(new AddonException('invalid_params', 400, 'bad chat id'));
    const permanent = await userDelivery.deliver({
      orgId: OWNER.orgId,
      addonId: OWNER.addonId,
      channelKind: 'telegram-user',
      recipient: { chatId: '42' },
      snapshot: snapshotOf(),
    });
    expect(permanent).toEqual({ outcome: 'failed', retryable: false, reason: 'bad chat id' });
    for (const reason of ['timeout', 'unavailable'] as const) {
      calls.failOnce(new AddonException(reason, 503, `${reason} failure`));
      const retryable = await userDelivery.deliver({
        orgId: OWNER.orgId,
        addonId: OWNER.addonId,
        channelKind: 'telegram-user',
        recipient: { chatId: '42' },
        snapshot: snapshotOf(),
      });
      expect(retryable).toEqual({
        outcome: 'failed',
        retryable: true,
        reason: `${reason} failure`,
      });
    }
  });

  test('falls back to notificationId when instanceId is blank', async () => {
    const { userDelivery, registry, calls, bindings } = build();
    registry.register(OWNER, USER_DELIVERY_DESCRIPTOR);
    await bindings.add({
      orgId: OWNER.orgId,
      addonId: OWNER.addonId,
      connectionId: 'telegram-bot',
      accountId: 'acc-1',
      createdAt: 'now',
    });
    await userDelivery.deliver({
      orgId: OWNER.orgId,
      addonId: OWNER.addonId,
      channelKind: 'telegram-user',
      recipient: { chatId: '42' },
      snapshot: snapshotOf({ instanceId: '   ' }),
    });
    expect(calls.calls.at(-1)?.params).toMatchObject({ instanceId: 'notif-1' });
  });

  test('maps unbound connections to non-retryable failures and RPC errors to retryable ones', async () => {
    const { userDelivery, registry, calls, bindings } = build();
    registry.register(OWNER, USER_DELIVERY_DESCRIPTOR);
    const unbound = await userDelivery.deliver({
      orgId: OWNER.orgId,
      addonId: OWNER.addonId,
      channelKind: 'telegram-user',
      recipient: { chatId: '42' },
      snapshot: snapshotOf(),
    });
    expect(unbound).toEqual({ outcome: 'failed', retryable: false, reason: 'channel_unbound' });
    expect(calls.calls).toHaveLength(0);
    await bindings.add({
      orgId: OWNER.orgId,
      addonId: OWNER.addonId,
      connectionId: 'telegram-bot',
      accountId: 'acc-1',
      createdAt: 'now',
    });
    calls.failOnce(new Error('addon crashed'));
    const failed = await userDelivery.deliver({
      orgId: OWNER.orgId,
      addonId: OWNER.addonId,
      channelKind: 'telegram-user',
      recipient: { chatId: '42' },
      snapshot: snapshotOf({ instanceId: 'org-1/inst-1' }),
    });
    expect(failed).toMatchObject({ outcome: 'failed', retryable: true, reason: 'addon crashed' });
    expect(calls.calls[0]?.params).toMatchObject({ instanceId: 'org-1/inst-1' });
  });
});
