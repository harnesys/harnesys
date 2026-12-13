import { describe, expect, test } from 'bun:test';
import { ORG_SQLITE_MIGRATION_VERSIONS } from '../../org-sqlite/org-migrations.ts';
import {
  CREATE_AGENTS_SQL,
  CREATE_APPROVALS_SQL,
  CREATE_BOARD_RULES_SQL,
  CREATE_BOARD_STATUSES_SQL,
  CREATE_DEPARTMENT_MEMBERS_SQL,
  CREATE_DEPARTMENTS_SQL,
  CREATE_ISSUE_EXECUTIONS_SQL,
  CREATE_NOTIFICATIONS_SQL,
  CREATE_THREAD_MEMBERS_SQL,
  CREATE_THREAD_READ_STATES_SQL,
  CREATE_THREADS_SQL,
} from '../../org-sqlite/org-sql.ts';
import { CREATE_ACTORS_SQL } from '../../org-sqlite/org-sql-actors.ts';
import {
  CREATE_ESCALATION_EVENTS_SQL,
  CREATE_ESCALATION_POLICIES_SQL,
  CREATE_ESCALATION_SEED_STATE_SQL,
  CREATE_ESCALATION_STEPS_SQL,
} from '../../org-sqlite/org-sql-escalation.ts';
import {
  CREATE_ISSUE_ASSIGNMENTS_SQL,
  CREATE_ISSUE_BOARDS_SQL,
  CREATE_ISSUE_COMMENTS_SQL,
  CREATE_ISSUES_SQL,
  ISSUES_TABLE_BODY_SQL,
} from '../../org-sqlite/org-sql-issues.ts';
import {
  CREATE_AGENT_OWNER_BACKFILL_STATE_SQL,
  CREATE_TEAM_BOOTSTRAP_RUNS_SQL,
} from '../../org-sqlite/org-sql-owners.ts';
import { CREATE_THREAD_MESSAGE_QUEUE_SQL } from '../../org-sqlite/org-sql-thread-message-queue.ts';
import { ORG_SCHEMA_MIGRATIONS } from './postgres-migrations.ts';

const WAVE1_VERSIONS = [
  '0042_actors',
  '0043_structure',
  '0044_notifications',
  '0045_assignments',
  '0046_escalations',
  '0047_rule_targets',
  '0048_threads',
  '0049_escalation_seed_state',
  '0050_queue_mentions',
  '0051_agent_ownership',
  '0052_graph_models',
  '0053_thread_issue_titles',
  '0054_thread_kinds',
  '0055_thread_origin',
  '0056_run_thread_locators',
  '0057_drop_delta_events',
  '0059_actor_last_seen',
  '0067_issue_reliability',
  '0071_issue_start_date',
  '0072_issue_hierarchy_types',
  '0073_issue_verdict',
] as const;

const SQLITE_DDL = [
  CREATE_ACTORS_SQL,
  CREATE_DEPARTMENT_MEMBERS_SQL,
  CREATE_ISSUE_ASSIGNMENTS_SQL,
  CREATE_ESCALATION_POLICIES_SQL,
  CREATE_ESCALATION_STEPS_SQL,
  CREATE_ESCALATION_EVENTS_SQL,
  CREATE_ESCALATION_SEED_STATE_SQL,
  CREATE_THREAD_MEMBERS_SQL,
  CREATE_THREAD_READ_STATES_SQL,
  CREATE_AGENTS_SQL,
  CREATE_DEPARTMENTS_SQL,
  CREATE_ISSUE_BOARDS_SQL,
  CREATE_BOARD_STATUSES_SQL,
  CREATE_ISSUES_SQL,
  CREATE_ISSUE_COMMENTS_SQL,
  CREATE_ISSUE_EXECUTIONS_SQL,
  CREATE_BOARD_RULES_SQL,
  CREATE_APPROVALS_SQL,
  CREATE_NOTIFICATIONS_SQL,
  CREATE_THREADS_SQL,
  CREATE_THREAD_MESSAGE_QUEUE_SQL,
  CREATE_AGENT_OWNER_BACKFILL_STATE_SQL,
  CREATE_TEAM_BOOTSTRAP_RUNS_SQL,
].join('\n');

const POSTGRES_DDL = ORG_SCHEMA_MIGRATIONS.flatMap((migration) => migration.statements).join('\n');

