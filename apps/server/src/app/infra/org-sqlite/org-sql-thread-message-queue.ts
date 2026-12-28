import { sqlLiteral } from './org-sql-run-org.ts';
import type { ColumnInfo } from './org-sql-usage.ts';

const THREAD_MESSAGE_QUEUE_THREAD_INDEX_SQL = `CREATE INDEX IF NOT EXISTS thread_message_queue_thread_idx
  ON thread_message_queue(org_id, thread_id, queued_at)`;

const THREAD_MESSAGE_QUEUE_TARGET_INDEX_SQL = `CREATE UNIQUE INDEX IF NOT EXISTS thread_message_queue_target_idx
  ON thread_message_queue(org_id, thread_id, thread_seq, target_agent_id)
  WHERE thread_seq IS NOT NULL AND target_agent_id IS NOT NULL`;

export const THREAD_MESSAGE_QUEUE_CLIENT_INDEX_SQL = `CREATE UNIQUE INDEX IF NOT EXISTS thread_message_queue_client_idx
  ON thread_message_queue(org_id, thread_id, client_event_id)
  WHERE client_event_id IS NOT NULL`;

export const DEDUPE_THREAD_MESSAGE_QUEUE_CLIENT_SQL = `UPDATE thread_message_queue
SET client_event_id = NULL
WHERE item_id IN (
  SELECT item_id FROM (
    SELECT item_id, ROW_NUMBER() OVER (
      PARTITION BY org_id, thread_id, client_event_id
      ORDER BY CASE WHEN delivered_at IS NOT NULL THEN 0 ELSE 1 END,
        queued_at ASC, item_id ASC
    ) AS dup_rank
    FROM thread_message_queue
    WHERE client_event_id IS NOT NULL
  )
  WHERE dup_rank > 1
)`;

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
${THREAD_MESSAGE_QUEUE_CLIENT_INDEX_SQL};
`;

export function dedupeThreadMessageQueueClientEventId(
  exec: (sql: string) => void,
  all?: (sql: string) => ColumnInfo[],
): void {
  if (!all) {
    return;
  }
  const columns = all('PRAGMA table_info(thread_message_queue)');
  if (columns.length === 0) {
    return;
  }
  const names = new Set(columns.map((column) => column.name));
  if (
    !names.has('item_id') ||
    !names.has('org_id') ||
    !names.has('thread_id') ||
    !names.has('client_event_id') ||
    !names.has('delivered_at') ||
    !names.has('queued_at')
  ) {
    return;
  }
  exec(DEDUPE_THREAD_MESSAGE_QUEUE_CLIENT_SQL);
}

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
  dedupeThreadMessageQueueClientEventId(exec, all);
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
  replaceOrgIndex(
    exec,
    all,
    'thread_message_queue_client_idx',
    THREAD_MESSAGE_QUEUE_CLIENT_INDEX_SQL,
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
