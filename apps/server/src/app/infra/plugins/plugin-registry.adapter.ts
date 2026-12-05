import { Injectable } from '@harnesys/brix';
import type { GrantClass, PluginOptionValue } from '@harnesys/contracts';
import type { Kysely, Selectable, Transaction } from 'kysely';
import { OrgTransactionPort } from '../../domain/persistence/org-transaction.port.ts';
import {
  PluginConflictException,
  PluginNotFoundException,
} from '../../domain/plugin/plugin.error.ts';
import type {
  PluginGrants,
  PluginInstallFormat,
  PluginInstallRecord,
  PluginServerDisable,
} from '../../domain/plugin/plugin.ts';
import { PluginRegistryPort } from '../../domain/plugin/plugin-registry.port.ts';
import { writeExecutorFor } from '../org-sqlite/org-executor.ts';
import { kyselyExecutorFor } from '../org-sqlite/org-sqlite-session.ts';
import { isUniqueViolation } from '../persistence/db-constraint.ts';
import { type OrgSession, PersistenceProvider } from '../persistence/persistence-provider.ts';
import { rowLocked } from '../persistence/row-lock.query.ts';
import type { OrgDB, PluginsTable } from '../persistence/schema/org-db.ts';

type OrgExecutor = Kysely<OrgDB> | Transaction<OrgDB>;

@Injectable()
export class PluginRegistryAdapter extends PluginRegistryPort {
  constructor(
    private readonly provider: PersistenceProvider,
    private readonly transactions: OrgTransactionPort,
  ) {
    super();
  }

  async list(orgId: string): Promise<PluginInstallRecord[]> {
    const session = await this.provider.openOrg(orgId);
    const rows = await this.reader(orgId, session)
      .selectFrom('plugins')
      .selectAll()
      .where('org_id', '=', orgId)
      .execute();
    return rows.map(toRecord);
  }

  async findByName(orgId: string, name: string): Promise<PluginInstallRecord | undefined> {
    const session = await this.provider.openOrg(orgId);
    const row = await this.reader(orgId, session)
      .selectFrom('plugins')
      .selectAll()
      .where('org_id', '=', orgId)
      .where('name', '=', name)
      .executeTakeFirst();
    return row === undefined ? undefined : toRecord(row);
  }

  async upsert(rec: PluginInstallRecord): Promise<PluginInstallRecord> {
    try {
      return await this.transactions.runInTransaction(
        rec.orgId,
        async () => {
          await this.provider.openOrg(rec.orgId);
          const row = await this.writePlugin(writeExecutorFor(rec.orgId), rec);
          return toRecord(row);
        },
        'plugin upsert',
      );
    } catch (error) {
      throw mapPluginError(error);
    }
  }

  async delete(orgId: string, name: string): Promise<void> {
    await this.transactions.runInTransaction(
      orgId,
      async () => {
        await this.provider.openOrg(orgId);
        const executor = writeExecutorFor(orgId);
        await executor
          .deleteFrom('plugins')
          .where('org_id', '=', orgId)
          .where('name', '=', name)
          .execute();
        await executor
          .deleteFrom('plugin_approvals')
          .where('org_id', '=', orgId)
          .where('plugin_name', '=', name)
          .execute();
        await executor
          .deleteFrom('plugin_server_state')
          .where('org_id', '=', orgId)
          .where('plugin_name', '=', name)
          .execute();
      },
      'plugin delete',
    );
  }

  async setGrants(
    orgId: string,
    name: string,
    classes: GrantClass[],
  ): Promise<PluginInstallRecord> {
    return await this.transactions.runInTransaction(
      orgId,
      async () => {
        const session = await this.provider.openOrg(orgId);
        const executor = writeExecutorFor(orgId);
        const current = await this.findLocked(executor, session, orgId, name);
        if (!current) {
          throw new PluginNotFoundException(name);
        }
        const grants: PluginGrants = {};
        for (const grantClass of classes) {
          grants[grantClass] = true;
        }
        const row = await this.writePlugin(executor, {
          ...toRecord(current),
          grants,
          updatedAt: new Date().toISOString(),
        });
        return toRecord(row);
      },
      'plugin set grants',
    );
  }

  async setOption(
    orgId: string,
    name: string,
    key: string,
    value: PluginOptionValue,
  ): Promise<PluginInstallRecord> {
    return await this.transactions.runInTransaction(
      orgId,
      async () => {
        const session = await this.provider.openOrg(orgId);
        const executor = writeExecutorFor(orgId);
        const current = await this.findLocked(executor, session, orgId, name);
        if (!current) {
          throw new PluginNotFoundException(name);
        }
        const record = toRecord(current);
        const row = await this.writePlugin(executor, {
          ...record,
          options: { ...record.options, [key]: value },
          updatedAt: new Date().toISOString(),
        });
        return toRecord(row);
      },
      'plugin set option',
    );
  }

  async approveServer(orgId: string, name: string, serverId: string): Promise<void> {
    await this.transactions.runInTransaction(
      orgId,
      async () => {
        await this.provider.openOrg(orgId);
        await writeExecutorFor(orgId)
          .insertInto('plugin_approvals')
          .values({
            org_id: orgId,
            plugin_name: name,
            server_id: serverId,
            approved_at: new Date().toISOString(),
          })
          .onConflict((oc) => oc.columns(['org_id', 'plugin_name', 'server_id']).doNothing())
          .execute();
      },
      'plugin approve server',
    );
  }

