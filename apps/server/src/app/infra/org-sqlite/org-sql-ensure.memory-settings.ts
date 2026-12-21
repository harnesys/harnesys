import type { ColumnInfo } from './org-sql-migrations.ts';

export function cleanupMemoryFactsOrphanThreads(exec: (sql: string) => void): void {
  exec(
    'DELETE FROM memory_facts WHERE thread_id IS NOT NULL AND thread_id NOT IN (SELECT id FROM threads)',
  );
}

export function migrateOrgMemorySettingsModelColumns(
  exec: (sql: string) => void,
  all: (sql: string) => ColumnInfo[],
): void {
  const present = new Set(all('PRAGMA table_info(org_memory_settings)').map((col) => col.name));
  if (present.size === 0) {
    return;
  }
  if (!present.has('embed_model_id')) {
    exec('ALTER TABLE org_memory_settings ADD COLUMN embed_model_id TEXT');
  }
  if (!present.has('decision_model_id')) {
    exec('ALTER TABLE org_memory_settings ADD COLUMN decision_model_id TEXT');
  }
  if (!present.has('embed_provider')) {
    return;
  }
  exec(`UPDATE org_memory_settings SET embed_model_id = (
    SELECT m.id
    FROM llm_models m
    JOIN llm_providers p ON p.id = m.provider_id
    WHERE m.name = org_memory_settings.embed_model
      AND p.name = org_memory_settings.embed_provider
    LIMIT 1
  )`);
  exec('ALTER TABLE org_memory_settings DROP COLUMN embed_provider');
  exec('ALTER TABLE org_memory_settings DROP COLUMN embed_model');
}

export function migrateOrgMemorySettingsTriageRubricColumn(
  exec: (sql: string) => void,
  all: (sql: string) => ColumnInfo[],
): void {
  const present = new Set(all('PRAGMA table_info(org_memory_settings)').map((col) => col.name));
  if (present.size > 0 && !present.has('triage_rubric')) {
    exec('ALTER TABLE org_memory_settings ADD COLUMN triage_rubric TEXT');
  }
}
