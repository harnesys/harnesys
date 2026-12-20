import { Database } from 'bun:sqlite';
import { describe, expect, test } from 'bun:test';
import { ISSUE_EXECUTION_ACTIVE_STATES } from '../../domain/issue/issue-execution.ts';
import {
  applyIssueExecutionUniqueMigration,
  ISSUE_EXECUTION_UNIQUE_MIGRATION_VERSION,
} from './org-migrations.issue-execution-unique.ts';
import { ORG_SQLITE_MIGRATION_VERSIONS } from './org-migrations.ts';

const ISSUE_INDEX = 'issue_executions_active_issue_unique';
const CORRELATION_INDEX = 'issue_executions_org_correlation_unique';

interface IndexRow {
  name: string;
  unique: number;
  partial: number;
}

interface ExecutionRow {
  id: string;
  state: string;
}

interface SeedExecution {
  id: string;
  issueId: string;
  state: string;
  createdAt: string;
  correlationId: string;
  runId?: string | null;
}

function legacyTable(sqlite: Database): void {
  sqlite.exec(`
    CREATE TABLE issue_executions (
      id TEXT PRIMARY KEY NOT NULL,
      org_id TEXT NOT NULL,
      issue_id TEXT NOT NULL,
      run_id TEXT,
      correlation_id TEXT NOT NULL,
      state TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    )
  `);
}

function insertExecution(sqlite: Database, seed: SeedExecution): void {
  sqlite.run(
    `INSERT INTO issue_executions
       (id, org_id, issue_id, run_id, correlation_id, state, created_at, updated_at)
     VALUES (?, 'org-1', ?, ?, ?, ?, ?, ?)`,
    [
      seed.id,
      seed.issueId,
      seed.runId ?? null,
      seed.correlationId,
      seed.state,
      seed.createdAt,
      seed.createdAt,
    ],
  );
}

function seedCard1(sqlite: Database): void {
  insertExecution(sqlite, {
    id: 'exec-old-released',
    issueId: 'card-1',
    correlationId: 'corr-old',
    state: 'released',
    createdAt: '2026-01-01T00:00:00.000Z',
  });
  insertExecution(sqlite, {
    id: 'exec-1',
    issueId: 'card-1',
    correlationId: 'corr-1',
    state: 'reserved',
    createdAt: '2026-01-02T00:00:00.000Z',
  });
  insertExecution(sqlite, {
    id: 'exec-3',
    issueId: 'card-1',
    correlationId: 'corr-3',
    state: 'handoff',
    createdAt: '2026-01-03T00:00:00.000Z',
  });
  insertExecution(sqlite, {
    id: 'exec-2',
    issueId: 'card-1',
    correlationId: 'corr-2',
    state: 'active',
    createdAt: '2026-01-04T00:00:00.000Z',
  });
  insertExecution(sqlite, {
    id: 'exec-solo',
    issueId: 'card-2',
    correlationId: 'corr-solo',
    state: 'active',
    createdAt: '2026-01-05T00:00:00.000Z',
  });
}

function rows(sqlite: Database, issueId: string): ExecutionRow[] {
  return sqlite
    .query(
      `SELECT id, state FROM issue_executions
       WHERE org_id = 'org-1' AND issue_id = ?
       ORDER BY created_at DESC, id DESC`,
    )
    .all(issueId) as ExecutionRow[];
}

function indexes(sqlite: Database): IndexRow[] {
  return sqlite.query(`PRAGMA index_list('issue_executions')`).all() as IndexRow[];
}

function indexSql(sqlite: Database, name: string): string {
  const row = sqlite
    .query(`SELECT sql FROM sqlite_master WHERE type = 'index' AND name = ?`)
    .get(name) as { sql: string } | null;
  return row?.sql ?? '';
}

function predicateStates(sql: string): string[] {
  const match = /state IN \(([^)]*)\)/i.exec(sql);
  return [...(match?.[1] ?? '').matchAll(/'([^']+)'/g)].flatMap((entry) => entry[1] ?? []);
}

function totalRows(sqlite: Database): unknown {
  return sqlite.query(`SELECT COUNT(*) AS total FROM issue_executions`).get();
}

function expectBothIndexes(sqlite: Database): void {
  expect(indexes(sqlite)).toContainEqual(
    expect.objectContaining({ name: ISSUE_INDEX, unique: 1, partial: 1 }),
  );
  expect(indexes(sqlite)).toContainEqual(
    expect.objectContaining({ name: CORRELATION_INDEX, unique: 1, partial: 1 }),
  );
}

