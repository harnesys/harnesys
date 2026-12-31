import type { TriggerFireLogEntry } from '@harnesys/contracts';
import type { Selectable } from 'kysely';
import type {
  TriggerFireCompletion,
  TriggerFireListFilter,
  TriggerFireRecordDetails,
  TriggerInstanceListFilter,
  TriggerInstancePatch,
  TriggerInstanceRow,
} from '../../domain/addons/ports/trigger-instance-repository.port.ts';
import type { AddonTriggerInstancesTable } from '../persistence/schema/org-db.addons.ts';
import type { OrgExecutor } from './org-executor.ts';
import { orgIdOfTriggerInstanceKey, triggerInstanceKey } from './trigger-instance-key.ts';

type TriggerInstancesRecord = Selectable<AddonTriggerInstancesTable>;

export class AddonTriggerInstanceStore {
  constructor(private readonly db: OrgExecutor) {}

  async list(
    orgId: string,
    addonId?: string,
    filter?: TriggerInstanceListFilter,
  ): Promise<TriggerInstanceRow[]> {
    let query = this.db
      .selectFrom('addon_trigger_instances')
      .selectAll()
      .where('org_id', '=', orgId);
    query =
      filter?.archived === true
        ? query.where('archived_at', 'is not', null)
        : query.where('archived_at', 'is', null);
    if (addonId !== undefined) {
      query = query.where('addon_id', '=', addonId);
    }
    const records = await query.orderBy('addon_id').orderBy('trigger_id').orderBy('id').execute();
    return records.map(toRow);
  }

  async find(orgId: string, instanceId: string): Promise<TriggerInstanceRow | null> {
    const record = await this.db
      .selectFrom('addon_trigger_instances')
      .selectAll()
      .where('org_id', '=', orgId)
      .where('id', '=', triggerInstanceKey(orgId, instanceId))
      .executeTakeFirst();
    return record === undefined ? null : toRow(record);
  }

  async findByClientKey(orgId: string, clientKey: string): Promise<TriggerInstanceRow | null> {
    const record = await this.db
      .selectFrom('addon_trigger_instances')
      .selectAll()
      .where('org_id', '=', orgId)
      .where('client_key', '=', clientKey)
      .executeTakeFirst();
    return record === undefined ? null : toRow(record);
  }

  async create(row: TriggerInstanceRow): Promise<TriggerInstanceRow> {
    const effective: TriggerInstanceRow = {
      ...row,
      id: triggerInstanceKey(row.orgId, row.id),
    };
    await this.db
      .insertInto('addon_trigger_instances')
      .values({
        id: effective.id,
        org_id: effective.orgId,
        addon_id: effective.addonId,
        trigger_id: effective.triggerId,
        label: effective.label,
        config_json: effective.configJson,
        instructions: effective.instructions,
        target_json: effective.targetJson,
        enabled: effective.enabled ? 1 : 0,
        once: effective.once ? 1 : 0,
        archived_at: effective.archivedAt,
        archived_from_enabled: effective.archivedFromEnabled ? 1 : 0,
        client_key: effective.clientKey ?? null,
        created_by_user_id: effective.createdByUserId,
        created_at: effective.createdAt,
        updated_at: effective.updatedAt,
      })
      .execute();
    return effective;
  }

  async update(orgId: string, instanceId: string, patch: TriggerInstancePatch): Promise<void> {
    const update = patchOf(patch);
    await this.db
      .updateTable('addon_trigger_instances')
      .set(update)
      .where('org_id', '=', orgId)
      .where('id', '=', triggerInstanceKey(orgId, instanceId))
      .execute();
  }

  async claimOnce(orgId: string, instanceId: string, archivedAt: string): Promise<boolean> {
    const result = await this.db
      .updateTable('addon_trigger_instances')
      .set({
        enabled: 0,
        archived_at: archivedAt,
        archived_from_enabled: 1,
        updated_at: archivedAt,
      })
      .where('org_id', '=', orgId)
      .where('id', '=', triggerInstanceKey(orgId, instanceId))
      .where('once', '=', 1)
      .where('archived_at', 'is', null)
      .executeTakeFirst();
    return Number(result.numUpdatedRows) > 0;
  }

  async remove(orgId: string, instanceId: string): Promise<void> {
    await this.db
      .deleteFrom('addon_trigger_instances')
      .where('org_id', '=', orgId)
      .where('id', '=', triggerInstanceKey(orgId, instanceId))
      .execute();
  }

  async removeAddon(orgId: string, addonId: string): Promise<void> {
    await this.db
      .deleteFrom('addon_trigger_instances')
      .where('org_id', '=', orgId)
      .where('addon_id', '=', addonId)
      .execute();
  }

