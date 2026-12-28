import { Injectable } from '@harnesys/brix';
import type { NotificationKind } from '@harnesys/contracts';
import type { Selectable } from 'kysely';
import type {
  NotificationPreferenceRecord,
  NotificationPreferenceUpsertInput,
} from '../../domain/notifications/notification-preference.ts';
import { NotificationPreferenceStorePort } from '../../domain/notifications/notification-preference-store.port.ts';
import { orgTransactions } from '../../domain/persistence/transaction-context.ts';
import { writeExecutorFor } from '../org-sqlite/org-executor.ts';
import { kyselyExecutorFor } from '../org-sqlite/org-sqlite-session.ts';
import { PersistenceProvider } from '../persistence/persistence-provider.ts';
import type { NotificationPreferencesTable } from '../persistence/schema/org-db.usage.ts';

type PreferenceRow = Selectable<NotificationPreferencesTable>;

@Injectable()
export class NotificationPreferenceStore extends NotificationPreferenceStorePort {
  constructor(private readonly provider: PersistenceProvider) {
    super();
  }

  override async get(
    orgId: string,
    actorId: string,
    channel: string,
  ): Promise<NotificationPreferenceRecord | null> {
    const session = await this.provider.openOrg(orgId);
    const row = await kyselyExecutorFor(orgId, session)
      .selectFrom('notification_preferences')
      .selectAll()
      .where('org_id', '=', orgId)
      .where('actor_id', '=', actorId)
      .where('channel', '=', channel)
      .executeTakeFirst();
    return row === undefined ? null : toRecord(row);
  }

  override async listForActor(
    orgId: string,
    actorId: string,
  ): Promise<NotificationPreferenceRecord[]> {
    const session = await this.provider.openOrg(orgId);
    const rows = await kyselyExecutorFor(orgId, session)
      .selectFrom('notification_preferences')
      .selectAll()
      .where('org_id', '=', orgId)
      .where('actor_id', '=', actorId)
      .orderBy('channel')
      .execute();
    return rows.map(toRecord);
  }

  override async insertIfAbsent(
    orgId: string,
    actorId: string,
    input: NotificationPreferenceUpsertInput,
  ): Promise<void> {
    await orgTransactions().runInTransaction(
      orgId,
      async () => {
        await this.provider.openOrg(orgId);
        const now = new Date().toISOString();
        await writeExecutorFor(orgId)
          .insertInto('notification_preferences')
          .values({
            org_id: orgId,
            actor_id: actorId,
            channel: input.channel,
            enabled_kinds_json: JSON.stringify(input.enabledKinds),
            config_json: JSON.stringify(input.config),
            updated_at: now,
          })
          .onConflict((conflict) => conflict.columns(['org_id', 'actor_id', 'channel']).doNothing())
          .execute();
      },
      'notification preference insert if absent',
    );
  }

  override async upsert(
    orgId: string,
    actorId: string,
    input: NotificationPreferenceUpsertInput,
  ): Promise<NotificationPreferenceRecord> {
    return await orgTransactions().runInTransaction(
      orgId,
      async () => {
        await this.provider.openOrg(orgId);
        const now = new Date().toISOString();
        const row = await writeExecutorFor(orgId)
          .insertInto('notification_preferences')
          .values({
            org_id: orgId,
            actor_id: actorId,
            channel: input.channel,
            enabled_kinds_json: JSON.stringify(input.enabledKinds),
            config_json: JSON.stringify(input.config),
            updated_at: now,
          })
          .onConflict((conflict) =>
            conflict.columns(['org_id', 'actor_id', 'channel']).doUpdateSet((eb) => ({
              enabled_kinds_json: eb.ref('excluded.enabled_kinds_json'),
              config_json: eb.ref('excluded.config_json'),
              updated_at: eb.ref('excluded.updated_at'),
            })),
          )
          .returningAll()
          .executeTakeFirst();
        if (row === undefined) {
          throw new Error(
            `notification preference ${orgId}/${actorId}/${input.channel} upsert failed`,
          );
        }
        return toRecord(row);
      },
      'notification preference upsert',
    );
  }

  override async deleteByActor(orgId: string, actorId: string): Promise<number> {
    return await orgTransactions().runInTransaction(
      orgId,
      async () => {
        await this.provider.openOrg(orgId);
        const deleted = await writeExecutorFor(orgId)
          .deleteFrom('notification_preferences')
          .where('org_id', '=', orgId)
          .where('actor_id', '=', actorId)
          .returning('channel')
          .execute();
        return deleted.length;
      },
      'notification preference delete by actor',
    );
  }
}

function toRecord(row: PreferenceRow): NotificationPreferenceRecord {
  return {
    orgId: row.org_id,
    actorId: row.actor_id,
    channel: row.channel,
    enabledKinds: parseEnabledKinds(row.enabled_kinds_json),
    config: parseConfig(row.config_json),
    updatedAt: row.updated_at,
  };
}

function parseEnabledKinds(raw: string): NotificationKind[] {
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) {
      return [];
    }
    return parsed.filter((value): value is NotificationKind => typeof value === 'string');
  } catch {
    return [];
  }
}

function parseConfig(raw: string): Record<string, string> {
  try {
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
      return {};
    }
    const out: Record<string, string> = {};
    for (const [key, value] of Object.entries(parsed)) {
      if (typeof value === 'string') {
        out[key] = value;
      }
    }
    return out;
  } catch {
    return {};
  }
}
