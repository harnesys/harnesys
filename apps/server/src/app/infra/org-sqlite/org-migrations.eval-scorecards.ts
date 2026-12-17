import type { Database } from 'bun:sqlite';
import { addColumns } from './org-migrations.columns.ts';
import { EVAL_SCORECARDS_NEW_TABLE_SQL } from './org-sql-eval-scorecards.ts';

export const EVAL_SCORECARDS_MIGRATION_VERSION = '0085_eval_scorecards';

export function applyEvalScorecardsMigration(sqlite: Database): void {
  for (const sql of EVAL_SCORECARDS_NEW_TABLE_SQL) {
    sqlite.exec(sql);
  }
  addColumns(sqlite, 'eval_participants', [
    { name: 'model', ddl: 'TEXT' },
    { name: 'effort', ddl: 'TEXT' },
    { name: 'variant', ddl: 'TEXT' },
  ]);
}
