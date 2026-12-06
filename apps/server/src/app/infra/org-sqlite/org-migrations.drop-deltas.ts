import type { Database } from 'bun:sqlite';

export const DROP_DELTA_EVENTS_MIGRATION_VERSION = '0057_drop_delta_events';

export function applyDropDeltaEventsMigration(sqlite: Database): void {
  if (!hasTable(sqlite, 'run_events')) {
    return;
  }
  sqlite.exec("DELETE FROM run_events WHERE type IN ('text-delta', 'reasoning-delta')");
  sqlite.exec(`
UPDATE runs SET
  start_thread_seq = COALESCE((
    SELECT MIN(e.thread_seq) FROM run_events e
    WHERE e.org_id = runs.org_id AND e.run_id = runs.run_id
  ), 0),
  end_thread_seq = CASE WHEN status IN ('completed', 'failed', 'cancelled', 'dead_lettered')
    THEN (SELECT MAX(e.thread_seq) FROM run_events e
          WHERE e.org_id = runs.org_id AND e.run_id = runs.run_id)
    ELSE NULL
  END
`);
}

function hasTable(sqlite: Database, name: string): boolean {
  const row = sqlite
    .query("SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?")
    .get(name) as { name: string } | null;
  return row !== null;
}
