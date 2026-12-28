import type { Database } from 'bun:sqlite';

export const SQLITE_BUSY_TIMEOUT_MS = 5_000;

export function configureSqlite(sqlite: Database): void {
  sqlite.exec('PRAGMA journal_mode = WAL;');
  sqlite.exec('PRAGMA synchronous = NORMAL;');
  sqlite.exec(`PRAGMA busy_timeout = ${SQLITE_BUSY_TIMEOUT_MS};`);
  sqlite.exec('PRAGMA foreign_keys = ON;');
  sqlite.exec('PRAGMA cache_size = -8000;');
  sqlite.exec('PRAGMA mmap_size = 268435456;');
  sqlite.exec('PRAGMA temp_store = MEMORY;');
  sqlite.exec('PRAGMA wal_autocheckpoint = 1000;');
}

export function configureSqliteReader(sqlite: Database): void {
  sqlite.exec(`PRAGMA busy_timeout = ${SQLITE_BUSY_TIMEOUT_MS};`);
  sqlite.exec('PRAGMA foreign_keys = ON;');
  sqlite.exec('PRAGMA cache_size = -8000;');
  sqlite.exec('PRAGMA mmap_size = 268435456;');
  sqlite.exec('PRAGMA temp_store = MEMORY;');
}
