import type { Database } from 'bun:sqlite';
import { addColumns, tableHasColumns } from './org-migrations.columns.ts';
import { CREATE_ISSUES_CLIENT_KEY_INDEX_SQL } from './org-sql-issues.ts';

export const ISSUE_RELIABILITY_MIGRATION_VERSION = '0067_issue_reliability';

const LEGACY_RUN_SETTLED_OUTCOMES = ['completed', 'failed', 'budget-exhausted'] as const;

interface TriggerPayloadRow {
  id: string;
  trigger_payload: string;
}

export function applyIssueReliabilityMigration(sqlite: Database): void {
  addColumns(sqlite, 'issues', [
    { name: 'status_entered_at', ddl: 'TEXT' },
    { name: 'client_key', ddl: 'TEXT' },
  ]);
  addColumns(sqlite, 'issue_executions', [
    { name: 'outcome', ddl: 'TEXT' },
    { name: 'stop_reason', ddl: 'TEXT' },
    { name: 'settled_at', ddl: 'TEXT' },
  ]);
  addColumns(sqlite, 'issue_boards', [
    { name: 'max_runs_per_status', ddl: 'INTEGER NOT NULL DEFAULT 10' },
  ]);
  addColumns(sqlite, 'board_statuses', [{ name: 'max_runs_per_status', ddl: 'INTEGER' }]);
  createIssueReliabilityIndexes(sqlite);
  backfillRunSettledOutcomes(sqlite);
}

function createIssueReliabilityIndexes(sqlite: Database): void {
  if (
    !tableHasColumns(sqlite, 'issue_executions', [
      'org_id',
      'issue_id',
      'requested_status',
      'state',
    ])
  ) {
    return;
  }
  sqlite.exec(`CREATE INDEX IF NOT EXISTS issue_executions_attempts_idx
    ON issue_executions(org_id, issue_id, requested_status, state)`);
  if (!tableHasColumns(sqlite, 'issues', ['org_id', 'board_id', 'client_key'])) {
    return;
  }
  sqlite.exec(CREATE_ISSUES_CLIENT_KEY_INDEX_SQL);
}

function backfillRunSettledOutcomes(sqlite: Database): void {
  const tableRow = sqlite
    .query(`SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'board_rules'`)
    .get();
  if (tableRow === null || tableRow === undefined) {
    return;
  }
  const columns = sqlite.query('PRAGMA table_info(board_rules)').all() as Array<{ name: string }>;
  if (!columns.some((column) => column.name === 'trigger_payload')) {
    return;
  }
  const rows = sqlite
    .query(`SELECT id, trigger_payload FROM board_rules WHERE trigger_type = 'run_settled'`)
    .all() as TriggerPayloadRow[];
  const update = sqlite.prepare('UPDATE board_rules SET trigger_payload = ? WHERE id = ?');
  for (const row of rows) {
    const next = withLegacyOutcomes(row.trigger_payload);
    if (next === null) {
      continue;
    }
    update.run(next, row.id);
  }
}

function withLegacyOutcomes(rawPayload: string): string | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawPayload);
  } catch {
    return null;
  }
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return null;
  }
  const payload = { ...(parsed as Record<string, unknown>) };
  if (payload.outcomes !== undefined) {
    return null;
  }
  payload.outcomes = [...LEGACY_RUN_SETTLED_OUTCOMES];
  return JSON.stringify(payload);
}
