import { Database } from 'bun:sqlite';
import { describe, expect, test } from 'bun:test';
import { migrateBoardRulesNameColumn } from './org-sql-issue-migrations.ts';
import type { ColumnInfo } from './org-sql-migrations.ts';

const LEGACY_BOARD_RULES_SQL = `
CREATE TABLE board_rules (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL,
  board_id TEXT NOT NULL,
  trigger_type TEXT NOT NULL,
  trigger_payload TEXT NOT NULL DEFAULT '{}',
  conditions TEXT NOT NULL DEFAULT '[]',
  guards TEXT NOT NULL DEFAULT '[]',
  actions TEXT NOT NULL DEFAULT '[]',
  position INTEGER NOT NULL DEFAULT 0,
  enabled INTEGER NOT NULL DEFAULT 1,
  created_by_user_id TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
`;

describe('migrateBoardRulesNameColumn', () => {
  test('adds the name column to a legacy board_rules table and is idempotent', () => {
    const sqlite = new Database(':memory:');
    try {
      sqlite.exec(LEGACY_BOARD_RULES_SQL);
      const all = (sql: string): ColumnInfo[] => sqlite.query(sql).all() as ColumnInfo[];
      const exec = (sql: string): void => {
        sqlite.exec(sql);
      };
      expect(all('PRAGMA table_info(board_rules)').map((col) => col.name)).not.toContain('name');
      migrateBoardRulesNameColumn(exec, all);
      migrateBoardRulesNameColumn(exec, all);
      expect(all('PRAGMA table_info(board_rules)').map((col) => col.name)).toContain('name');
    } finally {
      sqlite.close();
    }
  });

  test('is a no-op without all and on a database without the table', () => {
    migrateBoardRulesNameColumn(() => {
      throw new Error('must not execute');
    });
    const sqlite = new Database(':memory:');
    try {
      const all = (sql: string): ColumnInfo[] => sqlite.query(sql).all() as ColumnInfo[];
      migrateBoardRulesNameColumn(() => {
        throw new Error('must not execute');
      }, all);
    } finally {
      sqlite.close();
    }
  });
});
