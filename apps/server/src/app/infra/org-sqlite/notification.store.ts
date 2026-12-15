import { randomUUID } from 'node:crypto';
import { Injectable } from '@harnesys/brix';
import type {
  NotificationAppendInput,
  NotificationAppendResult,
  NotificationKind,
  NotificationListFilter,
  NotificationRecord,
  NotificationUnreadSummary,
} from '../../domain/notifications/notification.ts';
import {
  NOTIFICATION_LIST_DEFAULT_LIMIT,
  NOTIFICATION_LIST_MAX_LIMIT,
} from '../../domain/notifications/notification.ts';
import { NotificationStorePort } from '../../domain/notifications/notification-store.port.ts';
import { orgTransactions } from '../../domain/persistence/transaction-context.ts';
import { kyselyExecutorFor } from '../org-sqlite/org-sqlite-session.ts';
import { type OrgSession, PersistenceProvider } from '../persistence/persistence-provider.ts';
import { deleteNotificationForActor } from './notification.store.delete.ts';
import {
  findRowByDedupe,
  type NotificationRow,
  type OrgExecutor,
  rowToRecord,
} from './notification.store.mapping.ts';
import { writeExecutorFor } from './org-executor.ts';

@Injectable()
export class NotificationStore extends NotificationStorePort {
  constructor(private readonly provider: PersistenceProvider) {
    super();
  }

  override async append(
    orgId: string,
    input: NotificationAppendInput,
  ): Promise<NotificationAppendResult> {
    const recipientActorId = input.recipientActorId ?? null;
    const kind = input.kind ?? 'system';
    const sourceKind = input.sourceKind ?? null;
    const sourceId = input.sourceId ?? null;
    const dedupeKey = input.dedupeKey ?? null;
    const record: NotificationRecord = {
      id: randomUUID(),
      orgId,
      channel: input.channel,
      title: input.title,
      text: input.text,
      fields: input.fields,
      readAt: null,
      createdAt: new Date().toISOString(),
      instanceId: input.instanceId,
      recipientActorId,
      kind,
      sourceKind,
      sourceId,
      deliveredAt: null,
    };
    return await orgTransactions().runInTransaction(
      orgId,
      async () => {
        await this.provider.openOrg(orgId);
        const executor = writeExecutorFor(orgId);
        const query = executor
          .insertInto('notifications')
          .values({
            id: record.id,
            org_id: orgId,
            channel: record.channel,
            title: record.title,
            text: record.text,
            fields_json: JSON.stringify(record.fields),
            read_at: null,
            created_at: record.createdAt,
            source_instance_id: record.instanceId,
            recipient_actor_id: recipientActorId,
            kind,
            source_kind: sourceKind,
            source_id: sourceId,
            dedupe_key: dedupeKey,
            delivered_at: null,
          })
          .returningAll();
        const inserted =
          dedupeKey !== null && recipientActorId !== null
            ? await query
                .onConflict((conflict) =>
                  conflict
                    .columns(['org_id', 'recipient_actor_id', 'dedupe_key'])
                    .where('dedupe_key', 'is not', null)
                    .doNothing(),
                )
                .executeTakeFirst()
            : await query.onConflict((conflict) => conflict.doNothing()).executeTakeFirst();
        if (inserted !== undefined) {
          return { record: rowToRecord(inserted), created: true };
        }
        const existing = await findRowByDedupe(executor, orgId, recipientActorId, dedupeKey);
        if (existing === null) {
          throw new Error(`notification ${record.id} conflicted without a dedupe row`);
        }
        return { record: rowToRecord(existing), created: false };
      },
      'notification append',
    );
  }

  override async list(
    orgId: string,
    filter: NotificationListFilter = {},
  ): Promise<NotificationRecord[]> {
    const session = await this.provider.openOrg(orgId);
    const rows = await this.listQuery(this.readerOf(orgId, session), orgId, null, filter);
    return rows.map((row) => rowToRecord(row));
  }

  override async listForActor(
    orgId: string,
    actorId: string,
    filter: NotificationListFilter = {},
  ): Promise<NotificationRecord[]> {
    const session = await this.provider.openOrg(orgId);
    const rows = await this.listQuery(this.readerOf(orgId, session), orgId, actorId, filter);
    return rows.map((row) => rowToRecord(row));
  }

  override async markRead(orgId: string, id: string): Promise<NotificationRecord | null> {
    return await orgTransactions().runInTransaction(
      orgId,
      async () => {
        await this.provider.openOrg(orgId);
        return await this.markRowRead(writeExecutorFor(orgId), orgId, id, null);
      },
      'notification mark read',
    );
  }

  override async markReadForActor(
    orgId: string,
    id: string,
    actorId: string,
  ): Promise<NotificationRecord | null> {
    return await orgTransactions().runInTransaction(
      orgId,
      async () => {
        await this.provider.openOrg(orgId);
        return await this.markRowRead(writeExecutorFor(orgId), orgId, id, actorId);
      },
      'notification mark read actor',
    );
  }

  override async markDeliveredForActor(
    orgId: string,
    actorId: string,
    ids: readonly string[],
  ): Promise<number> {
    if (ids.length === 0) {
      return 0;
    }
    return await orgTransactions().runInTransaction(
      orgId,
      async () => {
        await this.provider.openOrg(orgId);
        const result = await writeExecutorFor(orgId)
          .updateTable('notifications')
          .set({ delivered_at: new Date().toISOString() })
          .where('org_id', '=', orgId)
          .where('recipient_actor_id', '=', actorId)
          .where('id', 'in', [...ids])
          .where('delivered_at', 'is', null)
          .executeTakeFirst();
        return Number(result.numUpdatedRows ?? 0);
      },
      'notification mark delivered',
    );
  }

