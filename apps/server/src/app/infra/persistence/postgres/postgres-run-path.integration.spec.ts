import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import type { PendingSessionEvent, SessionEvent } from 'harnesys';
import { enqueueThreadMessage } from '../../org-sqlite/thread-message-queue.store.ts';
import {
  cleanupOrgs,
  fieldOf,
  insertThread,
  PostgresRuntimeNode,
  RUN_POSTGRES,
  uniqueId,
} from './postgres-run-path.fixture.ts';

const describePostgres = RUN_POSTGRES ? describe : describe.skip;

function userEvent(text: string, clientEventId?: string): SessionEvent {
  return {
    type: 'user',
    text,
    ...(clientEventId === undefined ? {} : { clientEventId }),
  } as SessionEvent;
}

function pendingEvent(text: string, clientEventId?: string): PendingSessionEvent {
  return {
    type: 'user',
    text,
    ...(clientEventId === undefined ? {} : { clientEventId }),
  } as PendingSessionEvent;
}

function usageEvent(text: string, clientEventId?: string): SessionEvent {
  return {
    type: 'model.usage',
    usage: { model: 'probe', promptTokens: 1, generatedTokens: 2 },
    text,
    ...(clientEventId === undefined ? {} : { clientEventId }),
  } as SessionEvent;
}

