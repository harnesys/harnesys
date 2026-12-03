import type { Database } from 'bun:sqlite';
import { backupOrgDatabase, ORG_MIGRATION_BACKUP_KEEP } from './org-migration-backup.ts';
import {
  CREATE_ISSUE_ASSIGNMENTS_SQL,
  CREATE_ISSUES_ASSIGNEE_ACTOR_INDEX_SQL,
  ISSUES_INDEXES_SQL,
  ISSUES_TABLE_BODY_SQL,
} from './org-sql-issues.ts';

export const ASSIGNMENTS_MIGRATION_VERSION = '0045_assignments';
export const ASSIGNMENTS_BACKUP_KEEP = ORG_MIGRATION_BACKUP_KEEP;

export interface AssignmentsMigrationCounts {
  issues: number;
  legacyAssignees: number;
  mappedAssignees: number;
  missingAssignees: number;
  ledgerRows: number;
  ruleCreators: number;
}

const EMPTY_COUNTS: AssignmentsMigrationCounts = {
  issues: 0,
  legacyAssignees: 0,
  mappedAssignees: 0,
  missingAssignees: 0,
  ledgerRows: 0,
  ruleCreators: 0,
};

interface LegacyAssigneeRow {
  id: string;
  org_id: string;
  assignee_agent_id: string;
  updated_at: string;
}

interface ChildCounts {
  issue_comments: number;
  issue_dependencies: number;
  issue_attachments: number;
  issue_executions: number;
}

export function assignmentsMigrationNeedsBackup(sqlite: Database): boolean {
  return tableExists(sqlite, 'issues') && hasColumn(sqlite, 'issues', 'assignee_agent_id');
}

export function prepareAssignmentsMigration(sqlite: Database, orgId: string): void {
  if (!assignmentsMigrationNeedsBackup(sqlite)) {
    return;
  }
  backupOrgDatabase(sqlite, orgId);
}

export function applyAssignmentsMigration(sqlite: Database): AssignmentsMigrationCounts {
  if (!tableExists(sqlite, 'issues')) {
    return { ...EMPTY_COUNTS };
  }
  sqlite.exec(CREATE_ISSUE_ASSIGNMENTS_SQL);
  const counts = hasColumn(sqlite, 'issues', 'assignee_agent_id')
    ? rebuildIssues(sqlite)
    : { ...EMPTY_COUNTS, issues: countRows(sqlite, 'issues') };
  if (hasColumn(sqlite, 'issues', 'assignee_actor_id')) {
    sqlite.exec(CREATE_ISSUES_ASSIGNEE_ACTOR_INDEX_SQL);
  }
  counts.ruleCreators = addBoardRuleCreator(sqlite);
  if (counts.missingAssignees > 0) {
    process.emitWarning(
      `assignments migration mapped ${counts.missingAssignees} legacy assignees to no actor; the cards were left unassigned`,
    );
  }
  return counts;
}

