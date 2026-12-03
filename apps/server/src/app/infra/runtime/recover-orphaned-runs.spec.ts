import { Database } from 'bun:sqlite';
import { describe, expect, test } from 'bun:test';
import { and, eq, isNull } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/bun-sqlite';
import type { RunRecord } from 'harnesys';
import { InMemoryRunEventStore, InMemoryRunLifecycleStore } from 'harnesys';
import {
  CREATE_RUN_EVENTS_SQL,
  CREATE_RUN_SNAPSHOTS_SQL,
  CREATE_RUNS_SQL,
  CREATE_THREAD_MESSAGE_QUEUE_SQL,
} from '../org-sqlite/org-sql.ts';
import { CREATE_EVENT_CLAIMS_SQL } from '../org-sqlite/org-sql-fleet.ts';
import * as schema from '../org-sqlite/schema/index.ts';
import {
  eventClaimsTable,
  runSnapshotsTable,
  runsTable,
  threadMessageQueueTable,
} from '../org-sqlite/schema/index.ts';
import { enqueueThreadMessage } from '../org-sqlite/thread-message-queue.store.ts';
import type { OrgSession } from '../persistence/persistence-provider.ts';
import type { OrgDB } from '../persistence/schema/org-db.ts';
import { createBunSqliteKysely } from '../persistence/sqlite/bun-sqlite-dialect.ts';
import {
  RecordingLogger,
  sessionProvider,
} from '../persistence/sqlite/persistence-session.fixture.ts';
import { OrgTransactionStore } from '../persistence/transaction/org-transaction.store.ts';
import { recoverOrphanedRuns } from './recover-orphaned-runs.ts';
import { runStoreSessionOf } from './run-append-context.ts';

const ORG_ID = 'org-recover';
const OTHER_ORG_ID = 'org-recover-other';

function record(patch: Partial<RunRecord> & { runId: string; threadId: string }): RunRecord {
  const now = new Date().toISOString();
  return {
    status: 'running',
    attempt: 1,
    leaseEpoch: 1,
    lastSeq: 0,
    createdAt: now,
    updatedAt: now,
    agentId: 'agent-1',
    ...patch,
  };
}

function setup() {
  const sqlite = new Database(':memory:');
  sqlite.exec(CREATE_RUNS_SQL);
  sqlite.exec(CREATE_RUN_SNAPSHOTS_SQL);
  sqlite.exec(CREATE_EVENT_CLAIMS_SQL);
  sqlite.exec(CREATE_THREAD_MESSAGE_QUEUE_SQL);
  sqlite.exec(CREATE_RUN_EVENTS_SQL);
  const db = drizzle(sqlite, { schema });
  const kysely = createBunSqliteKysely<OrgDB>(sqlite);
  const orgSession: OrgSession = {
    orgId: ORG_ID,
    dialect: 'sqlite',
    db,
    sqlite,
    kysely,
    kyselyReader: kysely,
  };
  const session = runStoreSessionOf(orgSession);
  const persistence = sessionProvider(new Map([[ORG_ID, orgSession]]));
  const transactions = new OrgTransactionStore(persistence, new RecordingLogger());
  const lifecycle = new InMemoryRunLifecycleStore(new InMemoryRunEventStore());
  const seed = (rec: RunRecord, orgId = ORG_ID): void => {
    lifecycle.runs.set(rec.runId, { ...rec });
    db.insert(runsTable)
      .values({
        runId: rec.runId,
        orgId,
        threadId: rec.threadId,
        agentName: rec.agentName ?? 'agent',
        status: rec.status,
        parentRunId: rec.parentRunId,
        attempt: rec.attempt,
        leaseEpoch: rec.leaseEpoch,
        lastSeq: rec.lastSeq,
        createdAt: rec.createdAt,
        updatedAt: rec.updatedAt,
      })
      .run();
  };
  const queuedReports = () =>
    db
      .select()
      .from(threadMessageQueueTable)
      .where(isNull(threadMessageQueueTable.deliveredAt))
      .all();
  const recover = (orgId = ORG_ID) =>
    recoverOrphanedRuns({
      session,
      orgId,
      lifecycle,
      enqueueReport: async (input) => {
        await enqueueThreadMessage(transactions, persistence, orgId, input);
      },
    });
  return { db, lifecycle, seed, queuedReports, recover, close: () => sqlite.close() };
}

