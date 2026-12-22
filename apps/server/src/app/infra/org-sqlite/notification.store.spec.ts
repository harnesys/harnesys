import { afterAll, afterEach, beforeAll, describe, expect, test } from 'bun:test';
import { rmSync } from 'node:fs';
import type { NotificationAppendInput } from '../../domain/notifications/notification.ts';
import {
  bindOrgTransactions,
  unbindOrgTransactions,
} from '../../domain/persistence/transaction-context.ts';
import { FakeLayout } from '../addons/catalog/fake-layout.ts';
import { RecordingLogger } from '../persistence/sqlite/persistence-session.fixture.ts';
import { SqlitePersistenceProvider } from '../persistence/sqlite/sqlite-persistence-provider.ts';
import { OrgTransactionStore } from '../persistence/transaction/org-transaction.store.ts';
import { NotificationStore } from './notification.store.ts';

function bindTransactions(provider: SqlitePersistenceProvider): void {
  bindOrgTransactions(new OrgTransactionStore(provider, new RecordingLogger()));
}

function message(
  title: string,
  overrides?: Partial<NotificationAppendInput>,
): NotificationAppendInput {
  return {
    channel: 'inbox',
    title,
    text: `${title} body`,
    fields: [
      { label: 'run', value: 'r-1' },
      { label: 'issue.id', value: 'i-9', href: 'x' },
    ],
    instanceId: 'org-1/inst-1',
    ...overrides,
  };
}

function personal(
  title: string,
  actorId: string,
  dedupeKey: string | null = null,
): NotificationAppendInput {
  return message(title, {
    recipientActorId: actorId,
    kind: 'assignment',
    sourceKind: 'issue',
    sourceId: 'issue-1',
    dedupeKey,
  });
}

function storeAt(layout: FakeLayout): NotificationStore {
  const provider = new SqlitePersistenceProvider(layout);
  bindTransactions(provider);
  return new NotificationStore(provider);
}

async function seedActors(
  provider: SqlitePersistenceProvider,
  orgId: string,
  actorIds: readonly string[],
): Promise<void> {
  const session = await provider.openOrg(orgId);
  const now = '2026-12-03T00:00:00.000Z';
  for (const actorId of actorIds) {
    await session.kysely
      .insertInto('actors')
      .values({
        id: actorId,
        org_id: orgId,
        kind: 'user',
        ref_id: actorId,
        display_name: actorId,
        handle: actorId,
        avatar: null,
        color: null,
        status: 'active',
        listed: 1,
        created_at: now,
        updated_at: now,
      })
      .execute();
  }
}

async function storeWithActors(actorIds: readonly string[]): Promise<NotificationStore> {
  const provider = new SqlitePersistenceProvider(new FakeLayout());
  await seedActors(provider, 'org-1', actorIds);
  bindTransactions(provider);
  return new NotificationStore(provider);
}

