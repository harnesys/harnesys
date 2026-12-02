import { Database } from 'bun:sqlite';
import { existsSync } from 'node:fs';
import type { Kysely } from 'kysely';
import { HostFsLayoutPort } from '../../domain/machine/host-fs-layout.port.ts';
import { assertSqliteStorage } from '../../domain/persistence/storage-mode.ts';
import type { IdentityDB } from '../persistence/schema/identity-db.ts';
import { createBunSqliteKysely } from '../persistence/sqlite/bun-sqlite-dialect.ts';
import { ensureIdentitySchema } from './identity-sql.ts';

export interface IdentitySqliteHandle {
  readonly sqlite: Database;
  readonly kysely: Kysely<IdentityDB>;
}

const IDENTITY_SQLITE_BUSY_TIMEOUT_MS = 5_000;

function configureIdentitySqlite(sqlite: Database): void {
  sqlite.exec('PRAGMA journal_mode = WAL;');
  sqlite.exec(`PRAGMA busy_timeout = ${IDENTITY_SQLITE_BUSY_TIMEOUT_MS};`);
  sqlite.exec('PRAGMA foreign_keys = ON;');
}

const ensuredIdentityPaths = new Set<string>();
const identityHandles = new Map<string, IdentitySqliteHandle>();

function ensureIdentitySchemaOnce(sqlite: Database, path: string): void {
  if (ensuredIdentityPaths.has(path)) {
    return;
  }
  ensureIdentitySchema(
    (sql) => {
      sqlite.exec(sql);
    },
    (sql) => sqlite.query(sql).all() as { name: string }[],
  );
  ensuredIdentityPaths.add(path);
}

export function identitySqliteHandle(layout: HostFsLayoutPort): IdentitySqliteHandle {
  assertSqliteStorage('The identity.db file');
  layout.ensureHome();
  const path = layout.identityDbPath();
  if (!existsSync(path)) {
    ensuredIdentityPaths.delete(path);
    const stale = identityHandles.get(path);
    if (stale !== undefined) {
      identityHandles.delete(path);
      void stale.kysely.destroy();
      stale.sqlite.close();
    }
  }
  const cached = identityHandles.get(path);
  if (cached !== undefined) {
    return cached;
  }
  const sqlite = new Database(path, { create: true });
  configureIdentitySqlite(sqlite);
  ensureIdentitySchemaOnce(sqlite, path);
  const handle: IdentitySqliteHandle = {
    sqlite,
    kysely: createBunSqliteKysely<IdentityDB>(sqlite),
  };
  identityHandles.set(path, handle);
  return handle;
}

export async function closeIdentitySqlite(layout: HostFsLayoutPort): Promise<void> {
  const path = layout.identityDbPath();
  const handle = identityHandles.get(path);
  identityHandles.delete(path);
  ensuredIdentityPaths.delete(path);
  if (handle === undefined) {
    return;
  }
  await handle.kysely.destroy();
  handle.sqlite.close();
}
