import { Database } from 'bun:sqlite';
import { describe, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { assertArtifactReadable, openArtifact } from '../org-snapshot/org-artifact-validation.ts';
import { ensureOrgSchema } from './org-sql-ensure.ts';

const ORG_ID = '11111111-1111-4111-8111-111111111111';

describe('browser login attempts org backfill', () => {
  test('attributes legacy rows to the file org and produces a readable artifact', () => {
    const dir = mkdtempSync(join(tmpdir(), 'harnesys-browser-migration-'));
    const path = join(dir, 'org.db');
    try {
      const sqlite = new Database(path, { create: true });
      sqlite.exec(
        `CREATE TABLE browser_login_attempts (
          id TEXT PRIMARY KEY,
          credential_id TEXT NOT NULL,
          run_id TEXT,
          thread_id TEXT,
          status TEXT NOT NULL DEFAULT 'waiting',
          expires_at TEXT NOT NULL,
          created_at TEXT NOT NULL
        )`,
      );
      sqlite
        .query(
          `INSERT INTO browser_login_attempts (id, credential_id, expires_at, created_at)
           VALUES ('attempt-1', 'credential-1', '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z'),
                  ('attempt-2', 'credential-1', '2026-01-02T00:00:00.000Z', '2026-01-02T00:00:00.000Z')`,
        )
        .run();

      ensureOrgSchema(
        (sql) => {
          sqlite.exec(sql);
        },
        (sql) => sqlite.query(sql).all() as { name: string }[],
        ORG_ID,
      );
      const now = new Date().toISOString();
      sqlite
        .query('INSERT INTO orgs (id, name, created_at, updated_at) VALUES (?, ?, ?, ?)')
        .run(ORG_ID, 'Browser Org', now, now);

      expect(
        sqlite.query('SELECT id, org_id FROM browser_login_attempts ORDER BY id').all(),
      ).toEqual([
        { id: 'attempt-1', org_id: ORG_ID },
        { id: 'attempt-2', org_id: ORG_ID },
      ]);
      sqlite.close();

      const artifact = openArtifact(path);
      try {
        expect(assertArtifactReadable(artifact)).toEqual({
          orgId: ORG_ID,
          orgName: 'Browser Org',
        });
      } finally {
        artifact.close();
      }
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
