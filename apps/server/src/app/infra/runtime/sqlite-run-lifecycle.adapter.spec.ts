import { afterEach, describe, expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { RunCreateInput, SessionEvent } from 'harnesys';
import { HostFsLayoutPort } from '../../domain/machine/host-fs-layout.port.ts';
import type { OrgSqliteHandle } from '../org-sqlite/org-sqlite-session.ts';
import { invalidateOrgSqliteCache, openOrgSqlite } from '../org-sqlite/org-sqlite-session.ts';
import { runsTable, threadsTable } from '../org-sqlite/schema/index.ts';
import {
  sessionOfOrg,
  transactionStoreOf,
} from '../persistence/sqlite/persistence-session.fixture.ts';
import {
  captureThrown,
  type Deferred,
  deferred,
} from '../persistence/transaction/org-transaction.fixture.ts';
import { OrgTransactionStore } from '../persistence/transaction/org-transaction.store.ts';
import { PendingCheckpointStore } from './pending-checkpoint.store.ts';
import { runStoreSessionOf } from './run-append-context.ts';
import { SqliteRunEventStore } from './sqlite-run-events.adapter.ts';
import { SqliteRunLifecycleStore } from './sqlite-run-lifecycle.adapter.ts';

const ORG_ID = 'org-1';
const THREAD_ID = 'thread-1';
const AT = '2026-11-05T00:00:00.000Z';

interface AppendedEvent {
  events: SessionEvent[];
  inTransaction: boolean;
}

interface RunRowProbe {
  status: string;
  leaseEpoch: number;
  lastSeq: number;
  startThreadSeq: number;
  endThreadSeq: number | null;
  rootRunId: string | null;
}

interface Harness {
  layout: HostFsLayoutPort;
  handle: OrgSqliteHandle;
  store: OrgTransactionStore;
  events: SqliteRunEventStore;
  lifecycle: SqliteRunLifecycleStore;
  checkpoints: PendingCheckpointStore;
  appended: AppendedEvent[];
}

interface HarnessOptions {
  failAppend?: boolean;
}

let openHarness: Harness | undefined;
let home: string | undefined;

function layoutOf(directory: string): HostFsLayoutPort {
  return {
    orgDbPath: (orgId: string) => join(directory, 'orgs', orgId, 'org.db'),
    ensureOrgDir: (orgId: string) => {
      mkdirSync(join(directory, 'orgs', orgId), { recursive: true });
    },
  } as HostFsLayoutPort;
}

function harnessOf(options?: HarnessOptions): Harness {
  home = mkdtempSync(join(tmpdir(), 'harnesys-run-lifecycle-'));
  const layout = layoutOf(home);
  const handle = openOrgSqlite(layout, ORG_ID);
  handle.db
    .insert(threadsTable)
    .values({
      id: THREAD_ID,
      orgId: ORG_ID,
      title: THREAD_ID,
      createdAt: AT,
      updatedAt: AT,
    })
    .run();
  const session = sessionOfOrg(handle, ORG_ID);
  const store = transactionStoreOf(session);
  const checkpoints = new PendingCheckpointStore(ORG_ID);
  const events = new SqliteRunEventStore({
    session: runStoreSessionOf(session),
    orgId: ORG_ID,
    transactions: store,
    checkpoints,
  });
  const appended: AppendedEvent[] = [];
  const lifecycle = new SqliteRunLifecycleStore({
    session: runStoreSessionOf(session),
    orgId: ORG_ID,
    transactions: store,
    checkpoints,
    appendWithinTx: (tx, runId, threadId, pending) => {
      if (options?.failAppend === true) {
        throw new Error('append failed');
      }
      return events.appendWithinTx(tx, runId, threadId, pending);
    },
    onAppend: (_threadId, _runId, stored) => {
      appended.push({ events: stored, inTransaction: handle.sqlite.inTransaction });
    },
  });
  const harness: Harness = {
    layout,
    handle,
    store,
    events,
    lifecycle,
    checkpoints,
    appended,
  };
  openHarness = harness;
  return harness;
}

afterEach(async () => {
  if (openHarness !== undefined) {
    await openHarness.events.close();
    openHarness = undefined;
  }
  if (home !== undefined) {
    invalidateOrgSqliteCache(layoutOf(home), ORG_ID);
    rmSync(home, { recursive: true, force: true });
    home = undefined;
  }
});

describe('SqliteRunLifecycleStore unit of work', () => {
  test('create waits for the org owner and commits once', async () => {
    const harness = harnessOf();
    const started: Deferred = deferred();
    const release: Deferred = deferred();
    const holding = harness.store.runInTransaction(ORG_ID, async () => {
      started.resolve();
      await release.promise;
    });
    await started.promise;
    const created = harness.lifecycle.create(runOf('run-1'));

    await Bun.sleep(10);
    expect(harness.handle.sqlite.inTransaction).toBe(true);
    expect(runCount(harness.handle)).toBe(0);

    release.resolve();
    await holding;
    const record = await created;
    expect(record.status).toBe('queued');
    expect(record.leaseEpoch).toBe(0);
    expect(runCount(harness.handle)).toBe(1);
  });

  test('a failed append rolls the transition back', async () => {
    const harness = harnessOf({ failAppend: true });
    harness.handle.db
      .insert(runsTable)
      .values({
        runId: 'run-1',
        orgId: ORG_ID,
        threadId: THREAD_ID,
        agentName: 'alpha',
        status: 'queued',
        attempt: 1,
        leaseEpoch: 0,
        lastSeq: 0,
        createdAt: AT,
        updatedAt: AT,
      })
      .run();

    const error = await captureThrown(() =>
      harness.lifecycle.transition('run-1', 0, {
        from: 'queued',
        to: 'running',
        events: [{ type: 'user', text: 'go' }],
      }),
    );

    expect((error as Error).message).toBe('append failed');
    const row = runRow(harness.handle);
    expect(row?.status).toBe('queued');
    expect(row?.leaseEpoch).toBe(0);
    expect(row?.lastSeq).toBe(0);
    expect(eventCount(harness.handle)).toBe(0);
  });

  test('a reentrant transition joins the outer transaction and rolls back with it', async () => {
    const harness = harnessOf();
    await harness.lifecycle.create(runOf('run-1'));

    const error = await captureThrown(() =>
      harness.store.runInTransaction(ORG_ID, () =>
        harness.lifecycle
          .transition('run-1', 0, {
            from: 'queued',
            to: 'running',
            events: [{ type: 'user', text: 'go' }],
          })
          .then(() => {
            throw new Error('outer failure');
          }),
      ),
    );

    expect((error as Error).message).toBe('outer failure');
    expect(runRow(harness.handle)?.status).toBe('queued');
    expect(runRow(harness.handle)?.leaseEpoch).toBe(0);
    expect(harness.appended).toHaveLength(0);
  });

  test('a reentrant transition notifies only after the outer commit', async () => {
    const harness = harnessOf();
    await harness.lifecycle.create(runOf('run-1'));

    let emittedInside = -1;
    await harness.store.runInTransaction(ORG_ID, async () => {
      await harness.lifecycle.transition('run-1', 0, {
        from: 'queued',
        to: 'running',
        events: [{ type: 'user', text: 'go' }],
      });
      emittedInside = harness.appended.length;
    });

    expect(emittedInside).toBe(0);
    expect(harness.appended).toHaveLength(1);
    expect(harness.appended[0]?.inTransaction).toBe(false);
  });

  test('onAppend fires after the commit, never inside the transaction', async () => {
    const harness = harnessOf();
    await harness.lifecycle.create(runOf('run-1'), [{ type: 'user', text: 'hello' }]);

    expect(harness.appended).toHaveLength(1);
    expect(harness.appended[0]?.inTransaction).toBe(false);
    expect(eventCount(harness.handle)).toBe(1);
    expect(runRow(harness.handle)).toMatchObject({
      startThreadSeq: 1,
      endThreadSeq: null,
      rootRunId: 'run-1',
    });
  });

  test('claim resolves the ambient transaction, sees the row inside and commits', async () => {
    const harness = harnessOf();
    insertRun(harness.handle, 'queued');
    const inside = await harness.store.runInTransaction(ORG_ID, async () => {
      const claimed = await harness.lifecycle.claim('run-1', 'inst-1', 5000);
      const seen = await harness.lifecycle.get('run-1');
      return { claimed, seen };
    });

    expect(inside.claimed?.status).toBe('running');
    expect(inside.claimed?.leaseEpoch).toBe(1);
    expect(inside.seen?.status).toBe('running');
    expect(runRow(harness.handle)?.leaseEpoch).toBe(1);
  });

  test('claim rolls back with its ambient transaction', async () => {
    const harness = harnessOf();
    insertRun(harness.handle, 'queued');
    const error = await captureThrown(() =>
      harness.store.runInTransaction(ORG_ID, async () => {
        await harness.lifecycle.claim('run-1', 'inst-1', 5000);
        throw new Error('claim rollback');
      }),
    );

    expect((error as Error).message).toBe('claim rollback');
    expect(runRow(harness.handle)?.status).toBe('queued');
    expect(runRow(harness.handle)?.leaseEpoch).toBe(0);
  });

  test('renewLease resolves the ambient transaction and rolls back with it', async () => {
    const harness = harnessOf();
    insertRun(harness.handle, 'running', { instanceId: 'inst-1', epoch: 2, expiresAt: 1000 });
    const committed = await harness.store.runInTransaction(ORG_ID, async () => {
      const renewed = await harness.lifecycle.renewLease('run-1', 'inst-1', 7000);
      const seen = await harness.lifecycle.get('run-1');
      return { renewed, seen };
    });

    expect(committed.renewed).toBe(true);
    expect(committed.seen?.leaseExpiresAt).toBeGreaterThan(1000);
    const committedLease = committed.seen?.leaseExpiresAt;
    const error = await captureThrown(() =>
      harness.store.runInTransaction(ORG_ID, async () => {
        await harness.lifecycle.renewLease('run-1', 'inst-1', 9000);
        throw new Error('renew rollback');
      }),
    );

    expect((error as Error).message).toBe('renew rollback');
    expect((await harness.lifecycle.get('run-1'))?.leaseExpiresAt).toBe(committedLease);
  });
});

function runOf(runId: string): RunCreateInput {
  return { runId, threadId: THREAD_ID, agentId: '', agentName: 'alpha' };
}

function insertRun(
  handle: OrgSqliteHandle,
  status: string,
  lease?: { instanceId: string; epoch: number; expiresAt: number },
): void {
  handle.db
    .insert(runsTable)
    .values({
      runId: 'run-1',
      orgId: ORG_ID,
      threadId: THREAD_ID,
      agentName: 'alpha',
      status,
      attempt: 1,
      leaseInstanceId: lease?.instanceId ?? null,
      leaseExpiresAt: lease?.expiresAt ?? null,
      leaseEpoch: lease?.epoch ?? 0,
      lastSeq: 0,
      createdAt: AT,
      updatedAt: AT,
    })
    .run();
}

function runCount(handle: OrgSqliteHandle): number {
  return countOf(handle, 'SELECT COUNT(*) AS count FROM runs');
}

function eventCount(handle: OrgSqliteHandle): number {
  return countOf(handle, 'SELECT COUNT(*) AS count FROM run_events');
}

function countOf(handle: OrgSqliteHandle, sql: string): number {
  return (handle.sqlite.query(sql).get() as { count: number }).count;
}

function runRow(handle: OrgSqliteHandle): RunRowProbe | undefined {
  return handle.sqlite
    .query(
      `SELECT status, lease_epoch AS leaseEpoch, last_seq AS lastSeq,
              start_thread_seq AS startThreadSeq, end_thread_seq AS endThreadSeq,
              root_run_id AS rootRunId
       FROM runs WHERE run_id = ?`,
    )
    .get('run-1') as RunRowProbe | undefined;
}
