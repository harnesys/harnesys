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
  CREATE_ISSUE_SCRIPT_RUNS_SQL,
  CREATE_MODEL_CONCURRENCY_LEASES_SQL,
  CREATE_NOTIFICATION_DELIVERY_QUEUE_SQL,
  CREATE_NOTIFICATION_PREFERENCES_SQL,
  CREATE_NOTIFICATIONS_SQL,
  CREATE_PUSH_SUBSCRIPTIONS_SQL,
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
  CREATE_EVAL_BENCHES_SQL,
  CREATE_EVAL_EVENTS_SQL,
  CREATE_EVAL_PARTICIPANTS_SQL,
  CREATE_EVAL_RUNS_SQL,
} from '../../org-sqlite/org-sql-eval.ts';
import {
  CREATE_EVAL_PROMOTIONS_SQL,
  CREATE_EVAL_SCORES_SQL,
  CREATE_EVAL_SUITE_VERSIONS_SQL,
  CREATE_EVAL_SUITES_SQL,
  CREATE_EVAL_TRIAL_ARTIFACTS_SQL,
  CREATE_EVAL_TRIALS_SQL,
  CREATE_EVAL_VARIANTS_SQL,
} from '../../org-sqlite/org-sql-eval-lab.ts';
import { CREATE_EVAL_SCORECARDS_SQL } from '../../org-sqlite/org-sql-eval-scorecards.ts';
import {
  CREATE_ISSUE_ASSIGNMENTS_SQL,
  CREATE_ISSUE_BOARDS_SQL,
  CREATE_ISSUE_COMMENTS_SQL,
  CREATE_ISSUES_SQL,
  ISSUES_TABLE_BODY_SQL,
} from '../../org-sqlite/org-sql-issues.ts';
import { CREATE_LLM_PROVIDERS_SQL } from '../../org-sqlite/org-sql-llm.ts';
import {
  CREATE_AGENT_OWNER_BACKFILL_STATE_SQL,
  CREATE_TEAM_BOOTSTRAP_RUNS_SQL,
} from '../../org-sqlite/org-sql-owners.ts';
import { CREATE_RUN_ADMISSION_LEASES_SQL } from '../../org-sqlite/org-sql-run-admission.ts';
import { CREATE_THREAD_MESSAGE_QUEUE_SQL } from '../../org-sqlite/org-sql-thread-message-queue.ts';
import { ORG_SCHEMA_MIGRATIONS } from './postgres-migrations.ts';
import {
  WAVE1_ADDED_COLUMNS,
  WAVE1_NEW_TABLES,
  WAVE1_VERSIONS,
} from './postgres-wave1-parity.fixtures.ts';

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
  CREATE_ISSUE_SCRIPT_RUNS_SQL,
  CREATE_BOARD_RULES_SQL,
  CREATE_APPROVALS_SQL,
  CREATE_NOTIFICATIONS_SQL,
  CREATE_THREADS_SQL,
  CREATE_THREAD_MESSAGE_QUEUE_SQL,
  CREATE_AGENT_OWNER_BACKFILL_STATE_SQL,
  CREATE_TEAM_BOOTSTRAP_RUNS_SQL,
  CREATE_RUN_ADMISSION_LEASES_SQL,
  CREATE_MODEL_CONCURRENCY_LEASES_SQL,
  CREATE_LLM_PROVIDERS_SQL,
  CREATE_NOTIFICATION_PREFERENCES_SQL,
  CREATE_PUSH_SUBSCRIPTIONS_SQL,
  CREATE_NOTIFICATION_DELIVERY_QUEUE_SQL,
  CREATE_EVAL_BENCHES_SQL,
  CREATE_EVAL_PARTICIPANTS_SQL,
  CREATE_EVAL_RUNS_SQL,
  CREATE_EVAL_EVENTS_SQL,
  CREATE_EVAL_VARIANTS_SQL,
  CREATE_EVAL_SUITES_SQL,
  CREATE_EVAL_SUITE_VERSIONS_SQL,
  CREATE_EVAL_TRIALS_SQL,
  CREATE_EVAL_SCORES_SQL,
  CREATE_EVAL_TRIAL_ARTIFACTS_SQL,
  CREATE_EVAL_PROMOTIONS_SQL,
  CREATE_EVAL_SCORECARDS_SQL,
].join('\n');

const POSTGRES_DDL = ORG_SCHEMA_MIGRATIONS.flatMap((migration) => migration.statements).join('\n');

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
  test('SQLite and Postgres declare the same 0042-0078 version namespace', () => {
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
