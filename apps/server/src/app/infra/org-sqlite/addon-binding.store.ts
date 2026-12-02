import type { Selectable } from 'kysely';
import type { AddonBindingRow } from '../../domain/addons/ports/binding-repository.port.ts';
import type { AddonBindingsTable } from '../persistence/schema/org-db.addons.ts';
import type { OrgExecutor } from './org-executor.ts';

type AddonBindingsRecord = Selectable<AddonBindingsTable>;

export class AddonBindingStore {
  constructor(private readonly db: OrgExecutor) {}

  async list(orgId: string, addonId?: string): Promise<AddonBindingRow[]> {
    let query = this.db.selectFrom('addon_bindings').selectAll().where('org_id', '=', orgId);
    if (addonId !== undefined) {
      query = query.where('addon_id', '=', addonId);
    }
    const records = await query.orderBy('addon_id').orderBy('connection_id').execute();
    return records.map(toRow);
  }

  async accountsFor(
    orgId: string,
    addonId: string,
    connectionId: string,
  ): Promise<AddonBindingRow[]> {
    const records = await this.db
      .selectFrom('addon_bindings')
      .selectAll()
      .where('org_id', '=', orgId)
      .where('addon_id', '=', addonId)
      .where('connection_id', '=', connectionId)
      .orderBy('account_id')
      .execute();
    return records.map(toRow);
  }

  async byAccount(orgId: string, accountId: string): Promise<AddonBindingRow[]> {
    const records = await this.db
      .selectFrom('addon_bindings')
      .selectAll()
      .where('org_id', '=', orgId)
      .where('account_id', '=', accountId)
      .orderBy('addon_id')
      .orderBy('connection_id')
      .execute();
    return records.map(toRow);
  }

  async add(row: AddonBindingRow): Promise<void> {
    await this.db
      .insertInto('addon_bindings')
      .values({
        org_id: row.orgId,
        addon_id: row.addonId,
        connection_id: row.connectionId,
        account_id: row.accountId,
        created_at: row.createdAt,
      })
      .onConflict((oc) => oc.doNothing())
      .execute();
  }

  async remove(
    orgId: string,
    addonId: string,
    connectionId: string,
    accountId: string,
  ): Promise<void> {
    await this.db
      .deleteFrom('addon_bindings')
      .where('org_id', '=', orgId)
      .where('addon_id', '=', addonId)
      .where('connection_id', '=', connectionId)
      .where('account_id', '=', accountId)
      .execute();
  }

  async setBindings(
    orgId: string,
    addonId: string,
    connectionId: string,
    accountIds: readonly string[],
  ): Promise<void> {
    const keep = new Set(accountIds);
    let removal = this.db
      .deleteFrom('addon_bindings')
      .where('org_id', '=', orgId)
      .where('addon_id', '=', addonId)
      .where('connection_id', '=', connectionId);
    if (keep.size > 0) {
      removal = removal.where('account_id', 'not in', [...keep]);
    }
    await removal.execute();
    const now = new Date().toISOString();
    for (const accountId of accountIds) {
      await this.db
        .insertInto('addon_bindings')
        .values({
          org_id: orgId,
          addon_id: addonId,
          connection_id: connectionId,
          account_id: accountId,
          created_at: now,
        })
        .onConflict((oc) => oc.doNothing())
        .execute();
    }
  }

  async removeAddon(orgId: string, addonId: string): Promise<void> {
    await this.db
      .deleteFrom('addon_bindings')
      .where('org_id', '=', orgId)
      .where('addon_id', '=', addonId)
      .execute();
  }
}

function toRow(record: AddonBindingsRecord): AddonBindingRow {
  return {
    orgId: record.org_id,
    addonId: record.addon_id,
    connectionId: record.connection_id,
    accountId: record.account_id,
    createdAt: record.created_at,
  };
}
