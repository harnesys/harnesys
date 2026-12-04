import type { Database } from 'bun:sqlite';
import { CREATE_ESCALATION_SEED_STATE_SQL } from './org-sql-escalation.ts';

export const ESCALATION_SEED_STATE_MIGRATION_VERSION = '0049_escalation_seed_state';

export function applyEscalationSeedStateMigration(sqlite: Database): void {
  sqlite.exec(CREATE_ESCALATION_SEED_STATE_SQL);
}
