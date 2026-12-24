import { Database } from 'bun:sqlite';
import { describe, expect, test } from 'bun:test';
import { applyMemoryTriageRubricReset } from './org-migrations.memory-promoted.ts';

describe('0097_memory_triage_rubric_reset', () => {
  test('clears triage rubric overrides and is idempotent', () => {
    const sqlite = new Database(':memory:');
    try {
      sqlite.exec(`
        CREATE TABLE org_memory_settings (
          org_id TEXT PRIMARY KEY NOT NULL,
          triage_rubric TEXT,
          updated_at TEXT NOT NULL
        )
      `);
      sqlite.run(
        `INSERT INTO org_memory_settings (org_id, triage_rubric, updated_at)
         VALUES ('org-1', 'custom rubric', '2026-12-24T22:23:46.000Z'),
                ('org-2', NULL, '2026-12-24T22:23:46.000Z')`,
      );

      applyMemoryTriageRubricReset(sqlite);
      applyMemoryTriageRubricReset(sqlite);

      const rows = sqlite.query('SELECT org_id, triage_rubric FROM org_memory_settings').all();
      expect(rows).toEqual([
        { org_id: 'org-1', triage_rubric: null },
        { org_id: 'org-2', triage_rubric: null },
      ]);
    } finally {
      sqlite.close();
    }
  });

  test('is a no-op without org_memory_settings', () => {
    const sqlite = new Database(':memory:');
    try {
      expect(() => applyMemoryTriageRubricReset(sqlite)).not.toThrow();
    } finally {
      sqlite.close();
    }
  });
});