describe('NotificationStore', () => {
  afterEach(() => {
    unbindOrgTransactions();
  });

  test('append persists the record and returns created with fields and instance roundtrip', async () => {
    const store = storeAt(new FakeLayout());
    const first = await store.append('org-1', message('first'));
    const second = await store.append('org-1', message('second'));
    expect(first.created).toBe(true);
    expect(first.record.id).not.toBe(second.record.id);
    expect(first.record.readAt).toBeNull();
    expect(first.record.orgId).toBe('org-1');
    expect(first.record.kind).toBe('system');
    expect(first.record.recipientActorId).toBeNull();
    const items = await store.list('org-1');
    expect(items.map((item) => item.id).sort()).toEqual([first.record.id, second.record.id].sort());
    const loaded = items.find((item) => item.id === first.record.id);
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

  test('personal rows are scoped to the recipient while org notices stay shared and readable', async () => {
    const store = await storeWithActors(['actor-a', 'actor-b']);
    const notice = await store.append('org-1', message('org notice'));
    const alice = await store.append('org-1', personal('for alice', 'actor-a'));
    const bob = await store.append('org-1', personal('for bob', 'actor-b'));

    expect((await store.list('org-1')).map((item) => item.id)).toEqual([notice.record.id]);
    expect((await store.listForActor('org-1', 'actor-a')).map((item) => item.id).sort()).toEqual(
      [alice.record.id, notice.record.id].sort(),
    );
    expect((await store.listForActor('org-1', 'actor-b')).map((item) => item.id).sort()).toEqual(
      [bob.record.id, notice.record.id].sort(),
    );
    expect(await store.unreadCount('org-1')).toBe(1);
    expect(await store.unreadCountForActor('org-1', 'actor-a')).toBe(1);
  });

  test('the dedupe key returns the existing row with created false', async () => {
    const store = await storeWithActors(['actor-a', 'actor-b']);
    const first = await store.append('org-1', personal('assigned', 'actor-a', 'assignment:i-1:a'));
    const second = await store.append('org-1', personal('assigned', 'actor-a', 'assignment:i-1:a'));
    const other = await store.append('org-1', personal('assigned', 'actor-b', 'assignment:i-1:b'));
    expect(second.created).toBe(false);
    expect(second.record.id).toBe(first.record.id);
    expect(other.created).toBe(true);
    expect(await store.listForActor('org-1', 'actor-a')).toHaveLength(1);
    expect(await store.listForActor('org-1', 'actor-b')).toHaveLength(1);
  });

  test('org notices keep a shared read state while personal rows are marked by their actor only', async () => {
    const store = await storeWithActors(['actor-a', 'actor-b']);
    const notice = await store.append('org-1', message('notice'));
    const alice = await store.append('org-1', personal('alice', 'actor-a'));

    const readNotice = await store.markRead('org-1', notice.record.id);
    expect(typeof readNotice?.readAt).toBe('string');
    const aliceRows = await store.listForActor('org-1', 'actor-a');
    expect(aliceRows.find((item) => item.id === notice.record.id)?.readAt).toBe(
      readNotice?.readAt ?? null,
    );
    expect(await store.markRead('org-1', alice.record.id)).toBeNull();

    expect(await store.markReadForActor('org-1', alice.record.id, 'actor-b')).toBeNull();
    const readAlice = await store.markReadForActor('org-1', alice.record.id, 'actor-a');
    expect(typeof readAlice?.readAt).toBe('string');
    expect(await store.markReadForActor('org-1', notice.record.id, 'actor-a')).toBeNull();

    expect(await store.unreadCount('org-1')).toBe(0);
    expect(await store.unreadCountForActor('org-1', 'actor-a')).toBe(0);
    expect(await store.unreadCountForActor('org-1', 'actor-b')).toBe(0);
  });

  test('mark-all-read applies to the actor personal rows only', async () => {
    const store = await storeWithActors(['actor-a', 'actor-b']);
    await store.append('org-1', message('notice'));
    await store.append('org-1', personal('alice 1', 'actor-a'));
    await store.append('org-1', personal('alice 2', 'actor-a'));
    await store.append('org-1', personal('bob', 'actor-b'));

    expect(await store.markAllReadForActor('org-1', 'actor-a')).toBe(2);
    expect(await store.unreadCountForActor('org-1', 'actor-a')).toBe(0);
    expect(await store.unreadCountForActor('org-1', 'actor-b')).toBe(1);
    expect(await store.unreadCount('org-1')).toBe(1);
  });

  test('list applies limit and a createdAt/id cursor that follows the same order', async () => {
    const store = await storeWithActors(['actor-a']);
    await store.append('org-1', personal('a', 'actor-a'));
    await store.append('org-1', personal('b', 'actor-a'));
    await store.append(
      'org-1',
      message('mention', {
        recipientActorId: 'actor-a',
        kind: 'mention',
        sourceKind: 'thread',
        sourceId: 'thread-1',
      }),
    );
    const all = await store.listForActor('org-1', 'actor-a');
    expect(all).toHaveLength(3);
    expect(await store.listForActor('org-1', 'actor-a', { limit: 2 })).toHaveLength(2);
    expect(await store.listForActor('org-1', 'actor-a', { kind: 'mention' })).toHaveLength(1);
    const page = await store.listForActor('org-1', 'actor-a', { limit: 2 });
    const last = page.at(-1);
    expect(last).toBeDefined();
    if (last === undefined) {
      return;
    }
    const next = await store.listForActor('org-1', 'actor-a', {
      cursor: { createdAt: last.createdAt, id: last.id },
    });
    expect(next).toHaveLength(1);
    expect(next[0]?.id).toBe(all.at(-1)?.id);
  });

  test('archive hides rows from default lists and unread counts until unarchived', async () => {
    const store = await storeWithActors(['actor-a', 'actor-b']);
    const alice = await store.append('org-1', personal('alice', 'actor-a'));
    const bob = await store.append('org-1', personal('bob', 'actor-b'));
    const notice = await store.append('org-1', message('notice'));

    expect(await store.unreadCountForActor('org-1', 'actor-a')).toBe(1);
    const archived = await store.archiveForActor('org-1', alice.record.id, 'actor-a', true);
    expect(archived?.archivedAt).toEqual(expect.any(String));
    expect(await store.archiveForActor('org-1', bob.record.id, 'actor-a', true)).toBeNull();

    expect((await store.listForActor('org-1', 'actor-a')).map((row) => row.id)).toEqual([
      notice.record.id,
    ]);
    expect(
      (await store.listForActor('org-1', 'actor-a', { archived: true })).map((row) => row.id),
    ).toEqual([alice.record.id]);
    expect((await store.list('org-1', { archived: true })).map((row) => row.id)).toEqual([]);
    expect(await store.unreadCountForActor('org-1', 'actor-a')).toBe(0);

    const stamp = archived?.archivedAt ?? '';
    await Bun.sleep(5);
    const archivedAgain = await store.archiveForActor('org-1', alice.record.id, 'actor-a', true);
    expect(archivedAgain?.archivedAt).toBe(stamp);

    const unarchived = await store.archiveForActor('org-1', alice.record.id, 'actor-a', false);
    expect(unarchived?.archivedAt).toBeNull();
    expect((await store.listForActor('org-1', 'actor-a')).map((row) => row.id).sort()).toEqual(
      [alice.record.id, notice.record.id].sort(),
    );
    expect(await store.unreadCountForActor('org-1', 'actor-a')).toBe(1);
  });

  test('org notices can be archived by an actor and mark-all-read skips archived rows', async () => {
    const store = await storeWithActors(['actor-a']);
    const notice = await store.append('org-1', message('notice'));
    const first = await store.append('org-1', personal('alice 1', 'actor-a'));
    await store.append('org-1', personal('alice 2', 'actor-a'));

    expect(
      (await store.archiveForActor('org-1', notice.record.id, 'actor-a', true))?.archivedAt,
    ).toEqual(expect.any(String));
    expect(await store.unreadCount('org-1')).toBe(0);
    expect(
      (await store.archiveForActor('org-1', first.record.id, 'actor-a', true))?.archivedAt,
    ).toEqual(expect.any(String));

    expect(await store.markAllReadForActor('org-1', 'actor-a')).toBe(1);
    expect((await store.list('org-1')).map((row) => row.id)).toEqual([]);
    expect((await store.list('org-1', { archived: true })).map((row) => row.id)).toEqual([
      notice.record.id,
    ]);
  });
});

describe('NotificationStore org isolation on SQLite', () => {
  const layout = new FakeLayout();
  const provider = new SqlitePersistenceProvider(layout);
  const store = new NotificationStore(provider);
  const orgA = 'org-a';
  const orgB = 'org-b';
  const sharedId = 'shared-notification';

  beforeAll(() => {
    bindTransactions(provider);
  });

  afterAll(() => {
    unbindOrgTransactions();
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
          recipient_actor_id: null,
          kind: 'system',
          source_kind: null,
          source_id: null,
          dedupe_key: null,
          delivered_at: null,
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
