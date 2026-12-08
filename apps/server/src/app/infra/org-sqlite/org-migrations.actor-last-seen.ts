import type { Database } from 'bun:sqlite';

export const ACTOR_LAST_SEEN_MIGRATION_VERSION = '0059_actor_last_seen';

export function applyActorLastSeenMigration(sqlite: Database): void {
  const columns = sqlite.query('PRAGMA table_info(actors)').all() as Array<{ name: string }>;
  if (columns.length === 0 || columns.some((column) => column.name === 'last_seen_at')) {
    return;
  }
  sqlite.exec('ALTER TABLE actors ADD COLUMN last_seen_at TEXT');
}
