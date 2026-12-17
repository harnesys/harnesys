import type { Database } from 'bun:sqlite';
import {
  CREATE_EVAL_BENCHES_SQL,
  CREATE_EVAL_EVENTS_SQL,
  CREATE_EVAL_PARTICIPANTS_SQL,
  CREATE_EVAL_RUNS_SQL,
} from './org-sql-eval.ts';

export const EVAL_BENCH_MIGRATION_VERSION = '0083_eval_bench';

export function applyEvalBenchMigration(sqlite: Database): void {
  sqlite.exec(CREATE_EVAL_BENCHES_SQL);
  sqlite.exec(CREATE_EVAL_PARTICIPANTS_SQL);
  sqlite.exec(CREATE_EVAL_RUNS_SQL);
  sqlite.exec(CREATE_EVAL_EVENTS_SQL);
}
