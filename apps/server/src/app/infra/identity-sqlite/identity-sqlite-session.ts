import { Database } from 'bun:sqlite';
import { existsSync } from 'node:fs';
import type { Kysely } from 'kysely';
import { HostFsLayoutPort } from '../../domain/machine/host-fs-layout.port.ts';
import { assertSqliteStorage } from '../../domain/persistence/storage-mode.ts';
import type { IdentityDB } from '../persistence/schema/identity-db.ts';
import { createBunSqliteKysely } from '../persistence/sqlite/bun-sqlite-dialect.ts';
import { configureSqliteReader } from '../sqlite/configure-sqlite.ts';
import { ensureIdentitySchema } from './identity-sql.ts';

export interface IdentitySqliteHandle {
  readonly sqlite: Database;
  readonly kysely: Kysely<IdentityDB>;
  readonly reader: Database;
  readonly kyselyReader: Kysely<IdentityDB>;
}

const IDENTITY_SQLITE_BUSY_TIMEOUT_MS = 5_000;

function configureIdentitySqlite(sqlite: Database): void {
  sqlite.exec('PRAGMA journal_mode = WAL;');
  sqlite.exec('PRAGMA synchronous = NORMAL;');
  sqlite.exec(`PRAGMA busy_timeout = ${IDENTITY_SQLITE_BUSY_TIMEOUT_MS};`);
  sqlite.exec('PRAGMA foreign_keys = ON;');
  sqlite.exec('PRAGMA cache_size = -8000;');
  sqlite.exec('PRAGMA mmap_size = 268435456;');
  sqlite.exec('PRAGMA temp_store = MEMORY;');
  sqlite.exec('PRAGMA wal_autocheckpoint = 1000;');
}

const ensuredIdentityPaths = new Set<string>();
const identityHandles = new Map<string, IdentitySqliteHandle>();
const identityHandleClosers = new WeakMap<IdentitySqliteHandle, () => Promise<void>>();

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

function createIdentityHandle(path: string, sqlite: Database): IdentitySqliteHandle {
  let reader: Database | undefined;
  let kyselyReader: Kysely<IdentityDB> | undefined;
  const kysely = createBunSqliteKysely<IdentityDB>(sqlite);
  const handle: IdentitySqliteHandle = {
    sqlite,
    kysely,
    get reader() {
      if (reader === undefined) {
        reader = new Database(path, { readonly: true });
        configureSqliteReader(reader);
      }
      return reader;
    },
    get kyselyReader() {
      if (kyselyReader === undefined) {
        kyselyReader = createBunSqliteKysely<IdentityDB>(handle.reader);
      }
      return kyselyReader;
    },
  };
  identityHandleClosers.set(handle, async () => {
    await kysely.destroy();
    if (kyselyReader !== undefined) {
      await kyselyReader.destroy();
    }
    reader?.close();
    try {
      sqlite.exec('PRAGMA wal_checkpoint(TRUNCATE);');
    } catch {
      // Ignore busy or already-closed handles; close() completes remaining cleanup.
    }
    sqlite.close();
  });
  return handle;
}

export function identitySqliteHandle(layout: HostFsLayoutPort): IdentitySqliteHandle {
  assertSqliteStorage('The identity.db file');
  const path = layout.identityDbPath();
  const cached = identityHandles.get(path);
  if (cached !== undefined) {
    return cached;
  }
  layout.ensureHome();
  if (!existsSync(path)) {
    ensuredIdentityPaths.delete(path);
  }
  const sqlite = new Database(path, { create: true });
  configureIdentitySqlite(sqlite);
  ensureIdentitySchemaOnce(sqlite, path);
  const handle = createIdentityHandle(path, sqlite);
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
  const close = identityHandleClosers.get(handle);
  if (close !== undefined) {
    await close();
    return;
  }
  await handle.kysely.destroy();
  handle.sqlite.close();
}
