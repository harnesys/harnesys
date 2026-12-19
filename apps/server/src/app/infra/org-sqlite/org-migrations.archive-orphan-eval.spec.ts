import { Database } from 'bun:sqlite';
import { describe, expect, test } from 'bun:test';
import {
  ARCHIVE_ORPHAN_EVAL_THREADS_MIGRATION_VERSION,
  applyArchiveOrphanEvalThreadsMigration,
} from './org-migrations.archive-orphan-eval.ts';

function createSchema(sqlite: Database): void {
  sqlite.exec(`
    CREATE TABLE threads (
      id TEXT PRIMARY KEY,
      org_id TEXT NOT NULL,
      title TEXT NOT NULL,
      kind TEXT NOT NULL,
      metadata TEXT NOT NULL DEFAULT '{}',
      archived_at TEXT
    );
    CREATE TABLE actors (
      org_id TEXT NOT NULL,
      id TEXT NOT NULL,
      kind TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'active',
      PRIMARY KEY (org_id, id)
    );
    CREATE TABLE thread_members (
      org_id TEXT NOT NULL,
      thread_id TEXT NOT NULL,
      actor_id TEXT NOT NULL,
      PRIMARY KEY (org_id, thread_id, actor_id)
    );
  `);
}

function seedThread(
  sqlite: Database,
  input: {
    id: string;
    title?: string;
    kind?: string;
    metadata?: string;
    agentStatus?: 'active' | 'departed';
  },
): void {
  sqlite.run(
    `INSERT INTO threads (id, org_id, title, kind, metadata)
     VALUES (?, 'org-1', ?, ?, ?)`,
    [input.id, input.title ?? input.id, input.kind ?? 'chat', input.metadata ?? '{}'],
  );
  const actorId = `actor-${input.id}`;
  sqlite.run(`INSERT INTO actors (org_id, id, kind, status) VALUES ('org-1', ?, 'agent', ?)`, [
    actorId,
    input.agentStatus ?? 'active',
  ]);
  sqlite.run(
    `INSERT INTO thread_members (org_id, thread_id, actor_id)
     VALUES ('org-1', ?, ?)`,
    [input.id, actorId],
  );
}

describe('0090_archive_orphan_eval_threads', () => {
  test('is the last SQLite migration version', () => {
    expect(ARCHIVE_ORPHAN_EVAL_THREADS_MIGRATION_VERSION).toBe('0090_archive_orphan_eval_threads');
  });

  test('archives legacy and origin-tagged eval threads only when their agent departed', () => {
    const sqlite = new Database(':memory:');
    try {
      createSchema(sqlite);
      seedThread(sqlite, {
        id: 'legacy-orphan',
        title: 'Eval: Old bench (variant)',
        agentStatus: 'departed',
      });
      seedThread(sqlite, {
        id: 'tagged-orphan',
        title: 'Renamed transcript',
        metadata: JSON.stringify({ origin: 'eval', evalBenchId: 'bench-1' }),
        agentStatus: 'departed',
      });
      seedThread(sqlite, {
        id: 'active-agent',
        title: 'Eval: Live bench (variant)',
        metadata: JSON.stringify({ origin: 'eval', evalBenchId: 'bench-2' }),
        agentStatus: 'active',
      });
      seedThread(sqlite, { id: 'regular-orphan', title: 'Regular chat', agentStatus: 'departed' });
      seedThread(sqlite, {
        id: 'group-eval',
        kind: 'group',
        title: 'Eval: Group',
        agentStatus: 'departed',
      });

      applyArchiveOrphanEvalThreadsMigration(sqlite);
      const first = sqlite.query('SELECT id, archived_at FROM threads ORDER BY id').all() as Array<{
        id: string;
        archived_at: string | null;
      }>;
      expect(first.filter((row) => row.archived_at !== null).map((row) => row.id)).toEqual([
        'legacy-orphan',
        'tagged-orphan',
      ]);

      const archiveStamp = first.find((row) => row.id === 'legacy-orphan')?.archived_at;
      applyArchiveOrphanEvalThreadsMigration(sqlite);
      const second = sqlite
        .query('SELECT id, archived_at FROM threads ORDER BY id')
        .all() as Array<{ id: string; archived_at: string | null }>;
      expect(second).toEqual(first);
      expect(second.find((row) => row.id === 'legacy-orphan')?.archived_at).toBe(archiveStamp);
    } finally {
      sqlite.close();
    }
  });

  test('is a no-op when the required tables or columns are absent', () => {
    const sqlite = new Database(':memory:');
    try {
      expect(() => applyArchiveOrphanEvalThreadsMigration(sqlite)).not.toThrow();
      sqlite.exec('CREATE TABLE threads (id TEXT PRIMARY KEY, org_id TEXT NOT NULL)');
      expect(() => applyArchiveOrphanEvalThreadsMigration(sqlite)).not.toThrow();
    } finally {
      sqlite.close();
    }
  });
});
