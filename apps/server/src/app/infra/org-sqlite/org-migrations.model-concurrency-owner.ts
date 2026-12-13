import type { Database } from 'bun:sqlite';
import { addColumns } from './org-migrations.columns.ts';

export const MODEL_CONCURRENCY_OWNER_MIGRATION_VERSION = '0076_model_concurrency_leases_owner';

export function applyModelConcurrencyOwnerMigration(sqlite: Database): void {
  addColumns(sqlite, 'model_concurrency_leases', [
    { name: 'owner_id', ddl: "TEXT NOT NULL DEFAULT ''" },
  ]);
}