describePostgres('Postgres run path with real stores', () => {
  const orgIds: string[] = [];
  let node: PostgresRuntimeNode;

  function orgId(label: string): string {
    const id = uniqueId(label);
    orgIds.push(id);
    return id;
  }

  beforeAll(() => {
    node = new PostgresRuntimeNode();
  });

  afterAll(async () => {
    const session = await node.provider.openOrg('cleanup');
    await cleanupOrgs(session, orgIds);
    await node.close();
  });

  test('creates a run, appends events, and keeps seq and thread seq gapless', async () => {
    const org = orgId('write');
    const threadId = uniqueId('thread');
    const runId = uniqueId('run');
    await insertThread(node.threads, org, threadId);
    const stores = await node.stores(org);
    const created = await stores.lifecycle.create(
      { runId, threadId, agentId: 'agent-1', agentName: 'Coder' },
      [pendingEvent('created', 'client-create')],
    );
    expect(created.status).toBe('queued');
    const claimed = await stores.lifecycle.claim(runId, 'node-1', 60_000);
    expect(claimed?.leaseEpoch).toBe(1);

    const stored = await stores.events.append(runId, 1, [
      usageEvent('one', 'client-one'),
      userEvent('two', 'client-two'),
      userEvent('three'),
    ]);

    expect(stored.map((event) => event.seq)).toEqual([2, 3, 4]);
    expect(stored.map((event) => event.threadSeq)).toEqual([2, 3, 4]);
    expect(stored[0]?.type).toBe('model.usage');
    expect(stored[0]?.agentName).toBe('Coder');
    expect(fieldOf(stored[2] as SessionEvent, 'text')).toBe('three');
    expect(fieldOf(stored[2] as SessionEvent, 'clientEventId')).toBeUndefined();

    const all = await stores.events.listByRun(runId);
    expect(all.map((event) => event.seq)).toEqual([1, 2, 3, 4]);
    const threadEvents = await stores.events.listByThread(threadId);
    expect(threadEvents.map((event) => event.threadSeq)).toEqual([1, 2, 3, 4]);

    const run = await stores.lifecycle.get(runId);
    const thread = await node.threads.findById(org, threadId);
    expect(run?.lastSeq).toBe(4);
    expect(thread?.lastThreadSeq).toBe(4);
    expect(thread?.conversationCount).toBe(3);
  });

  test('replays a client event id without a second row', async () => {
    const org = orgId('replay');
    const threadId = uniqueId('thread');
    const runId = uniqueId('run');
    await insertThread(node.threads, org, threadId);
    const stores = await node.stores(org);
    await stores.lifecycle.create({ runId, threadId, agentId: 'agent-1', agentName: 'Coder' });
    await stores.lifecycle.claim(runId, 'node-1', 60_000);

    const first = await stores.events.append(runId, 1, [userEvent('once', 'client-replay')]);
    const replay = await stores.events.append(runId, 1, [userEvent('once', 'client-replay')]);

    expect(replay).toEqual(first);
    expect(await stores.events.listByRun(runId)).toHaveLength(1);
    expect((await stores.lifecycle.get(runId))?.lastSeq).toBe(1);
  });

  test('a fresh store node seeds the allocator from persisted events', async () => {
    const org = orgId('seed');
    const threadId = uniqueId('thread');
    const runId = uniqueId('run');
    await insertThread(node.threads, org, threadId);
    const stores = await node.stores(org);
    await stores.lifecycle.create({ runId, threadId, agentId: 'agent-1', agentName: 'Coder' });
    await stores.lifecycle.claim(runId, 'node-1', 60_000);
    await stores.events.append(runId, 1, [userEvent('one'), userEvent('two')]);

    const fresh = new PostgresRuntimeNode();
    try {
      const freshStores = await fresh.stores(org);
      let thrown: unknown;
      try {
        freshStores.events.next(runId);
      } catch (error) {
        thrown = error;
      }
      expect(thrown).toMatchObject({ code: 'run_event_seq_unavailable' });
      await freshStores.events.listByRun(runId);
      expect(freshStores.events.next(runId)).toBe(3);
    } finally {
      await fresh.close();
    }
  });

  test('rolls back create, append, claim, and thread counters together', async () => {
    const org = orgId('rollback');
    const threadId = uniqueId('thread');
    const runId = uniqueId('run');
    await insertThread(node.threads, org, threadId);
    const stores = await node.stores(org);

    const error = await node.transactions
      .runInTransaction(org, async () => {
        await stores.lifecycle.create({ runId, threadId, agentId: 'agent-1', agentName: 'Coder' }, [
          pendingEvent('rolled', 'client-rolled'),
        ]);
        await stores.lifecycle.claim(runId, 'node-1', 60_000);
        await node.claims.grant({
          orgId: org,
          runId,
          nodeId: 'node-1',
          leaseEpoch: 1,
          leaseUntil: new Date(Date.now() + 60_000).toISOString(),
          token: 'token-1',
        });
        throw new Error('rollback probe');
      })
      .catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(Error);
    expect(await stores.lifecycle.get(runId)).toBeNull();
    expect(await stores.events.listByRun(runId)).toEqual([]);
    expect(await node.claims.findByRun(org, runId)).toBeNull();
    const thread = await node.threads.findById(org, threadId);
    expect(thread?.lastThreadSeq).toBe(0);
    expect(thread?.conversationCount).toBe(0);
  });

  test('syncs and pages thread history from the postgres rows', async () => {
    const org = orgId('history');
    const threadId = uniqueId('thread');
    const runId = uniqueId('run');
    await insertThread(node.threads, org, threadId);
    const stores = await node.stores(org);
    await stores.lifecycle.create({ runId, threadId, agentId: 'agent-1', agentName: 'Coder' });
    await stores.lifecycle.claim(runId, 'node-1', 60_000);
    await stores.events.append(runId, 1, [
      userEvent('one', 'client-h1'),
      usageEvent('two', 'client-h2'),
      userEvent('three', 'client-h3'),
    ]);

    const sync = await node.history.syncSlice(org, threadId, 0, 100);
    expect(sync.rows.map((event) => event.threadSeq)).toEqual([1, 2, 3]);
    expect(sync.serverMax).toBe(3);
    expect(sync.deletions).toEqual([]);

    const page = await node.history.listPage(org, threadId, { limitRuns: 10 });
    expect(page.events.map((event) => event.threadSeq)).toEqual([1, 2, 3]);
    expect(page.minThreadSeq).toBe(1);
    expect(page.maxThreadSeq).toBe(3);
    expect(page.firstUserThreadSeq).toBe(1);
    expect(page.complete).toBe(true);
    expect(page.hasMoreBefore).toBe(false);

    await stores.events.truncateThreadFrom(threadId, 3);
    const afterTruncate = await node.history.syncSlice(org, threadId, 0, 100);
    expect(afterTruncate.rows.map((event) => event.threadSeq)).toEqual([1, 2]);
    expect(afterTruncate.deletions).toEqual([{ from: 3, to: 3 }]);
  });

  test('scopes threads, runs, events, and claims by org for the same ids', async () => {
    const orgA = orgId('same-a');
    const orgB = orgId('same-b');
    const threadId = 'shared-thread';
    const runId = 'shared-run';
    await insertThread(node.threads, orgA, threadId);
    await insertThread(node.threads, orgB, threadId);

    for (const org of [orgA, orgB]) {
      const stores = await node.stores(org);
      await stores.lifecycle.create({ runId, threadId, agentId: 'agent-1', agentName: 'Coder' });
      await stores.lifecycle.claim(runId, 'node-1', 60_000);
      await stores.events.append(runId, 1, [userEvent(`event-${org}`, `client-${org}`)]);
    }

    const storesA = await node.stores(orgA);
    const storesB = await node.stores(orgB);
    expect((await storesA.events.listByRun(runId)).map((event) => fieldOf(event, 'text'))).toEqual([
      `event-${orgA}`,
    ]);
    expect((await storesB.events.listByRun(runId)).map((event) => fieldOf(event, 'text'))).toEqual([
      `event-${orgB}`,
    ]);

    const leaseUntil = new Date(Date.now() + 60_000).toISOString();
    const claimA = await node.claims.grant({
      orgId: orgA,
      runId,
      nodeId: 'node-1',
      leaseEpoch: 1,
      leaseUntil,
      token: 'token-a',
    });
    const claimB = await node.claims.grant({
      orgId: orgB,
      runId,
      nodeId: 'node-1',
      leaseEpoch: 1,
      leaseUntil,
      token: 'token-b',
    });
    expect(claimA?.token).toBe('token-a');
    expect(claimB?.token).toBe('token-b');
    expect(await node.claims.markDone(orgA, runId, 'node-1', new Date().toISOString())).toBe(true);
    expect(await node.claims.findByRun(orgB, runId)).toMatchObject({ doneAt: null });
  });

  test('enqueues, dedupes, and delivers thread messages', async () => {
    const org = orgId('queue');
    const threadId = uniqueId('thread');
    await insertThread(node.threads, org, threadId);

    const first = await enqueueThreadMessage(node.transactions, node.provider, org, {
      threadId,
      text: 'queued',
      clientEventId: 'client-queue',
      threadScoped: true,
      targetAgentIds: ['agent-1'],
    });
    expect(first.duplicate).toBe(false);
    expect(first.threadSeq).toBe(1);
    expect(first.itemIds).toHaveLength(1);

    const replay = await enqueueThreadMessage(node.transactions, node.provider, org, {
      threadId,
      text: 'queued',
      clientEventId: 'client-queue',
      threadScoped: true,
      targetAgentIds: ['agent-1'],
    });
    expect(replay.duplicate).toBe(true);
    expect(replay.threadSeq).toBe(1);
    expect(replay.itemIds).toEqual([]);

    const plain = await enqueueThreadMessage(node.transactions, node.provider, org, {
      threadId,
      text: 'plain',
      clientEventId: 'client-plain',
    });
    const plainReplay = await enqueueThreadMessage(node.transactions, node.provider, org, {
      threadId,
      text: 'plain',
      clientEventId: 'client-plain',
    });
    expect(plain.duplicate).toBe(false);
    expect(plain.itemIds).toHaveLength(1);
    expect(plainReplay.duplicate).toBe(true);
    expect(plainReplay.itemIds).toEqual([]);
  });
});
