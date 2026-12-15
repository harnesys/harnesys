import { describe, expect, test } from 'bun:test';
import type {
  NotificationAppendInput,
  NotificationAppendResult,
  NotificationListFilter,
  NotificationRecord,
  NotificationUnreadSummary,
} from '../../domain/notifications/notification.ts';
import type { NotificationEvent } from '../../domain/notifications/notification-events.port.ts';
import { NotificationEventsPort } from '../../domain/notifications/notification-events.port.ts';
import { NotificationStorePort } from '../../domain/notifications/notification-store.port.ts';
import { OrgTransactionPort } from '../../domain/persistence/org-transaction.port.ts';
import {
  createTransactionScope,
  runInTransactionScope,
} from '../../domain/persistence/transaction-context.ts';
import { directTransactions } from '../../infra/persistence/transaction/org-transaction.fixture.ts';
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

function setup(transactions: OrgTransactionPort = directTransactions()) {
  const store = new MemoryNotificationStore();
  const events = new RecordingEvents();
  const service = new NotificationService(store, events, new NullActorLogger(), transactions);
  return { store, events, service };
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
    const { store, events, service } = setup();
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
  });

  test('a repeated fan-out dedupes rows and emits no second frame', async () => {
    const { store, events, service } = setup();
    await service.notify(fanOut(['actor-a', 'actor-b']));
    const second = await service.notify(fanOut(['actor-a', 'actor-b']));
    expect(second).toMatchObject({ delivered: 0, duplicates: 2, failed: 0 });
    expect(store.rows).toHaveLength(2);
    expect(events.emitted).toHaveLength(2);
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
    const { store, events, service } = setup();
    const result = await service.notify(fanOut([]));
    expect(result).toMatchObject({ delivered: 1, orgNotice: true });
    expect(store.rows[0]).toMatchObject({ recipientActorId: null });
    expect(events.emitted).toHaveLength(1);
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
});
