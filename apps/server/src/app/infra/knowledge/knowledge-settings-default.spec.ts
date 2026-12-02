import { Database } from 'bun:sqlite';
import { afterAll, describe, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DEFAULT_KNOWLEDGE_SETTINGS } from '../../../const.ts';
import { ensureOrgSchema } from '../org-sqlite/org-sql-ensure.ts';
import type { OrgDB } from '../persistence/schema/org-db.ts';
import { createBunSqliteKysely } from '../persistence/sqlite/bun-sqlite-dialect.ts';
import { getSettingsOrDefault } from './knowledge-index-settings.ts';

const ORG_ID = 'org-knowledge-settings';

describe('knowledge settings defaults', () => {
  const home = mkdtempSync(join(tmpdir(), 'harnesys-knowledge-'));
  const dbPath = join(home, 'org.db');
  const sqlite = new Database(dbPath, { create: true });
  ensureOrgSchema(
    (sql) => {
      sqlite.exec(sql);
    },
    (sql) => sqlite.query(sql).all() as { name: string }[],
    ORG_ID,
  );
  const kysely = createBunSqliteKysely<OrgDB>(sqlite);

  afterAll(() => {
    void kysely.destroy();
    sqlite.close();
    rmSync(home, { recursive: true, force: true });
  });

  test('getSettingsOrDefault returns fts + watch disabled', async () => {
    const settings = await getSettingsOrDefault(kysely, ORG_ID, 'source-1');
    expect(settings.entireSource).toBe(DEFAULT_KNOWLEDGE_SETTINGS.entireSource);
    expect(settings.backend).toBe('fts');
    expect(settings.embedProvider).toBeNull();
    expect(settings.embedModel).toBeNull();
    expect(settings.watchEnabled).toBe(false);
  });
});
