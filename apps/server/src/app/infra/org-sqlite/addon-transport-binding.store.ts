import type { Selectable } from 'kysely';
import type { AddonTransportBindingRow } from '../../domain/addons/ports/transport-binding-repository.port.ts';
import type { AddonTransportBindingsTable } from '../persistence/schema/org-db.addons.ts';
import type { OrgExecutor } from './org-executor.ts';

type AddonTransportBindingRecord = Selectable<AddonTransportBindingsTable>;

export class AddonTransportBindingStore {
  constructor(private readonly db: OrgExecutor) {}

  async find(
    orgId: string,
    addonId: string,
    provider: string,
    externalChatId: string,
  ): Promise<AddonTransportBindingRow | null> {
    const row = await this.db
      .selectFrom('addon_transport_bindings')
      .selectAll()
      .where('org_id', '=', orgId)
      .where('addon_id', '=', addonId)
      .where('provider', '=', provider)
      .where('external_chat_id', '=', externalChatId)
      .executeTakeFirst();
    return row === undefined ? null : toRow(row);
  }

  async findByThread(orgId: string, threadId: string): Promise<AddonTransportBindingRow[]> {
    const rows = await this.db
      .selectFrom('addon_transport_bindings')
      .selectAll()
      .where('org_id', '=', orgId)
      .where('thread_id', '=', threadId)
      .execute();
    return rows.map(toRow);
  }

  async listByAddon(orgId: string, addonId: string): Promise<AddonTransportBindingRow[]> {
    const rows = await this.db
      .selectFrom('addon_transport_bindings')
      .selectAll()
      .where('org_id', '=', orgId)
      .where('addon_id', '=', addonId)
      .orderBy('created_at', 'asc')
      .execute();
    return rows.map(toRow);
  }

  async add(row: AddonTransportBindingRow): Promise<void> {
    await this.db
      .insertInto('addon_transport_bindings')
      .values({
        org_id: row.orgId,
        addon_id: row.addonId,
        provider: row.provider,
        external_chat_id: row.externalChatId,
        thread_id: row.threadId,
        created_at: row.createdAt,
      })
      .onConflict((oc) =>
        oc
          .columns(['org_id', 'addon_id', 'provider', 'external_chat_id'])
          .doUpdateSet({ thread_id: row.threadId }),
      )
      .execute();
  }

  async remove(
    orgId: string,
    addonId: string,
    provider: string,
    externalChatId: string,
  ): Promise<void> {
    await this.db
      .deleteFrom('addon_transport_bindings')
      .where('org_id', '=', orgId)
      .where('addon_id', '=', addonId)
      .where('provider', '=', provider)
      .where('external_chat_id', '=', externalChatId)
      .execute();
  }

  async removeAddon(orgId: string, addonId: string): Promise<void> {
    await this.db
      .deleteFrom('addon_transport_bindings')
      .where('org_id', '=', orgId)
      .where('addon_id', '=', addonId)
      .execute();
  }
}

function toRow(record: AddonTransportBindingRecord): AddonTransportBindingRow {
  return {
    orgId: record.org_id,
    addonId: record.addon_id,
    provider: record.provider,
    externalChatId: record.external_chat_id,
    threadId: record.thread_id,
    createdAt: record.created_at,
  };
}
