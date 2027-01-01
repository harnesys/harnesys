import { describe, expect, test } from 'bun:test';
import { canLockRows, conflictColumns, lockRow, orgSessionDialect, scopeByOrg } from './org-sql.ts';
import type { OrgSession } from './persistence-provider.ts';

interface QueryCall {
  readonly operation: 'where' | 'forUpdate';
  readonly column?: string;
  readonly value?: string;
}

function queryRecorder(): {
  readonly calls: QueryCall[];
  where(column: string, _operation: string, value: string): unknown;
  forUpdate(): unknown;
} {
  const calls: QueryCall[] = [];
  const query = {
    calls,
    where(column: string, _operation: string, value: string) {
      calls.push({ operation: 'where', column, value });
      return query;
    },
    forUpdate() {
      calls.push({ operation: 'forUpdate' });
      return query;
    },
  };
  return query;
}

function sessionOf(dialect: 'sqlite' | 'postgres'): OrgSession {
  return { orgId: 'org-1', dialect } as OrgSession;
}

describe('org SQL dialect helpers', () => {
  test('exposes the session dialect through the persistence owner', () => {
    expect(orgSessionDialect(sessionOf('sqlite'))).toBe('sqlite');
    expect(orgSessionDialect(sessionOf('postgres'))).toBe('postgres');
  });

  test('scopes the shared Postgres schema by org without changing SQLite queries', () => {
    const sqlite = queryRecorder();
    const postgres = queryRecorder();

    expect(scopeByOrg(sqlite, sessionOf('sqlite'), 'org-1')).toBe(sqlite);
    expect(sqlite.calls).toEqual([]);

    expect(scopeByOrg(postgres, sessionOf('postgres'), 'org-1')).toBe(postgres);
    expect(postgres.calls).toEqual([{ operation: 'where', column: 'org_id', value: 'org-1' }]);
  });

  test('keeps the logical conflict columns and adds org_id only for Postgres', () => {
    expect(conflictColumns(sessionOf('sqlite'), ['thread_id'] as const)).toEqual(['thread_id']);
    expect(conflictColumns(sessionOf('postgres'), ['thread_id'] as const)).toEqual([
      'org_id',
      'thread_id',
    ]);
  });

  test('locks rows only where the dialect supports SELECT ... FOR UPDATE', () => {
    const sqlite = queryRecorder();
    const postgres = queryRecorder();

    lockRow(sqlite, sessionOf('sqlite'));
    lockRow(postgres, sessionOf('postgres'));

    expect(sqlite.calls).toEqual([]);
    expect(postgres.calls).toEqual([{ operation: 'forUpdate' }]);
    expect(canLockRows(sessionOf('sqlite'))).toBe(false);
    expect(canLockRows(sessionOf('postgres'))).toBe(true);
  });
});
