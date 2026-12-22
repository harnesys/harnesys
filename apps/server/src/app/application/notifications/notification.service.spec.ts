import { describe, expect, test } from 'bun:test';
import { rmSync } from 'node:fs';
import type {
  NotificationAppendInput,
  NotificationAppendResult,
  NotificationListFilter,
  NotificationRecord,
  NotificationUnreadSummary,
} from '../../domain/notifications/notification.ts';
import { NotificationDeliveryEnqueuerPort } from '../../domain/notifications/notification-delivery-enqueuer.port.ts';
import type { NotificationEvent } from '../../domain/notifications/notification-events.port.ts';
import { NotificationEventsPort } from '../../domain/notifications/notification-events.port.ts';
import { NotificationStorePort } from '../../domain/notifications/notification-store.port.ts';
import { OrgTransactionPort } from '../../domain/persistence/org-transaction.port.ts';
import {
  bindOrgTransactions,
  createTransactionScope,
  runInTransactionScope,
  unbindOrgTransactions,
} from '../../domain/persistence/transaction-context.ts';
import { FakeLayout } from '../../infra/addons/catalog/fake-layout.ts';
import { NotificationStore } from '../../infra/org-sqlite/notification.store.ts';
import { RecordingLogger } from '../../infra/persistence/sqlite/persistence-session.fixture.ts';
import { SqlitePersistenceProvider } from '../../infra/persistence/sqlite/sqlite-persistence-provider.ts';
import { directTransactions } from '../../infra/persistence/transaction/org-transaction.fixture.ts';
import { OrgTransactionStore } from '../../infra/persistence/transaction/org-transaction.store.ts';
import { NullActorLogger } from '../actors/actor-directory.fixture.ts';
import { NotificationService } from './notification.service.ts';

class MemoryNotificationStore extends NotificationStorePort {
  readonly rows: NotificationRecord[] = [];
  readonly createdDedupeKeys: string[] = [];
  private readonly dedupe = new Map<string, NotificationRecord>();
  fail = false;

  override async append(
    orgId: string,
    input: NotificationAppendInput,
  ): Promise<NotificationAppendResult> {
    if (this.fail) {
      throw new Error('store down');
    }
    const recipientActorId = input.recipientActorId ?? null;
    const dedupeKey = input.dedupeKey ?? null;
    const storageKey = `${orgId}:${recipientActorId ?? 'org'}:${dedupeKey ?? ''}`;
    if (dedupeKey !== null && recipientActorId !== null) {
      const existing = this.dedupe.get(storageKey);
      if (existing !== undefined) {
        return { record: existing, created: false };
      }
    }
    const record: NotificationRecord = {
      id: crypto.randomUUID(),
      orgId,
      channel: input.channel,
      title: input.title,
      text: input.text,
      fields: input.fields,
      readAt: null,
      createdAt: new Date().toISOString(),
      instanceId: input.instanceId,
      recipientActorId,
      kind: input.kind ?? 'system',
      sourceKind: input.sourceKind ?? null,
      sourceId: input.sourceId ?? null,
      deliveredAt: null,
      archivedAt: null,
    };
    this.rows.push(record);
    if (dedupeKey !== null) {
      this.createdDedupeKeys.push(dedupeKey);
      this.dedupe.set(storageKey, record);
    }
    return { record, created: true };
  }

  override async list(): Promise<NotificationRecord[]> {
    return this.rows;
  }

