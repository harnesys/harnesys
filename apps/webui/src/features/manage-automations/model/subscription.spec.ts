import { describe, expect, test } from 'bun:test';
import type { TriggerInstanceView } from '@harnesys/contracts';
import {
  buildFiltersJson,
  draftFromInstance,
  parseFilterRows,
  type SubscriptionDraft,
  subscriptionBodyOf,
  subscriptionInfoOf,
} from './subscription.ts';

function draftOf(overrides: Partial<SubscriptionDraft> = {}): SubscriptionDraft {
  const base: SubscriptionDraft = {
    label: 'Sub',
    events: [],
    filterRows: [],
    rawFilters: '',
    useRawFilters: false,
    targetKind: 'thread',
    agentId: '',
    threadId: '',
    workspace: null,
    channel: 'inbox',
    recipient: {},
    enabled: true,
  };
  return { ...base, ...overrides };
}

function instanceOf(config: Record<string, unknown>, target: unknown): TriggerInstanceView {
  return {
    instanceId: 'i1',
    addonId: 'platform',
    triggerId: 'subscription',
    label: 'Sub',
    config,
    instructions: '',
    target,
    status: 'active',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  } as TriggerInstanceView;
}

describe('subscription filters codec', () => {
  test('rows build equality, list, and glob matchers', () => {
    const built = buildFiltersJson(
      draftOf({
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
      draftOf({ filterRows: [{ path: 'count', kind: 'equals', value: '3' }] }),
    );
    expect(JSON.parse(built.json ?? '')).toEqual({ count: 3 });
  });

  test('raw mode validates the JSON object', () => {
    expect(
      buildFiltersJson(draftOf({ useRawFilters: true, rawFilters: '[1]' })).error,
    ).toBeString();
    expect(buildFiltersJson(draftOf({ useRawFilters: true, rawFilters: '{' })).error).toBeString();
    expect(buildFiltersJson(draftOf({ useRawFilters: true, rawFilters: ' ' })).json).toBeNull();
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

  test('instance config and target parse into a draft', () => {
    const instance = instanceOf(
      { events: 'platform:issues:changed', filters: '{"a": "b"}' },
      { kind: 'notify', channel: 'telegram', recipient: { chatId: '42' } },
    );
    const draft = draftFromInstance(instance, []);
    expect(draft.events).toEqual(['platform:issues:changed']);
    expect(draft.filterRows).toEqual([{ path: 'a', kind: 'equals', value: 'b' }]);
    expect(draft.targetKind).toBe('notify');
    expect(draft.channel).toBe('telegram');
    const body = subscriptionBodyOf(draft, '');
    expect(body.error).toBeNull();
    expect(body.body?.config).toEqual({
      events: 'platform:issues:changed',
      filters: '{"a":"b"}',
    });
    expect(body.body?.target).toEqual({
      kind: 'notify',
      channel: 'telegram',
      recipient: { chatId: '42' },
    });
  });

  test('unreadable filters fall back to raw mode', () => {
    const info = subscriptionInfoOf(instanceOf({ events: 'x', filters: 'nope' }, {}));
    expect(info.useRawFilters).toBe(true);
    expect(info.rawFilters).toBe('nope');
  });
});
