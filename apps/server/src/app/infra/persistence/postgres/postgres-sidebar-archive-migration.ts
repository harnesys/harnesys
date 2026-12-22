import type { PostgresMigration } from './postgres-migration-runner.ts';

export const ORG_SIDEBAR_ARCHIVE_MIGRATION: PostgresMigration = {
  version: '0093_sidebar_archive',
  statements: [
    'ALTER TABLE dashboards ADD COLUMN IF NOT EXISTS archived_at text',
    'ALTER TABLE workflow_definitions ADD COLUMN IF NOT EXISTS archived_at text',
    'ALTER TABLE workflow_runs ADD COLUMN IF NOT EXISTS archived_at text',
    'ALTER TABLE notifications ADD COLUMN IF NOT EXISTS archived_at text',
    'ALTER TABLE approvals ADD COLUMN IF NOT EXISTS archived_at text',
  ],
};
