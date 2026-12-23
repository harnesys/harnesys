import type { Database } from 'bun:sqlite';

export const PROMPTS_MIGRATION_VERSION = '0094_prompts';

export const CREATE_PROMPTS_SQL = `
CREATE TABLE IF NOT EXISTS prompts (
  org_id TEXT NOT NULL,
  id TEXT NOT NULL,
  name TEXT NOT NULL,
  description TEXT NOT NULL,
  scope TEXT NOT NULL DEFAULT 'org',
  agent_ids_json TEXT NOT NULL DEFAULT '[]',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (org_id, id),
  UNIQUE (org_id, name)
);
CREATE UNIQUE INDEX IF NOT EXISTS prompts_org_id_name_unique
  ON prompts(org_id, name);
`;

export function applyPromptsMigration(sqlite: Database): void {
  sqlite.exec(CREATE_PROMPTS_SQL);
}