function snapshotRow(runId: string): {
  runId: string;
  sessionId: string;
  snapshot: string;
  status: string;
  runtimeVersion: string;
  updatedAt: number;
} {
  return {
    runId,
    sessionId: 'session-1',
    snapshot: '{}',
    status: 'running',
    runtimeVersion: '0.3.0',
    updatedAt: Date.now(),
  };
}

describe('recoverOrphanedRuns', () => {
  test('resumes orphaned run tree', async () => {
    const { db, lifecycle, seed, queuedReports, recover, close } = setup();
    try {
      const root = record({ runId: 'run-root', threadId: 'thread-1', attempt: 2 });
      const runningChild = record({
        runId: 'run-child-1',
        threadId: 'thread-1',
        parentRunId: 'run-root',
        agentId: 'agent-2',
        agentName: 'Researcher',
      });
      const completedChild = record({
        runId: 'run-child-2',
        threadId: 'thread-1',
        parentRunId: 'run-root',
        status: 'completed',
      });
      seed(root);
      seed(runningChild);
      seed(completedChild);
      db.insert(runSnapshotsTable)
        .values({ ...snapshotRow('run-child-2'), orgId: ORG_ID })
        .run();

      const resumed = await recover();

      expect(resumed).toBe(1);
      const rootAfter = lifecycle.runs.get('run-root');
      const childAfter = lifecycle.runs.get('run-child-1');
      const doneChild = lifecycle.runs.get('run-child-2');
      expect(rootAfter?.status).toBe('queued');
      expect(rootAfter?.attempt).toBe(3);
      expect(childAfter?.status).toBe('failed');
      expect(doneChild?.status).toBe('completed');
      const snapshots = db
        .select({ runId: runSnapshotsTable.runId })
        .from(runSnapshotsTable)
        .where(eq(runSnapshotsTable.runId, 'run-child-2'))
        .all();
      expect(snapshots).toHaveLength(0);

      const reports = queuedReports();
      expect(reports).toHaveLength(1);
      expect(reports[0]).toMatchObject({
        threadId: 'thread-1',
        targetAgentId: 'agent-1',
        origin: 'background-agent',
        clientEventId: 'bg-report:run-child-1',
      });
      expect(reports[0]?.text).toContain('`restart_orphaned`: superseded by respawn');
      expect(reports[0]?.text).toContain(
        '<event kind="background" source="Researcher" code="run-child-1" status="failed"',
      );
      expect(reports[0]?.text).not.toContain('agents_status');
    } finally {
      close();
    }
  });

  test('fails orphan superseded by newer run', async () => {
    const { lifecycle, seed, recover, close } = setup();
    try {
      const root = record({
        runId: 'run-root',
        threadId: 'thread-1',
        createdAt: '2026-01-01T00:00:00.000Z',
      });
      seed(root);
      lifecycle.runs.set(
        'run-new',
        record({
          runId: 'run-new',
          threadId: 'thread-1',
          status: 'queued',
          createdAt: '2026-01-02T00:00:00.000Z',
        }),
      );

      const resumed = await recover();

      expect(resumed).toBe(0);
      expect(lifecycle.runs.get('run-root')?.status).toBe('failed');
    } finally {
      close();
    }
  });

  test('superseded path reports every non-terminal child with a deterministic event id', async () => {
    const { db, lifecycle, seed, queuedReports, recover, close } = setup();
    try {
      const root = record({
        runId: 'run-root',
        threadId: 'thread-1',
        agentId: 'parent-agent',
        createdAt: '2026-01-01T00:00:00.000Z',
      });
      const runningChild = record({
        runId: 'run-child-1',
        threadId: 'thread-1',
        parentRunId: 'run-root',
        agentId: 'agent-2',
      });
      const waitingChild = record({
        runId: 'run-child-2',
        threadId: 'thread-1',
        parentRunId: 'run-root',
        status: 'waiting',
        agentId: 'agent-3',
      });
      const settledChild = record({
        runId: 'run-child-3',
        threadId: 'thread-1',
        parentRunId: 'run-root',
        status: 'completed',
        agentId: 'agent-4',
      });
      seed(root);
      seed(runningChild);
      seed(waitingChild);
      seed(settledChild);
      lifecycle.runs.set(
        'run-new',
        record({
          runId: 'run-new',
          threadId: 'thread-1',
          status: 'queued',
          createdAt: '2026-01-02T00:00:00.000Z',
        }),
      );

      const resumed = await recover();

      expect(resumed).toBe(0);
      expect(lifecycle.runs.get('run-child-1')?.status).toBe('failed');
      expect(lifecycle.runs.get('run-child-2')?.status).toBe('failed');
      expect(lifecycle.runs.get('run-child-3')?.status).toBe('completed');
      const reports = db
        .select()
        .from(threadMessageQueueTable)
        .where(and(eq(threadMessageQueueTable.threadId, 'thread-1')))
        .all();
      expect(reports.map((row) => row.clientEventId).sort()).toEqual([
        'bg-report:run-child-1',
        'bg-report:run-child-2',
      ]);
      expect(new Set(reports.map((row) => row.targetAgentId))).toEqual(new Set(['parent-agent']));
      const childReport = reports.find((row) => row.clientEventId === 'bg-report:run-child-1');
      expect(childReport?.text).toContain('`restart_orphaned`: superseded by newer run');
      expect(childReport?.text).toContain('<event kind="background"');

      await recover();
      expect(queuedReports()).toHaveLength(2);
    } finally {
      close();
    }
  });

  test('fails non-terminal children whose parent is terminal or missing', async () => {
    const { lifecycle, seed, queuedReports, recover, close } = setup();
    try {
      const terminalParent = record({
        runId: 'run-done',
        threadId: 'thread-1',
        status: 'completed',
        agentId: 'parent-agent',
      });
      const runningChild = record({
        runId: 'run-child-1',
        threadId: 'thread-1',
        parentRunId: 'run-done',
        agentName: 'Researcher',
      });
      const missingParentChild = record({
        runId: 'run-child-2',
        threadId: 'thread-1',
        parentRunId: 'run-gone',
      });
      seed(terminalParent);
      seed(runningChild);
      seed(missingParentChild);

      expect(await recover()).toBe(0);
      expect(['run-child-1', 'run-child-2'].map((id) => lifecycle.runs.get(id)?.status)).toEqual([
        'failed',
        'failed',
      ]);
      const reports = queuedReports();
      expect(reports).toHaveLength(1);
      expect(reports[0]?.clientEventId).toBe('bg-report:run-child-1');
      expect(reports[0]?.text).toContain('`restart_orphaned`: parent run is terminal');
    } finally {
      close();
    }
  });

  test('another org claim cannot suppress recovery and another org run is untouched', async () => {
    const { db, lifecycle, seed, recover, close } = setup();
    try {
      const orgRun = record({ runId: 'run-org', threadId: 'thread-org' });
      const foreignRun = record({ runId: 'run-foreign', threadId: 'thread-foreign' });
      seed(orgRun, ORG_ID);
      seed(foreignRun, OTHER_ORG_ID);
      db.insert(eventClaimsTable)
        .values({
          runId: orgRun.runId,
          orgId: OTHER_ORG_ID,
          nodeId: 'node-foreign',
          leaseEpoch: 1,
          leaseUntil: new Date(Date.now() + 60_000).toISOString(),
          token: 'foreign-token',
          doneAt: null,
        })
        .run();

      const resumed = await recover(ORG_ID);

      expect(resumed).toBe(1);
      expect(lifecycle.runs.get(orgRun.runId)?.status).toBe('queued');
      expect(lifecycle.runs.get(foreignRun.runId)?.status).toBe('running');
    } finally {
      close();
    }
  });
});
