import type { PostgresMigration } from './postgres-migration-runner.ts';

export const ORG_THREAD_MESSAGE_RATINGS_MIGRATION: PostgresMigration = {
  version: '0100_thread_message_ratings',
  statements: [
    `CREATE TABLE IF NOT EXISTS thread_message_ratings (
  org_id text NOT NULL,
  thread_id text NOT NULL,
  thread_seq integer NOT NULL,
  actor_id text NOT NULL,
  value integer NOT NULL CHECK (value IN (0, 1)),
  created_at text NOT NULL,
  updated_at text NOT NULL,
  PRIMARY KEY (org_id, thread_id, thread_seq, actor_id),
  CONSTRAINT thread_message_ratings_thread_fkey
    FOREIGN KEY (org_id, thread_id) REFERENCES threads(org_id, id) ON DELETE CASCADE,
  CONSTRAINT thread_message_ratings_event_fkey
    FOREIGN KEY (org_id, thread_id, thread_seq)
    REFERENCES run_events(org_id, thread_id, thread_seq) ON DELETE CASCADE,
  CONSTRAINT thread_message_ratings_actor_fkey
    FOREIGN KEY (org_id, actor_id) REFERENCES actors(org_id, id) ON DELETE CASCADE
)`,
    `CREATE INDEX IF NOT EXISTS thread_message_ratings_thread_idx
  ON thread_message_ratings(org_id, thread_id)`,
  ],
};
