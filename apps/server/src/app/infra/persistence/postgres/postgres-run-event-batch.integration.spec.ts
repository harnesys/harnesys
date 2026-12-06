import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import type { SessionEvent } from 'harnesys';
import { PendingCheckpointStore } from '../../runtime/pending-checkpoint.store.ts';
import { runStoreSessionOf } from '../../runtime/run-append-context.ts';
import { SqliteRunEventStore } from '../../runtime/sqlite-run-events.adapter.ts';
import {
  batch,
  createRun,
  event,
  GatedTransactions,
  insertRun,
} from './postgres-run-event-batch.fixture.ts';
import {
  cleanupOrgs,
  DATABASE_URL,
  insertThread,
  PostgresRuntimeNode,
  RUN_POSTGRES,
  uniqueId,
} from './postgres-run-path.fixture.ts';

const describePostgres = RUN_POSTGRES ? describe : describe.skip;

describePostgres('Postgres run event batch writes', () => {
  const orgIds: string[] = [];
  let node: PostgresRuntimeNode;

  function orgId(label: string): string {
    const id = uniqueId(label);
    orgIds.push(id);
    return id;
  }

  beforeAll(() => {
    node = new PostgresRuntimeNode(DATABASE_URL);
  });

  afterAll(async () => {
    const session = await node.provider.openOrg('cleanup');
    await cleanupOrgs(session, orgIds);
    await node.close();
  });

  test('batches independent runs into one flush with gapless seqs and fidelity', async () => {
    const org = orgId('batch');
    const runIds: string[] = [];
    for (let index = 0; index < 10; index += 1) {
      const threadId = uniqueId(`thread-${index}`);
      const runId = uniqueId(`run-${index}`);
      runIds.push(runId);
      await insertThread(node.threads, org, threadId);
      await createRun(node, org, threadId, runId);
    }
    const stores = await node.stores(org);
    const stored = await Promise.all(
      runIds.map((runId, index) =>
        stores.events.append(runId, 1, batch(`wave-${index}`) as SessionEvent[]),
      ),
    );
    expect(stored.map((events) => events.length)).toEqual(new Array(10).fill(8));
    const expected = Array.from({ length: 10 }, () => [1, 2, 3, 4, 5, 6, 7, 8]).flat();
    expect(stored.flat().map((item) => item.seq)).toEqual(expected);
    expect(stored.flat().map((item) => item.threadSeq)).toEqual(expected);
    const rows = await stores.events.listByRun(runIds[0] as string);
    expect(rows.map((item) => item.seq)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    expect((await stores.lifecycle.get(runIds[0] as string))?.lastSeq).toBe(8);
  });

  test('rejects a stale lease in a batch while the other runs commit', async () => {
    const org = orgId('stale');
    const staleThread = uniqueId('thread-stale');
    const staleRun = uniqueId('run-stale');
    const goodThread = uniqueId('thread-good');
    const goodRun = uniqueId('run-good');
    await insertThread(node.threads, org, staleThread);
    await insertThread(node.threads, org, goodThread);
    await createRun(node, org, staleThread, staleRun);
    await createRun(node, org, goodThread, goodRun);
    const stores = await node.stores(org);
    const stale = stores.events.append(staleRun, 7, batch('stale') as SessionEvent[]);
    const good = stores.events.append(goodRun, 1, batch('good') as SessionEvent[]);
    const results = await Promise.allSettled([stale, good]);
    expect(results[0]).toMatchObject({
      status: 'rejected',
      reason: { code: 'lease_stale' },
    });
    expect(results[1]).toMatchObject({ status: 'fulfilled' });
    expect(await stores.events.listByRun(staleRun)).toHaveLength(0);
    expect(await stores.events.listByRun(goodRun)).toHaveLength(8);
  });

  test('rejects a missing thread in a batch while the other op commits', async () => {
    const org = orgId('missing-thread');
    const threadId = uniqueId('thread');
    const runId = uniqueId('run');
    const otherThread = uniqueId('thread-other');
    const otherRun = uniqueId('run-other');
    await insertThread(node.threads, org, threadId);
    await insertThread(node.threads, org, otherThread);
    await createRun(node, org, threadId, runId);
    await createRun(node, org, otherThread, otherRun);
    const stores = await node.stores(org);
    const bad = stores.events.appendForThread(uniqueId('missing'), runId, [event('bad')]);
    const good = stores.events.appendForThread(otherThread, otherRun, [event('good')]);
    const results = await Promise.allSettled([bad, good]);
    expect(results[0].status).toBe('rejected');
    const reason = results[0].status === 'rejected' ? results[0].reason : undefined;
    expect(reason).toBeInstanceOf(Error);
    expect((reason as Error).message).toContain('thread not found');
    expect(results[1].status).toBe('fulfilled');
    expect(await stores.events.listByRun(runId)).toHaveLength(0);
    expect(await stores.events.listByRun(otherRun)).toHaveLength(1);
  });

  test('keeps two ops of one run in enqueue order', async () => {
    const org = orgId('ordered');
    const threadId = uniqueId('thread');
    const runId = uniqueId('run');
    await insertThread(node.threads, org, threadId);
    await createRun(node, org, threadId, runId);
    const stores = await node.stores(org);
    const first = stores.events.append(runId, 1, batch('first') as SessionEvent[]);
    const second = stores.events.append(runId, 1, batch('second') as SessionEvent[]);
    const [storedFirst, storedSecond] = await Promise.all([first, second]);
    expect(storedFirst.map((item) => item.seq)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    expect(storedSecond.map((item) => item.seq)).toEqual([9, 10, 11, 12, 13, 14, 15, 16]);
    const rows = await stores.events.listByRun(runId);
    expect(rows.map((item) => item.seq)).toEqual(
      Array.from({ length: 16 }, (_, index) => index + 1),
    );
    expect((await stores.lifecycle.get(runId))?.lastSeq).toBe(16);
  });

  test('converges two client replays in one batch on the stored row', async () => {
    const org = orgId('batch-replay');
    const threadId = uniqueId('thread');
    const firstRun = uniqueId('run-first');
    const secondRun = uniqueId('run-second');
    await insertThread(node.threads, org, threadId);
    const session = await node.provider.openOrg(org);
    await insertRun(session, org, threadId, firstRun, 'running');
    await insertRun(session, org, threadId, secondRun, 'completed');
    const stores = await node.stores(org);
    const first = stores.events.appendForThread(threadId, firstRun, [event('same', 'client-same')]);
    const second = stores.events.appendForThread(threadId, secondRun, [
      event('same', 'client-same'),
    ]);
    const results = await Promise.all([first, second]);
    expect(JSON.stringify(results[0])).toBe(JSON.stringify(results[1]));
    expect(await stores.events.listByRun(firstRun)).toHaveLength(1);
    expect(await stores.events.listByRun(secondRun)).toHaveLength(0);
  });

  test('flushes independent runs in parallel lanes', async () => {
    const org = orgId('lanes');
    const firstThread = uniqueId('thread-first');
    const firstRun = uniqueId('run-first');
    const secondThread = uniqueId('thread-second');
    const secondRun = uniqueId('run-second');
    await insertThread(node.threads, org, firstThread);
    await insertThread(node.threads, org, secondThread);
    await createRun(node, org, firstThread, firstRun);
    await createRun(node, org, secondThread, secondRun);
    const session = await node.provider.openOrg(org);
    const gated = new GatedTransactions(node.transactions);
    const store = new SqliteRunEventStore({
      session: runStoreSessionOf(session),
      orgId: org,
      transactions: gated,
      checkpoints: new PendingCheckpointStore(org),
    });
    try {
      const started = gated.holdNext();
      const first = store.append(firstRun, 1, batch('first') as SessionEvent[]);
      await started;
      const second = store.append(secondRun, 1, batch('second') as SessionEvent[]);
      const secondStored = await Promise.race([
        second,
        Bun.sleep(500).then(() => {
          throw new Error('second lane waited for the first flush');
        }),
      ]);
      expect(secondStored).toHaveLength(8);
      expect(gated.peak).toBe(2);
      gated.release();
      expect(await first).toHaveLength(8);
    } finally {
      gated.release();
      await store.close();
    }
  });

  test('runs after-commit observers after the owning batch commits', async () => {
    const org = orgId('observer');
    const firstThread = uniqueId('thread-first');
    const firstRun = uniqueId('run-first');
    const secondThread = uniqueId('thread-second');
    const secondRun = uniqueId('run-second');
    await insertThread(node.threads, org, firstThread);
    await insertThread(node.threads, org, secondThread);
    await createRun(node, org, firstThread, firstRun);
    await createRun(node, org, secondThread, secondRun);
    const session = await node.provider.openOrg(org);
    const observed: string[] = [];
    let afterCommit = false;
    let signal = (): void => {};
    const observedOnce = new Promise<void>((resolve) => {
      signal = resolve;
    });
    const store = new SqliteRunEventStore({
      session: runStoreSessionOf(session),
      orgId: org,
      transactions: node.transactions,
      checkpoints: new PendingCheckpointStore(org),
      observe: (_tx, runId, _threadId, events) => {
        if (events.some((item) => item.type === 'run.completed')) {
          node.transactions.afterCommit(org, async () => {
            afterCommit = true;
            const rows = await store.listByRun(runId);
            observed.push(`${runId}:${rows.length}`);
            signal();
          });
        }
      },
    });
    try {
      await Promise.all([
        store.append(firstRun, 1, batch('first') as SessionEvent[]),
        store.append(secondRun, 1, batch('second') as SessionEvent[]),
      ]);
      await store.append(firstRun, 1, [{ type: 'run.completed' }] as SessionEvent[]);
      await Promise.race([
        observedOnce,
        Bun.sleep(1_000).then(() => {
          throw new Error('after-commit observer did not run');
        }),
      ]);
      expect(afterCommit).toBe(true);
      expect(observed).toEqual([`${firstRun}:9`]);
    } finally {
      await store.close();
    }
  });
});
