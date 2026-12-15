import { ensureSqliteColumns, ensureSqliteUniqueIndex } from './org-sql-sources.ts';
import type { ColumnInfo } from './org-sql-usage.ts';

const REPOSITORY_WORKTREES_PATH_UNIQUE_SQL = `
CREATE UNIQUE INDEX repository_worktrees_path_unique
  ON repository_worktrees(org_id, host_id, path_key)
  WHERE path IS NOT NULL;
`;

const REPOSITORY_WORKTREES_PRIMARY_UNIQUE_SQL = `
CREATE UNIQUE INDEX repository_worktrees_primary_unique
  ON repository_worktrees(org_id, source_id, host_id)
  WHERE is_primary = 1;
`;

const REPOSITORY_WORKTREES_OPERATION_UNIQUE_SQL = `
CREATE UNIQUE INDEX repository_worktrees_operation_unique
  ON repository_worktrees(org_id, host_id, operation_id)
  WHERE operation_id IS NOT NULL;
`;

const REPOSITORY_WORKTREES_PATH_DUPLICATES_SQL = `
SELECT org_id || '|' || host_id || '|' || path_key AS name
  FROM repository_worktrees
  WHERE path IS NOT NULL AND path_key IS NOT NULL
  GROUP BY org_id, host_id, path_key
  HAVING COUNT(*) > 1;
`;

const REPOSITORY_WORKTREES_PATH_OVERLAPS_SQL = `
SELECT a.org_id || '|' || a.host_id || '|' || a.path_key || ' <> ' || b.path_key AS name
  FROM repository_worktrees a
  JOIN repository_worktrees b
    ON a.org_id = b.org_id
   AND a.host_id = b.host_id
   AND a.path_key < b.path_key
   AND substr(b.path_key, 1, length(a.path_key) + 1) = a.path_key || '/'
  WHERE a.path IS NOT NULL AND a.path_key IS NOT NULL
    AND b.path IS NOT NULL AND b.path_key IS NOT NULL;
`;

const REPOSITORY_WORKTREES_PRIMARY_DUPLICATES_SQL = `
SELECT org_id || '|' || source_id || '|' || host_id AS name
  FROM repository_worktrees
  WHERE is_primary = 1
  GROUP BY org_id, source_id, host_id
  HAVING COUNT(*) > 1;
`;

const REPOSITORY_WORKTREES_OPERATION_DUPLICATES_SQL = `
SELECT org_id || '|' || host_id || '|' || operation_id AS name
  FROM repository_worktrees
  WHERE operation_id IS NOT NULL
  GROUP BY org_id, host_id, operation_id
  HAVING COUNT(*) > 1;
`;

const REPOSITORY_WORKTREE_BRANCH_UNIQUE_SQL = `
CREATE UNIQUE INDEX repository_worktrees_active_branch_unique
  ON repository_worktrees(org_id, source_id, host_id, branch)
  WHERE state IN ('creating', 'ready', 'removing');
`;

const REPOSITORY_WORKTREE_BRANCH_DUPES_SQL = `
SELECT org_id, source_id, host_id, branch, COUNT(*) AS total
  FROM repository_worktrees
  WHERE state IN ('creating', 'ready', 'removing')
  GROUP BY org_id, source_id, host_id, branch
  HAVING COUNT(*) > 1;
`;

const REPOSITORY_WORKTREE_BRANCH_UNIQUE_NAME = 'repository_worktrees_active_branch_unique';

interface IndexInfo {
  name: string;
}

export function migrateRepositoryWorktreeBranchUniqueIndex(
  exec: (sql: string) => void,
  all: (sql: string) => IndexInfo[],
): number {
  const indexes = all(`PRAGMA index_list(repository_worktrees)`);
  if (indexes.some((index) => index.name === REPOSITORY_WORKTREE_BRANCH_UNIQUE_NAME)) {
    return 0;
  }
  try {
    exec(REPOSITORY_WORKTREE_BRANCH_UNIQUE_SQL);
    return 0;
  } catch {
    return all(REPOSITORY_WORKTREE_BRANCH_DUPES_SQL).length;
  }
}

export function migrateRepositoryWorktreePathColumns(
  exec: (sql: string) => void,
  all?: (sql: string) => ColumnInfo[],
): void {
  if (!all) {
    return;
  }
  ensureSqliteColumns(exec, all, 'repository_worktrees', [
    { name: 'path', ddl: 'TEXT' },
    { name: 'path_key', ddl: 'TEXT' },
    { name: 'is_primary', ddl: 'INTEGER NOT NULL DEFAULT 0' },
    { name: 'layout_version', ddl: 'INTEGER NOT NULL DEFAULT 1' },
  ]);
  ensureSqliteUniqueIndex({
    exec,
    all,
    table: 'repository_worktrees',
    indexName: 'repository_worktrees_path_unique',
    createSql: REPOSITORY_WORKTREES_PATH_UNIQUE_SQL,
    offendingSql: [
      REPOSITORY_WORKTREES_PATH_DUPLICATES_SQL,
      REPOSITORY_WORKTREES_PATH_OVERLAPS_SQL,
    ],
  });
  ensureSqliteUniqueIndex({
    exec,
    all,
    table: 'repository_worktrees',
    indexName: 'repository_worktrees_primary_unique',
    createSql: REPOSITORY_WORKTREES_PRIMARY_UNIQUE_SQL,
    offendingSql: [REPOSITORY_WORKTREES_PRIMARY_DUPLICATES_SQL],
  });
  ensureSqliteUniqueIndex({
    exec,
    all,
    table: 'repository_worktrees',
    indexName: 'repository_worktrees_operation_unique',
    createSql: REPOSITORY_WORKTREES_OPERATION_UNIQUE_SQL,
    offendingSql: [REPOSITORY_WORKTREES_OPERATION_DUPLICATES_SQL],
  });
}
