import { SQLiteError } from 'bun:sqlite';
import { Injectable } from '@harnesys/brix';
import type { CatalogItem, PresetDetail, PresetKind, PresetOrigin } from '@harnesys/contracts';
import {
  PresetConflictException,
  PresetValidationException,
} from '../../domain/presets/preset.error.ts';
import {
  type PresetCatalogFilter,
  PresetCatalogPort,
} from '../../domain/presets/preset-catalog.port.ts';
import {
  PresetLibraryPort,
  type PresetRecord,
  type PresetSaveInput,
} from '../../domain/presets/preset-library.port.ts';
import { toCatalogItem, toPresetDetail } from '../../domain/presets/preset-view.ts';
import { withMachineExecutor } from '../machine-sqlite/machine-transaction.store.ts';
import { MachinePersistenceProvider } from '../persistence/persistence-provider.ts';
import { toPresetRecord, toPresetValues } from './preset-rows.ts';

@Injectable()
export class PresetRepositoryAdapter extends PresetLibraryPort implements PresetCatalogPort {
  constructor(private readonly machine: MachinePersistenceProvider) {
    super();
  }

  async list(filter?: PresetCatalogFilter): Promise<CatalogItem[]> {
    const records = await this.listRecords(filter);
    return records.map(toCatalogItem);
  }

  async listDetailed(filter?: PresetCatalogFilter): Promise<PresetDetail[]> {
    const records = await this.listRecords(filter);
    return records.map((record) => toPresetDetail(record));
  }

  async get(kind: PresetKind, id: string): Promise<PresetDetail | null> {
    const record = await this.findById(kind, id);
    return record === null ? null : toPresetDetail(record);
  }

  async findAnyById(id: string): Promise<PresetRecord | null> {
    return withMachineExecutor(this.machine, async (executor) => {
      const row = await executor
        .selectFrom('presets')
        .selectAll()
        .where('id', '=', id)
        .executeTakeFirst();
      return row === undefined ? null : toPresetRecord(row);
    });
  }

  async findById(kind: PresetKind, id: string): Promise<PresetRecord | null> {
    return withMachineExecutor(this.machine, async (executor) => {
      const row = await executor
        .selectFrom('presets')
        .selectAll()
        .where('id', '=', id)
        .executeTakeFirst();
      if (row === undefined || row.kind !== kind) {
        return null;
      }
      return toPresetRecord(row);
    });
  }

  async save(input: PresetSaveInput): Promise<PresetRecord> {
    return withMachineExecutor(this.machine, async (executor) => {
      const existing = await executor
        .selectFrom('presets')
        .selectAll()
        .where('id', '=', input.id)
        .executeTakeFirst();
      if (existing !== undefined && existing.kind !== input.kind) {
        throw new PresetConflictException(`preset id is taken by another kind: ${input.id}`, {
          id: input.id,
        });
      }
      const now = new Date().toISOString();
      const values = toPresetValues({
        id: input.id,
        kind: input.kind,
        origin: input.origin,
        version: input.version,
        name: input.name,
        description: input.description ?? null,
        body: input.body,
        author: input.author ?? null,
        installedFrom: input.installedFrom ?? null,
        tags: input.tags ?? [],
        createdAt: existing?.created_at ?? now,
        updatedAt: now,
      });
      try {
        await executor
          .insertInto('presets')
          .values(values)
          .onConflict((conflict) =>
            conflict.column('id').doUpdateSet({
              kind: values.kind,
              origin: values.origin,
              version: values.version,
              name: values.name,
              description: values.description,
              body: values.body,
              author: values.author,
              installed_from: values.installed_from,
              tags: values.tags,
              updated_at: values.updated_at,
            }),
          )
          .execute();
      } catch (err) {
        throw mapPresetSqliteError(err);
      }
      const saved = await executor
        .selectFrom('presets')
        .selectAll()
        .where('id', '=', input.id)
        .executeTakeFirst();
      if (saved === undefined) {
        throw new PresetValidationException(`preset save failed: ${input.id}`);
      }
      return toPresetRecord(saved);
    });
  }

  async delete(kind: PresetKind, id: string): Promise<void> {
    await withMachineExecutor(this.machine, async (executor) => {
      await executor.deleteFrom('presets').where('id', '=', id).where('kind', '=', kind).execute();
    });
  }

  async listByOrigin(origin: PresetOrigin): Promise<PresetRecord[]> {
    return withMachineExecutor(this.machine, async (executor) => {
      const rows = await executor
        .selectFrom('presets')
        .selectAll()
        .where('origin', '=', origin)
        .execute();
      return rows.map(toPresetRecord);
    });
  }

  async deleteSystemRowsExcept(ids: string[]): Promise<void> {
    await withMachineExecutor(this.machine, async (executor) => {
      if (ids.length === 0) {
        await executor.deleteFrom('presets').where('origin', '=', 'system').execute();
        return;
      }
      await executor
        .deleteFrom('presets')
        .where('origin', '=', 'system')
        .where('id', 'not in', ids)
        .execute();
    });
  }

  private async listRecords(filter?: PresetCatalogFilter): Promise<PresetRecord[]> {
    return withMachineExecutor(this.machine, async (executor) => {
      const rows = await executor.selectFrom('presets').selectAll().execute();
      return rows
        .filter((row) => filter?.kind === undefined || row.kind === filter.kind)
        .filter((row) => filter?.origin === undefined || row.origin === filter.origin)
        .map(toPresetRecord);
    });
  }
}

function mapPresetSqliteError(err: unknown): never {
  if (err instanceof PresetConflictException || err instanceof PresetValidationException) {
    throw err;
  }
  if (err instanceof SQLiteError && err.code?.startsWith('SQLITE_CONSTRAINT')) {
    throw new PresetConflictException('preset id is taken');
  }
  if (err instanceof Error) {
    throw new PresetValidationException(err.message);
  }
  throw err;
}
