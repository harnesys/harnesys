import { Database } from 'bun:sqlite';
import { afterEach, describe, expect, test } from 'bun:test';
import { drizzle } from 'drizzle-orm/bun-sqlite';
import type { RunCreateInput, Snapshot } from 'harnesys';
import {
  CREATE_RUN_EVENTS_SQL,
  CREATE_RUN_SNAPSHOTS_SQL,
  CREATE_RUNS_SQL,
  CREATE_THREADS_SQL,
} from '../org-sqlite/org-sql.ts';
import * as schema from '../org-sqlite/schema/index.ts';
import type { SqliteOrgSession } from '../persistence/persistence-provider.ts';
import type { OrgDB } from '../persistence/schema/org-db.ts';
import { createBunSqliteKysely } from '../persistence/sqlite/bun-sqlite-dialect.ts';
import {
  RecordingLogger,
  sessionProvider,
} from '../persistence/sqlite/persistence-session.fixture.ts';
import { OrgTransactionStore } from '../persistence/transaction/org-transaction.store.ts';
import { PendingCheckpointStore, pendingCheckpointOf } from './pending-checkpoint.store.ts';
import { requireRunTransactionExecutor, runStoreSessionOf } from './run-append-context.ts';
import { SqliteRunEventStore } from './sqlite-run-events.adapter.ts';
import { SqliteRunLifecycleStore } from './sqlite-run-lifecycle.adapter.ts';

const ORG_ID = 'org-checkpoints';
const THREAD_ID = 'thread-checkpoints';
const AT = '2026-12-06T00:00:00.000Z';

interface Harness {
  sqlite: Database;
  transactions: OrgTransactionStore;
  checkpoints: PendingCheckpointStore;
  lifecycle: SqliteRunLifecycleStore;
}

const openHarnesses: Harness[] = [];

afterEach(async () => {
  for (const harness of openHarnesses.splice(0)) {
    harness.sqlite.close();
  }
});

function harnessOf(): Harness {
  const sqlite = new Database(':memory:');
  sqlite.exec('PRAGMA foreign_keys = OFF');
  sqlite.exec(CREATE_THREADS_SQL);
  sqlite.exec(CREATE_RUNS_SQL);
  sqlite.exec(CREATE_RUN_EVENTS_SQL);
  sqlite.exec(CREATE_RUN_SNAPSHOTS_SQL);
  sqlite
    .prepare(
      `INSERT INTO threads (id, org_id, title, created_at, updated_at)
       VALUES (?, ?, 'thread', ?, ?)`,
    )
    .run(THREAD_ID, ORG_ID, AT, AT);
  const kysely = createBunSqliteKysely<OrgDB>(sqlite);
  const session: SqliteOrgSession = {
    orgId: ORG_ID,
    dialect: 'sqlite',
    db: drizzle(sqlite, { schema }),
    sqlite,
    kysely,
    kyselyReader: kysely,
  };
  const transactions = new OrgTransactionStore(
    sessionProvider(new Map([[ORG_ID, session]])),
    new RecordingLogger(),
  );
  const checkpoints = new PendingCheckpointStore(ORG_ID);
  const events = new SqliteRunEventStore({
    session: runStoreSessionOf(session),
    orgId: ORG_ID,
    transactions,
    checkpoints,
  });
  const lifecycle = new SqliteRunLifecycleStore({
    session: runStoreSessionOf(session),
    orgId: ORG_ID,
    transactions,
    checkpoints,
    appendWithinTx: (executor, runId, threadId, pending) =>
      events.appendWithinTx(executor, runId, threadId, pending),
  });
  const harness: Harness = { sqlite, transactions, checkpoints, lifecycle };
  openHarnesses.push(harness);
  return harness;
}

function runOf(runId: string): RunCreateInput {
  return { runId, threadId: THREAD_ID, agentId: '', agentName: 'alpha' };
}

function snapshotOf(runId: string, engSeq: number): Snapshot {
  return {
    sessionId: THREAD_ID,
    runId,
    definitionHash: 'h',
    planHash: 'p',
    sequence: engSeq,
    status: 'running',
    runtimeVersion: '0.3.0',
    initialInput: null,
    state: { messages: [] },
    cursor: { nodes: {} },
  };
}

function snapshotCount(sqlite: Database, runId: string): number {
  const row = sqlite
    .prepare('SELECT COUNT(*) AS count FROM run_snapshots WHERE run_id = ?')
    .get(runId) as { count: number };
  return row.count;
}

function register(checkpoints: PendingCheckpointStore, runId: string, engSeq: number): void {
  checkpoints.register(pendingCheckpointOf(THREAD_ID, snapshotOf(runId, engSeq), []));
}

