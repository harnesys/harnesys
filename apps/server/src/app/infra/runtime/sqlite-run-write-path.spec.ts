import { Database } from 'bun:sqlite';
import { afterEach, describe, expect, test } from 'bun:test';
import { drizzle } from 'drizzle-orm/bun-sqlite';
import type { PendingSessionEvent, RunCreateInput, SessionEvent } from 'harnesys';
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
import { PendingCheckpointStore } from './pending-checkpoint.store.ts';
import { runStoreSessionOf } from './run-append-context.ts';
import { SqliteRunEventStore } from './sqlite-run-events.adapter.ts';
import { SqliteRunLifecycleStore } from './sqlite-run-lifecycle.adapter.ts';

const ORG_ID = 'org-write';
const OTHER_ORG_ID = 'org-write-other';
const THREAD_ID = 'thread-write';
const OTHER_THREAD_ID = 'thread-write-other';
const AT = '2026-12-02T00:00:00.000Z';

interface Probe {
  threadId: string;
  runId: string;
  events: SessionEvent[];
  inTransaction: boolean;
}

interface Harness {
  sqlite: Database;
  transactions: OrgTransactionStore;
  lifecycle: SqliteRunLifecycleStore;
  events: SqliteRunEventStore;
  checkpoints: PendingCheckpointStore;
  otherLifecycle: SqliteRunLifecycleStore;
  otherEvents: SqliteRunEventStore;
  probes: Probe[];
}

const openHarnesses: Harness[] = [];

