import { Database } from 'bun:sqlite';
import { expect, test } from 'bun:test';
import { Logger } from '@harnesys/brix';
import type { RunRecord } from 'harnesys';
import { InMemoryRunEventStore, InMemoryRunLifecycleStore } from 'harnesys';
import {
  bindOrgTransactions,
  unbindOrgTransactions,
} from '../../domain/persistence/transaction-context.ts';
import { CREATE_RUN_SNAPSHOTS_SQL } from '../org-sqlite/org-sql.ts';
import { CREATE_EVENT_CLAIMS_SQL } from '../org-sqlite/org-sql-fleet.ts';
import { CREATE_RUNS_SQL } from '../org-sqlite/org-sql-run-org.ts';
import type { OrgDB } from '../persistence/schema/org-db.ts';
import { createBunSqliteKysely } from '../persistence/sqlite/bun-sqlite-dialect.ts';
import { transactionStoreOf } from '../persistence/sqlite/persistence-session.fixture.ts';
import { recoverOrphanedRuns } from './recover-orphaned-runs.ts';
import { requireRunTransactionExecutor, runStoreSessionOf } from './run-append-context.ts';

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
  const orgSession = {
    orgId: ORG_ID,
    dialect: 'sqlite' as const,
    kysely,
    kyselyReader: kysely,
    sqlite,
  };
  const session = runStoreSessionOf(orgSession);
  const lifecycle = new InMemoryRunLifecycleStore(new InMemoryRunEventStore());
  const logger = new CapturingLogger();
  const transactions = transactionStoreOf(orgSession, logger);
  bindOrgTransactions(transactions);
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
  return {
    lifecycle,
    logger,
    seed,
    recover,
    session,
    transactions,
    close: () => {
      unbindOrgTransactions();
      sqlite.close();
    },
  };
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

test('reads rows held by an ambient transaction and leaves nothing after rollback', async () => {
  const { lifecycle, recover, session, transactions, close } = setup();
  try {
    const now = new Date().toISOString();
    lifecycle.runs.set('run-tx', record({ runId: 'run-tx', threadId: 'thread-tx' }));
    let seen = 0;
    await expect(
      transactions.runInTransaction(ORG_ID, async () => {
        await requireRunTransactionExecutor(ORG_ID)
          .insertInto('runs')
          .values({
            org_id: ORG_ID,
            run_id: 'run-tx',
            thread_id: 'thread-tx',
            agent_id: null,
            agent_name: 'agent',
            status: 'running',
            parent_run_id: null,
            attempt: 1,
            lease_instance_id: null,
            lease_expires_at: null,
            lease_epoch: 1,
            last_seq: 0,
            created_at: now,
            updated_at: now,
          })
          .execute();
        seen = await recover();
        throw new Error('rollback');
      }),
    ).rejects.toThrow('rollback');
    expect(seen).toBe(1);
    const after = await session.kysely
      .selectFrom('runs')
      .select('run_id')
      .where('run_id', '=', 'run-tx')
      .executeTakeFirst();
    expect(after).toBeUndefined();
    expect(await recover()).toBe(0);
  } finally {
    close();
  }
});

test('fails children of a parked parent but leaves a claimed running parent child alive', async () => {
  const { lifecycle, seed, recover, session, close } = setup();
  try {
    seed(record({ runId: 'run-parked', threadId: 'thread-1', status: 'needs_input' }));
    seed(record({ runId: 'run-parked-child', threadId: 'thread-1', parentRunId: 'run-parked' }));
    seed(record({ runId: 'run-live', threadId: 'thread-2' }));
    seed(record({ runId: 'run-live-child', threadId: 'thread-2', parentRunId: 'run-live' }));
    await session.kysely
      .insertInto('event_claims')
      .values({
        run_id: 'run-live',
        org_id: ORG_ID,
        node_id: 'node-live',
        lease_epoch: 1,
        lease_until: new Date(Date.now() + 60_000).toISOString(),
        token: 'live-token',
        done_at: null,
      })
      .execute();

    expect(await recover()).toBe(0);

    expect(lifecycle.runs.get('run-parked')?.status).toBe('needs_input');
    expect(lifecycle.runs.get('run-parked-child')?.status).toBe('failed');
    expect(lifecycle.runs.get('run-live')?.status).toBe('running');
    expect(lifecycle.runs.get('run-live-child')?.status).toBe('running');
  } finally {
    close();
  }
});
