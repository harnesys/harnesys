import { describe, expect, test } from 'bun:test';
import type { NotificationChannelView } from '@/shared/api/notifications';
import {
  buildFiltersJson,
  filtersStateOf,
  inboxRecipientKindOf,
  parseFilterRows,
  type SubscriptionFiltersState,
  subscriptionAutomationOf,
  subscriptionEventsSummary,
  subscriptionNotifyReadiness,
} from './subscription.ts';

function stateOf(overrides: Partial<SubscriptionFiltersState> = {}): SubscriptionFiltersState {
  const base: SubscriptionFiltersState = {
    filterRows: [],
    rawFilters: '',
    useRawFilters: false,
  };
  return { ...base, ...overrides };
}

describe('subscription filters codec', () => {
  test('rows build equality, list, and glob matchers', () => {
    const built = buildFiltersJson(
      stateOf({
        filterRows: [
          { path: 'issue.status', kind: 'equals', value: 'closed' },
          { path: 'change', kind: 'list', value: 'status, priority' },
          { path: 'branch', kind: 'glob', value: 'feat-*' },
          { path: '  ', kind: 'equals', value: 'ignored' },
        ],
      }),
    );
    expect(built.error).toBeNull();
    expect(JSON.parse(built.json ?? '')).toEqual({
      'issue.status': 'closed',
      change: ['status', 'priority'],
      branch: { glob: 'feat-*' },
    });
  });

  test('numeric scalars are coerced through JSON', () => {
    const built = buildFiltersJson(
      stateOf({ filterRows: [{ path: 'count', kind: 'equals', value: '3' }] }),
    );
    expect(JSON.parse(built.json ?? '')).toEqual({ count: 3 });
  });

  test('raw mode validates the JSON object', () => {
    expect(
      buildFiltersJson(stateOf({ useRawFilters: true, rawFilters: '[1]' })).error,
    ).toBeString();
    expect(buildFiltersJson(stateOf({ useRawFilters: true, rawFilters: '{' })).error).toBeString();
    expect(buildFiltersJson(stateOf({ useRawFilters: true, rawFilters: ' ' })).json).toBeNull();
  });

  test('rows round-trip through parseFilterRows', () => {
    const rows = [
      { path: 'a', kind: 'equals' as const, value: 'x' },
      { path: 'b', kind: 'list' as const, value: '1, 2' },
      { path: 'c', kind: 'glob' as const, value: 'g*' },
    ];
    const json = JSON.stringify({ a: 'x', b: [1, 2], c: { glob: 'g*' } });
    expect(parseFilterRows(json)).toEqual(rows);
    expect(parseFilterRows('{"a": {"nested": 1}}')).toBeNull();
  });

  test('unreadable filters seed the raw editor mode', () => {
    expect(filtersStateOf('nope')).toEqual({
      filterRows: [],
      rawFilters: 'nope',
      useRawFilters: true,
    });
    expect(filtersStateOf('{"a": "b"}').useRawFilters).toBe(false);
  });
});

describe('subscription notify readiness', () => {
  const channels: NotificationChannelView[] = [
    {
      kind: 'inbox',
      title: 'Inbox',
      configFields: [],
      connection: { required: false, connected: true },
    },
    {
      kind: 'telegram',
      title: 'Telegram',
      configFields: [{ key: 'chatId', label: 'Chat', type: 'text', required: true }],
      connection: { required: true, connected: false, label: 'Telegram' },
    },
  ];

  test('an empty channel or an unconnected required connection is not ready', () => {
    expect(subscriptionNotifyReadiness({ channel: '', recipient: {} }, channels).ready).toBe(false);
    const disconnected = subscriptionNotifyReadiness(
      { channel: 'telegram', recipient: { chatId: '42' } },
      channels,
    );
    expect(disconnected.missingConnection).toBe(true);
    expect(disconnected.ready).toBe(false);
  });

  test('inbox targets accept only the shared notification shapes', () => {
    const orgNotice = subscriptionNotifyReadiness({ channel: 'inbox', recipient: {} }, channels);
    expect(orgNotice.ready).toBe(true);
    expect(
      subscriptionNotifyReadiness({ channel: 'inbox', recipient: { actorId: 'actor-1' } }, channels)
        .ready,
    ).toBe(true);
    expect(
      subscriptionNotifyReadiness(
        { channel: 'inbox', recipient: { departmentId: 'unit-1', targetKind: 'department-lead' } },
        channels,
      ).ready,
    ).toBe(true);
    expect(
      subscriptionNotifyReadiness(
        { channel: 'inbox', recipient: { targetKind: 'org-role', role: 'admin' } },
        channels,
      ).ready,
    ).toBe(true);
    const unknownField = subscriptionNotifyReadiness(
      { channel: 'inbox', recipient: { chatId: '' } },
      channels,
    );
    expect(unknownField.ready).toBe(false);
    expect(unknownField.inboxError).toContain('Pick an inbox recipient');
    expect(
      subscriptionNotifyReadiness({ channel: 'inbox', recipient: { actorId: '' } }, channels).ready,
    ).toBe(false);
    const telegram = subscriptionNotifyReadiness(
      { channel: 'telegram', recipient: { chatId: '42' } },
      channels,
    );
    expect(telegram.channel?.kind).toBe('telegram');
  });

  test('inbox recipient kind is derived from the stored shape', () => {
    expect(inboxRecipientKindOf({})).toBe('org-notice');
    expect(inboxRecipientKindOf({ actorId: 'actor-1' })).toBe('actor');
    expect(inboxRecipientKindOf({ actorId: '' })).toBe('actor');
    expect(inboxRecipientKindOf({ departmentId: 'unit-1', targetKind: 'department-members' })).toBe(
      'department-members',
    );
    expect(inboxRecipientKindOf({ targetKind: 'org-role', role: 'owner' })).toBe('org-role');
    expect(inboxRecipientKindOf({ unknown: 'x' })).toBeNull();
  });

  test('events summary falls back to a dash for empty configs', () => {
    const instance = {
      instanceId: 'i1',
      addonId: 'platform',
      triggerId: 'subscription',
      label: 'Sub',
      config: { events: '  ' },
      instructions: '',
      target: {},
      status: 'active',
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
    } as never;
    expect(subscriptionEventsSummary(instance)).toBe('—');
  });

  test('subscriptionAutomationOf reads workflow targets with targetKind workflow', () => {
    const instance = {
      instanceId: 'i2',
      addonId: 'platform',
      triggerId: 'subscription',
      label: 'Workflow watch',
      config: { events: 'platform:issues:*' },
      instructions: '',
      target: { kind: 'workflow', workflowId: 'wf-1', args: { repo: 'acme/api' } },
      status: 'active',
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
    } as never;
    const mapped = subscriptionAutomationOf(instance, 'org-1');
    expect(mapped.targetKind).toBe('workflow');
    expect(mapped.threadId).toBeNull();
    expect(mapped.targetAgentId).toBeNull();
  });
});
