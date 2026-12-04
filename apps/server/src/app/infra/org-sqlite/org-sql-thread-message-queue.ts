import { sqlLiteral } from './org-sql-run-org.ts';
import type { ColumnInfo } from './org-sql-usage.ts';

const THREAD_MESSAGE_QUEUE_THREAD_INDEX_SQL = `CREATE INDEX IF NOT EXISTS thread_message_queue_thread_idx
  ON thread_message_queue(org_id, thread_id, queued_at)`;

const THREAD_MESSAGE_QUEUE_TARGET_INDEX_SQL = `CREATE UNIQUE INDEX IF NOT EXISTS thread_message_queue_target_idx
  ON thread_message_queue(org_id, thread_id, thread_seq, target_agent_id)
  WHERE thread_seq IS NOT NULL AND target_agent_id IS NOT NULL`;

export const CREATE_THREAD_MESSAGE_QUEUE_SQL = `
CREATE TABLE IF NOT EXISTS thread_message_queue (
  item_id TEXT PRIMARY KEY NOT NULL,
  org_id TEXT NOT NULL DEFAULT '',
  thread_id TEXT NOT NULL REFERENCES threads(id) ON DELETE CASCADE,
  thread_seq INTEGER,
  target_agent_id TEXT REFERENCES agents(id) ON DELETE CASCADE,
  text TEXT,
  attachments TEXT,
  origin TEXT,
  client_event_id TEXT,
  mode TEXT,
  quote TEXT,
  mentioned_actor_ids TEXT,
  target_run_id TEXT,
  queued_at TEXT NOT NULL,
  delivered_at TEXT,
  FOREIGN KEY (thread_id, thread_seq)
    REFERENCES run_events(thread_id, thread_seq) ON DELETE CASCADE
);
${THREAD_MESSAGE_QUEUE_THREAD_INDEX_SQL};
${THREAD_MESSAGE_QUEUE_TARGET_INDEX_SQL};
`;

export function migrateThreadMessageQueueOrgId(
  exec: (sql: string) => void,
  all: (sql: string) => ColumnInfo[],
  orgId: string,
): void {
  const columns = all('PRAGMA table_info(thread_message_queue)');
  if (columns.length === 0) {
    return;
  }
  if (!columns.some((column) => column.name === 'org_id')) {
    exec(`ALTER TABLE thread_message_queue ADD COLUMN org_id TEXT NOT NULL DEFAULT ''`);
  }
  const missing = all(
    `SELECT 1 FROM thread_message_queue WHERE org_id = '' OR org_id IS NULL LIMIT 1`,
  );
  if (missing.length > 0) {
    exec(
      `UPDATE thread_message_queue SET org_id = ${sqlLiteral(orgId)} WHERE org_id = '' OR org_id IS NULL`,
    );
  }
  replaceOrgIndex(
    exec,
    all,
    'thread_message_queue_thread_idx',
    THREAD_MESSAGE_QUEUE_THREAD_INDEX_SQL,
  );
  replaceOrgIndex(
    exec,
    all,
    'thread_message_queue_target_idx',
    THREAD_MESSAGE_QUEUE_TARGET_INDEX_SQL,
  );
}

function replaceOrgIndex(
  exec: (sql: string) => void,
  all: (sql: string) => ColumnInfo[],
  name: string,
  sql: string,
): void {
  const info = all(`PRAGMA index_info(${name})`);
  if (info[0]?.name === 'org_id') {
    return;
  }
  exec(`DROP INDEX IF EXISTS ${name}`);
  exec(sql);
}
