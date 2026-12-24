import type { Database } from 'bun:sqlite';
import { addColumns, tableHasColumns } from './org-migrations.columns.ts';

export const MEMORY_PROMOTED_MIGRATION_VERSION = '0095_memory_facts_promoted';
export const MEMORY_PROMOTED_BACKFILL_VERSION = '0096_memory_promoted_backfill';
export const MEMORY_TRIAGE_RUBRIC_RESET_VERSION = '0097_memory_triage_rubric_reset';

export function applyMemoryPromotedMigration(sqlite: Database): void {
  addColumns(sqlite, 'memory_facts', [{ name: 'promoted_at', ddl: 'TEXT' }]);
}

export function applyMemoryTriageRubricReset(sqlite: Database): void {
  if (!tableHasColumns(sqlite, 'org_memory_settings', ['triage_rubric'])) {
    return;
  }
  sqlite.run('UPDATE org_memory_settings SET triage_rubric = NULL');
}

const MEMORY_PROMOTION_COLUMNS = [
  'org_id',
  'agent_name',
  'fact_id',
  'status',
  'decided_at',
] as const;

export function applyMemoryPromotedBackfill(sqlite: Database): void {
  if (
    !tableHasColumns(sqlite, 'memory_facts', ['promoted_at']) ||
    !tableHasColumns(sqlite, 'memory_promotions', MEMORY_PROMOTION_COLUMNS)
  ) {
    return;
  }
  sqlite.run(`
    UPDATE memory_facts
       SET promoted_at = (
         SELECT p.decided_at
           FROM memory_promotions p
          WHERE p.org_id = memory_facts.org_id
            AND p.agent_name = memory_facts.agent_name
            AND p.fact_id = memory_facts.id
            AND p.status = 'approved'
          LIMIT 1
       )
     WHERE promoted_at IS NULL
       AND EXISTS (
         SELECT 1
           FROM memory_promotions p
          WHERE p.org_id = memory_facts.org_id
            AND p.agent_name = memory_facts.agent_name
            AND p.fact_id = memory_facts.id
            AND p.status = 'approved'
       )
  `);
}
