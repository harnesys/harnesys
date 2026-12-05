import type { Database } from 'bun:sqlite';

export const THREAD_KINDS_MIGRATION_VERSION = '0054_thread_kinds';

export function applyThreadKindsMigration(sqlite: Database): void {
  const threads = sqlite
    .query("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'threads'")
    .get() as { name: string } | null;
  if (threads === null) {
    return;
  }
  sqlite.exec("UPDATE threads SET kind = 'chat' WHERE kind IN ('schedule', 'webhook')");
}