afterEach(async () => {
  for (const harness of openHarnesses.splice(0)) {
    await harness.events.close();
    await harness.otherEvents.close();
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
  insertThread(sqlite, THREAD_ID, ORG_ID);
  insertThread(sqlite, OTHER_THREAD_ID, OTHER_ORG_ID);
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
    sessionProvider(
      new Map([
        [ORG_ID, session],
        [OTHER_ORG_ID, session],
      ]),
    ),
    new RecordingLogger(),
  );
  const probes: Probe[] = [];
  const checkpoints = new PendingCheckpointStore(ORG_ID);
  const events = new SqliteRunEventStore({
    session: runStoreSessionOf(session),
    orgId: ORG_ID,
    transactions,
    checkpoints,
  });
  const lifecycle = lifecycleOf({
    transactions,
    session,
    orgId: ORG_ID,
    events,
    checkpoints,
    probes,
  });
  const otherCheckpoints = new PendingCheckpointStore(OTHER_ORG_ID);
  const otherEvents = new SqliteRunEventStore({
    session: runStoreSessionOf(session),
    orgId: OTHER_ORG_ID,
    transactions,
    checkpoints: otherCheckpoints,
  });
  const otherLifecycle = lifecycleOf({
    transactions,
    session,
    orgId: OTHER_ORG_ID,
    events: otherEvents,
    checkpoints: otherCheckpoints,
    probes,
  });
  const harness: Harness = {
    sqlite,
    transactions,
    lifecycle,
    events,
    checkpoints,
    otherLifecycle,
    otherEvents,
    probes,
  };
  openHarnesses.push(harness);
  return harness;
}

interface LifecycleDeps {
  transactions: OrgTransactionStore;
  session: SqliteOrgSession;
  orgId: string;
  events: SqliteRunEventStore;
  checkpoints: PendingCheckpointStore;
  probes: Probe[];
}

function lifecycleOf(deps: LifecycleDeps): SqliteRunLifecycleStore {
  return new SqliteRunLifecycleStore({
    session: runStoreSessionOf(deps.session),
    orgId: deps.orgId,
    transactions: deps.transactions,
    checkpoints: deps.checkpoints,
    appendWithinTx: (executor, runId, threadId, pending) =>
      deps.events.appendWithinTx(executor, runId, threadId, pending),
    onAppend: (threadId, runId, stored) => {
      deps.probes.push({
        threadId,
        runId,
        events: stored,
        inTransaction: deps.session.sqlite.inTransaction,
      });
    },
  });
}

function insertThread(sqlite: Database, threadId: string, orgId: string): void {
  sqlite
    .prepare(
      `INSERT INTO threads (id, org_id, title, created_at, updated_at)
       VALUES (?, ?, 'thread', ?, ?)`,
    )
    .run(threadId, orgId, AT, AT);
}

function runOf(runId: string, threadId: string = THREAD_ID): RunCreateInput {
  return { runId, threadId, agentId: '', agentName: 'alpha' };
}

function countOf(sqlite: Database, table: string, runId: string): number {
  const row = sqlite
    .prepare(`SELECT COUNT(*) AS count FROM ${table} WHERE run_id = ?`)
    .get(runId) as { count: number };
  return row.count;
}

function locatorRow(
  sqlite: Database,
  runId: string,
): { startThreadSeq: number; endThreadSeq: number | null; rootRunId: string | null } | undefined {
  return sqlite
    .prepare(
      `SELECT start_thread_seq AS startThreadSeq, end_thread_seq AS endThreadSeq,
              root_run_id AS rootRunId
       FROM runs WHERE run_id = ?`,
    )
    .get(runId) as
    | { startThreadSeq: number; endThreadSeq: number | null; rootRunId: string | null }
    | undefined;
}

function threadState(sqlite: Database, threadId: string): { seq: number; conversations: number } {
  const row = sqlite
    .prepare(
      'SELECT last_thread_seq AS seq, conversation_count AS conversations FROM threads WHERE id = ?',
    )
    .get(threadId) as { seq: number; conversations: number };
  return row;
}

describe('Kysely run write path', () => {
  test('create, transition, and append persist org-scoped rows with event fidelity', async () => {
    const harness = harnessOf();
    const created = await harness.lifecycle.create(runOf('run-1'), [
      { type: 'user', text: 'hello', clientEventId: 'client-1' },
    ]);
    expect(created).toMatchObject({ runId: 'run-1', status: 'queued', lastSeq: 1, leaseEpoch: 0 });

    const transitioned = await harness.lifecycle.transition('run-1', 0, {
      from: 'queued',
      to: 'running',
      events: [
        { type: 'run.started', attempt: 1 },
        { type: 'user', text: 'go' },
      ],
    });
    expect(transitioned).toMatchObject({ status: 'running', lastSeq: 3, leaseEpoch: 1 });

    expect(locatorRow(harness.sqlite, 'run-1')).toEqual({
      startThreadSeq: 1,
      endThreadSeq: null,
      rootRunId: 'run-1',
    });

    const stored = await harness.events.listByRun('run-1');
    expect(stored.map((event) => event.seq)).toEqual([1, 2, 3]);
    expect(stored.map((event) => event.threadSeq)).toEqual([1, 2, 3]);
    expect(harness.probes).toHaveLength(2);
    expect(harness.probes[0]?.events).toEqual([stored[0] as SessionEvent]);
    expect(harness.probes[1]?.events).toEqual(stored.slice(1));
    expect(harness.probes.every((probe) => !probe.inTransaction)).toBe(true);

    const orgScoped = harness.sqlite
      .prepare(
        `SELECT (SELECT COUNT(*) FROM runs WHERE run_id = 'run-1' AND org_id = ?) AS runs,
                (SELECT COUNT(*) FROM run_events WHERE run_id = 'run-1' AND org_id = ?) AS events`,
      )
      .get(ORG_ID, ORG_ID) as { runs: number; events: number };
    expect(orgScoped).toEqual({ runs: 1, events: 3 });
    expect(countOf(harness.sqlite, 'run_events', 'run-1')).toBe(3);
    expect(threadState(harness.sqlite, THREAD_ID)).toEqual({ seq: 3, conversations: 2 });

    expect(await harness.otherLifecycle.get('run-1')).toBeNull();
    expect(await harness.otherEvents.listByRun('run-1')).toEqual([]);
    expect(await harness.otherEvents.hasRun('run-1')).toBe(false);
  });

  test('writes create, journal start, terminal end, and spawned root locators', async () => {
    const harness = harnessOf();
    await harness.lifecycle.create(runOf('run-parent'));
    await harness.lifecycle.transition('run-parent', 0, {
      from: 'queued',
      to: 'running',
      events: [{ type: 'run.started', attempt: 1 }],
    });
    await harness.lifecycle.create({ ...runOf('run-child'), parentRunId: 'run-parent' }, [
      { type: 'user', text: 'child' },
    ]);
    await harness.lifecycle.transition('run-parent', 1, {
      from: 'running',
      to: 'completed',
      events: [{ type: 'run.completed' }],
    });
    expect(locatorRow(harness.sqlite, 'run-parent')).toEqual({
      startThreadSeq: 1,
      endThreadSeq: 3,
      rootRunId: 'run-parent',
    });
    expect(locatorRow(harness.sqlite, 'run-child')).toMatchObject({
      startThreadSeq: 2,
      rootRunId: 'run-parent',
    });
  });

  test('a rolled back create leaves no run, event, thread seq, or observer', async () => {
    const harness = harnessOf();
    let thrown: unknown;
    try {
      await harness.transactions.runInTransaction(ORG_ID, async () => {
        await harness.lifecycle.create(runOf('run-2'), [{ type: 'user', text: 'rolled' }]);
        throw new Error('rollback');
      });
    } catch (error) {
      thrown = error;
    }

    expect((thrown as Error).message).toBe('rollback');
    expect(countOf(harness.sqlite, 'runs', 'run-2')).toBe(0);
    expect(countOf(harness.sqlite, 'run_events', 'run-2')).toBe(0);
    expect(threadState(harness.sqlite, THREAD_ID)).toEqual({ seq: 0, conversations: 0 });
    expect(harness.probes).toHaveLength(0);
  });

  test('a transition joins the outer unit of work and notifies only after commit', async () => {
    const harness = harnessOf();
    await harness.lifecycle.create(runOf('run-3'));
    let observedInside = -1;
    await harness.transactions.runInTransaction(ORG_ID, async () => {
      await harness.lifecycle.transition('run-3', 0, {
        from: 'queued',
        to: 'running',
        events: [{ type: 'user', text: 'inside' }],
      });
      observedInside = harness.probes.length;
    });

    expect(observedInside).toBe(0);
    expect(harness.probes).toHaveLength(1);
    expect(harness.probes[0]?.inTransaction).toBe(false);
    expect(threadState(harness.sqlite, THREAD_ID)).toEqual({ seq: 1, conversations: 1 });
  });

  test('a second active root run on the same thread maps the unique conflict', async () => {
    const harness = harnessOf();
    await harness.lifecycle.create(runOf('run-5'));
    await expect(harness.lifecycle.create(runOf('run-6'))).rejects.toMatchObject({
      code: 'thread_busy',
      message: 'thread already has an active run',
    });
    expect(countOf(harness.sqlite, 'runs', 'run-6')).toBe(0);
  });

  test('appendForThread resolves to the rows written under the org', async () => {
    const harness = harnessOf();
    await harness.lifecycle.create(runOf('run-4'));
    const pending: PendingSessionEvent[] = [
      { type: 'user', text: 'one', clientEventId: 'client-4a' },
      {
        type: 'model.usage',
        usage: { model: 'bench', promptTokens: 1, generatedTokens: 1 },
        text: 'two',
      },
    ];
    const returned = await harness.events.appendForThread(THREAD_ID, 'run-4', pending);
    const rows = await harness.events.listByRun('run-4');
    expect(returned).toEqual(rows);
    expect(returned.map((event) => event.seq)).toEqual([1, 2]);
    expect(countOf(harness.sqlite, 'run_events', 'run-4')).toBe(2);
    expect(await harness.otherEvents.tail('run-4', 0)).toEqual([]);

    const replay = await harness.events.appendForThread(THREAD_ID, 'run-4', [
      pending[0] as PendingSessionEvent,
    ]);
    expect(replay).toEqual([returned[0] as SessionEvent]);
    expect(countOf(harness.sqlite, 'run_events', 'run-4')).toBe(2);
  });
});
