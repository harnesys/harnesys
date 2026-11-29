import { randomUUID } from 'node:crypto';
import { Injectable } from '@harnesys/brix';
import type { NotificationField } from '@harnesys/contracts';
import { and, desc, eq, isNull, sql } from 'drizzle-orm';
import { HostFsLayoutPort } from '../../domain/machine/host-fs-layout.port.ts';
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
import type { OrgSqliteDb } from '../org-sqlite/org-sqlite-session.ts';
import { withOrgSqlite } from '../org-sqlite/org-sqlite-session.ts';
import { type NotificationRow, notificationsTable } from './schema/index.ts';

@Injectable()
export class NotificationStore extends NotificationStorePort {
  constructor(private readonly layout: HostFsLayoutPort) {
    super();
  }

  override append(orgId: string, input: NotificationAppendInput): NotificationRecord {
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
    withOrgSqlite(this.layout, orgId, (db) => {
      db.insert(notificationsTable)
        .values({
          id: record.id,
          orgId,
          channel: record.channel,
          title: record.title,
          text: record.text,
          fieldsJson: JSON.stringify(record.fields),
          readAt: null,
          createdAt: record.createdAt,
          sourceInstanceId: record.instanceId,
        })
        .run();
    });
    return record;
  }

  override list(orgId: string, filter: NotificationListFilter = {}): NotificationRecord[] {
    const limit = Math.min(
      filter.limit ?? NOTIFICATION_LIST_DEFAULT_LIMIT,
      NOTIFICATION_LIST_MAX_LIMIT,
    );
    return withOrgSqlite(this.layout, orgId, (db) => {
      const rows = db
        .select()
        .from(notificationsTable)
        .where(filter.unread === true ? isNull(notificationsTable.readAt) : undefined)
        .orderBy(desc(notificationsTable.createdAt))
        .limit(limit)
        .all();
      return rows.map((row) => rowToRecord(row));
    });
  }

  override markRead(orgId: string, id: string): NotificationRecord | null {
    return withOrgSqlite(this.layout, orgId, (db) => {
      const row = findRow(db, orgId, id);
      if (!row) {
        return null;
      }
      if (row.readAt !== null) {
        return rowToRecord(row);
      }
      const now = new Date().toISOString();
      db.update(notificationsTable)
        .set({ readAt: now })
        .where(and(eq(notificationsTable.orgId, orgId), eq(notificationsTable.id, id)))
        .run();
      return { ...rowToRecord(row), readAt: now };
    });
  }

  override unreadCount(orgId: string): number {
    return withOrgSqlite(this.layout, orgId, (db) => {
      const row = db
        .select({ count: sql<number>`count(*)` })
        .from(notificationsTable)
        .where(and(eq(notificationsTable.orgId, orgId), isNull(notificationsTable.readAt)))
        .get();
      return row?.count ?? 0;
    });
  }
}

function findRow(db: OrgSqliteDb, orgId: string, id: string): NotificationRow | null {
  const row = db
    .select()
    .from(notificationsTable)
    .where(and(eq(notificationsTable.orgId, orgId), eq(notificationsTable.id, id)))
    .get();
  return row ?? null;
}

function rowToRecord(row: NotificationRow): NotificationRecord {
  return {
    id: row.id,
    orgId: row.orgId,
    channel: row.channel,
    title: row.title,
    text: row.text,
    fields: parseFields(row.fieldsJson),
    readAt: row.readAt,
    createdAt: row.createdAt,
    instanceId: row.sourceInstanceId,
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
