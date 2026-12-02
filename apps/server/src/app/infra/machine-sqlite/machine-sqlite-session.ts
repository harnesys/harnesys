import { Database } from 'bun:sqlite';
import { HostFsLayoutPort } from '../../domain/machine/host-fs-layout.port.ts';
import { assertSqliteStorage } from '../../domain/persistence/storage-mode.ts';
import type { MachineSession } from '../persistence/persistence-provider.ts';
import type { MachineDB } from '../persistence/schema/machine-db.ts';
import { createBunSqliteKysely } from '../persistence/sqlite/bun-sqlite-dialect.ts';
import { configureSqlite } from '../sqlite/configure-sqlite.ts';
import { ensureMachineSchema } from './machine-sql.ts';

export interface MachineSqliteHandle {
  readonly sqlite: Database;
  readonly session: MachineSession;
}

const machineHandles = new Map<string, MachineSqliteHandle>();

export function machineSqliteHandle(layout: HostFsLayoutPort): MachineSqliteHandle {
  assertSqliteStorage('The machine.db file');
  layout.ensureHome();
  const path = layout.machineDbPath();
  const cached = machineHandles.get(path);
  if (cached !== undefined) {
    return cached;
  }
  const sqlite = new Database(path, { create: true });
  configureSqlite(sqlite);
  ensureMachineSchema((sql) => {
    sqlite.exec(sql);
  });
  const handle: MachineSqliteHandle = {
    sqlite,
    session: {
      dialect: 'sqlite',
      kysely: createBunSqliteKysely<MachineDB>(sqlite),
    },
  };
  machineHandles.set(path, handle);
  return handle;
}

export async function closeMachineSqlite(layout: HostFsLayoutPort): Promise<void> {
  const path = layout.machineDbPath();
  const handle = machineHandles.get(path);
  machineHandles.delete(path);
  if (handle === undefined) {
    return;
  }
  await handle.session.kysely.destroy();
  handle.sqlite.close();
}
