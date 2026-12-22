import {
  type NotificationField,
  NotificationKindSchema,
  NotificationSourceKindSchema,
} from '@harnesys/contracts';
import type { Kysely, Selectable, Transaction } from 'kysely';
import type { NotificationRecord } from '../../domain/notifications/notification.ts';
import type { NotificationsTable, OrgDB } from '../persistence/schema/org-db.ts';

export type OrgExecutor = Kysely<OrgDB> | Transaction<OrgDB>;
export type NotificationRow = Selectable<NotificationsTable>;

export async function findRowByDedupe(
  executor: OrgExecutor,
  orgId: string,
  recipientActorId: string | null,
  dedupeKey: string | null,
): Promise<NotificationRow | null> {
  if (dedupeKey === null) {
    return null;
  }
  let query = executor
    .selectFrom('notifications')
    .selectAll()
    .where('org_id', '=', orgId)
    .where('dedupe_key', '=', dedupeKey);
  query =
    recipientActorId === null
      ? query.where('recipient_actor_id', 'is', null)
      : query.where('recipient_actor_id', '=', recipientActorId);
  return (await query.executeTakeFirst()) ?? null;
}

export function rowToRecord(row: NotificationRow): NotificationRecord {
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
    recipientActorId: row.recipient_actor_id,
    kind: NotificationKindSchema.parse(row.kind),
    sourceKind:
      row.source_kind === null ? null : NotificationSourceKindSchema.parse(row.source_kind),
    sourceId: row.source_id,
    deliveredAt: row.delivered_at,
    archivedAt: row.archived_at ?? null,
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
