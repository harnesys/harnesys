import type { Database } from 'bun:sqlite';

export const THREAD_MESSAGE_RATINGS_VERSION = '0100_thread_message_ratings';

export const CREATE_THREAD_MESSAGE_RATINGS_SQL = `
CREATE TABLE IF NOT EXISTS thread_message_ratings (
  org_id TEXT NOT NULL,
  thread_id TEXT NOT NULL REFERENCES threads(id) ON DELETE CASCADE,
  thread_seq INTEGER NOT NULL,
  actor_id TEXT NOT NULL REFERENCES actors(id) ON DELETE CASCADE,
  value INTEGER NOT NULL CHECK (value IN (0, 1)),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (org_id, thread_id, thread_seq, actor_id),
  FOREIGN KEY (thread_id, thread_seq) REFERENCES run_events(thread_id, thread_seq) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS thread_message_ratings_thread_idx
  ON thread_message_ratings(org_id, thread_id);
`;

export function applyThreadMessageRatingsMigration(sqlite: Database): void {
  if (
    !tableExists(sqlite, 'actors') ||
    !tableExists(sqlite, 'threads') ||
    !tableExists(sqlite, 'run_events')
  ) {
    return;
  }
  sqlite.exec(CREATE_THREAD_MESSAGE_RATINGS_SQL);
}

function tableExists(sqlite: Database, table: string): boolean {
  const row = sqlite
    .query("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?")
    .get(table);
  return row !== null;
}
