import { Database } from 'bun:sqlite';
import type { BunSQLiteDatabase } from 'drizzle-orm/bun-sqlite';
import { drizzle } from 'drizzle-orm/bun-sqlite';
import { HostFsLayoutPort } from '../../domain/machine/host-fs-layout.port.ts';
import { ensureEulaSchema, eulaConsentsTable } from '../eula/eula.schema.ts';
import { ensurePresetsSchema, presetsTable } from '../presets/presets.schema.ts';
import { configureSqlite } from '../sqlite/configure-sqlite.ts';
import {
  ensurePluginMarketplacesSchema,
  pluginCatalogEntriesTable,
  pluginRegistriesTable,
} from './plugin-marketplaces.schema.ts';

const machineSchema = {
  pluginRegistriesTable,
  pluginCatalogEntriesTable,
  presetsTable,
  eulaConsentsTable,
};

export type MachineSqliteDb = BunSQLiteDatabase<typeof machineSchema>;

interface MachineSqliteHandle {
  sqlite: Database;
  db: MachineSqliteDb;
}

const machineHandles = new Map<string, MachineSqliteHandle>();

function machineSqliteHandle(layout: HostFsLayoutPort): MachineSqliteHandle {
  const path = layout.machineDbPath();
  const cached = machineHandles.get(path);
  if (cached !== undefined) {
    return cached;
  }
  layout.ensureHome();
  const sqlite = new Database(path, { create: true });
  configureSqlite(sqlite);
  ensurePluginMarketplacesSchema((sql) => {
    sqlite.exec(sql);
  });
  ensurePresetsSchema((sql) => {
    sqlite.exec(sql);
  });
  ensureEulaSchema((sql) => {
    sqlite.exec(sql);
  });
  const handle: MachineSqliteHandle = {
    sqlite,
    db: drizzle(sqlite, { schema: machineSchema }),
  };
  machineHandles.set(path, handle);
  return handle;
}

export function withMachineSqlite<T>(layout: HostFsLayoutPort, fn: (db: MachineSqliteDb) => T): T {
  return fn(machineSqliteHandle(layout).db);
}

export function invalidateMachineSqliteCache(layout: HostFsLayoutPort): void {
  const path = layout.machineDbPath();
  const cached = machineHandles.get(path);
  machineHandles.delete(path);
  cached?.sqlite.close();
}
