import { Database } from 'bun:sqlite';
import { afterEach, describe, expect, test } from 'bun:test';
import type { OrgSession } from './persistence-provider.ts';
import { runEventStoreCapabilities } from './run-event-store.capabilities.ts';

const opened: Database[] = [];

function sqliteSession(): OrgSession {
  const sqlite = new Database(':memory:');
  opened.push(sqlite);
  sqlite.exec(
    'CREATE TABLE runs (org_id TEXT NOT NULL, run_id TEXT NOT NULL, last_seq INTEGER NOT NULL)',
  );
  return { orgId: 'org-1', dialect: 'sqlite', sqlite } as OrgSession;
}

afterEach(() => {
  for (const sqlite of opened.splice(0)) {
    sqlite.close();
  }
});

describe('run event store capabilities', () => {
  test('SQLite flushes one timer batch and reads the current run sequence', () => {
    const session = sqliteSession();
    const capabilities = runEventStoreCapabilities(session, 'org-1');
    session.sqlite
      ?.query('INSERT INTO runs (org_id, run_id, last_seq) VALUES (?, ?, ?)')
      .run('org-1', 'run-1', 7);

    expect(capabilities.commit).toEqual({
      scheduling: { kind: 'timer', delayMs: 4 },
      maxConcurrentFlushes: 1,
      batchWrites: false,
    });
    expect(capabilities.lastSeq('run-1')).toBe(7);
  });

  test('Postgres uses immediate parallel lanes and has no synchronous sequence reader', () => {
    const capabilities = runEventStoreCapabilities(
      { orgId: 'org-1', dialect: 'postgres' } as OrgSession,
      'org-1',
    );

    expect(capabilities.commit).toEqual({
      scheduling: { kind: 'immediate' },
      maxConcurrentFlushes: 6,
      batchWrites: true,
    });
    expect(() => capabilities.lastSeq('run-1')).toThrow(
      expect.objectContaining({ code: 'run_event_seq_unavailable' }),
    );
  });
});
