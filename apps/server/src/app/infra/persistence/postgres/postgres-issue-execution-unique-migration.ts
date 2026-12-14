import type { PostgresMigration } from './postgres-migration-runner.ts';

export const ORG_ISSUE_EXECUTION_UNIQUE_MIGRATION: PostgresMigration = {
  version: '0078_issue_execution_unique',
  statements: [
    `WITH ranked AS (
  SELECT org_id, id, ROW_NUMBER() OVER (
    PARTITION BY org_id, issue_id
    ORDER BY CASE WHEN state = 'active' AND run_id IS NOT NULL THEN 0 ELSE 1 END,
      created_at DESC, id DESC
  ) AS active_rank
  FROM issue_executions
  WHERE state IN ('reserved', 'active', 'handoff')
)
UPDATE issue_executions AS target
SET state = 'released'
FROM ranked
WHERE ranked.active_rank > 1
  AND target.org_id = ranked.org_id
  AND target.id = ranked.id`,
    `CREATE UNIQUE INDEX IF NOT EXISTS issue_executions_active_issue_unique
  ON issue_executions(org_id, issue_id)
  WHERE state IN ('reserved', 'active', 'handoff')`,
    `WITH ranked AS (
  SELECT org_id, id, ROW_NUMBER() OVER (
    PARTITION BY org_id, correlation_id
    ORDER BY CASE WHEN state = 'active' AND run_id IS NOT NULL THEN 0 ELSE 1 END,
      created_at DESC, id DESC
  ) AS active_rank
  FROM issue_executions
  WHERE state IN ('reserved', 'active', 'handoff')
)
UPDATE issue_executions AS target
SET state = 'released'
FROM ranked
WHERE ranked.active_rank > 1
  AND target.org_id = ranked.org_id
  AND target.id = ranked.id`,
    `CREATE UNIQUE INDEX IF NOT EXISTS issue_executions_org_correlation_unique
  ON issue_executions(org_id, correlation_id)
  WHERE state IN ('reserved', 'active', 'handoff')`,
  ],
};
