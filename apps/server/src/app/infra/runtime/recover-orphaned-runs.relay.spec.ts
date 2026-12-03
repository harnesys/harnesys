import { Database } from 'bun:sqlite';
import { expect, test } from 'bun:test';
import { Logger } from '@harnesys/brix';
import type { RunRecord } from 'harnesys';
import { InMemoryRunEventStore, InMemoryRunLifecycleStore } from 'harnesys';
import { CREATE_RUN_SNAPSHOTS_SQL } from '../org-sqlite/org-sql.ts';
import { CREATE_EVENT_CLAIMS_SQL } from '../org-sqlite/org-sql-fleet.ts';
import { CREATE_RUNS_SQL } from '../org-sqlite/org-sql-run-org.ts';
import type { OrgDB } from '../persistence/schema/org-db.ts';
import { createBunSqliteKysely } from '../persistence/sqlite/bun-sqlite-dialect.ts';
import { recoverOrphanedRuns } from './recover-orphaned-runs.ts';
import { runStoreSessionOf } from './run-append-context.ts';

const ORG_ID = 'org-recovery-relay';

class CapturingLogger extends Logger {
  readonly infos: Array<{ obj: Record<string, unknown>; msg: string }> = [];
  readonly warnings: Array<{ obj: Record<string, unknown>; msg: string }> = [];

  child(): Logger {
    return this;
  }

  info(obj: Record<string, unknown>, msg: string): void {
    this.infos.push({ obj, msg });
  }

  debug(): void {}

  warn(obj: Record<string, unknown>, msg: string): void {
    this.warnings.push({ obj, msg });
  }

  error(): void {}
}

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
  const kysely = createBunSqliteKysely<OrgDB>(sqlite);
  const session = runStoreSessionOf({
    orgId: ORG_ID,
    dialect: 'sqlite',
    kysely,
    kyselyReader: kysely,
    sqlite,
  });
  const lifecycle = new InMemoryRunLifecycleStore(new InMemoryRunEventStore());
  const logger = new CapturingLogger();
  const seed = (rec: RunRecord): void => {
    lifecycle.runs.set(rec.runId, { ...rec });
    void kysely
      .insertInto('runs')
      .values({
        org_id: ORG_ID,
        run_id: rec.runId,
        thread_id: rec.threadId,
        agent_id: null,
        agent_name: rec.agentName ?? 'agent',
        status: rec.status,
        parent_run_id: rec.parentRunId ?? null,
        attempt: rec.attempt,
        lease_instance_id: rec.leaseInstanceId ?? null,
        lease_expires_at: rec.leaseExpiresAt ?? null,
        lease_epoch: rec.leaseEpoch,
        last_seq: rec.lastSeq,
        created_at: rec.createdAt,
        updated_at: rec.updatedAt,
      })
      .execute();
  };
  const recover = () =>
    recoverOrphanedRuns({
      session,
      orgId: ORG_ID,
      lifecycle,
      logger,
      enqueueReport: async () => {},
    });
  return { lifecycle, logger, seed, recover, close: () => sqlite.close() };
}

test('requeues a running relay-leased parent with no worker claim, idempotently', async () => {
  const { lifecycle, logger, seed, recover, close } = setup();
  try {
    seed(
      record({
        runId: 'run-relay',
        threadId: 'thread-relay',
        leaseInstanceId: 'relay-local-machine',
        leaseExpiresAt: Date.now() + 15_000,
        leaseEpoch: 6,
      }),
    );

    expect(await recover()).toBe(1);

    const after = lifecycle.runs.get('run-relay');
    expect(after?.status).toBe('queued');
    expect(after?.leaseInstanceId).toBeUndefined();
    expect(
      logger.infos.some(
        (entry) => entry.msg === 'orphaned run requeued' && entry.obj.runId === 'run-relay',
      ),
    ).toBe(true);

    expect(await recover()).toBe(0);
    expect(lifecycle.runs.get('run-relay')?.status).toBe('queued');
  } finally {
    close();
  }
});

test('logs a recovery failure with the run id and reason', async () => {
  const { lifecycle, logger, seed, recover, close } = setup();
  try {
    seed(record({ runId: 'run-broken', threadId: 'thread-broken' }));
    lifecycle.transition = async () => {
      throw new Error('disk on fire');
    };

    expect(await recover()).toBe(0);

    expect(
      logger.warnings.some(
        (entry) =>
          entry.msg === 'orphaned run recovery failed' &&
          entry.obj.runId === 'run-broken' &&
          String(entry.obj.reason).includes('disk on fire'),
      ),
    ).toBe(true);
  } finally {
    close();
  }
});
