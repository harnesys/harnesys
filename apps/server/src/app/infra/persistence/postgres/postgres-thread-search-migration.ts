import type { PostgresMigration } from './postgres-migration-runner.ts';

export const ORG_THREAD_SEARCH_MIGRATION: PostgresMigration = {
  version: '0104_thread_search_fts',
  statements: [
    `ALTER TABLE run_events
      ADD COLUMN IF NOT EXISTS search_vector tsvector
      GENERATED ALWAYS AS (
        to_tsvector('simple', coalesce((metadata::jsonb) ->> 'text', ''))
      ) STORED`,
    `CREATE INDEX IF NOT EXISTS run_events_search_gin
      ON run_events USING GIN(search_vector)`,
  ],
};
