import type { Database } from 'bun:sqlite';
import { addColumns } from './org-migrations.columns.ts';
import { CREATE_MODEL_CONCURRENCY_LEASES_SQL } from './org-sql.ts';
import { sqlLiteral } from './org-sql-run-org.ts';

export const MODEL_CONCURRENCY_MIGRATION_VERSION = '0075_model_concurrency_leases';

export function applyModelConcurrencyMigration(sqlite: Database, orgId: string): void {
  sqlite.exec(CREATE_MODEL_CONCURRENCY_LEASES_SQL);
  addColumns(sqlite, 'model_concurrency_leases', [
    { name: 'org_id', ddl: "TEXT NOT NULL DEFAULT ''" },
  ]);
  sqlite.exec(
    `UPDATE model_concurrency_leases SET org_id = ${sqlLiteral(orgId)} WHERE org_id = '' OR org_id IS NULL`,
  );
}
