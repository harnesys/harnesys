import { Injectable } from '@harnesys/brix';
import type { CatalogEntry, RegistryKind } from 'harnesys/plugins-catalog';
import { sql } from 'kysely';
import {
  PluginConflictException,
  PluginValidationException,
} from '../../domain/plugin/plugin.error.ts';
import {
  PluginRegistriesPort,
  type PluginRegistryRecord,
} from '../../domain/plugin/plugin-registries.port.ts';
import { MachinePersistenceProvider } from '../persistence/persistence-provider.ts';
import type {
  PluginCatalogEntriesTable,
  PluginRegistriesTable,
} from '../persistence/schema/machine-db.ts';
import {
  runMachineTransaction,
  withMachineExecutor,
} from '../persistence/transaction/machine-transaction.store.ts';

@Injectable()
export class PluginMarketplacesAdapter extends PluginRegistriesPort {
  constructor(private readonly machine: MachinePersistenceProvider) {
    super();
  }

  async list(): Promise<PluginRegistryRecord[]> {
    return withMachineExecutor(this.machine, async (executor) => {
      const rows = await executor
        .selectFrom('plugin_registries')
        .selectAll()
        .orderBy('name')
        .execute();
      return rows.map(toRegistryRecord);
    });
  }

  async findById(id: string): Promise<PluginRegistryRecord | undefined> {
    return withMachineExecutor(this.machine, async (executor) => {
      const row = await executor
        .selectFrom('plugin_registries')
        .selectAll()
        .where('id', '=', id)
        .executeTakeFirst();
      return row ? toRegistryRecord(row) : undefined;
    });
  }

  async findByName(name: string): Promise<PluginRegistryRecord | undefined> {
    return withMachineExecutor(this.machine, async (executor) => {
      const row = await executor
        .selectFrom('plugin_registries')
        .selectAll()
        .where('name', '=', name)
        .executeTakeFirst();
      return row ? toRegistryRecord(row) : undefined;
    });
  }

  async upsert(rec: PluginRegistryRecord): Promise<PluginRegistryRecord> {
    return withMachineExecutor(this.machine, async (executor) => {
      try {
        const row = await executor
          .insertInto('plugin_registries')
          .values({
            id: rec.id,
            name: rec.name,
            kind: rec.kind,
            source: rec.source,
            path: rec.path,
            revision: rec.revision ?? null,
            last_sync_at: rec.lastSyncAt ?? null,
            last_error: rec.lastError ?? null,
            created_at: rec.createdAt,
            updated_at: rec.updatedAt,
          })
          .onConflict((conflict) =>
            conflict.column('id').doUpdateSet({
              name: rec.name,
              kind: rec.kind,
              source: rec.source,
              path: rec.path,
              revision: rec.revision ?? null,
              last_sync_at: rec.lastSyncAt ?? null,
              last_error: rec.lastError ?? null,
              updated_at: rec.updatedAt,
            }),
          )
          .returningAll()
          .executeTakeFirstOrThrow();
        return toRegistryRecord(row);
      } catch (err) {
        throw mapMarketplaceError(err);
      }
    });
  }

  async delete(id: string): Promise<void> {
    await withMachineExecutor(this.machine, async (executor) => {
      await executor.deleteFrom('plugin_catalog_entries').where('registry_id', '=', id).execute();
      await executor.deleteFrom('plugin_registries').where('id', '=', id).execute();
    });
  }

  async replaceCatalog(registryId: string, entries: CatalogEntry[]): Promise<void> {
    await runMachineTransaction(this.machine, async (trx) => {
      const now = new Date().toISOString();
      await trx
        .deleteFrom('plugin_catalog_entries')
        .where('registry_id', '=', registryId)
        .execute();
      if (entries.length === 0) {
        return;
      }
      await trx
        .insertInto('plugin_catalog_entries')
        .values(
          entries.map((entry) => ({
            id: `${registryId}:${entry.pluginName}`,
            registry_id: registryId,
            plugin_name: entry.pluginName,
            payload: JSON.stringify({ ...entry, registryId }),
            updated_at: now,
          })),
        )
        .execute();
    });
  }

  async listCatalog(filter: { registryId?: string; q?: string } = {}): Promise<CatalogEntry[]> {
    return withMachineExecutor(this.machine, async (executor) => {
      let query = executor.selectFrom('plugin_catalog_entries').selectAll();
      if (filter.registryId) {
        query = query.where('registry_id', '=', filter.registryId);
      }
      const trimmed = filter.q?.trim().toLowerCase();
      if (trimmed !== undefined && trimmed.length > 0) {
        const pattern = `%${trimmed}%`;
        query = query.where(
          sql<boolean>`(lower(plugin_name) like ${pattern} or lower(payload) like ${pattern})`,
        );
      }
      const rows = await query.execute();
      return rows
        .map(toCatalogEntry)
        .filter((entry): entry is CatalogEntry => entry !== undefined)
        .sort((a, b) => a.pluginName.localeCompare(b.pluginName));
    });
  }

  async findCatalogEntry(
    registryId: string,
    pluginName: string,
  ): Promise<CatalogEntry | undefined> {
    return withMachineExecutor(this.machine, async (executor) => {
      const row = await executor
        .selectFrom('plugin_catalog_entries')
        .selectAll()
        .where('registry_id', '=', registryId)
        .where('plugin_name', '=', pluginName)
        .executeTakeFirst();
      return row ? toCatalogEntry(row) : undefined;
    });
  }
}

function toRegistryRecord(row: PluginRegistriesTable): PluginRegistryRecord {
  const record: PluginRegistryRecord = {
    id: row.id,
    name: row.name,
    kind: row.kind as RegistryKind,
    source: row.source,
    path: row.path,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
  if (row.revision) {
    record.revision = row.revision;
  }
  if (row.last_sync_at) {
    record.lastSyncAt = row.last_sync_at;
  }
  if (row.last_error) {
    record.lastError = row.last_error;
  }
  return record;
}

function toCatalogEntry(row: PluginCatalogEntriesTable): CatalogEntry | undefined {
  try {
    const parsed: unknown = JSON.parse(row.payload);
    if (typeof parsed !== 'object' || parsed === null) {
      return undefined;
    }
    return parsed as CatalogEntry;
  } catch {
    return undefined;
  }
}

function mapMarketplaceError(err: unknown): never {
  const message = err instanceof Error ? err.message : String(err);
  if (/UNIQUE|constraint|duplicate/i.test(message)) {
    throw new PluginConflictException('plugin registry exists');
  }
  throw new PluginValidationException(message);
}