  async approvals(orgId: string, name: string): Promise<string[]> {
    const session = await this.provider.openOrg(orgId);
    const rows = await this.reader(orgId, session)
      .selectFrom('plugin_approvals')
      .select('server_id')
      .where('org_id', '=', orgId)
      .where('plugin_name', '=', name)
      .execute();
    return rows.map((row) => row.server_id);
  }

  async setServerDisabled(
    name: string,
    serverId: string,
    orgId: string,
    disabled: boolean,
  ): Promise<void> {
    await this.transactions.runInTransaction(
      orgId,
      async () => {
        await this.provider.openOrg(orgId);
        const executor = writeExecutorFor(orgId);
        if (disabled) {
          await executor
            .insertInto('plugin_server_state')
            .values({
              plugin_name: name,
              server_id: serverId,
              org_id: orgId,
              disabled_at: new Date().toISOString(),
            })
            .onConflict((oc) => oc.columns(['org_id', 'plugin_name', 'server_id']).doNothing())
            .execute();
          return;
        }
        await executor
          .deleteFrom('plugin_server_state')
          .where('org_id', '=', orgId)
          .where('plugin_name', '=', name)
          .where('server_id', '=', serverId)
          .execute();
      },
      'plugin server disabled',
    );
  }

  async isServerDisabled(name: string, serverId: string, orgId: string): Promise<boolean> {
    const session = await this.provider.openOrg(orgId);
    const row = await this.reader(orgId, session)
      .selectFrom('plugin_server_state')
      .select('server_id')
      .where('org_id', '=', orgId)
      .where('plugin_name', '=', name)
      .where('server_id', '=', serverId)
      .executeTakeFirst();
    return row !== undefined;
  }

  async listDisabledServers(orgId: string): Promise<PluginServerDisable[]> {
    const session = await this.provider.openOrg(orgId);
    const rows = await this.reader(orgId, session)
      .selectFrom('plugin_server_state')
      .select(['plugin_name', 'server_id'])
      .where('org_id', '=', orgId)
      .execute();
    return rows.map((row) => ({ pluginName: row.plugin_name, serverId: row.server_id }));
  }

  private async findLocked(
    executor: OrgExecutor,
    session: OrgSession,
    orgId: string,
    name: string,
  ): Promise<Selectable<PluginsTable> | undefined> {
    return rowLocked(
      executor
        .selectFrom('plugins')
        .selectAll()
        .where('org_id', '=', orgId)
        .where('name', '=', name),
      session,
    ).executeTakeFirst();
  }

  private async writePlugin(
    executor: OrgExecutor,
    rec: PluginInstallRecord,
  ): Promise<Selectable<PluginsTable>> {
    const values = {
      id: pluginRowId(rec.orgId, rec.name),
      org_id: rec.orgId,
      name: rec.name,
      source: rec.source,
      revision: rec.revision,
      path: rec.path,
      data_path: rec.dataPath,
      format: rec.format,
      grants: JSON.stringify(rec.grants),
      options: JSON.stringify(rec.options),
      registry_id: rec.registryId ?? null,
      catalog_plugin_name: rec.catalogPluginName ?? null,
      installed_at: rec.installedAt,
      updated_at: rec.updatedAt,
    };
    const row = await executor
      .insertInto('plugins')
      .values(values)
      .onConflict((oc) =>
        oc.columns(['org_id', 'name']).doUpdateSet({
          source: values.source,
          revision: values.revision,
          path: values.path,
          data_path: values.data_path,
          format: values.format,
          grants: values.grants,
          options: values.options,
          registry_id: values.registry_id,
          catalog_plugin_name: values.catalog_plugin_name,
          installed_at: values.installed_at,
          updated_at: values.updated_at,
        }),
      )
      .returningAll()
      .executeTakeFirst();
    if (row === undefined) {
      throw new PluginConflictException('plugin exists');
    }
    return row;
  }

  private reader(orgId: string, session: OrgSession): OrgExecutor {
    return kyselyExecutorFor(orgId, session);
  }
}

export function pluginRowId(orgId: string, name: string): string {
  return `${orgId}::${name}`;
}

function toRecord(row: Selectable<PluginsTable>): PluginInstallRecord {
  return {
    orgId: row.org_id,
    name: row.name,
    source: row.source,
    revision: row.revision,
    path: row.path,
    dataPath: row.data_path,
    format: asFormat(row.format),
    grants: parseJsonObject(row.grants) as PluginGrants,
    options: parseJsonObject(row.options) as Record<string, PluginOptionValue>,
    ...(row.registry_id ? { registryId: row.registry_id } : {}),
    ...(row.catalog_plugin_name ? { catalogPluginName: row.catalog_plugin_name } : {}),
    installedAt: row.installed_at,
    updatedAt: row.updated_at,
  };
}

function asFormat(value: string | null): PluginInstallFormat {
  return value === 'agent-plugins' || value === 'claude-compat' ? value : 'unknown';
}

function parseJsonObject(raw: string): Record<string, unknown> {
  try {
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
  } catch {}
  return {};
}

function mapPluginError(err: unknown): never {
  if (isUniqueViolation(err)) {
    throw new PluginConflictException('plugin exists');
  }
  throw err;
}
