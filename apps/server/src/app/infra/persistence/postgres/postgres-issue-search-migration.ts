import type { PostgresMigration } from './postgres-migration-runner.ts';

export const ORG_ISSUE_SEARCH_MIGRATION: PostgresMigration = {
  version: '0106_issue_search_fts',
  statements: [
    `ALTER TABLE issues
      ADD COLUMN IF NOT EXISTS search_vector tsvector
      GENERATED ALWAYS AS (
        to_tsvector(
          'simple',
          coalesce(title, '') || ' ' || coalesce(description, '')
        )
      ) STORED`,
    `CREATE INDEX IF NOT EXISTS issues_search_gin
      ON issues USING GIN(search_vector)`,
  ],
};
