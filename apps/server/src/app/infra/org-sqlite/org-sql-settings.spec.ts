import { Database } from 'bun:sqlite';
import { describe, expect, test } from 'bun:test';
import {
  migrateOrgSettingsAutoModeColumn,
  migrateOrgSettingsContentGuardColumn,
  migrateOrgSettingsPromptEnhancerColumn,
} from './org-sql-settings.ts';

const LEGACY_SETTINGS_SQL = `
CREATE TABLE org_settings (
  org_id TEXT PRIMARY KEY NOT NULL,
  general TEXT NOT NULL DEFAULT '{}',
  browser TEXT NOT NULL DEFAULT '{}',
  web_search TEXT NOT NULL DEFAULT '{}',
  toolchain TEXT NOT NULL DEFAULT '{}',
  delivery TEXT NOT NULL DEFAULT '{}',
  vcs TEXT NOT NULL DEFAULT '{}',
  onboarding TEXT NOT NULL DEFAULT '{}',
  updated_at TEXT NOT NULL
);
`;

function columnsOf(sqlite: Database): string[] {
  const rows = sqlite.query(`PRAGMA table_info(org_settings)`).all() as Array<{ name: string }>;
  return rows.map((row) => row.name);
}

describe('migrateOrgSettingsContentGuardColumn', () => {
  test('adds the content guard column to a legacy table with defaults', () => {
    const sqlite = new Database(':memory:');
    try {
      sqlite.exec(LEGACY_SETTINGS_SQL);
      sqlite.run(`INSERT INTO org_settings (org_id, updated_at) VALUES ('org-1', 'now')`);
      migrateOrgSettingsContentGuardColumn(
        (sql) => {
          sqlite.exec(sql);
        },
        (sql) => sqlite.query(sql).all() as Array<{ name: string }>,
      );
      expect(columnsOf(sqlite)).toContain('content_guard');
      const row = sqlite.query(`SELECT content_guard FROM org_settings`).get() as {
        content_guard: string;
      };
      expect(row.content_guard).toBe('{}');
      expect(columnsOf(sqlite)).toEqual(expect.arrayContaining(['general', 'onboarding']));
    } finally {
      sqlite.close();
    }
  });

  test('is idempotent', () => {
    const sqlite = new Database(':memory:');
    try {
      sqlite.exec(LEGACY_SETTINGS_SQL);
      const run = (): void =>
        migrateOrgSettingsContentGuardColumn(
          (sql) => {
            sqlite.exec(sql);
          },
          (sql) => sqlite.query(sql).all() as Array<{ name: string }>,
        );
      run();
      run();
      expect(columnsOf(sqlite).filter((name) => name === 'content_guard')).toHaveLength(1);
    } finally {
      sqlite.close();
    }
  });

  test('adds the auto mode column to a legacy table with defaults and is idempotent', () => {
    const sqlite = new Database(':memory:');
    try {
      sqlite.exec(LEGACY_SETTINGS_SQL);
      sqlite.run(`INSERT INTO org_settings (org_id, updated_at) VALUES ('org-1', 'now')`);
      const run = (): void =>
        migrateOrgSettingsAutoModeColumn(
          (sql) => {
            sqlite.exec(sql);
          },
          (sql) => sqlite.query(sql).all() as Array<{ name: string }>,
        );
      run();
      run();
      expect(columnsOf(sqlite).filter((name) => name === 'auto_mode')).toHaveLength(1);
      const row = sqlite.query(`SELECT auto_mode FROM org_settings`).get() as {
        auto_mode: string;
      };
      expect(row.auto_mode).toBe('{}');
    } finally {
      sqlite.close();
    }
  });

  test('adds the prompt enhancer column to a legacy table with defaults', () => {
    const sqlite = new Database(':memory:');
    try {
      sqlite.exec(LEGACY_SETTINGS_SQL);
      sqlite.run(`INSERT INTO org_settings (org_id, updated_at) VALUES ('org-1', 'now')`);
      migrateOrgSettingsPromptEnhancerColumn(
        (sql) => {
          sqlite.exec(sql);
        },
        (sql) => sqlite.query(sql).all() as Array<{ name: string }>,
      );
      expect(columnsOf(sqlite)).toContain('prompt_enhancer');
      const row = sqlite.query(`SELECT prompt_enhancer FROM org_settings`).get() as {
        prompt_enhancer: string;
      };
      expect(row.prompt_enhancer).toBe('{}');
    } finally {
      sqlite.close();
    }
  });
});
