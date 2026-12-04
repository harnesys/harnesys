import type { Database } from 'bun:sqlite';

export const NOTIFICATIONS_MIGRATION_VERSION = '0044_notifications';

export interface NotificationsMigrationCounts {
  agentCommentAuthors: number;
}

export function applyNotificationsMigration(sqlite: Database): NotificationsMigrationCounts {
  if (tableExists(sqlite, 'notifications')) {
    addColumnIfMissing(
      sqlite,
      'notifications',
      'recipient_actor_id',
      'TEXT REFERENCES actors(id) ON DELETE CASCADE',
    );
    addColumnIfMissing(sqlite, 'notifications', 'kind', `TEXT NOT NULL DEFAULT 'system'`);
    addColumnIfMissing(sqlite, 'notifications', 'source_kind', 'TEXT');
    addColumnIfMissing(sqlite, 'notifications', 'source_id', 'TEXT');
    addColumnIfMissing(sqlite, 'notifications', 'dedupe_key', 'TEXT');
    addColumnIfMissing(sqlite, 'notifications', 'delivered_at', 'TEXT');
    sqlite.exec(
      'CREATE INDEX IF NOT EXISTS notifications_recipient_idx ON notifications(org_id, recipient_actor_id, created_at)',
    );
    sqlite.exec(
      'CREATE INDEX IF NOT EXISTS notifications_unread_idx ON notifications(org_id, recipient_actor_id) WHERE read_at IS NULL',
    );
    sqlite.exec(
      'CREATE UNIQUE INDEX IF NOT EXISTS notifications_dedupe ON notifications(org_id, recipient_actor_id, dedupe_key) WHERE dedupe_key IS NOT NULL',
    );
  }

  if (tableExists(sqlite, 'approvals')) {
    addColumnIfMissing(
      sqlite,
      'approvals',
      'target_actor_id',
      'TEXT REFERENCES actors(id) ON DELETE SET NULL',
    );
    addColumnIfMissing(
      sqlite,
      'approvals',
      'decided_by_actor_id',
      'TEXT REFERENCES actors(id) ON DELETE SET NULL',
    );
    sqlite.exec(
      'CREATE INDEX IF NOT EXISTS approvals_target_idx ON approvals(org_id, target_actor_id, status)',
    );
  }

  if (!tableExists(sqlite, 'issue_comments')) {
    return { agentCommentAuthors: 0 };
  }
  addColumnIfMissing(
    sqlite,
    'issue_comments',
    'author_actor_id',
    'TEXT REFERENCES actors(id) ON DELETE SET NULL',
  );
  sqlite.exec(
    'CREATE INDEX IF NOT EXISTS issue_comments_author_idx ON issue_comments(org_id, author_actor_id)',
  );

  const changes = sqlite.run(
    `UPDATE issue_comments
     SET author_actor_id = (
       SELECT actors.id
       FROM actors
       WHERE actors.org_id = issue_comments.org_id
         AND actors.kind = 'agent'
         AND actors.ref_id = issue_comments.author_agent_id
       LIMIT 1
     )
     WHERE author_type = 'agent'
       AND author_agent_id IS NOT NULL
       AND author_actor_id IS NULL`,
  ).changes;
  return { agentCommentAuthors: changes };
}

function tableExists(sqlite: Database, table: string): boolean {
  const row = sqlite
    .query(`SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?`)
    .get(table);
  return row !== null;
}

function addColumnIfMissing(
  sqlite: Database,
  table: string,
  column: string,
  definition: string,
): void {
  if (!hasColumn(sqlite, table, column)) {
    sqlite.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
  }
}

function hasColumn(sqlite: Database, table: string, column: string): boolean {
  const rows = sqlite.query(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>;
  return rows.some((row) => row.name === column);
}
