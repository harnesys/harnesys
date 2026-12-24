import { Database } from 'bun:sqlite';
import { describe, expect, test } from 'bun:test';
import { applyMemoryPromotedBackfill } from './org-migrations.memory-promoted.ts';

function setupSchema(sqlite: Database): void {
  sqlite.exec(`
    CREATE TABLE memory_facts (
      id TEXT PRIMARY KEY,
      org_id TEXT NOT NULL,
      agent_name TEXT NOT NULL,
      promoted_at TEXT
    );
    CREATE TABLE memory_promotions (
      id TEXT PRIMARY KEY,
      org_id TEXT NOT NULL,
      agent_name TEXT NOT NULL,
      fact_id TEXT NOT NULL,
      status TEXT NOT NULL,
      created_at TEXT NOT NULL,
      decided_at TEXT
    );
  `);
}

function insertFact(
  sqlite: Database,
  id: string,
  promotedAt: string | null,
  agentName = 'agent-1',
): void {
  sqlite.run(
    `INSERT INTO memory_facts (id, org_id, agent_name, promoted_at) VALUES (?, 'org-1', ?, ?)`,
    [id, agentName, promotedAt],
  );
}

function insertPromotion(
  sqlite: Database,
  factId: string,
  status: string,
  decidedAt: string | null,
  agentName = 'agent-1',
): void {
  sqlite.run(
    `INSERT INTO memory_promotions
       (id, org_id, agent_name, fact_id, status, created_at, decided_at)
     VALUES (?, 'org-1', ?, ?, ?, '2026-12-01T09:00:00.000Z', ?)`,
    [`promo-${factId}`, agentName, factId, status, decidedAt],
  );
}

function promotedAtOf(sqlite: Database, id: string): string | null {
  const row = sqlite.query('SELECT promoted_at FROM memory_facts WHERE id = ?').get(id) as {
    promoted_at: string | null;
  };
  return row.promoted_at;
}

describe('0096_memory_promoted_backfill', () => {
  test('stamps approved promotions on facts that are not promoted yet, idempotently', () => {
    const sqlite = new Database(':memory:');
    try {
      setupSchema(sqlite);
      const decidedAt = '2026-12-01T10:00:00.000Z';
      insertFact(sqlite, 'approved', null);
      insertPromotion(sqlite, 'approved', 'approved', decidedAt);
      insertFact(sqlite, 'already-promoted', '2026-11-01T00:00:00.000Z');
      insertPromotion(sqlite, 'already-promoted', 'approved', decidedAt);
      insertFact(sqlite, 'pending', null);
      insertPromotion(sqlite, 'pending', 'pending', null);
      insertFact(sqlite, 'rejected', null);
      insertPromotion(sqlite, 'rejected', 'rejected', decidedAt);
      insertFact(sqlite, 'unpromoted', null);
      insertFact(sqlite, 'other-agent', null, 'agent-2');
      insertPromotion(sqlite, 'other-agent', 'approved', decidedAt, 'agent-1');

      applyMemoryPromotedBackfill(sqlite);
      applyMemoryPromotedBackfill(sqlite);

      expect(promotedAtOf(sqlite, 'approved')).toBe(decidedAt);
      expect(promotedAtOf(sqlite, 'already-promoted')).toBe('2026-11-01T00:00:00.000Z');
      expect(promotedAtOf(sqlite, 'pending')).toBeNull();
      expect(promotedAtOf(sqlite, 'rejected')).toBeNull();
      expect(promotedAtOf(sqlite, 'unpromoted')).toBeNull();
      expect(promotedAtOf(sqlite, 'other-agent')).toBeNull();
    } finally {
      sqlite.close();
    }
  });

  test('is a no-op without the memory tables', () => {
    const sqlite = new Database(':memory:');
    try {
      expect(() => applyMemoryPromotedBackfill(sqlite)).not.toThrow();
    } finally {
      sqlite.close();
    }
  });
});
