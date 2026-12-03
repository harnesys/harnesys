import type { PostgresMigration } from './postgres-migration-runner.ts';

const NOTIFICATIONS_MIGRATION: PostgresMigration = {
  version: '0044_notifications',
  statements: [
    `ALTER TABLE notifications ADD COLUMN IF NOT EXISTS recipient_actor_id text
  REFERENCES actors(org_id, id) ON DELETE CASCADE`,
    `ALTER TABLE notifications ADD COLUMN IF NOT EXISTS kind text NOT NULL DEFAULT 'system'`,
    `ALTER TABLE notifications ADD COLUMN IF NOT EXISTS source_kind text`,
    `ALTER TABLE notifications ADD COLUMN IF NOT EXISTS source_id text`,
    `ALTER TABLE notifications ADD COLUMN IF NOT EXISTS dedupe_key text`,
    `ALTER TABLE notifications ADD COLUMN IF NOT EXISTS delivered_at text`,
    `CREATE INDEX IF NOT EXISTS notifications_recipient_idx
  ON notifications(org_id, recipient_actor_id, created_at)`,
    `CREATE INDEX IF NOT EXISTS notifications_unread_idx
  ON notifications(org_id, recipient_actor_id) WHERE read_at IS NULL`,
    `CREATE UNIQUE INDEX IF NOT EXISTS notifications_dedupe
  ON notifications(org_id, recipient_actor_id, dedupe_key) WHERE dedupe_key IS NOT NULL`,
    `ALTER TABLE approvals ADD COLUMN IF NOT EXISTS target_actor_id text
  REFERENCES actors(org_id, id) ON DELETE SET NULL`,
    `ALTER TABLE approvals ADD COLUMN IF NOT EXISTS decided_by_actor_id text
  REFERENCES actors(org_id, id) ON DELETE SET NULL`,
    `CREATE INDEX IF NOT EXISTS approvals_target_idx
  ON approvals(org_id, target_actor_id, status)`,
    `ALTER TABLE issue_comments ADD COLUMN IF NOT EXISTS author_actor_id text
  REFERENCES actors(org_id, id) ON DELETE SET NULL`,
    `CREATE INDEX IF NOT EXISTS issue_comments_author_idx
  ON issue_comments(org_id, author_actor_id)`,
    `UPDATE issue_comments c
  SET author_actor_id = a.id
  FROM actors a
  WHERE a.org_id = c.org_id
    AND a.kind = 'agent'
    AND a.ref_id = c.author_agent_id
    AND c.author_type = 'agent'
    AND c.author_agent_id IS NOT NULL
    AND c.author_actor_id IS NULL`,
  ],
};

export const ORG_NOTIFICATIONS_MIGRATIONS: readonly PostgresMigration[] = [NOTIFICATIONS_MIGRATION];
