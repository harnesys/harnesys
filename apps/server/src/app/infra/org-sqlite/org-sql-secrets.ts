import { sqlLiteral } from './org-sql-run-org.ts';
import type { ColumnInfo } from './org-sql-usage.ts';

export const CREATE_SECRETS_SQL = `
CREATE TABLE IF NOT EXISTS secrets (
  org_id TEXT NOT NULL,
  key TEXT PRIMARY KEY NOT NULL,
  ciphertext BLOB NOT NULL,
  iv BLOB NOT NULL,
  tag BLOB NOT NULL,
  key_version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
`;

export function migrateSecretsOrgId(
  exec: (sql: string) => void,
  all: (sql: string) => ColumnInfo[],
  orgId: string,
): void {
  const columns = all('PRAGMA table_info(secrets)');
  if (columns.length === 0) {
    return;
  }
  if (!columns.some((column) => column.name === 'org_id')) {
    exec(`ALTER TABLE secrets ADD COLUMN org_id TEXT NOT NULL DEFAULT ''`);
  }
  const missing = all(`SELECT 1 FROM secrets WHERE org_id = '' OR org_id IS NULL LIMIT 1`);
  if (missing.length > 0) {
    exec(`UPDATE secrets SET org_id = ${sqlLiteral(orgId)} WHERE org_id = '' OR org_id IS NULL`);
  }
}
