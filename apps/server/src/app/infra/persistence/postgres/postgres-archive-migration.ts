import type { PostgresMigration } from './postgres-migration-runner.ts';

export const ORG_ARCHIVE_MIGRATION: PostgresMigration = {
  version: '0089_archive',
  statements: [
    `ALTER TABLE threads ADD COLUMN IF NOT EXISTS archived_at text`,
    `ALTER TABLE eval_benches ADD COLUMN IF NOT EXISTS archived_at text`,
  ],
};