const WAVE1_NEW_TABLES: Record<string, readonly string[]> = {
  actors: [
    'id',
    'org_id',
    'kind',
    'ref_id',
    'display_name',
    'handle',
    'avatar',
    'color',
    'status',
    'listed',
    'last_seen_at',
    'created_at',
    'updated_at',
  ],
  department_members: ['org_id', 'department_id', 'actor_id', 'role', 'is_primary', 'joined_at'],
  issue_assignments: [
    'id',
    'org_id',
    'issue_id',
    'from_actor_id',
    'to_actor_id',
    'by_actor_id',
    'reason',
    'rule_id',
    'escalation_event_id',
    'note',
    'created_at',
  ],
  escalation_policies: [
    'id',
    'org_id',
    'department_id',
    'board_id',
    'name',
    'event',
    'status_keys',
    'enabled',
    'effective_from',
    'created_at',
    'updated_at',
  ],
  escalation_steps: [
    'id',
    'org_id',
    'policy_id',
    'position',
    'after_minutes',
    'target_kind',
    'target_id',
    'action_kind',
    'action_config',
  ],
  escalation_events: [
    'id',
    'org_id',
    'policy_id',
    'policy_name',
    'step_id',
    'step_position',
    'subject_kind',
    'subject_id',
    'anchor_at',
    'state',
    'attempts',
    'action_kind',
    'target_actor_id',
    'detail',
    'last_error',
    'claimed_at',
    'finished_at',
  ],
  escalation_seed_state: ['org_id', 'seeded_at'],
  agent_owner_backfill_state: [
    'org_id',
    'status',
    'reason',
    'active_people',
    'owner_candidates',
    'updated_agents',
    'decided_at',
  ],
  team_bootstrap_runs: ['id', 'org_id', 'status', 'detail', 'created_at', 'finished_at'],
  thread_members: ['org_id', 'thread_id', 'actor_id', 'role', 'joined_at'],
  thread_read_states: ['org_id', 'thread_id', 'actor_id', 'last_seen_at', 'muted_at'],
};

const WAVE1_ADDED_COLUMNS: Record<string, readonly string[]> = {
  departments: ['kind', 'description'],
  agents: ['owner_actor_id'],
  notifications: [
    'recipient_actor_id',
    'kind',
    'source_kind',
    'source_id',
    'dedupe_key',
    'delivered_at',
  ],
  approvals: ['target_actor_id', 'decided_by_actor_id'],
  issue_comments: ['author_actor_id'],
  issues: [
    'assignee_actor_id',
    'assigned_by_actor_id',
    'assigned_at',
    'created_by_actor_id',
    'status_entered_at',
    'client_key',
    'start_date',
  ],
  issue_boards: ['department_id', 'max_runs_per_status'],
  board_statuses: ['max_runs_per_status'],
  issue_executions: ['outcome', 'verdict', 'stop_reason', 'settled_at'],
  board_rules: ['created_by_actor_id'],
  threads: ['visibility', 'dm_key'],
  thread_message_queue: ['mentioned_actor_ids'],
};

function sorted(values: readonly string[]): string[] {
  return [...values].sort((left, right) => left.localeCompare(right));
}

function isConstraintLine(line: string): boolean {
  const upper = line.toUpperCase();
  return (
    upper.startsWith('CONSTRAINT ') ||
    upper.startsWith('PRIMARY KEY') ||
    upper.startsWith('UNIQUE ') ||
    upper.startsWith('FOREIGN KEY') ||
    upper.startsWith('REFERENCES ') ||
    upper.startsWith('CHECK ')
  );
}

function columnsOfBody(body: string): Set<string> {
  const columns = new Set<string>();
  for (const rawLine of body.split('\n')) {
    const line = rawLine.trim();
    if (line.length === 0 || isConstraintLine(line)) {
      continue;
    }
    const column = line.split(/\s+/)[0];
    if (column !== undefined && !column.endsWith('(')) {
      columns.add(column);
    }
  }
  return columns;
}

function addColumn(
  tables: Map<string, Set<string>>,
  table: string | undefined,
  column: string | undefined,
): void {
  if (table === undefined || column === undefined) {
    return;
  }
  const columns = tables.get(table) ?? new Set<string>();
  columns.add(column);
  tables.set(table, columns);
}

function collectCreatedTables(sql: string, tables: Map<string, Set<string>>): void {
  const createTable = /CREATE TABLE IF NOT EXISTS\s+([a-z_]+)\s*\(([\s\S]*?)\n\)/gi;
  for (const match of sql.matchAll(createTable)) {
    const table = match[1];
    const body = match[2];
    if (table === undefined || body === undefined) {
      continue;
    }
    const columns = tables.get(table) ?? new Set<string>();
    for (const column of columnsOfBody(body)) {
      columns.add(column);
    }
    tables.set(table, columns);
  }
}

