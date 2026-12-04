import type { Database } from 'bun:sqlite';
import { backupOrgDatabase } from './org-migration-backup.ts';
import {
  CREATE_THREAD_MEMBERS_SQL,
  CREATE_THREAD_READ_STATES_SQL,
  THREADS_INDEXES_SQL,
  THREADS_TABLE_BODY_SQL,
} from './org-sql.ts';

export const THREADS_MIGRATION_VERSION = '0048_threads';

export interface ThreadsMigrationCounts {
  threads: number;
  legacyAgentRows: number;
  agentMembers: number;
  missingAgentActors: number;
  readStates: number;
  foldedParticipants: number;
}

const EMPTY_COUNTS: ThreadsMigrationCounts = {
  threads: 0,
  legacyAgentRows: 0,
  agentMembers: 0,
  missingAgentActors: 0,
  readStates: 0,
  foldedParticipants: 0,
};

interface LegacyReadThread {
  org_id: string;
  id: string;
  updated_at: string;
}

interface LegacyAgentRow {
  org_id: string;
  thread_id: string;
  agent_id: string;
  created_at: string;
}

const CHILD_TABLES = [
  'thread_participants',
  'runs',
  'run_events',
  'attachments',
  'compaction_requests',
  'thread_log_deletions',
  'thread_message_queue',
  'thread_plans',
] as const;

export function threadsMigrationNeedsBackup(sqlite: Database): boolean {
  if (!tableExists(sqlite, 'threads')) {
    return false;
  }
  return (
    hasColumn(sqlite, 'threads', 'last_read_at') ||
    !hasColumn(sqlite, 'threads', 'visibility') ||
    tableExists(sqlite, 'thread_agents')
  );
}

export function prepareThreadsMigration(sqlite: Database, orgId: string): void {
  if (!threadsMigrationNeedsBackup(sqlite)) {
    return;
  }
  backupOrgDatabase(sqlite, orgId);
}

export function applyThreadsMigration(sqlite: Database): ThreadsMigrationCounts {
  if (!tableExists(sqlite, 'threads')) {
    return { ...EMPTY_COUNTS };
  }
  sqlite.exec(CREATE_THREAD_MEMBERS_SQL);
  sqlite.exec(CREATE_THREAD_READ_STATES_SQL);
  const before = childCounts(sqlite);
  const participantsBefore = countRows(sqlite, 'thread_participants');
  const legacyReadThreads = hasColumn(sqlite, 'threads', 'last_read_at')
    ? (sqlite
        .query(
          `SELECT org_id, id, updated_at
           FROM threads
           WHERE last_read_at >= updated_at`,
        )
        .all() as LegacyReadThread[])
    : [];
  const counts = { ...EMPTY_COUNTS };
  if (hasColumn(sqlite, 'threads', 'last_read_at') || !hasColumn(sqlite, 'threads', 'visibility')) {
    counts.threads = rebuildThreads(sqlite);
  } else {
    counts.threads = countRows(sqlite, 'threads');
  }
  copyAgentMembers(sqlite, counts);
  counts.readStates = seedReadStates(sqlite, legacyReadThreads);
  counts.foldedParticipants = foldAppParticipants(sqlite);
  if (tableExists(sqlite, 'thread_participants')) {
    assertCount(sqlite, 'thread_participants', participantsBefore - counts.foldedParticipants);
  }
  if (tableExists(sqlite, 'thread_agents')) {
    sqlite.exec('DROP TABLE thread_agents');
  }
  assertChildCounts(sqlite, before);
  if (counts.missingAgentActors > 0) {
    process.emitWarning(
      `threads migration skipped ${counts.missingAgentActors} agent members without an actor; those threads have fewer members than before`,
    );
  }
  return counts;
}

function rebuildThreads(sqlite: Database): number {
  sqlite.exec(`CREATE TABLE threads_new (${THREADS_TABLE_BODY_SQL})`);
  sqlite.exec(
    `INSERT INTO threads_new
       (id, org_id, title, kind, visibility, dm_key, auto_reply_agent_id, policy,
        last_thread_seq, conversation_count, parent_thread_id, fork_at,
        inherited_event_count, metadata, issue_id, run_profile_id, run_directory,
        workspace_ref, created_at, updated_at)
     SELECT
        id, org_id, title, kind, 'org', NULL, auto_reply_agent_id, policy,
        last_thread_seq, conversation_count, parent_thread_id, fork_at,
        inherited_event_count, metadata, issue_id, run_profile_id, run_directory,
        workspace_ref, created_at, updated_at
     FROM threads`,
  );
  const threadCount = countRows(sqlite, 'threads');
  assertCount(sqlite, 'threads_new', threadCount);
  sqlite.exec('DROP TABLE threads');
  sqlite.exec('ALTER TABLE threads_new RENAME TO threads');
  sqlite.exec(THREADS_INDEXES_SQL);
  assertCount(sqlite, 'threads', threadCount);
  return threadCount;
}

