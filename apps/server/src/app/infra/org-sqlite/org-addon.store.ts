import type { Selectable } from 'kysely';
import type {
  OrgAddonHealth,
  OrgAddonRow,
} from '../../domain/addons/ports/org-addon-repository.port.ts';
import type { OrgAddonsTable } from '../persistence/schema/org-db.addons.ts';
import type { OrgExecutor } from './org-executor.ts';

type OrgAddonsRecord = Selectable<OrgAddonsTable>;

export class OrgAddonStore {
  constructor(private readonly db: OrgExecutor) {}

  async list(orgId: string): Promise<OrgAddonRow[]> {
    const records = await this.db
      .selectFrom('org_addons')
      .selectAll()
      .where('org_id', '=', orgId)
      .orderBy('addon_id')
      .execute();
    return records.map(toRow);
  }

  async listAll(orgId: string): Promise<OrgAddonRow[]> {
    const records = await this.db
      .selectFrom('org_addons')
      .selectAll()
      .where('org_id', '=', orgId)
      .orderBy('addon_id')
      .execute();
    return records.map(toRow);
  }

  async find(orgId: string, addonId: string): Promise<OrgAddonRow | null> {
    const record = await this.db
      .selectFrom('org_addons')
      .selectAll()
      .where('org_id', '=', orgId)
      .where('addon_id', '=', addonId)
      .executeTakeFirst();
    return record === undefined ? null : toRow(record);
  }

  async findForUpdate(orgId: string, addonId: string, lock: boolean): Promise<OrgAddonRow | null> {
    let query = this.db
      .selectFrom('org_addons')
      .selectAll()
      .where('org_id', '=', orgId)
      .where('addon_id', '=', addonId);
    if (lock) {
      query = query.forUpdate();
    }
    const record = await query.executeTakeFirst();
    return record === undefined ? null : toRow(record);
  }

  async upsert(row: OrgAddonRow): Promise<void> {
    await this.db
      .insertInto('org_addons')
      .values({
        org_id: row.orgId,
        addon_id: row.addonId,
        version: row.version,
        enabled: row.enabled ? 1 : 0,
        grants_json: row.grantsJson,
        grants_digest: row.grantsDigest,
        config_json: row.configJson,
        health: row.health,
        last_error: row.lastError,
        created_at: row.createdAt,
        updated_at: row.updatedAt,
      })
      .onConflict((oc) =>
        oc.columns(['org_id', 'addon_id']).doUpdateSet((eb) => ({
          version: eb.ref('excluded.version'),
          enabled: eb.ref('excluded.enabled'),
          grants_json: eb.ref('excluded.grants_json'),
          grants_digest: eb.ref('excluded.grants_digest'),
          config_json: eb.ref('excluded.config_json'),
          health: eb.ref('excluded.health'),
          last_error: eb.ref('excluded.last_error'),
          updated_at: eb.ref('excluded.updated_at'),
        })),
      )
      .execute();
  }

  async setEnabled(orgId: string, addonId: string, enabled: boolean): Promise<void> {
    await this.db
      .updateTable('org_addons')
      .set({ enabled: enabled ? 1 : 0, updated_at: new Date().toISOString() })
      .where('org_id', '=', orgId)
      .where('addon_id', '=', addonId)
      .execute();
  }

  async updateGrants(
    orgId: string,
    addonId: string,
    grantsJson: string,
    grantsDigest: string,
  ): Promise<void> {
    await this.db
      .updateTable('org_addons')
      .set({
        grants_json: grantsJson,
        grants_digest: grantsDigest,
        updated_at: new Date().toISOString(),
      })
      .where('org_id', '=', orgId)
      .where('addon_id', '=', addonId)
      .execute();
  }

  async updateConfig(orgId: string, addonId: string, configJson: string): Promise<void> {
    await this.db
      .updateTable('org_addons')
      .set({ config_json: configJson, updated_at: new Date().toISOString() })
      .where('org_id', '=', orgId)
      .where('addon_id', '=', addonId)
      .execute();
  }

  async updateHealth(
    orgId: string,
    addonId: string,
    health: OrgAddonHealth,
    lastError?: string | null,
  ): Promise<void> {
    await this.db
      .updateTable('org_addons')
      .set({ health, last_error: lastError ?? null, updated_at: new Date().toISOString() })
      .where('org_id', '=', orgId)
      .where('addon_id', '=', addonId)
      .execute();
  }

  async remove(orgId: string, addonId: string): Promise<void> {
    await this.db
      .deleteFrom('org_addons')
      .where('org_id', '=', orgId)
      .where('addon_id', '=', addonId)
      .execute();
  }
}

function toRow(record: OrgAddonsRecord): OrgAddonRow {
  return {
    orgId: record.org_id,
    addonId: record.addon_id,
    version: record.version,
    enabled: record.enabled === 1,
    grantsJson: record.grants_json,
    grantsDigest: record.grants_digest,
    configJson: record.config_json,
    health: record.health as OrgAddonHealth,
    lastError: record.last_error,
    createdAt: record.created_at,
    updatedAt: record.updated_at,
  };
}
