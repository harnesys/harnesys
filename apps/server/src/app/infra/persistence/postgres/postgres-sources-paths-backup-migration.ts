import type { PostgresMigration } from './postgres-migration-runner.ts';

export const ORG_SOURCES_PATHS_BACKUP_MIGRATION: PostgresMigration = {
  version: '0069_sources_paths_backup',
  statements: [
    'ALTER TABLE sources ADD COLUMN IF NOT EXISTS fingerprint_json text',
    'ALTER TABLE source_materializations ADD COLUMN IF NOT EXISTS path_key text',
    'ALTER TABLE source_materializations ADD COLUMN IF NOT EXISTS layout_version integer NOT NULL DEFAULT 1',
    'ALTER TABLE source_materializations ADD COLUMN IF NOT EXISTS operation_id text',
    `CREATE UNIQUE INDEX IF NOT EXISTS source_materializations_path_unique
  ON source_materializations(org_id, host_id, path_key) WHERE local_path IS NOT NULL`,
    `CREATE UNIQUE INDEX IF NOT EXISTS source_materializations_operation_unique
  ON source_materializations(org_id, host_id, operation_id) WHERE operation_id IS NOT NULL`,
    'ALTER TABLE source_materialization_projections ADD COLUMN IF NOT EXISTS local_path text',
    'ALTER TABLE source_materialization_projections ADD COLUMN IF NOT EXISTS path_key text',
    'ALTER TABLE source_materialization_projections ADD COLUMN IF NOT EXISTS layout_version integer NOT NULL DEFAULT 1',
    'ALTER TABLE source_materialization_projections ADD COLUMN IF NOT EXISTS operation_id text',
    'ALTER TABLE repository_worktrees ADD COLUMN IF NOT EXISTS path text',
    'ALTER TABLE repository_worktrees ADD COLUMN IF NOT EXISTS path_key text',
    'ALTER TABLE repository_worktrees ADD COLUMN IF NOT EXISTS is_primary boolean NOT NULL DEFAULT false',
    'ALTER TABLE repository_worktrees ADD COLUMN IF NOT EXISTS layout_version integer NOT NULL DEFAULT 1',
    `CREATE UNIQUE INDEX IF NOT EXISTS repository_worktrees_path_unique
  ON repository_worktrees(org_id, host_id, path_key) WHERE path IS NOT NULL`,
    `CREATE UNIQUE INDEX IF NOT EXISTS repository_worktrees_primary_unique
  ON repository_worktrees(org_id, source_id, host_id) WHERE is_primary`,
    `CREATE UNIQUE INDEX IF NOT EXISTS repository_worktrees_operation_unique
  ON repository_worktrees(org_id, host_id, operation_id) WHERE operation_id IS NOT NULL`,
    `CREATE TABLE IF NOT EXISTS source_path_locks (
  org_id text NOT NULL,
  host_id text NOT NULL,
  operation_id text NOT NULL,
  kind text NOT NULL,
  source_id text,
  worktree_id text,
  phase text NOT NULL,
  journal_json text NOT NULL DEFAULT '[]',
  acquired_at text NOT NULL,
  expires_at text NOT NULL,
  PRIMARY KEY (org_id, host_id)
)`,
    `CREATE TABLE IF NOT EXISTS source_backup_selection (
  org_id text NOT NULL,
  source_id text NOT NULL,
  include integer NOT NULL DEFAULT 1,
  updated_at text NOT NULL,
  PRIMARY KEY (org_id, source_id)
)`,
  ],
};
