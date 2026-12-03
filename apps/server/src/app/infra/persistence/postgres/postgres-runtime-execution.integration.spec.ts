import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { bucketWindowStartMs } from 'harnesys';
import { PostgresModelQuota } from '../../model-quota/postgres-model-quota.adapter.ts';
import { QUOTA_RESERVATION_TTL_MS } from '../../model-quota/postgres-quota-reconciliation.ts';
import {
  enqueueCompactionRequest,
  hasPendingCompactionRequest,
  readCompactionOutcome,
  settleCompactionRequest,
  takePendingCompactionRequest,
} from '../../org-sqlite/compaction-request.store.ts';
import { recoverOrphanedRuns } from '../../runtime/recover-orphaned-runs.ts';
import { countWaitingRuns } from '../../runtime/wait-ticker.ts';
import { countWaitingTimersOf } from '../../runtime/waiting-timers.count.ts';
import { PostgresAuxHarness } from './postgres-runtime-aux.fixture.ts';

const DATABASE_URL = process.env.DATABASE_URL?.trim() ?? '';
const RUN_POSTGRES = /^postgres(ql)?:\/\//.test(DATABASE_URL);
const describePostgres = RUN_POSTGRES ? describe : describe.skip;

describePostgres('runtime execution stores on Postgres', () => {
  const harness = new PostgresAuxHarness(DATABASE_URL);

  beforeAll(() => harness.init());
  afterAll(() => harness.close());

  test('waiting timers are counted from the shared Postgres runs table', async () => {
    const orgA = await harness.orgId('waiting-a');
    const orgB = await harness.orgId('waiting-b');
    const now = new Date().toISOString();
    await harness.insertThread(orgA, 'thread-1', 'waiting');
    await harness.session.kysely
      .insertInto('runs')
      .values({
        run_id: 'run-1',
        org_id: orgA,
        thread_id: 'thread-1',
        agent_name: 'agent',
        status: 'waiting',
        wait_fire_at: Date.now() + 60_000,
        created_at: now,
        updated_at: now,
      })
      .execute();
    expect(await countWaitingRuns(harness.session, orgA)).toBe(1);
    expect(await countWaitingRuns(harness.session, orgB)).toBe(0);
    expect(await countWaitingTimersOf(harness.provider, orgA)).toBe(1);
    expect(await countWaitingTimersOf(harness.provider, orgB)).toBe(0);
  });

  test('orphan recovery requeues running parents and sweeps terminal snapshots', async () => {
    const org = await harness.orgId('recover');
    const now = new Date().toISOString();
    await harness.insertThread(org, 'thread-recover');
    await harness.session.kysely
      .insertInto('runs')
      .values([
        {
          run_id: 'run-terminal',
          org_id: org,
          thread_id: 'thread-recover',
          agent_name: 'agent',
          status: 'completed',
          created_at: now,
          updated_at: now,
        },
        {
          run_id: 'run-running',
          org_id: org,
          thread_id: 'thread-recover',
          agent_name: 'agent',
          status: 'running',
          created_at: now,
          updated_at: now,
        },
      ])
      .execute();
    await harness.session.kysely
      .insertInto('run_snapshots')
      .values({
        org_id: org,
        run_id: 'run-terminal',
        session_id: 'thread-recover',
        snapshot: '{}',
        status: 'completed',
        runtime_version: '0.3.0',
        updated_at: Date.now(),
      })
      .execute();
    const transitions: string[] = [];
    let currentStatus = 'running';
    const lifecycle = {
      get: async (runId: string) =>
        runId === 'run-running'
          ? {
              runId,
              threadId: 'thread-recover',
              status: currentStatus,
              attempt: 1,
              leaseEpoch: 1,
              lastSeq: 0,
              createdAt: now,
              updatedAt: now,
            }
          : null,
      transition: async (runId: string) => {
        transitions.push(runId);
        currentStatus = 'queued';
        return {
          runId,
          threadId: 'thread-recover',
          status: 'queued',
          attempt: 2,
          leaseEpoch: 1,
          lastSeq: 0,
          createdAt: now,
          updatedAt: now,
        };
      },
      activeByThread: async () => null,
      childrenByParent: async () => [],
    } as never;
    const resumed = await recoverOrphanedRuns({
      session: { kysely: harness.session.kysely, kyselyReader: harness.session.kysely },
      orgId: org,
      lifecycle,
      enqueueReport: async () => {},
    });
    expect(resumed).toBe(1);
    expect(transitions).toEqual(['run-running']);
    expect(
      await harness.session.kysely
        .selectFrom('run_snapshots')
        .selectAll()
        .where('org_id', '=', org)
        .execute(),
    ).toEqual([]);
  });

  test('compaction requests are taken once and settled in Postgres', async () => {
    const org = await harness.orgId('compaction');
    await harness.insertThread(org, 'thread-compact');
    await enqueueCompactionRequest(harness.session.kysely, org, {
      requestId: 'req-1',
      threadId: 'thread-compact',
      targetRunId: 'run-1',
    });
    expect(await hasPendingCompactionRequest(harness.session.kysely, org, 'thread-compact')).toBe(
      true,
    );
    expect(
      await takePendingCompactionRequest(harness.session.kysely, org, 'thread-compact', 'run-1'),
    ).toEqual({ requestId: 'req-1', threadId: 'thread-compact', targetRunId: 'run-1' });
    expect(
      await takePendingCompactionRequest(harness.session.kysely, org, 'thread-compact', 'run-1'),
    ).toBeNull();
    await settleCompactionRequest(harness.session.kysely, org, 'req-1', {
      compacted: true,
      id: 'k1',
      coveredFrom: 0,
      coveredUntil: 2,
      tokensBefore: 10,
      tokensAfter: 2,
    });
    expect(await readCompactionOutcome(harness.session.kysely, org, 'req-1')).toMatchObject({
      compacted: true,
    });
  });

  test('concurrent quota admission is serialized by the database lock', async () => {
    const org = await harness.orgId('quota-race');
    const first = new PostgresModelQuota(org, harness.provider);
    const second = new PostgresModelQuota(org, harness.provider);
    const results = await Promise.all([
      first.admit('model-race', { rpm: 1 }, 0),
      second.admit('model-race', { rpm: 1 }, 0),
    ]);
    expect(results.filter((result) => result.granted)).toHaveLength(1);
  });

  test('model quota admits, denies and settles from durable windows', async () => {
    const orgA = await harness.orgId('quota-a');
    const orgB = await harness.orgId('quota-b');
    const quotaA = new PostgresModelQuota(orgA, harness.provider);
    const quotaB = new PostgresModelQuota(orgB, harness.provider);

    const first = await quotaA.admit('model-1', { rpm: 2, tpm: 100 }, 80);
    expect(first.granted).toBe(true);
    const denied = await quotaA.admit('model-1', { rpm: 2, tpm: 100 }, 30);
    expect(denied.granted).toBe(false);
    expect(denied.reason).toBe('tpm');
    expect(denied.waitMs).toBeGreaterThan(0);

    expect((await quotaB.admit('model-1', { rpm: 2, tpm: 100 }, 80)).granted).toBe(true);

    await quotaA.settle('model-1', first.reservation ?? '', 40);
    const afterSettle = await quotaA.admit('model-1', { rpm: 2, tpm: 100 }, 30);
    expect(afterSettle.granted).toBe(true);

    const reservations = await harness.session.kysely
      .selectFrom('model_quota_reservations')
      .selectAll()
      .where('org_id', '=', orgA)
      .execute();
    expect(reservations).toHaveLength(1);
    const windows = await harness.session.kysely
      .selectFrom('model_quota_windows')
      .selectAll()
      .where('org_id', '=', orgA)
      .where('model_key', '=', 'model-1')
      .execute();
    expect(windows).toHaveLength(2);
  });

  async function expireReservation(org: string, reservationId: string): Promise<void> {
    const row = await harness.session.kysely
      .selectFrom('model_quota_reservations')
      .select('buckets')
      .where('org_id', '=', org)
      .where('reservation_id', '=', reservationId)
      .executeTakeFirst();
    if (!row) {
      throw new Error('reservation not found');
    }
    const buckets = JSON.parse(row.buckets) as Array<{ windowStartMs?: number }>;
    for (const bucket of buckets) {
      if (typeof bucket.windowStartMs === 'number') {
        bucket.windowStartMs -= QUOTA_RESERVATION_TTL_MS + 60_000;
      }
    }
    await harness.session.kysely
      .updateTable('model_quota_reservations')
      .set({
        created_at: new Date(Date.now() - QUOTA_RESERVATION_TTL_MS - 60_000).toISOString(),
        buckets: JSON.stringify(buckets),
      })
      .where('org_id', '=', org)
      .where('reservation_id', '=', reservationId)
      .execute();
  }

  async function reservationCount(org: string, modelKey: string): Promise<number> {
    const rows = await harness.session.kysely
      .selectFrom('model_quota_reservations')
      .select('reservation_id')
      .where('org_id', '=', org)
      .where('model_key', '=', modelKey)
      .execute();
    return rows.length;
  }

  test('a crashed quota reservation is reconciled after the reservation TTL', async () => {
    const org = await harness.orgId('quota-recover');
    const quota = new PostgresModelQuota(org, harness.provider);
    const crashed = await quota.admit('model-recover', { tpm: 1_000 }, 800);
    expect(crashed.granted).toBe(true);
    await expireReservation(org, crashed.reservation ?? '');

    const restarted = new PostgresModelQuota(org, harness.provider);
    const next = await restarted.admit('model-recover', { tpm: 1_000 }, 800);

    expect(next.granted).toBe(true);
    expect(await reservationCount(org, 'model-recover')).toBe(1);
    const windows = await harness.session.kysely
      .selectFrom('model_quota_windows')
      .selectAll()
      .where('org_id', '=', org)
      .where('model_key', '=', 'model-recover')
      .where('bucket', '=', 'tpm')
      .execute();
    expect(Number(windows[0]?.reserved_tokens)).toBe(800);
  });

  test('a fresh quota reservation is not reconciled away', async () => {
    const org = await harness.orgId('quota-fresh');
    const quota = new PostgresModelQuota(org, harness.provider);
    expect((await quota.admit('model-fresh', { tpm: 1_000 }, 800)).granted).toBe(true);

    const restarted = new PostgresModelQuota(org, harness.provider);
    expect((await restarted.admit('model-fresh', { tpm: 1_000 }, 100)).granted).toBe(true);

    expect(await reservationCount(org, 'model-fresh')).toBe(2);
  });

  test('reconcile keeps a reservation created in the current window', async () => {
    const org = await harness.orgId('quota-live-window');
    const dayStart = bucketWindowStartMs('tpd', Date.now());
    await harness.session.kysely
      .insertInto('model_quota_reservations')
      .values({
        org_id: org,
        reservation_id: 'live-reservation',
        model_key: 'model-live',
        est_tokens: 800,
        buckets: JSON.stringify([
          { bucket: 'tpd', windowStartMs: dayStart, tokens: true, est: 800 },
        ]),
        created_at: new Date(Date.now() - QUOTA_RESERVATION_TTL_MS - 60_000).toISOString(),
      })
      .execute();
    await harness.session.kysely
      .insertInto('model_quota_windows')
      .values({
        org_id: org,
        model_key: 'model-live',
        bucket: 'tpd',
        window_start: dayStart,
        requests: 0,
        tokens: 0,
        reserved_requests: 0,
        reserved_tokens: 800,
      })
      .execute();

    const quota = new PostgresModelQuota(org, harness.provider);
    const denied = await quota.admit('model-live', { tpd: 1_000 }, 800);

    expect(denied.granted).toBe(false);
    expect(await reservationCount(org, 'model-live')).toBe(1);
  });
});
