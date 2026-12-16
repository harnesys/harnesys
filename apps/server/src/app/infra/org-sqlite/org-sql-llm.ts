import { sqlLiteral } from './org-sql-run-org.ts';
import type { ColumnInfo } from './org-sql-usage.ts';

export const CREATE_LLM_PROVIDERS_SQL = `
CREATE TABLE IF NOT EXISTS llm_providers (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL,
  name TEXT NOT NULL,
  driver TEXT NOT NULL,
  api_url TEXT,
  api_key TEXT,
  headers TEXT NOT NULL DEFAULT '{}',
  enabled INTEGER NOT NULL DEFAULT 1,
  max_concurrent INTEGER,
  rate_limits TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS llm_providers_org_id_name_unique
  ON llm_providers(org_id, name);
`;

export const CREATE_LLM_MODELS_SQL = `
CREATE TABLE IF NOT EXISTS llm_models (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL,
  provider_id TEXT NOT NULL REFERENCES llm_providers(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  kind TEXT NOT NULL,
  metadata TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS llm_models_provider_id_name_unique
  ON llm_models(provider_id, name);
`;

export function migrateLlmModelsOrgId(
  exec: (sql: string) => void,
  all: (sql: string) => ColumnInfo[],
  orgId: string,
): void {
  const columns = all('PRAGMA table_info(llm_models)');
  if (columns.length === 0) {
    return;
  }
  if (!columns.some((column) => column.name === 'org_id')) {
    exec(`ALTER TABLE llm_models ADD COLUMN org_id TEXT NOT NULL DEFAULT ''`);
  }
  const missing = all(`SELECT 1 FROM llm_models WHERE org_id = '' OR org_id IS NULL LIMIT 1`);
  if (missing.length > 0) {
    exec(`UPDATE llm_models SET org_id = ${sqlLiteral(orgId)} WHERE org_id = '' OR org_id IS NULL`);
  }
}