  override async listForActor(
    _orgId: string,
    actorId: string,
    _filter?: NotificationListFilter,
  ): Promise<NotificationRecord[]> {
    return this.rows.filter(
      (row) => row.recipientActorId === actorId || row.recipientActorId === null,
    );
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
  override archiveForActor = async (): Promise<NotificationRecord | null> => null;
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

class DeferredTransactions extends OrgTransactionPort {
  private pending: Array<() => void | Promise<void>> = [];

  async runInTransaction<T>(_orgId: string, work: () => T | Promise<T>): Promise<T> {
    return await work();
  }

  afterCommit(_orgId: string, work: () => void | Promise<void>): void {
    this.pending.push(work);
  }

  flush(): void {
    for (const work of this.pending.splice(0)) {
      void work();
    }
  }
}

class RecordingEnqueuer extends NotificationDeliveryEnqueuerPort {
  readonly enqueued: Array<{ orgId: string; notification: NotificationRecord }> = [];
  fail = false;
  override async enqueue(orgId: string, notification: NotificationRecord): Promise<void> {
    if (this.fail) {
      throw new Error('enqueue down');
    }
    this.enqueued.push({ orgId, notification });
  }
}
function setup(
  transactions: OrgTransactionPort = directTransactions(),
  enqueuer: RecordingEnqueuer = new RecordingEnqueuer(),
) {
  const store = new MemoryNotificationStore();
  const events = new RecordingEvents();
  const service = new NotificationService(
    store,
    events,
    new NullActorLogger(),
    transactions,
    enqueuer,
  );
  return { store, events, service, enqueuer };
}
async function sqliteSetup(enqueuer = new RecordingEnqueuer()) {
  const layout = new FakeLayout();
  const provider = new SqlitePersistenceProvider(layout);
  const transactions = new OrgTransactionStore(provider, new RecordingLogger());
  unbindOrgTransactions();
  bindOrgTransactions(transactions);
  const session = await provider.openOrg('org-1');
  const now = '2026-12-03T00:00:00.000Z';
  for (const actorId of ['actor-a', 'actor-b']) {
    await session.kysely
      .insertInto('actors')
      .values({
        id: actorId,
        org_id: 'org-1',
        kind: 'user',
        ref_id: actorId,
        display_name: actorId,
        handle: actorId,
        avatar: null,
        color: null,
        status: 'active',
        listed: 1,
        last_seen_at: null,
        created_at: now,
        updated_at: now,
      })
      .execute();
  }
  const store = new NotificationStore(provider);
  const events = new RecordingEvents();
  const service = new NotificationService(
    store,
    events,
    new NullActorLogger(),
    transactions,
    enqueuer,
  );
  return {
    service,
    enqueuer,
    transactions,
    store,
    cleanup: () => {
      unbindOrgTransactions();
      rmSync(layout.root, { recursive: true, force: true });
    },
  };
}
function fanOut(recipientActorIds: string[], sourceId = 'issue-1') {
  return {
    orgId: 'org-1',
    kind: 'assignment' as const,
    sourceKind: 'issue' as const,
    sourceId,
    title: 'Assigned to you',
    text: 'Open the issue',
    recipientActorIds,
  };
}
describe('NotificationService', () => {
  test('fans out one personal notification per actor with the documented dedupe key', async () => {
    const { store, events, service, enqueuer } = setup();
    const result = await service.notify(fanOut(['actor-a', 'actor-b']));
    expect(result).toMatchObject({
      delivered: 2,
      duplicates: 0,
      failed: 0,
      truncated: false,
      orgNotice: false,
    });
    expect(store.rows.map((row) => row.recipientActorId)).toEqual(['actor-a', 'actor-b']);
    expect(store.createdDedupeKeys).toEqual([
      'assignment:issue-1:actor-a',
      'assignment:issue-1:actor-b',
    ]);
    expect(events.emitted).toHaveLength(2);
    expect(enqueuer.enqueued).toHaveLength(2);
  });

  test('a repeated fan-out dedupes rows and emits no second frame', async () => {
    const { store, events, service, enqueuer } = setup();
    await service.notify(fanOut(['actor-a', 'actor-b']));
    const second = await service.notify(fanOut(['actor-a', 'actor-b']));
    expect(second).toMatchObject({ delivered: 0, duplicates: 2, failed: 0 });
    expect(store.rows).toHaveLength(2);
    expect(events.emitted).toHaveLength(2);
    expect(enqueuer.enqueued).toHaveLength(2);
  });

  test('caps one fan-out at 50 recipients and reports truncation', async () => {
    const { store, service } = setup();
    const recipients = Array.from({ length: 60 }, (_, index) => `actor-${index}`);
    const result = await service.notify(fanOut(recipients));
    expect(result).toMatchObject({
      delivered: 50,
      duplicates: 0,
      failed: 0,
      truncated: true,
    });
    expect(store.rows).toHaveLength(50);
  });

  test('an empty recipient list writes an org notice without a dedupe key', async () => {
    const { store, events, service, enqueuer } = setup();
    const result = await service.notify(fanOut([]));
    expect(result).toMatchObject({ delivered: 1, orgNotice: true });
    expect(store.rows[0]).toMatchObject({ recipientActorId: null });
    expect(events.emitted).toHaveLength(1);
    expect(enqueuer.enqueued).toHaveLength(1);
  });

  test('store failures are counted and never thrown into the primary flow', async () => {
    const { store, service } = setup();
    store.fail = true;
    const result = await service.notify(fanOut(['actor-a']));
    expect(result).toMatchObject({ delivered: 0, failed: 1 });
    const notice = await service.notify(fanOut([]));
    expect(notice).toMatchObject({ delivered: 0, failed: 1, orgNotice: true });
  });

  test('defers live notification events until after commit', async () => {
    const transactions = new DeferredTransactions();
    const { events, service } = setup(transactions);
    const scope = createTransactionScope('org-1');
    await runInTransactionScope(scope, () => service.notify(fanOut(['actor-a'])));
    expect(events.emitted).toHaveLength(0);
    transactions.flush();
    expect(events.emitted).toHaveLength(1);
  });

  test('rollback drops live notification events', async () => {
    const transactions = new DeferredTransactions();
    const { events, service } = setup(transactions);
    const scope = createTransactionScope('org-1');
    await expect(
      runInTransactionScope(scope, async () => {
        await service.notify(fanOut(['actor-a']));
        throw new Error('later failure');
      }),
    ).rejects.toThrow('later failure');
    expect(events.emitted).toHaveLength(0);
  });

  test('an enqueue failure in an owned transaction rolls back the append and counts failed', async () => {
    const enqueuer = new RecordingEnqueuer();
    enqueuer.fail = true;
    const harness = await sqliteSetup(enqueuer);
    try {
      const result = await harness.service.notify(fanOut(['actor-a']));
      expect(result).toMatchObject({ delivered: 0, failed: 1, orgNotice: false });
      expect((await harness.service.notify(fanOut([]))).failed).toBe(1);
      expect(await harness.store.listForActor('org-1', 'actor-a')).toHaveLength(0);
    } finally {
      harness.cleanup();
    }
  });

  test('an enqueue failure in a joined transaction propagates and rolls back', async () => {
    const enqueuer = new RecordingEnqueuer();
    const harness = await sqliteSetup(enqueuer);
    try {
      enqueuer.fail = true;
      await expect(
        harness.transactions.runInTransaction('org-1', () =>
          harness.service.notify(fanOut(['actor-a'])),
        ),
      ).rejects.toThrow('enqueue down');
      expect(await harness.store.listForActor('org-1', 'actor-a')).toHaveLength(0);
    } finally {
      harness.cleanup();
    }
  });
});