describe('run lifecycle checkpoints', () => {
  test('create does not write the pending checkpoint', async () => {
    const harness = harnessOf();
    register(harness.checkpoints, 'run-1', 1);

    await harness.lifecycle.create(runOf('run-1'));

    expect(snapshotCount(harness.sqlite, 'run-1')).toBe(0);
    expect(harness.checkpoints.pendingOf('run-1')?.engSeq).toBe(1);
  });

  test('a needs_input transition flushes the pending checkpoint in the same transaction', async () => {
    const harness = harnessOf();
    await harness.lifecycle.create(runOf('run-1'));
    await harness.lifecycle.transition('run-1', 0, { from: 'queued', to: 'running' });
    register(harness.checkpoints, 'run-1', 2);

    await harness.lifecycle.transition('run-1', 1, {
      from: 'running',
      to: 'needs_input',
      interruptId: 'ask-1',
      events: [{ type: 'ask', askId: 'ask-1', schema: {}, source: 'permission' }],
    });

    expect(snapshotCount(harness.sqlite, 'run-1')).toBe(1);
    expect(harness.checkpoints.pendingOf('run-1')).toBeUndefined();
  });

  test('a failed park transition restores the pending checkpoint and rolls back the run', async () => {
    const harness = harnessOf();
    await harness.lifecycle.create(runOf('run-1'));
    await harness.lifecycle.transition('run-1', 0, { from: 'queued', to: 'running' });
    harness.sqlite.exec('DROP TABLE run_snapshots');
    register(harness.checkpoints, 'run-1', 2);

    await expect(
      harness.lifecycle.transition('run-1', 1, {
        from: 'running',
        to: 'needs_input',
        interruptId: 'ask-1',
        events: [{ type: 'ask', askId: 'ask-1', schema: {}, source: 'permission' }],
      }),
    ).rejects.toThrow();

    expect(harness.checkpoints.pendingOf('run-1')?.engSeq).toBe(2);
    expect((await harness.lifecycle.get('run-1'))?.status).toBe('running');
  });

  test('a reentrant park transition keeps the checkpoint when the outer transaction rolls back', async () => {
    const harness = harnessOf();
    await harness.lifecycle.create(runOf('run-1'));
    await harness.lifecycle.transition('run-1', 0, { from: 'queued', to: 'running' });
    register(harness.checkpoints, 'run-1', 2);

    await expect(
      harness.transactions.runInTransaction(ORG_ID, async () => {
        await harness.lifecycle.transition('run-1', 1, {
          from: 'running',
          to: 'needs_input',
          interruptId: 'ask-1',
          events: [{ type: 'ask', askId: 'ask-1', schema: {}, source: 'permission' }],
        });
        throw new Error('outer rollback');
      }),
    ).rejects.toThrow('outer rollback');

    expect(snapshotCount(harness.sqlite, 'run-1')).toBe(0);
    expect(harness.checkpoints.pendingOf('run-1')?.engSeq).toBe(2);
    expect((await harness.lifecycle.get('run-1'))?.status).toBe('running');
  });

  test('a terminal transition deletes the snapshot and drops the pending checkpoint', async () => {
    const harness = harnessOf();
    await harness.lifecycle.create(runOf('run-1'));
    await harness.lifecycle.transition('run-1', 0, { from: 'queued', to: 'running' });
    await harness.transactions.runInTransaction(ORG_ID, async () => {
      await harness.checkpoints.upsert(
        requireRunTransactionExecutor(ORG_ID),
        pendingCheckpointOf(THREAD_ID, snapshotOf('run-1', 2), []),
      );
    });
    register(harness.checkpoints, 'run-1', 3);

    await harness.lifecycle.transition('run-1', 1, {
      from: 'running',
      to: 'failed',
      events: [{ type: 'run.failed', message: 'boom' }],
    });

    expect(snapshotCount(harness.sqlite, 'run-1')).toBe(0);
    expect(harness.checkpoints.pendingOf('run-1')).toBeUndefined();
  });

  test('a failed child transition keeps its snapshot for a later retry', async () => {
    const harness = harnessOf();
    await harness.lifecycle.create({ ...runOf('child-1'), parentRunId: 'run-parent' });
    await harness.lifecycle.transition('child-1', 0, { from: 'queued', to: 'running' });
    await harness.transactions.runInTransaction(ORG_ID, async () => {
      await harness.checkpoints.upsert(
        requireRunTransactionExecutor(ORG_ID),
        pendingCheckpointOf(THREAD_ID, snapshotOf('child-1', 2), []),
      );
    });

    await harness.lifecycle.transition('child-1', 1, {
      from: 'running',
      to: 'failed',
      events: [{ type: 'run.failed', message: 'boom' }],
    });

    expect(snapshotCount(harness.sqlite, 'child-1')).toBe(1);
    expect(harness.checkpoints.pendingOf('child-1')).toBeUndefined();
  });
});
