import type { Database } from 'bun:sqlite';
import { addColumns } from './org-migrations.columns.ts';

export const EVAL_PARTICIPANT_RUNNER_OPTIONS_MIGRATION_VERSION =
  '0086_eval_participant_runner_options';

export function applyEvalParticipantRunnerOptionsMigration(sqlite: Database): void {
  addColumns(sqlite, 'eval_participants', [
    { name: 'model', ddl: 'TEXT' },
    { name: 'effort', ddl: 'TEXT' },
    { name: 'variant', ddl: 'TEXT' },
  ]);
}
