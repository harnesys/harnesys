import type { Database } from 'bun:sqlite';
import { addColumns, tableHasColumns } from './org-migrations.columns.ts';
import { CREATE_EVAL_RUN_TRIAL_INDEXES_SQL, EVAL_RUN_TRIAL_COLUMN_NAMES } from './org-sql-eval.ts';
import { EVAL_LAB_NEW_TABLE_SQL } from './org-sql-eval-lab.ts';

export const EVAL_LAB_MIGRATION_VERSION = '0084_eval_lab';

export function applyEvalLabMigration(sqlite: Database): void {
  for (const sql of EVAL_LAB_NEW_TABLE_SQL) {
    sqlite.exec(sql);
  }
  addColumns(sqlite, 'eval_benches', [
    { name: 'repeat_count', ddl: 'INTEGER NOT NULL DEFAULT 1' },
    { name: 'suite_snapshot_json', ddl: 'TEXT' },
    { name: 'options_json', ddl: "TEXT NOT NULL DEFAULT '{}'" },
    { name: 'budget_json', ddl: "TEXT NOT NULL DEFAULT '{}'" },
    { name: 'origin_kind', ddl: "TEXT NOT NULL DEFAULT 'user'" },
    { name: 'origin_agent_id', ddl: 'TEXT' },
    { name: 'origin_thread_id', ddl: 'TEXT' },
    { name: 'origin_run_id', ddl: 'TEXT' },
    { name: 'iteration_of_bench_id', ddl: 'TEXT' },
    { name: 'started_at', ddl: 'TEXT' },
    { name: 'deadline_at', ddl: 'TEXT' },
    { name: 'cost_cap_unverified', ddl: 'INTEGER NOT NULL DEFAULT 0' },
  ]);
  addColumns(sqlite, 'eval_participants', [{ name: 'variant_id', ddl: 'TEXT' }]);
  addColumns(sqlite, 'eval_runs', [
    { name: 'trial_id', ddl: 'TEXT' },
    { name: 'case_id', ddl: 'TEXT' },
    { name: 'repeat_index', ddl: 'INTEGER NOT NULL DEFAULT 1' },
  ]);
  addColumns(sqlite, 'eval_events', [
    { name: 'trial_id', ddl: 'TEXT' },
    { name: 'case_id', ddl: 'TEXT' },
    { name: 'repeat_index', ddl: 'INTEGER' },
  ]);
  if (tableHasColumns(sqlite, 'eval_runs', EVAL_RUN_TRIAL_COLUMN_NAMES)) {
    sqlite.exec(CREATE_EVAL_RUN_TRIAL_INDEXES_SQL);
  }
}