function collectAddedColumns(sql: string, tables: Map<string, Set<string>>): void {
  const addColumnSql = /ALTER TABLE\s+([a-z_]+)\s+ADD COLUMN(?:\s+IF NOT EXISTS)?\s+([a-z_]+)/gi;
  for (const match of sql.matchAll(addColumnSql)) {
    addColumn(tables, match[1], match[2]);
  }
}

function tableColumns(sql: string): Map<string, Set<string>> {
  const tables = new Map<string, Set<string>>();
  collectCreatedTables(sql, tables);
  collectAddedColumns(sql, tables);
  return tables;
}

function quotedValues(list: string): string[] {
  return [...list.matchAll(/'([^']+)'/g)].flatMap((match) => match[1] ?? []);
}

function postgresIssueTypeChecks(sql: string): string[][] {
  const check = /CONSTRAINT\s+issues_type_check\s+CHECK\s*\(\s*type\s+IN\s*\(([^)]*)\)\s*\)/gi;
  return [...sql.matchAll(check)]
    .map((match) => match[1])
    .flatMap((body) => (body === undefined ? [] : [quotedValues(body)]));
}

const SQLITE_TABLES = tableColumns(SQLITE_DDL);
const POSTGRES_TABLES = tableColumns(POSTGRES_DDL);

describe('Wave 1 SQLite/Postgres schema parity', () => {
  test('SQLite and Postgres declare the same 0042-0073 version namespace', () => {
    expect([...ORG_SQLITE_MIGRATION_VERSIONS]).toEqual([...WAVE1_VERSIONS]);

    const postgresVersions = ORG_SCHEMA_MIGRATIONS.map((migration) => migration.version);
    expect(postgresVersions).toEqual(expect.arrayContaining([...WAVE1_VERSIONS]));
    expect(new Set(postgresVersions).size).toBe(postgresVersions.length);
  });

  test('new Wave 1 tables have the same columns in both definitions', () => {
    for (const [table, expected] of Object.entries(WAVE1_NEW_TABLES)) {
      const sqlite = SQLITE_TABLES.get(table);
      const postgres = POSTGRES_TABLES.get(table);
      expect(sqlite, `SQLite table ${table}`).toBeDefined();
      expect(postgres, `Postgres table ${table}`).toBeDefined();
      expect(sorted([...(sqlite ?? [])]), `SQLite columns ${table}`).toEqual(sorted(expected));
      expect(sorted([...(postgres ?? [])]), `Postgres columns ${table}`).toEqual(sorted(expected));
    }
  });

  test('new columns on existing tables exist in both definitions', () => {
    for (const [table, expected] of Object.entries(WAVE1_ADDED_COLUMNS)) {
      const sqlite = SQLITE_TABLES.get(table);
      const postgres = POSTGRES_TABLES.get(table);
      expect(sqlite, `SQLite table ${table}`).toBeDefined();
      expect(postgres, `Postgres table ${table}`).toBeDefined();
      for (const column of expected) {
        expect(sqlite?.has(column), `SQLite ${table}.${column}`).toBe(true);
        expect(postgres?.has(column), `Postgres ${table}.${column}`).toBe(true);
      }
    }
  });

  test('Postgres issues_type_check carries the same nine values as the SQLite issues body', () => {
    const match = /CHECK\s*\(\s*type\s+IN\s*\(([^)]*)\)\s*\)/i.exec(ISSUES_TABLE_BODY_SQL);
    const sqlite = quotedValues(match?.[1] ?? '');
    const postgres = postgresIssueTypeChecks(POSTGRES_DDL);
    expect(sqlite).toHaveLength(9);
    expect(postgres).toHaveLength(2);
    for (const values of postgres) {
      expect(values).toEqual(sqlite);
    }
  });

  test('Postgres seeds user actors before the P4/P6 migrations', () => {
    for (const version of ['0045_assignments', '0047_rule_targets', '0048_threads']) {
      const migration = ORG_SCHEMA_MIGRATIONS.find((entry) => entry.version === version);
      expect(migration, version).toBeDefined();
      expect(migration?.statements[0] ?? '').toContain('INSERT INTO actors');
    }
    const actors = ORG_SCHEMA_MIGRATIONS.find((entry) => entry.version === '0042_actors');
    expect(actors?.statements.some((statement) => statement.includes('INSERT INTO actors'))).toBe(
      true,
    );
  });
});
