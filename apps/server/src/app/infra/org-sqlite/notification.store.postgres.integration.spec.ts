import { afterAll, describe, expect, test } from 'bun:test';
import type { NotificationAppendInput } from '../../domain/notifications/notification.ts';
import { PostgresPersistenceProvider } from '../persistence/postgres/postgres-persistence-provider.ts';
import {
  DATABASE_URL,
  postgresConfig,
  RUN_POSTGRES,
  uniqueId,
} from '../persistence/postgres/postgres-run-path.fixture.ts';
import { NotificationStore } from './notification.store.ts';

const describePostgres = RUN_POSTGRES ? describe : describe.skip;

function message(title: string): NotificationAppendInput {
  return {
    channel: 'inbox',
    title,
    text: `${title} body`,
    fields: [{ label: 'run', value: 'r-1' }],
    instanceId: 'inst-1',
  };
}

describePostgres('NotificationStore on Postgres', () => {
  const provider = new PostgresPersistenceProvider(postgresConfig(DATABASE_URL));
  const store = new NotificationStore(provider);
  const createdOrgIds: string[] = [];

  function orgId(label: string): string {
    const id = uniqueId(`p4-notification-${label}`);
    createdOrgIds.push(id);
    return id;
  }

  afterAll(async () => {
    const first = createdOrgIds[0];
    if (first !== undefined) {
      const session = await provider.openOrg(first);
      await session.kysely
        .deleteFrom('notifications')
        .where('org_id', 'in', createdOrgIds)
        .execute();
    }
    await provider.onModuleDestroy();
  });

  test('append roundtrips fields and list counts unread', async () => {
    const org = orgId('roundtrip');
    const { record: appended } = await store.append(org, message('build failed'));
    expect(appended.fields).toEqual([{ label: 'run', value: 'r-1' }]);
    const items = await store.list(org);
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({
      id: appended.id,
      orgId: org,
      fields: [{ label: 'run', value: 'r-1' }],
      readAt: null,
    });
    expect(await store.unreadCount(org)).toBe(1);
  });

  test('the same notification id in two orgs lists and marks read independently', async () => {
    const orgA = orgId('isolation-a');
    const orgB = orgId('isolation-b');
    const sharedId = 'shared-notification';
    for (const org of [orgA, orgB]) {
      const session = await provider.openOrg(org);
      await session.kysely
        .insertInto('notifications')
        .values({
          id: sharedId,
          org_id: org,
          channel: 'inbox',
          title: `title ${org}`,
          text: `text ${org}`,
          fields_json: '[]',
          read_at: null,
          created_at: '2026-10-21T10:00:00.000Z',
          source_instance_id: null,
        })
        .execute();
    }
    expect((await store.list(orgA)).map((item) => item.id)).toEqual([sharedId]);

    const readA = await store.markRead(orgA, sharedId);
    expect(readA?.orgId).toBe(orgA);
    expect(await store.unreadCount(orgA)).toBe(0);
    expect(await store.unreadCount(orgB)).toBe(1);
    const readB = await store.markRead(orgB, sharedId);
    expect(readB?.orgId).toBe(orgB);
    expect(readB?.title).toBe(`title ${orgB}`);
  });
});