function copyAgentMembers(sqlite: Database, counts: ThreadsMigrationCounts): void {
  if (!tableExists(sqlite, 'thread_agents')) {
    return;
  }
  const rows = sqlite
    .query(
      `SELECT t.org_id AS org_id, ta.thread_id, ta.agent_id, ta.created_at
       FROM thread_agents ta
       JOIN threads t ON t.id = ta.thread_id`,
    )
    .all() as LegacyAgentRow[];
  counts.legacyAgentRows = rows.length;
  const findActor = sqlite.prepare(
    `SELECT id FROM actors WHERE org_id = ? AND kind = 'agent' AND ref_id = ? LIMIT 1`,
  );
  const insertMember = sqlite.prepare(
    `INSERT OR IGNORE INTO thread_members (org_id, thread_id, actor_id, role, joined_at)
     VALUES (?, ?, ?, 'member', ?)`,
  );
  for (const row of rows) {
    const actor = findActor.get(row.org_id, row.agent_id) as { id: string } | null;
    if (actor === null) {
      counts.missingAgentActors += 1;
      continue;
    }
    insertMember.run(row.org_id, row.thread_id, actor.id, row.created_at);
    counts.agentMembers += 1;
  }
  const written = countRows(sqlite, 'thread_members');
  if (written !== counts.agentMembers) {
    throw new Error(
      `threads migration wrote ${written} agent members for ${counts.agentMembers} legacy rows`,
    );
  }
}

function seedReadStates(sqlite: Database, threads: LegacyReadThread[]): number {
  if (threads.length === 0) {
    return 0;
  }
  const activeUsers = sqlite
    .query(
      `SELECT org_id, id FROM actors WHERE kind = 'user' AND status = 'active' ORDER BY org_id`,
    )
    .all() as Array<{ org_id: string; id: string }>;
  const insert = sqlite.prepare(
    `INSERT OR IGNORE INTO thread_read_states (org_id, thread_id, actor_id, last_seen_at, muted_at)
     VALUES (?, ?, ?, ?, NULL)`,
  );
  let seeded = 0;
  for (const thread of threads) {
    for (const actor of activeUsers) {
      if (actor.org_id !== thread.org_id) {
        continue;
      }
      insert.run(thread.org_id, thread.id, actor.id, thread.updated_at);
      seeded += 1;
    }
  }
  return seeded;
}

function foldAppParticipants(sqlite: Database): number {
  if (!tableExists(sqlite, 'thread_participants')) {
    return 0;
  }
  sqlite.run(
    `INSERT OR IGNORE INTO thread_members (org_id, thread_id, actor_id, role, joined_at)
     SELECT p.org_id, p.thread_id, a.id, 'member', p.created_at
     FROM thread_participants p
     JOIN actors a
       ON a.org_id = p.org_id
      AND a.kind = 'user'
      AND a.ref_id = p.provider_user_id
     WHERE p.provider = 'app'`,
  );
  const folded = sqlite.run(
    `DELETE FROM thread_participants
     WHERE provider = 'app'
       AND EXISTS (
         SELECT 1 FROM actors a
         WHERE a.org_id = thread_participants.org_id
           AND a.kind = 'user'
           AND a.ref_id = thread_participants.provider_user_id
       )`,
  ).changes;
  return folded;
}

function childCounts(sqlite: Database): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const table of CHILD_TABLES) {
    counts[table] = countRows(sqlite, table);
  }
  return counts;
}

function assertChildCounts(sqlite: Database, before: Record<string, number>): void {
  for (const table of CHILD_TABLES) {
    if (table === 'thread_participants') {
      continue;
    }
    assertCount(sqlite, table, before[table] ?? 0);
  }
}

function assertCount(sqlite: Database, table: string, expected: number): void {
  const actual = countRows(sqlite, table);
  if (actual !== expected) {
    throw new Error(
      `threads migration changed ${table} row count: expected ${expected}, found ${actual}`,
    );
  }
}

function countRows(sqlite: Database, table: string): number {
  if (!tableExists(sqlite, table)) {
    return 0;
  }
  const row = sqlite.query(`SELECT COUNT(*) AS count FROM ${table}`).get() as { count: number };
  return row.count;
}

function tableExists(sqlite: Database, table: string): boolean {
  const row = sqlite
    .query(`SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?`)
    .get(table);
  return row !== null;
}

function hasColumn(sqlite: Database, table: string, column: string): boolean {
  const rows = sqlite.query(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>;
  return rows.some((row) => row.name === column);
}