  async recordFire(
    instanceId: string,
    runKey: string,
    firedAt: number,
    details?: TriggerFireRecordDetails,
  ): Promise<boolean> {
    const orgId = orgIdOfTriggerInstanceKey(instanceId);
    if (orgId === null) {
      return false;
    }
    const inserted = await this.db
      .insertInto('addon_trigger_fires')
      .values({
        org_id: orgId,
        instance_id: instanceId,
        run_key: runKey,
        fired_at: firedAt,
        outcome: null,
        reason: null,
        run_id: null,
        title: details?.title ?? null,
        summary: details?.summary ?? null,
      })
      .onConflict((oc) => oc.columns(['org_id', 'instance_id', 'run_key']).doNothing())
      .returning('run_key')
      .executeTakeFirst();
    return inserted !== undefined;
  }

  async completeFire(completion: TriggerFireCompletion): Promise<void> {
    await this.db
      .updateTable('addon_trigger_fires')
      .set({
        outcome: completion.outcome,
        reason: completion.reason ?? null,
        run_id: completion.runId ?? null,
      })
      .where('org_id', '=', completion.orgId)
      .where('instance_id', '=', triggerInstanceKey(completion.orgId, completion.instanceId))
      .where('run_key', '=', completion.runKey)
      .where((eb) => eb.or([eb('outcome', 'is', null), eb('outcome', '=', 'script-running')]))
      .execute();
  }

  async cleanupFires(orgId: string, olderThan: number): Promise<void> {
    await this.db
      .deleteFrom('addon_trigger_fires')
      .where('org_id', '=', orgId)
      .where('fired_at', '<', olderThan)
      .execute();
  }

  async listFires(
    orgId: string,
    instanceId?: string,
    limit = 20,
    filter?: TriggerFireListFilter,
  ): Promise<TriggerFireLogEntry[]> {
    let query = this.db
      .selectFrom('addon_trigger_fires')
      .select([
        'instance_id',
        'run_key',
        'fired_at',
        'outcome',
        'reason',
        'run_id',
        'title',
        'summary',
      ])
      .where('org_id', '=', orgId);
    if (instanceId !== undefined) {
      query = query.where('instance_id', '=', triggerInstanceKey(orgId, instanceId));
    }
    if (filter?.outcome !== undefined) {
      query = query.where('outcome', '=', filter.outcome);
    }
    if (filter?.sinceMs !== undefined) {
      query = query.where('fired_at', '>=', filter.sinceMs);
    }
    const records = await query
      .orderBy('fired_at', 'desc')
      .orderBy('run_key')
      .limit(limit)
      .execute();
    return records.map((record) => ({
      instanceId: record.instance_id,
      runKey: record.run_key,
      outcome: record.outcome,
      reason: record.reason,
      runId: record.run_id,
      title: record.title,
      summary: record.summary,
      firedAt: record.fired_at,
    }));
  }
}

function toRow(record: TriggerInstancesRecord): TriggerInstanceRow {
  return {
    id: record.id,
    orgId: record.org_id,
    addonId: record.addon_id,
    triggerId: record.trigger_id,
    label: record.label,
    configJson: record.config_json,
    instructions: record.instructions,
    targetJson: record.target_json,
    enabled: record.enabled === 1,
    once: Boolean(record.once),
    archivedAt: record.archived_at,
    archivedFromEnabled: Boolean(record.archived_from_enabled),
    ...(record.client_key === null ? {} : { clientKey: record.client_key }),
    createdByUserId: record.created_by_user_id ?? null,
    createdAt: record.created_at,
    updatedAt: record.updated_at,
  };
}

function patchOf(patch: TriggerInstancePatch): {
  label?: string;
  config_json?: string;
  instructions?: string;
  target_json?: string;
  enabled?: number;
  once?: number;
  archived_at?: string | null;
  archived_from_enabled?: number;
  updated_at: string;
} {
  const update: {
    label?: string;
    config_json?: string;
    instructions?: string;
    target_json?: string;
    enabled?: number;
    once?: number;
    archived_at?: string | null;
    archived_from_enabled?: number;
    updated_at: string;
  } = { updated_at: new Date().toISOString() };
  if (patch.label !== undefined) {
    update.label = patch.label;
  }
  if (patch.configJson !== undefined) {
    update.config_json = patch.configJson;
  }
  if (patch.instructions !== undefined) {
    update.instructions = patch.instructions;
  }
  if (patch.targetJson !== undefined) {
    update.target_json = patch.targetJson;
  }
  if (patch.enabled !== undefined) {
    update.enabled = patch.enabled ? 1 : 0;
  }
  if (patch.once !== undefined) {
    update.once = patch.once ? 1 : 0;
  }
  if (patch.archivedAt !== undefined) {
    update.archived_at = patch.archivedAt;
  }
  if (patch.archivedFromEnabled !== undefined) {
    update.archived_from_enabled = patch.archivedFromEnabled ? 1 : 0;
  }
  return update;
}
