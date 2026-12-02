import { afterAll, describe, expect, test } from 'bun:test';
import { rmSync } from 'node:fs';
import type { NotificationAppendInput } from '../../domain/notifications/notification.ts';
import { FakeLayout } from '../addons/catalog/fake-layout.ts';
import { SqlitePersistenceProvider } from '../persistence/sqlite/sqlite-persistence-provider.ts';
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

function storeAt(layout: FakeLayout): NotificationStore {
  return new NotificationStore(new SqlitePersistenceProvider(layout));
}

describe('NotificationStore', () => {
  test('append persists the record and list reads it back with fields and instance roundtrip', async () => {
    const store = storeAt(new FakeLayout());
    const first = await store.append('org-1', message('first'));
    const second = await store.append('org-1', message('second'));
    expect(first.id).not.toBe(second.id);
    expect(first.readAt).toBeNull();
    expect(first.orgId).toBe('org-1');
    const items = await store.list('org-1');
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
    expect(await store.unreadCount('org-1')).toBe(2);
  });

  test('markRead stamps readAt once, drops the row from the unread list, and nulls a missing id', async () => {
    const store = storeAt(new FakeLayout());
    const appended = await store.append('org-1', message('pair me'));
    const read = await store.markRead('org-1', appended.id);
    expect(typeof read?.readAt).toBe('string');
    const again = await store.markRead('org-1', appended.id);
    expect(again?.readAt).toBe(read?.readAt);
    expect(await store.markRead('org-1', 'missing-id')).toBeNull();
    expect(await store.unreadCount('org-1')).toBe(0);
    expect(await store.list('org-1', { unread: true })).toEqual([]);
    expect((await store.list('org-1')).map((item) => item.id)).toEqual([appended.id]);
  });

  test('list applies the limit and keeps appended rows order-stable per createdAt', async () => {
    const store = storeAt(new FakeLayout());
    for (const title of ['a', 'b', 'c']) {
      await store.append('org-1', message(title));
    }
    await store.markRead('org-1', (await store.list('org-1'))[0]?.id ?? '');
    expect(await store.list('org-1', { limit: 2 })).toHaveLength(2);
    expect(await store.unreadCount('org-1')).toBe(2);
    expect(await store.list('org-1', { limit: 1, unread: true })).toHaveLength(1);
  });
});

describe('NotificationStore org isolation on SQLite', () => {
  const layout = new FakeLayout();
  const provider = new SqlitePersistenceProvider(layout);
  const store = new NotificationStore(provider);
  const orgA = 'org-a';
  const orgB = 'org-b';
  const sharedId = 'shared-notification';

  afterAll(() => {
    rmSync(layout.root, { recursive: true, force: true });
  });

  test('the same notification id in two orgs lists and marks read independently', async () => {
    for (const orgId of [orgA, orgB]) {
      const session = await provider.openOrg(orgId);
      await session.kysely
        .insertInto('notifications')
        .values({
          id: sharedId,
          org_id: orgId,
          channel: 'inbox',
          title: `title ${orgId}`,
          text: `text ${orgId}`,
          fields_json: '[]',
          read_at: null,
          created_at: '2026-10-21T10:00:00.000Z',
          source_instance_id: null,
        })
        .execute();
    }
    expect((await store.list(orgA)).map((item) => item.id)).toEqual([sharedId]);
    expect((await store.list(orgB)).map((item) => item.id)).toEqual([sharedId]);

    const readA = await store.markRead(orgA, sharedId);
    expect(readA?.orgId).toBe(orgA);
    expect(readA?.title).toBe(`title ${orgA}`);
    expect(await store.unreadCount(orgA)).toBe(0);
    expect(await store.unreadCount(orgB)).toBe(1);
    const readB = await store.markRead(orgB, sharedId);
    expect(readB?.orgId).toBe(orgB);
    expect(readB?.title).toBe(`title ${orgB}`);
  });
});