  override async markAllReadForActor(orgId: string, actorId: string): Promise<number> {
    return await orgTransactions().runInTransaction(
      orgId,
      async () => {
        await this.provider.openOrg(orgId);
        const result = await writeExecutorFor(orgId)
          .updateTable('notifications')
          .set({ read_at: new Date().toISOString() })
          .where('org_id', '=', orgId)
          .where('recipient_actor_id', '=', actorId)
          .where('read_at', 'is', null)
          .executeTakeFirst();
        return Number(result.numUpdatedRows ?? 0);
      },
      'notification mark all read',
    );
  }

  override async deleteForActor(orgId: string, id: string, actorId: string): Promise<boolean> {
    return await deleteNotificationForActor(this.provider, orgId, id, actorId);
  }

  override async unreadCount(orgId: string): Promise<number> {
    return await this.countUnread(orgId, null);
  }

  override async unreadCountForActor(
    orgId: string,
    actorId: string,
    kind?: NotificationKind,
  ): Promise<number> {
    return await this.countUnread(orgId, actorId, kind);
  }

  override async unreadSummaryForActor(
    orgId: string,
    actorId: string,
  ): Promise<NotificationUnreadSummary> {
    const session = await this.provider.openOrg(orgId);
    const row = await this.readerOf(orgId, session)
      .selectFrom('notifications')
      .select((eb) => [
        eb.fn.countAll<number | string>().as('unread'),
        eb.fn
          .sum<number | string>(eb.case().when('kind', '=', 'assignment').then(1).else(0).end())
          .as('assignments'),
        eb.fn
          .sum<number | string>(eb.case().when('kind', '=', 'mention').then(1).else(0).end())
          .as('mentions'),
      ])
      .where('org_id', '=', orgId)
      .where('recipient_actor_id', '=', actorId)
      .where('read_at', 'is', null)
      .executeTakeFirst();
    return {
      unread: Number(row?.unread ?? 0),
      assignments: Number(row?.assignments ?? 0),
      mentions: Number(row?.mentions ?? 0),
    };
  }

  private async listQuery(
    executor: OrgExecutor,
    orgId: string,
    actorId: string | null,
    filter: NotificationListFilter,
  ): Promise<NotificationRow[]> {
    const limit = Math.min(
      filter.limit ?? NOTIFICATION_LIST_DEFAULT_LIMIT,
      NOTIFICATION_LIST_MAX_LIMIT,
    );
    let query = executor.selectFrom('notifications').selectAll().where('org_id', '=', orgId);
    query =
      actorId === null
        ? query.where('recipient_actor_id', 'is', null)
        : query.where((eb) =>
            eb.or([eb('recipient_actor_id', '=', actorId), eb('recipient_actor_id', 'is', null)]),
          );
    if (filter.unread === true) {
      query = query.where('read_at', 'is', null);
    }
    if (filter.kind !== undefined) {
      query = query.where('kind', '=', filter.kind);
    }
    if (filter.cursor !== undefined) {
      const cursor = filter.cursor;
      query = query.where((eb) =>
        eb.or([
          eb('created_at', '<', cursor.createdAt),
          eb.and([eb('created_at', '=', cursor.createdAt), eb('id', '<', cursor.id)]),
        ]),
      );
    }
    return await query.orderBy('created_at', 'desc').orderBy('id', 'desc').limit(limit).execute();
  }

  private async markRowRead(
    executor: OrgExecutor,
    orgId: string,
    id: string,
    actorId: string | null,
  ): Promise<NotificationRecord | null> {
    const row = await this.findScopedRow(executor, orgId, id, actorId);
    if (row === null) {
      return null;
    }
    if (row.read_at !== null) {
      return rowToRecord(row);
    }
    const now = new Date().toISOString();
    await executor
      .updateTable('notifications')
      .set({ read_at: now })
      .where('org_id', '=', orgId)
      .where('id', '=', id)
      .execute();
    return { ...rowToRecord(row), readAt: now };
  }

  private async findScopedRow(
    executor: OrgExecutor,
    orgId: string,
    id: string,
    actorId: string | null,
  ): Promise<NotificationRow | null> {
    let query = executor
      .selectFrom('notifications')
      .selectAll()
      .where('org_id', '=', orgId)
      .where('id', '=', id);
    query =
      actorId === null
        ? query.where('recipient_actor_id', 'is', null)
        : query.where('recipient_actor_id', '=', actorId);
    return (await query.executeTakeFirst()) ?? null;
  }

  private async countUnread(
    orgId: string,
    actorId: string | null,
    kind?: NotificationKind,
  ): Promise<number> {
    const session = await this.provider.openOrg(orgId);
    let query = this.readerOf(orgId, session)
      .selectFrom('notifications')
      .select((eb) => eb.fn.countAll<number | string>().as('count'))
      .where('org_id', '=', orgId)
      .where('read_at', 'is', null);
    query =
      actorId === null
        ? query.where('recipient_actor_id', 'is', null)
        : query.where('recipient_actor_id', '=', actorId);
    if (kind !== undefined) {
      query = query.where('kind', '=', kind);
    }
    const row = await query.executeTakeFirst();
    return Number(row?.count ?? 0);
  }

  private readerOf(orgId: string, session: OrgSession): OrgExecutor {
    return kyselyExecutorFor(orgId, session);
  }
}
