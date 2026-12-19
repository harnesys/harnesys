import type { Database } from 'bun:sqlite';
import { CREATE_ISSUE_SCRIPT_RUNS_SQL } from './org-sql.ts';

export const ISSUE_SCRIPTS_MIGRATION_VERSION = '0087_board_scripts';

export function applyIssueScriptsMigration(sqlite: Database): void {
  sqlite.exec(CREATE_ISSUE_SCRIPT_RUNS_SQL);
}
