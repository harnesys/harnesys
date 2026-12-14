import type { Database } from 'bun:sqlite';
import { tableHasColumns } from './org-migrations.columns.ts';

export const ISSUE_EXECUTION_UNIQUE_MIGRATION_VERSION = '0078_issue_execution_unique';

const CREATE_ACTIVE_ISSUE_INDEX_SQL = `CREATE UNIQUE INDEX IF NOT EXISTS issue_executions_active_issue_unique
  ON issue_executions(org_id, issue_id)
  WHERE state IN ('reserved', 'active', 'handoff');`;

const CREATE_ACTIVE_CORRELATION_INDEX_SQL = `CREATE UNIQUE INDEX IF NOT EXISTS issue_executions_org_correlation_unique
  ON issue_executions(org_id, correlation_id)
  WHERE state IN ('reserved', 'active', 'handoff');`;

const RELEASE_DUPLICATE_ISSUE_EXECUTIONS_SQL = `UPDATE issue_executions
  SET state = 'released'
  WHERE id IN (
    SELECT id FROM (
      SELECT id, ROW_NUMBER() OVER (
        PARTITION BY org_id, issue_id
        ORDER BY CASE WHEN state = 'active' AND run_id IS NOT NULL THEN 0 ELSE 1 END,
          created_at DESC, id DESC
      ) AS active_rank
      FROM issue_executions
      WHERE state IN ('reserved', 'active', 'handoff')
    )
    WHERE active_rank > 1
  )`;

const RELEASE_DUPLICATE_CORRELATION_EXECUTIONS_SQL = `UPDATE issue_executions
  SET state = 'released'
  WHERE id IN (
    SELECT id FROM (
      SELECT id, ROW_NUMBER() OVER (
        PARTITION BY org_id, correlation_id
        ORDER BY CASE WHEN state = 'active' AND run_id IS NOT NULL THEN 0 ELSE 1 END,
          created_at DESC, id DESC
      ) AS active_rank
      FROM issue_executions
      WHERE state IN ('reserved', 'active', 'handoff')
    )
    WHERE active_rank > 1
  )`;

export function applyIssueExecutionUniqueMigration(sqlite: Database): void {
  const hasTable = tableHasColumns(sqlite, 'issue_executions', [
    'id',
    'org_id',
    'issue_id',
    'correlation_id',
    'run_id',
    'state',
    'created_at',
  ]);
  if (!hasTable) {
    return;
  }
  sqlite.exec(RELEASE_DUPLICATE_ISSUE_EXECUTIONS_SQL);
  sqlite.exec(CREATE_ACTIVE_ISSUE_INDEX_SQL);
  sqlite.exec(RELEASE_DUPLICATE_CORRELATION_EXECUTIONS_SQL);
  sqlite.exec(CREATE_ACTIVE_CORRELATION_INDEX_SQL);
}
