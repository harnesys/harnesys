import { randomUUID } from 'node:crypto';
import { Injectable } from '@harnesys/brix';
import type { NotificationField } from '@harnesys/contracts';
import type { Kysely, Selectable, Transaction } from 'kysely';
import type {
  NotificationAppendInput,
  NotificationListFilter,
  NotificationRecord,
} from '../../domain/notifications/notification.ts';
import {
  NOTIFICATION_LIST_DEFAULT_LIMIT,
  NOTIFICATION_LIST_MAX_LIMIT,
} from '../../domain/notifications/notification.ts';
import { NotificationStorePort } from '../../domain/notifications/notification-store.port.ts';
import { kyselyExecutorFor } from '../org-sqlite/org-sqlite-session.ts';
import { type OrgSession, PersistenceProvider } from '../persistence/persistence-provider.ts';
import type { NotificationsTable, OrgDB } from '../persistence/schema/org-db.ts';
import { transactionExecutorOf } from '../persistence/transaction/active-org-transaction.ts';

type OrgExecutor = Kysely<OrgDB> | Transaction<OrgDB>;
type NotificationRow = Selectable<NotificationsTable>;

@Injectable()
export class NotificationStore extends NotificationStorePort {
  constructor(private readonly provider: PersistenceProvider) {
    super();
  }

  override async append(
    orgId: string,
    input: NotificationAppendInput,
  ): Promise<NotificationRecord> {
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
    };
    const session = await this.provider.openOrg(orgId);
    await this.writeExecutor(orgId, session)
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
      })
      .execute();
    return record;
  }

  override async list(
    orgId: string,
    filter: NotificationListFilter = {},
  ): Promise<NotificationRecord[]> {
    const limit = Math.min(
      filter.limit ?? NOTIFICATION_LIST_DEFAULT_LIMIT,
      NOTIFICATION_LIST_MAX_LIMIT,
    );
    const session = await this.provider.openOrg(orgId);
    const query = this.readerOf(orgId, session)
      .selectFrom('notifications')
      .selectAll()
      .where('org_id', '=', orgId);
    const filtered = filter.unread === true ? query.where('read_at', 'is', null) : query;
    const rows = await filtered.orderBy('created_at', 'desc').limit(limit).execute();
    return rows.map((row) => rowToRecord(row));
  }

  override async markRead(orgId: string, id: string): Promise<NotificationRecord | null> {
    const session = await this.provider.openOrg(orgId);
    const executor = this.writeExecutor(orgId, session);
    const row = await findRow(executor, orgId, id);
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

  override async unreadCount(orgId: string): Promise<number> {
    const session = await this.provider.openOrg(orgId);
    const row = await this.readerOf(orgId, session)
      .selectFrom('notifications')
      .select((eb) => eb.fn.countAll<number | string>().as('count'))
      .where('org_id', '=', orgId)
      .where('read_at', 'is', null)
      .executeTakeFirst();
    return Number(row?.count ?? 0);
  }

  private readerOf(orgId: string, session: OrgSession): OrgExecutor {
    return kyselyExecutorFor(orgId, session);
  }

  private writeExecutor(orgId: string, session: OrgSession): OrgExecutor {
    return transactionExecutorOf(orgId) ?? session.kysely;
  }
}

async function findRow(
  executor: OrgExecutor,
  orgId: string,
  id: string,
): Promise<NotificationRow | null> {
  const row = await executor
    .selectFrom('notifications')
    .selectAll()
    .where('org_id', '=', orgId)
    .where('id', '=', id)
    .executeTakeFirst();
  return row ?? null;
}

function rowToRecord(row: NotificationRow): NotificationRecord {
  return {
    id: row.id,
    orgId: row.org_id,
    channel: row.channel,
    title: row.title,
    text: row.text,
    fields: parseFields(row.fields_json),
    readAt: row.read_at,
    createdAt: row.created_at,
    instanceId: row.source_instance_id,
  };
}

function parseFields(json: string): NotificationField[] {
  try {
    const parsed: unknown = JSON.parse(json);
    return Array.isArray(parsed) ? (parsed as NotificationField[]) : [];
  } catch {
    return [];
  }
}
