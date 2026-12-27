import type { PostgresMigration } from './postgres-migration-runner.ts';

export const ORG_FEEDS_ARCHIVE_MIGRATION: PostgresMigration = {
  version: '0101_feeds_archive',
  statements: ['ALTER TABLE feeds ADD COLUMN IF NOT EXISTS archived_at text'],
};