describe('0078_issue_execution_unique', () => {
  test('is the last SQLite migration version', () => {
    expect(ISSUE_EXECUTION_UNIQUE_MIGRATION_VERSION).toBe('0078_issue_execution_unique');
    expect(ORG_SQLITE_MIGRATION_VERSIONS.at(-1)).toBe('0092_workflow_steps_pending_idempotency');
  });

  test('releases duplicate active rows and installs both unique indexes', () => {
    const sqlite = new Database(':memory:');
    try {
      legacyTable(sqlite);
      seedCard1(sqlite);

      applyIssueExecutionUniqueMigration(sqlite);

      expect(rows(sqlite, 'card-1')).toEqual([
        { id: 'exec-2', state: 'active' },
        { id: 'exec-3', state: 'released' },
        { id: 'exec-1', state: 'released' },
        { id: 'exec-old-released', state: 'released' },
      ]);
      expect(rows(sqlite, 'card-2')).toEqual([{ id: 'exec-solo', state: 'active' }]);
      expectBothIndexes(sqlite);

      expect(() =>
        insertExecution(sqlite, {
          id: 'exec-dup-issue',
          issueId: 'card-1',
          correlationId: 'corr-new',
          state: 'reserved',
          createdAt: '2026-01-06T00:00:00.000Z',
        }),
      ).toThrow(/issue_executions\.org_id, issue_executions\.issue_id/);
      expect(() =>
        insertExecution(sqlite, {
          id: 'exec-dup-correlation',
          issueId: 'card-3',
          correlationId: 'corr-2',
          state: 'active',
          createdAt: '2026-01-06T00:00:00.000Z',
        }),
      ).toThrow(/issue_executions\.org_id, issue_executions\.correlation_id/);

      insertExecution(sqlite, {
        id: 'exec-card-3',
        issueId: 'card-3',
        correlationId: 'corr-card-3',
        state: 'reserved',
        createdAt: '2026-01-06T00:00:00.000Z',
      });
      expect(rows(sqlite, 'card-3')).toEqual([{ id: 'exec-card-3', state: 'reserved' }]);

      expect(() => applyIssueExecutionUniqueMigration(sqlite)).not.toThrow();
      expect(rows(sqlite, 'card-1')).toHaveLength(4);
      expect(rows(sqlite, 'card-3')).toEqual([{ id: 'exec-card-3', state: 'reserved' }]);
      expect(totalRows(sqlite)).toEqual({ total: 6 });
    } finally {
      sqlite.close();
    }
  });

  test('keeps a running execution over a newer reservation', () => {
    const sqlite = new Database(':memory:');
    try {
      legacyTable(sqlite);
      insertExecution(sqlite, {
        id: 'exec-running',
        issueId: 'card-1',
        runId: 'run-1',
        correlationId: 'corr-running',
        state: 'active',
        createdAt: '2026-01-02T00:00:00.000Z',
      });
      insertExecution(sqlite, {
        id: 'exec-newer-reserved',
        issueId: 'card-1',
        correlationId: 'corr-reserved',
        state: 'reserved',
        createdAt: '2026-01-05T00:00:00.000Z',
      });

      applyIssueExecutionUniqueMigration(sqlite);

      expect(rows(sqlite, 'card-1')).toEqual([
        { id: 'exec-newer-reserved', state: 'released' },
        { id: 'exec-running', state: 'active' },
      ]);
      expectBothIndexes(sqlite);
    } finally {
      sqlite.close();
    }
  });

  test('releases a correlation loser across cards and installs both indexes', () => {
    const sqlite = new Database(':memory:');
    try {
      legacyTable(sqlite);
      insertExecution(sqlite, {
        id: 'exec-running',
        issueId: 'card-1',
        runId: 'run-1',
        correlationId: 'corr-shared',
        state: 'active',
        createdAt: '2026-01-02T00:00:00.000Z',
      });
      insertExecution(sqlite, {
        id: 'exec-newer-other-card',
        issueId: 'card-2',
        correlationId: 'corr-shared',
        state: 'active',
        createdAt: '2026-01-05T00:00:00.000Z',
      });

      applyIssueExecutionUniqueMigration(sqlite);

      expect(rows(sqlite, 'card-1')).toEqual([{ id: 'exec-running', state: 'active' }]);
      expect(rows(sqlite, 'card-2')).toEqual([{ id: 'exec-newer-other-card', state: 'released' }]);
      expectBothIndexes(sqlite);
      expect(() =>
        insertExecution(sqlite, {
          id: 'exec-dup-correlation',
          issueId: 'card-3',
          correlationId: 'corr-shared',
          state: 'reserved',
          createdAt: '2026-01-06T00:00:00.000Z',
        }),
      ).toThrow(/issue_executions\.org_id, issue_executions\.correlation_id/);
    } finally {
      sqlite.close();
    }
  });

  test('breaks created_at ties by id and stays idempotent', () => {
    const sqlite = new Database(':memory:');
    try {
      legacyTable(sqlite);
      insertExecution(sqlite, {
        id: 'exec-a',
        issueId: 'card-1',
        correlationId: 'corr-a',
        state: 'active',
        createdAt: '2026-01-02T00:00:00.000Z',
      });
      insertExecution(sqlite, {
        id: 'exec-b',
        issueId: 'card-1',
        correlationId: 'corr-b',
        state: 'active',
        createdAt: '2026-01-02T00:00:00.000Z',
      });

      applyIssueExecutionUniqueMigration(sqlite);
      applyIssueExecutionUniqueMigration(sqlite);

      expect(rows(sqlite, 'card-1')).toEqual([
        { id: 'exec-b', state: 'active' },
        { id: 'exec-a', state: 'released' },
      ]);
    } finally {
      sqlite.close();
    }
  });

  test('creates both indexes on an empty table and is a no-op without the table', () => {
    const sqlite = new Database(':memory:');
    try {
      expect(() => applyIssueExecutionUniqueMigration(sqlite)).not.toThrow();
      expect(indexes(sqlite)).toEqual([]);

      legacyTable(sqlite);
      applyIssueExecutionUniqueMigration(sqlite);
      applyIssueExecutionUniqueMigration(sqlite);

      expectBothIndexes(sqlite);
      expect(totalRows(sqlite)).toEqual({ total: 0 });
    } finally {
      sqlite.close();
    }
  });

  test('index predicates cover exactly the active execution states', () => {
    const sqlite = new Database(':memory:');
    try {
      legacyTable(sqlite);
      applyIssueExecutionUniqueMigration(sqlite);

      for (const name of [ISSUE_INDEX, CORRELATION_INDEX]) {
        const states = predicateStates(indexSql(sqlite, name));
        expect([...states].sort()).toEqual([...ISSUE_EXECUTION_ACTIVE_STATES].sort());
        expect(states).not.toContain('released');
      }
    } finally {
      sqlite.close();
    }
  });
});