function rebuildIssues(sqlite: Database): AssignmentsMigrationCounts {
  const before = childCounts(sqlite);
  const legacyRows = sqlite
    .query(
      `SELECT id, org_id, assignee_agent_id, updated_at
       FROM issues
       WHERE assignee_agent_id IS NOT NULL`,
    )
    .all() as LegacyAssigneeRow[];
  const findActor = sqlite.prepare(
    `SELECT id FROM actors WHERE org_id = ? AND kind = 'agent' AND ref_id = ? LIMIT 1`,
  );
  const insertLedger = sqlite.prepare(
    `INSERT INTO issue_assignments
       (id, org_id, issue_id, from_actor_id, to_actor_id, by_actor_id, reason, rule_id,
        escalation_event_id, note, created_at)
     VALUES (?, ?, ?, NULL, ?, NULL, 'manual', NULL, NULL, 'backfilled', ?)`,
  );
  let mapped = 0;
  let missing = 0;
  for (const row of legacyRows) {
    const actor = findActor.get(row.org_id, row.assignee_agent_id) as { id: string } | null;
    if (actor === null) {
      missing += 1;
      continue;
    }
    insertLedger.run(crypto.randomUUID(), row.org_id, row.id, actor.id, row.updated_at);
    mapped += 1;
  }
  const ledgerRows = countRows(sqlite, 'issue_assignments');
  if (ledgerRows !== mapped) {
    throw new Error(
      `assignments migration wrote ${ledgerRows} ledger rows for ${mapped} mapped assignees`,
    );
  }
  sqlite.exec(`CREATE TABLE issues_new (${ISSUES_TABLE_BODY_SQL})`);
  sqlite.exec(
    `INSERT INTO issues_new
       (id, org_id, board_id, title, description, status_key, priority, type,
        assignee_actor_id, assigned_by_actor_id, assigned_at, created_by_actor_id,
        labels, parent_issue_id, due_date, closed_at, fire_trail, blocked_reason, retry_at,
        source_id, workspace_subpath, worktree_base_branch, branch, worktree_on_status,
        archived_at, created_at, updated_at)
     SELECT
        id, org_id, board_id, title, description, status_key, priority, type,
        (
          SELECT actors.id FROM actors
          WHERE actors.org_id = issues.org_id
            AND actors.kind = 'agent'
            AND actors.ref_id = issues.assignee_agent_id
          LIMIT 1
        ),
        NULL,
        CASE
          WHEN assignee_agent_id IS NULL THEN NULL
          WHEN EXISTS (
            SELECT 1 FROM actors
            WHERE actors.org_id = issues.org_id
              AND actors.kind = 'agent'
              AND actors.ref_id = issues.assignee_agent_id
          ) THEN updated_at
          ELSE NULL
        END,
        NULL,
        labels, parent_issue_id, due_date, closed_at, fire_trail, blocked_reason, retry_at,
        source_id, workspace_subpath, worktree_base_branch, branch, worktree_on_status,
        archived_at, created_at, updated_at
     FROM issues`,
  );
  const issueCount = countRows(sqlite, 'issues');
  sqlite.exec('DROP TABLE issues');
  sqlite.exec('ALTER TABLE issues_new RENAME TO issues');
  sqlite.exec(ISSUES_INDEXES_SQL);
  assertCount(sqlite, 'issues', issueCount);
  assertChildCounts(sqlite, before);
  return {
    issues: issueCount,
    legacyAssignees: legacyRows.length,
    mappedAssignees: mapped,
    missingAssignees: missing,
    ledgerRows,
    ruleCreators: 0,
  };
}

function addBoardRuleCreator(sqlite: Database): number {
  if (!tableExists(sqlite, 'board_rules')) {
    return 0;
  }
  if (!hasColumn(sqlite, 'board_rules', 'created_by_actor_id')) {
    sqlite.exec(
      'ALTER TABLE board_rules ADD COLUMN created_by_actor_id TEXT REFERENCES actors(id) ON DELETE SET NULL',
    );
  }
  return sqlite.run(
    `UPDATE board_rules
     SET created_by_actor_id = (
       SELECT actors.id FROM actors
       WHERE actors.org_id = board_rules.org_id
         AND actors.kind = 'user'
         AND actors.ref_id = board_rules.created_by_user_id
       LIMIT 1
     )
     WHERE created_by_user_id IS NOT NULL
       AND created_by_actor_id IS NULL`,
  ).changes;
}

function childCounts(sqlite: Database): ChildCounts {
  return {
    issue_comments: countRows(sqlite, 'issue_comments'),
    issue_dependencies: countRows(sqlite, 'issue_dependencies'),
    issue_attachments: countRows(sqlite, 'issue_attachments'),
    issue_executions: countRows(sqlite, 'issue_executions'),
  };
}

function assertChildCounts(sqlite: Database, before: ChildCounts): void {
  assertCount(sqlite, 'issue_comments', before.issue_comments);
  assertCount(sqlite, 'issue_dependencies', before.issue_dependencies);
  assertCount(sqlite, 'issue_attachments', before.issue_attachments);
  assertCount(sqlite, 'issue_executions', before.issue_executions);
}

function assertCount(sqlite: Database, table: string, expected: number): void {
  const actual = countRows(sqlite, table);
  if (actual !== expected) {
    throw new Error(
      `assignments migration changed ${table} row count: expected ${expected}, found ${actual}`,
    );
  }
}

function countRows(sqlite: Database, table: string): number {
  if (!tableExists(sqlite, table)) {
    return 0;
  }
  const row = sqlite.query(`SELECT COUNT(*) AS count FROM ${table}`).get() as { count: number };
  return row.count;
}

function tableExists(sqlite: Database, table: string): boolean {
  const row = sqlite
    .query(`SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?`)
    .get(table);
  return row !== null;
}

function hasColumn(sqlite: Database, table: string, column: string): boolean {
  const rows = sqlite.query(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>;
  return rows.some((row) => row.name === column);
}
