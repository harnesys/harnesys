import type { Database } from 'bun:sqlite';
import { addColumns } from './org-migrations.columns.ts';

export const PROVIDER_RATE_LIMITS_MIGRATION_VERSION = '0080_provider_rate_limits';

export function applyProviderRateLimitsMigration(sqlite: Database): void {
  addColumns(sqlite, 'llm_providers', [{ name: 'rate_limits', ddl: "TEXT NOT NULL DEFAULT '{}'" }]);
}
