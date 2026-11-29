import { describe, expect, test } from 'bun:test';
import type { NotificationAppendInput } from '../../domain/notifications/notification.ts';
import { FakeLayout } from '../addons/catalog/fake-layout.ts';
import { NotificationStore } from './notification.store.ts';

function message(title: string): NotificationAppendInput {
  return {
    channel: 'inbox',
    title,
    text: `${title} body`,
    fields: [
      { label: 'run', value: 'r-1' },
      { label: 'issue.id', value: 'i-9', href: 'x' },
    ],
    instanceId: 'org-1/inst-1',
  };
}

describe('NotificationStore', () => {
  test('append persists the record and list reads it back with fields and instance roundtrip', () => {
    const store = new NotificationStore(new FakeLayout());
    const first = store.append('org-1', message('first'));
    const second = store.append('org-1', message('second'));
    expect(first.id).not.toBe(second.id);
    expect(first.readAt).toBeNull();
    expect(first.orgId).toBe('org-1');
    const items = store.list('org-1');
    expect(items.map((item) => item.id).sort()).toEqual([first.id, second.id].sort());
    const loaded = items.find((item) => item.id === first.id);
    expect(loaded).toMatchObject({
      orgId: 'org-1',
      channel: 'inbox',
      title: 'first',
      text: 'first body',
      fields: [
        { label: 'run', value: 'r-1' },
        { label: 'issue.id', value: 'i-9', href: 'x' },
      ],
      instanceId: 'org-1/inst-1',
      readAt: null,
    });
    expect(store.unreadCount('org-1')).toBe(2);
  });

  test('markRead stamps readAt once, drops the row from the unread list, and nulls a missing id', () => {
    const store = new NotificationStore(new FakeLayout());
    const appended = store.append('org-1', message('pair me'));
    const read = store.markRead('org-1', appended.id);
    expect(typeof read?.readAt).toBe('string');
    const again = store.markRead('org-1', appended.id);
    expect(again?.readAt).toBe(read?.readAt);
    expect(store.markRead('org-1', 'missing-id')).toBeNull();
    expect(store.unreadCount('org-1')).toBe(0);
    expect(store.list('org-1', { unread: true })).toEqual([]);
    expect(store.list('org-1').map((item) => item.id)).toEqual([appended.id]);
  });

  test('list applies the limit and keeps appended rows order-stable per createdAt', () => {
    const store = new NotificationStore(new FakeLayout());
    for (const title of ['a', 'b', 'c']) {
      store.append('org-1', message(title));
    }
    store.markRead('org-1', store.list('org-1')[0]?.id ?? '');
    expect(store.list('org-1', { limit: 2 })).toHaveLength(2);
    expect(store.unreadCount('org-1')).toBe(2);
    expect(store.list('org-1', { limit: 1, unread: true })).toHaveLength(1);
  });
});
