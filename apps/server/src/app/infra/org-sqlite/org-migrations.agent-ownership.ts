import type { Database } from 'bun:sqlite';
import {
  CREATE_AGENT_OWNER_BACKFILL_STATE_SQL,
  CREATE_TEAM_BOOTSTRAP_RUNS_SQL,
} from './org-sql-owners.ts';

export const AGENT_OWNERSHIP_MIGRATION_VERSION = '0051_agent_ownership';

export function applyAgentOwnershipMigration(sqlite: Database): void {
  sqlite.exec(CREATE_AGENT_OWNER_BACKFILL_STATE_SQL);
  sqlite.exec(CREATE_TEAM_BOOTSTRAP_RUNS_SQL);
}
