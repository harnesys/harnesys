import type { ColumnInfo } from './org-sql-usage.ts';

export const CREATE_APPROVALS_SQL = `
CREATE TABLE IF NOT EXISTS approvals (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL DEFAULT '',
  run_id TEXT NOT NULL,
  agent_id TEXT NOT NULL,
  thread_id TEXT,
  interrupt_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  question TEXT NOT NULL,
  options TEXT NOT NULL,
  context TEXT NOT NULL DEFAULT '{}',
  status TEXT NOT NULL DEFAULT 'pending',
  decided_by TEXT,
  decided_at TEXT,
  decision_seq INTEGER NOT NULL DEFAULT 0,
  resume_state TEXT NOT NULL DEFAULT 'pending',
  target_actor_id TEXT REFERENCES actors(id) ON DELETE SET NULL,
  decided_by_actor_id TEXT REFERENCES actors(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS approvals_run_interrupt
  ON approvals(org_id, run_id, interrupt_id)
  WHERE status <> 'superseded';
CREATE INDEX IF NOT EXISTS approvals_status ON approvals(org_id, status);
`;

export const CREATE_NOTIFICATIONS_SQL = `
CREATE TABLE IF NOT EXISTS notifications (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL,
  channel TEXT NOT NULL,
  title TEXT NOT NULL,
  text TEXT NOT NULL,
  fields_json TEXT NOT NULL DEFAULT '[]',
  read_at TEXT,
  created_at TEXT NOT NULL,
  source_instance_id TEXT,
  recipient_actor_id TEXT REFERENCES actors(id) ON DELETE CASCADE,
  kind TEXT NOT NULL DEFAULT 'system',
  source_kind TEXT,
  source_id TEXT,
  dedupe_key TEXT,
  delivered_at TEXT
);
CREATE INDEX IF NOT EXISTS notifications_org_idx ON notifications(org_id, created_at);
`;

export function migrateApprovalsTable(
  exec: (sql: string) => void,
  all: (sql: string) => ColumnInfo[],
): void {
  const columns = all(`PRAGMA table_info(approvals)`);
  if (columns.length === 0) {
    return;
  }
  if (!columns.some((column) => column.name === 'ttl_at')) {
    return;
  }
  exec('DROP INDEX IF EXISTS approvals_status_ttl;');
  exec('ALTER TABLE approvals DROP COLUMN ttl_at;');
}

export function migrateApprovalsResumeStateColumn(
  exec: (sql: string) => void,
  all: (sql: string) => ColumnInfo[],
): void {
  const columns = all('PRAGMA table_info(approvals)');
  if (columns.length === 0 || columns.some((column) => column.name === 'resume_state')) {
    return;
  }
  exec(`ALTER TABLE approvals ADD COLUMN resume_state TEXT NOT NULL DEFAULT 'pending'`);
  exec(`UPDATE approvals SET resume_state = 'applied' WHERE status <> 'pending'`);
}
