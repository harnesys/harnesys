import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import type { SessionEvent } from 'harnesys';
import {
  cleanupOrgs,
  DATABASE_URL,
  fieldOf,
  insertThread,
  PostgresRuntimeNode,
  RUN_POSTGRES,
  uniqueId,
} from './postgres-run-path.fixture.ts';

const describePostgres = RUN_POSTGRES ? describe : describe.skip;
const LEASE_MS = 60_000;

function eventWith(text: string, clientEventId: string, seq: number): SessionEvent {
  return { type: 'user', text, clientEventId, seq } as SessionEvent;
}

function settled<T>(work: Promise<T>): Promise<PromiseSettledResult<T>> {
  return work.then(
    (value) => ({ status: 'fulfilled' as const, value }),
    (reason) => ({ status: 'rejected' as const, reason }),
  );
}

async function createClaimedRun(
  node: PostgresRuntimeNode,
  org: string,
  threadId: string,
  runId: string,
): Promise<void> {
  const stores = await node.stores(org);
  await stores.lifecycle.create({ runId, threadId, agentId: 'agent-1', agentName: 'Coder' });
  await stores.lifecycle.claim(runId, 'node-1', LEASE_MS);
}

describePostgres('Postgres run path concurrency', () => {
  const orgIds: string[] = [];
  let nodeA: PostgresRuntimeNode;
  let nodeB: PostgresRuntimeNode;

  function orgId(label: string): string {
    const id = uniqueId(label);
    orgIds.push(id);
    return id;
  }

  beforeAll(() => {
    nodeA = new PostgresRuntimeNode(DATABASE_URL);
    nodeB = new PostgresRuntimeNode(DATABASE_URL);
  });

  afterAll(async () => {
    const session = await nodeA.provider.openOrg('cleanup');
    await cleanupOrgs(session, orgIds);
    await Promise.all([nodeA.close(), nodeB.close()]);
  });

  test('concurrent appends from two nodes allocate unique gapless seqs', async () => {
    const org = orgId('append-race');
    const threadId = uniqueId('thread');
    const runId = uniqueId('run');
    await insertThread(nodeA.threads, org, threadId);
    await createClaimedRun(nodeA, org, threadId, runId);
    const storesA = await nodeA.stores(org);
    const append = (node: PostgresRuntimeNode, label: string) => async (index: number) => {
      const stores = await node.stores(org);
      await stores.events.listByRun(runId);
      const first = eventWith(
        `${label}-a-${index}`,
        `client-${label}-a-${index}`,
        stores.events.next(runId),
      );
      const second = eventWith(
        `${label}-b-${index}`,
        `client-${label}-b-${index}`,
        stores.events.next(runId),
      );
      return stores.events.append(runId, 1, [first, second]);
    };

    const results = await Promise.all([
      ...[0, 1, 2].map((index) => settled(append(nodeA, 'one')(index))),
      ...[0, 1, 2].map((index) => settled(append(nodeB, 'two')(index))),
    ]);
    const failures = results.filter((result) => result.status === 'rejected');
    expect(failures).toEqual([]);

    const events = await storesA.events.listByRun(runId);
    expect(events).toHaveLength(12);
    expect(events.map((event) => event.seq)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
    expect(new Set(events.map((event) => fieldOf(event, 'clientEventId'))).size).toBe(12);
    expect(events.map((event) => event.threadSeq)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
    expect((await storesA.lifecycle.get(runId))?.lastSeq).toBe(12);
    expect((await nodeA.threads.findById(org, threadId))?.lastThreadSeq).toBe(12);
  });

  test('concurrent replay of one client event converges on the stored row', async () => {
    const org = orgId('client-race');
    const threadId = uniqueId('thread');
    const runId = uniqueId('run');
    await insertThread(nodeA.threads, org, threadId);
    await createClaimedRun(nodeA, org, threadId, runId);
    const storesA = await nodeA.stores(org);
    const storesB = await nodeB.stores(org);

    const race = async (stores: typeof storesA) => {
      await stores.events.listByRun(runId);
      return settled(
        stores.events.append(runId, 1, [
          eventWith('same', 'client-same', stores.events.next(runId)),
        ]),
      );
    };
    const results = await Promise.all([race(storesA), race(storesB)]);

    expect(results.filter((result) => result.status === 'rejected')).toEqual([]);
    const stored = results.flatMap((result) => (result.status === 'fulfilled' ? result.value : []));
    expect(stored).toHaveLength(2);
    expect(stored[0]?.seq).toBe(stored[1]?.seq);
    expect(await storesA.events.listByRun(runId)).toHaveLength(1);
  });

  test('concurrent idempotent creates converge on one run', async () => {
    const org = orgId('create-race');
    const threadId = uniqueId('thread');
    const runId = uniqueId('run');
    await insertThread(nodeA.threads, org, threadId);
    const storesA = await nodeA.stores(org);
    const storesB = await nodeB.stores(org);
    const create = (stores: typeof storesA) =>
      settled(
        stores.lifecycle.create({ runId, threadId, agentId: 'agent-1', agentName: 'Coder' }, [
          { type: 'user', text: 'create', clientEventId: 'client-create-race' },
        ]),
      );
    const results = await Promise.all([create(storesA), create(storesB)]);

    expect(results.filter((result) => result.status === 'rejected')).toEqual([]);
    const runs = results.flatMap((result) => (result.status === 'fulfilled' ? result.value : []));
    expect(runs.map((run) => run.runId)).toEqual([runId, runId]);
    const events = await storesA.events.listByRun(runId);
    expect(events).toHaveLength(1);
  });

  test('a second active root run maps a unique conflict to thread_busy', async () => {
    const org = orgId('busy');
    const threadId = uniqueId('thread');
    await insertThread(nodeA.threads, org, threadId);
    const storesA = await nodeA.stores(org);
    await storesA.lifecycle.create({
      runId: uniqueId('run'),
      threadId,
      agentId: 'agent-1',
      agentName: 'Coder',
    });
    const storesB = await nodeB.stores(org);
    const conflict = await settled(
      storesB.lifecycle.create({
        runId: uniqueId('run'),
        threadId,
        agentId: 'agent-1',
        agentName: 'Coder',
      }),
    );
    expect(conflict.status).toBe('rejected');
    if (conflict.status === 'rejected') {
      expect(conflict.reason).toMatchObject({ code: 'thread_busy' });
    }
  });

  test('concurrent transitions from one epoch have one winner', async () => {
    const org = orgId('transition-race');
    const threadId = uniqueId('thread');
    const runId = uniqueId('run');
    await insertThread(nodeA.threads, org, threadId);
    await createClaimedRun(nodeA, org, threadId, runId);
    const storesA = await nodeA.stores(org);
    const storesB = await nodeB.stores(org);
    const transitionA = settled(
      storesA.lifecycle.transition(runId, 1, {
        from: 'running',
        to: 'completed',
        events: [{ type: 'user', text: 'done-a', clientEventId: 'client-done-a' }],
      }),
    );
    const transitionB = settled(
      storesB.lifecycle.transition(runId, 1, {
        from: 'running',
        to: 'failed',
        events: [{ type: 'user', text: 'done-b', clientEventId: 'client-done-b' }],
      }),
    );
    const results = await Promise.all([transitionA, transitionB]);
    const winners = results.filter((result) => result.status === 'fulfilled');
    expect(winners).toHaveLength(1);
    const loser = results.find((result) => result.status === 'rejected');
    const loserCode =
      loser?.status === 'rejected' ? ((loser.reason as { code?: string }).code ?? '') : '';
    expect(['lease_stale', 'run_terminal']).toContain(loserCode);

    const final = await storesA.lifecycle.get(runId);
    expect(['completed', 'failed']).toContain(final?.status ?? '');
    const events = await storesA.events.listByRun(runId);
    expect(events.map((event) => fieldOf(event, 'clientEventId'))).toEqual([
      final?.status === 'completed' ? 'client-done-a' : 'client-done-b',
    ]);
  });

  test('claim races grant exactly one owner and renew only for it', async () => {
    const org = orgId('claim-race');
    const threadId = uniqueId('thread');
    const runId = uniqueId('run');
    await insertThread(nodeA.threads, org, threadId);
    await createClaimedRun(nodeA, org, threadId, runId);
    const leaseUntil = new Date(Date.now() + LEASE_MS).toISOString();

    const grants = await Promise.all([
      nodeA.claims.grant({
        orgId: org,
        runId,
        nodeId: 'node-a',
        leaseEpoch: 2,
        leaseUntil,
        token: 'token-a',
      }),
      nodeB.claims.grant({
        orgId: org,
        runId,
        nodeId: 'node-b',
        leaseEpoch: 2,
        leaseUntil,
        token: 'token-b',
      }),
    ]);
    const owners = grants.filter((claim) => claim !== null);
    expect(owners).toHaveLength(1);
    const ownerNode = owners[0]?.nodeId ?? '';
    const otherNode = ownerNode === 'node-a' ? 'node-b' : 'node-a';
    const ownerClaims = ownerNode === 'node-a' ? nodeA.claims : nodeB.claims;
    const otherClaims = otherNode === 'node-a' ? nodeA.claims : nodeB.claims;

    expect(
      await otherClaims.renew({
        orgId: org,
        runId,
        nodeId: otherNode,
        leaseEpoch: 3,
        leaseUntil,
      }),
    ).toBe(false);
    expect(
      await ownerClaims.renew({
        orgId: org,
        runId,
        nodeId: ownerNode,
        leaseEpoch: 3,
        leaseUntil,
      }),
    ).toBe(true);
    expect(await otherClaims.markDone(org, runId, otherNode, new Date().toISOString())).toBe(false);
  });

  test('expired claims release exactly once under a race', async () => {
    const org = orgId('release-race');
    const threadId = uniqueId('thread');
    const runId = uniqueId('run');
    await insertThread(nodeA.threads, org, threadId);
    await createClaimedRun(nodeA, org, threadId, runId);
    const past = new Date(Date.now() - LEASE_MS).toISOString();
    await nodeA.claims.grant({
      orgId: org,
      runId,
      nodeId: 'node-a',
      leaseEpoch: 2,
      leaseUntil: past,
      token: 'token-expired',
    });
    const now = new Date().toISOString();
    const released = await Promise.all([
      nodeA.claims.releaseExpired(org, now),
      nodeB.claims.releaseExpired(org, now),
    ]);
    expect(released.sort()).toEqual([0, 1]);
    expect(await nodeA.claims.findByRun(org, runId)).toBeNull();
  });

  test('different orgs run transactions in parallel and one org serializes', async () => {
    const orgA = orgId('tx-a');
    const orgB = orgId('tx-b');
    const entered: string[] = [];
    let releaseA = (): void => {};
    let releaseB = (): void => {};
    const waitA = new Promise<void>((resolve) => {
      releaseA = resolve;
    });
    const waitB = new Promise<void>((resolve) => {
      releaseB = resolve;
    });

    const parallelA = nodeA.transactions.runInTransaction(orgA, async () => {
      entered.push('a');
      releaseA();
      await waitB;
      entered.push('a-done');
    });
    const parallelB = nodeA.transactions.runInTransaction(orgB, async () => {
      entered.push('b');
      releaseB();
      await waitA;
      entered.push('b-done');
    });
    await Promise.all([parallelA, parallelB]);
    expect(entered.indexOf('b')).toBeLessThan(entered.indexOf('a-done'));
    expect(entered.indexOf('a')).toBeLessThan(entered.indexOf('b-done'));

    let inside = 0;
    let peak = 0;
    const first = nodeA.transactions.runInTransaction(orgA, async () => {
      inside += 1;
      peak = Math.max(peak, inside);
      await Bun.sleep(40);
      inside -= 1;
    });
    await Bun.sleep(5);
    const second = nodeA.transactions.runInTransaction(orgA, async () => {
      inside += 1;
      peak = Math.max(peak, inside);
      inside -= 1;
    });
    await Promise.all([first, second]);
    expect(peak).toBe(1);
  });
});
