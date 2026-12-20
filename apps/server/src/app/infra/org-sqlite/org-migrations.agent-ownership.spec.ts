import { Database } from 'bun:sqlite';
import { describe, expect, test } from 'bun:test';
import { applyAgentOwnershipMigration } from './org-migrations.agent-ownership.ts';
import { ORG_SQLITE_MIGRATION_VERSIONS } from './org-migrations.ts';

function columns(sqlite: Database, table: string): string[] {
  return (sqlite.query(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>).map(
    (row) => row.name,
  );
}

describe('0051_agent_ownership', () => {
  test('is the last SQLite migration version', () => {
    expect(ORG_SQLITE_MIGRATION_VERSIONS.at(-1)).toBe('0092_workflow_steps_pending_idempotency');
  });

  test('creates the owner backfill state and team bootstrap tables', () => {
    const sqlite = new Database(':memory:');
    try {
      applyAgentOwnershipMigration(sqlite);
      applyAgentOwnershipMigration(sqlite);
      expect(columns(sqlite, 'agent_owner_backfill_state')).toEqual([
        'org_id',
        'status',
        'reason',
        'active_people',
        'owner_candidates',
        'updated_agents',
        'decided_at',
      ]);
      expect(columns(sqlite, 'team_bootstrap_runs')).toEqual([
        'id',
        'org_id',
        'status',
        'detail',
        'created_at',
        'finished_at',
      ]);
    } finally {
      sqlite.close();
    }
  });
});
