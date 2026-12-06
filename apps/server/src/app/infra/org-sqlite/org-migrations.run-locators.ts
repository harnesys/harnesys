import type { Database } from 'bun:sqlite';
import { RUN_LOCATOR_ORG_INDEXES } from './org-sql-run-org.ts';

export const RUN_THREAD_LOCATORS_MIGRATION_VERSION = '0056_run_thread_locators';

const TERMINAL_STATUS_SQL = "'completed', 'failed', 'cancelled', 'dead_lettered'";

interface RunParentRow {
  run_id: string;
  parent_run_id: string | null;
}

export function applyRunThreadLocatorsMigration(sqlite: Database): void {
  if (!hasTable(sqlite, 'runs')) {
    return;
  }
  ensureColumn(sqlite, 'start_thread_seq', 'INTEGER NOT NULL DEFAULT 0');
  ensureColumn(sqlite, 'end_thread_seq', 'INTEGER');
  ensureColumn(sqlite, 'root_run_id', 'TEXT');
  backfillThreadSeqLocators(sqlite);
  backfillRootLocators(sqlite);
  for (const index of RUN_LOCATOR_ORG_INDEXES) {
    sqlite.exec(`${index.sql};`);
  }
}

function backfillThreadSeqLocators(sqlite: Database): void {
  if (!hasTable(sqlite, 'run_events')) {
    return;
  }
  sqlite.exec(`
UPDATE runs SET start_thread_seq = COALESCE((
  SELECT MIN(e.thread_seq) FROM run_events e
  WHERE e.org_id = runs.org_id AND e.run_id = runs.run_id
), 0)
`);
  sqlite.exec(`
UPDATE runs SET end_thread_seq = CASE
  WHEN status IN (${TERMINAL_STATUS_SQL}) THEN (
    SELECT MAX(e.thread_seq) FROM run_events e
    WHERE e.org_id = runs.org_id AND e.run_id = runs.run_id
  )
  ELSE NULL
END
`);
}

function backfillRootLocators(sqlite: Database): void {
  const rows = sqlite.query('SELECT run_id, parent_run_id FROM runs').all() as RunParentRow[];
  const parentById = new Map<string, string | null>();
  for (const row of rows) {
    parentById.set(row.run_id, row.parent_run_id);
  }
  const update = sqlite.prepare('UPDATE runs SET root_run_id = ? WHERE run_id = ?');
  for (const row of rows) {
    update.run(rootOf(row.run_id, parentById), row.run_id);
  }
}

function rootOf(runId: string, parentById: ReadonlyMap<string, string | null>): string {
  let current = runId;
  const visited = new Set([runId]);
  for (;;) {
    const parent = parentById.get(current);
    if (parent === undefined || parent === null || !parentById.has(parent)) {
      return current;
    }
    if (visited.has(parent)) {
      return parent;
    }
    visited.add(parent);
    current = parent;
  }
}

function ensureColumn(sqlite: Database, name: string, definition: string): void {
  if (hasColumn(sqlite, 'runs', name)) {
    return;
  }
  sqlite.exec(`ALTER TABLE runs ADD COLUMN ${name} ${definition}`);
}

function hasTable(sqlite: Database, name: string): boolean {
  const row = sqlite
    .query("SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?")
    .get(name) as { name: string } | null;
  return row !== null;
}

function hasColumn(sqlite: Database, table: string, column: string): boolean {
  const columns = sqlite.query(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>;
  return columns.some((entry) => entry.name === column);
}
