import { Database } from 'bun:sqlite';
import { describe, expect, test } from 'bun:test';
import { ensureFleetSchema, migrateFleetRaceGuardColumns } from './org-sql-fleet.ts';
import type { ColumnInfo } from './org-sql-migrations.ts';

const LEGACY_SCHEMA_SQL = `
CREATE TABLE node_commands (
  id TEXT PRIMARY KEY NOT NULL,
  node_id TEXT NOT NULL,
  command_json TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE TABLE pending_placements (
  run_id TEXT PRIMARY KEY NOT NULL,
  thread_id TEXT NOT NULL,
  profile_id TEXT NOT NULL,
  payload_json TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE TABLE pending_run_events (
  run_id TEXT NOT NULL,
  lease_epoch INTEGER NOT NULL,
  seq INTEGER NOT NULL,
  payload_json TEXT NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY (run_id, lease_epoch, seq)
);
INSERT INTO node_commands (id, node_id, command_json, created_at)
  VALUES ('c-1', 'node-1', '{"type":"WORK_CANCEL","runId":"r-1"}', '2026-12-01T00:00:00.000Z');
INSERT INTO pending_placements (run_id, thread_id, profile_id, payload_json, created_at)
  VALUES ('r-1', 't-1', 'profile-1', '{"agentId":"a-1","text":"hello"}', '2026-12-01T00:00:00.000Z');
INSERT INTO pending_run_events (run_id, lease_epoch, seq, payload_json, created_at)
  VALUES ('r-1', 1, 1, '{"type":"text-delta"}', '2026-12-01T00:00:00.000Z');
`;

function migrate(sqlite: Database): void {
  migrateFleetRaceGuardColumns(
    (sql) => sqlite.exec(sql),
    (sql) => sqlite.query(sql).all() as ColumnInfo[],
  );
}

function columns(sqlite: Database, table: string): string[] {
  const rows = sqlite.query(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>;
  return rows.map((row) => row.name);
}

describe('fleet race guard migrations', () => {
  test('adds claim, delivery and status columns while keeping legacy rows', () => {
    const sqlite = new Database(':memory:');
    try {
      sqlite.exec(LEGACY_SCHEMA_SQL);
      migrate(sqlite);
      expect(columns(sqlite, 'node_commands')).toEqual(
        expect.arrayContaining(['status', 'claimed_at', 'claimed_by']),
      );
      expect(columns(sqlite, 'pending_placements')).toEqual(
        expect.arrayContaining(['claimed_by', 'claimed_at', 'claim_expires_at']),
      );
      expect(columns(sqlite, 'pending_run_events')).toEqual(
        expect.arrayContaining(['delivery_owner', 'delivery_expires_at']),
      );
      expect(sqlite.query('SELECT status FROM node_commands WHERE id = ?').get('c-1')).toEqual({
        status: 'pending',
      });
      expect(
        sqlite.query('SELECT claimed_by FROM pending_placements WHERE run_id = ?').get('r-1'),
      ).toEqual({ claimed_by: null });
      expect(
        sqlite.query('SELECT delivery_owner FROM pending_run_events WHERE run_id = ?').get('r-1'),
      ).toEqual({ delivery_owner: null });
    } finally {
      sqlite.close();
    }
  });

  test('ensureFleetSchema migrates legacy columns before creating indexes', () => {
    const sqlite = new Database(':memory:');
    try {
      sqlite.exec(LEGACY_SCHEMA_SQL);
      expect(() =>
        ensureFleetSchema(
          (sql) => sqlite.exec(sql),
          (sql) => sqlite.query(sql).all() as ColumnInfo[],
        ),
      ).not.toThrow();
      const indexes = sqlite.query("PRAGMA index_list('node_commands')").all() as {
        name: string;
      }[];
      expect(indexes.some((index) => index.name === 'node_commands_status')).toBe(true);
    } finally {
      sqlite.close();
    }
  });

  test('is idempotent and skips absent tables', () => {
    const sqlite = new Database(':memory:');
    try {
      sqlite.exec(LEGACY_SCHEMA_SQL);
      migrate(sqlite);
      migrate(sqlite);
      expect(columns(sqlite, 'node_commands').filter((name) => name === 'status')).toHaveLength(1);
      expect(sqlite.query('SELECT COUNT(*) AS count FROM node_commands').get()).toEqual({
        count: 1,
      });
    } finally {
      sqlite.close();
    }
    const empty = new Database(':memory:');
    try {
      expect(() => migrate(empty)).not.toThrow();
    } finally {
      empty.close();
    }
  });
});
