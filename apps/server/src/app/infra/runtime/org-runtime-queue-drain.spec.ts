import { Database } from 'bun:sqlite';
import { describe, expect, test } from 'bun:test';
import type { RunAcceptedResponse } from '@harnesys/contracts';
import { isNull } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/bun-sqlite';
import { InMemoryRunEventStore, InMemoryRunLifecycleStore, type RunRecord } from 'harnesys';
import { CREATE_RUN_EVENTS_SQL, CREATE_THREAD_MESSAGE_QUEUE_SQL } from '../org-sqlite/org-sql.ts';
import type { OrgSqliteDb } from '../org-sqlite/org-sqlite-session.ts';
import * as schema from '../org-sqlite/schema/index.ts';
import { threadMessageQueueTable } from '../org-sqlite/schema/index.ts';
import {
  enqueueThreadMessage,
  listUndeliveredQueueThreadIds,
} from '../org-sqlite/thread-message-queue.store.ts';
import {
  drainThreadMessageQueue,
  drainThreadQueueSoon,
  sweepQueuedThreads,
  type ThreadQueueDrainerDeps,
} from './org-runtime-queue.ts';
import type { SendThreadMessageInput } from './org-runtime-runs.ts';

function setup() {
  const sqlite = new Database(':memory:');
  sqlite.exec(CREATE_THREAD_MESSAGE_QUEUE_SQL);
  sqlite.exec(CREATE_RUN_EVENTS_SQL);
  const db = drizzle(sqlite, { schema }) as OrgSqliteDb;
  const lifecycle = new InMemoryRunLifecycleStore(new InMemoryRunEventStore());
  const sent: SendThreadMessageInput[] = [];
  const delivered: { itemId: string; runId: string }[] = [];
  const deps: ThreadQueueDrainerDeps = {
    db,
    lifecycle,
    send: (input) => {
      sent.push(input);
      const runId = crypto.randomUUID();
      return Promise.resolve({
        status: 'queued',
        runId,
        threadId: input.threadId,
      } as RunAcceptedResponse);
    },
    onDelivered: (item, runId) => {
      delivered.push({ itemId: item.itemId, runId });
    },
  };
  const seedRun = (patch: Partial<RunRecord> & { runId: string; threadId: string }) => {
    const now = new Date().toISOString();
    lifecycle.runs.set(patch.runId, {
      status: 'running',
      attempt: 1,
      leaseEpoch: 1,
      lastSeq: 0,
      createdAt: now,
      updatedAt: now,
      ...patch,
    });
  };
  const undelivered = () =>
    db
      .select()
      .from(threadMessageQueueTable)
      .where(isNull(threadMessageQueueTable.deliveredAt))
      .all();
  const markUndeliveredQueuedAt = (queuedAt: string) => {
    db.update(threadMessageQueueTable)
      .set({ queuedAt })
      .where(isNull(threadMessageQueueTable.deliveredAt))
      .run();
  };
  return { db, lifecycle, deps, sent, delivered, seedRun, undelivered, markUndeliveredQueuedAt };
}

describe('drainThreadMessageQueue dead-run guard', () => {
  test('clears a steering item whose target run is absent without dispatching', async () => {
    const { db, deps, sent, undelivered } = setup();
    enqueueThreadMessage(db, {
      threadId: 'thread-1',
      text: 'steer the dead',
      origin: 'agent',
      targetAgentIds: ['agent-1'],
      targetRunId: 'run-dead',
    });

    const result = await drainThreadMessageQueue(deps, 'thread-1');

    expect(result).toEqual({ status: 'empty' });
    expect(sent).toHaveLength(0);
    expect(undelivered()).toHaveLength(0);
  });

  test('clears a steering item whose target run is terminal', async () => {
    const { db, deps, sent, seedRun, undelivered } = setup();
    seedRun({ runId: 'run-dead', threadId: 'thread-1', status: 'completed' });
    enqueueThreadMessage(db, {
      threadId: 'thread-1',
      text: 'steer the finished',
      origin: 'agent',
      targetAgentIds: ['agent-1'],
      targetRunId: 'run-dead',
    });

    const result = await drainThreadMessageQueue(deps, 'thread-1');

    expect(result).toEqual({ status: 'empty' });
    expect(sent).toHaveLength(0);
    expect(undelivered()).toHaveLength(0);
  });

  test('leaves a steering item for a live run undelivered and reports busy', async () => {
    const { db, deps, sent, seedRun, undelivered } = setup();
    seedRun({ runId: 'run-live', threadId: 'thread-1', status: 'running' });
    enqueueThreadMessage(db, {
      threadId: 'thread-1',
      text: 'steer the live',
      origin: 'agent',
      targetAgentIds: ['agent-1'],
      targetRunId: 'run-live',
    });

    const result = await drainThreadMessageQueue(deps, 'thread-1');

    expect(result).toEqual({ status: 'busy' });
    expect(sent).toHaveLength(0);
    expect(undelivered()).toHaveLength(1);
  });

  test('drops a dead steering head and delivers the thread-scoped item behind it', async () => {
    const { db, deps, delivered, markUndeliveredQueuedAt, seedRun, sent, undelivered } = setup();
    seedRun({ runId: 'run-dead', threadId: 'thread-1', status: 'cancelled' });
    enqueueThreadMessage(db, {
      threadId: 'thread-1',
      text: 'steer the dead',
      origin: 'agent',
      targetAgentIds: ['agent-1'],
      targetRunId: 'run-dead',
    });
    markUndeliveredQueuedAt('2026-01-02T00:00:00.000Z');
    enqueueThreadMessage(db, {
      threadId: 'thread-1',
      text: 'background report',
      origin: 'background-agent',
      targetAgentIds: ['agent-1'],
      clientEventId: 'bg-report:run-child-9',
    });

    const result = await drainThreadMessageQueue(deps, 'thread-1');

    expect(result.status).toBe('delivered');
    expect(sent).toHaveLength(1);
    expect(sent[0]?.text).toBe('background report');
    expect(delivered).toHaveLength(1);
    expect(undelivered()).toHaveLength(0);
  });

  test('delivers a thread-scoped item when no run is active', async () => {
    const { db, deps, delivered, sent } = setup();
    enqueueThreadMessage(db, {
      threadId: 'thread-1',
      text: 'wake report',
      origin: 'background-agent',
      targetAgentIds: ['agent-1'],
    });

    const result = await drainThreadMessageQueue(deps, 'thread-1');

    expect(result.status).toBe('delivered');
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ threadId: 'thread-1', agentId: 'agent-1' });
    if (result.status === 'delivered') {
      expect(delivered[0]?.runId).toBe(result.runId);
    }
  });
});

describe('startup queue sweep', () => {
  test('lists distinct stuck threads and clears dead steering rows at boot', async () => {
    const { db, deps, markUndeliveredQueuedAt, sent } = setup();
    enqueueThreadMessage(db, {
      threadId: 'thread-1',
      text: 'report A',
      origin: 'background-agent',
      targetAgentIds: ['agent-1'],
    });
    markUndeliveredQueuedAt('2026-01-02T00:00:00.000Z');
    enqueueThreadMessage(db, {
      threadId: 'thread-1',
      text: 'report B',
      origin: 'background-agent',
      targetAgentIds: ['agent-1'],
    });
    enqueueThreadMessage(db, {
      threadId: 'thread-2',
      text: 'steer dead',
      origin: 'agent',
      targetAgentIds: ['agent-1'],
      targetRunId: 'run-gone',
    });

    const threadIds = listUndeliveredQueueThreadIds(db);
    expect(threadIds.sort()).toEqual(['thread-1', 'thread-2']);
    sweepQueuedThreads(
      db,
      (threadId) => drainThreadMessageQueue(deps, threadId),
      () => {},
    );
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(sent.map((input) => input.text)).toEqual(['report A']);
    const remaining = listUndeliveredQueueThreadIds(db);
    expect(remaining).toEqual(['thread-1']);
    expect(
      db
        .select({ text: threadMessageQueueTable.text })
        .from(threadMessageQueueTable)
        .where(isNull(threadMessageQueueTable.deliveredAt))
        .all(),
    ).toEqual([{ text: 'report B' }]);
  });

  test('drainThreadQueueSoon kicks the claimer when the thread is busy', async () => {
    const { db, deps, lifecycle, seedRun } = setup();
    seedRun({ runId: 'run-live', threadId: 'thread-9', status: 'running' });
    enqueueThreadMessage(db, {
      threadId: 'thread-9',
      text: 'later report',
      origin: 'background-agent',
      targetAgentIds: ['agent-1'],
    });
    let kicks = 0;

    drainThreadQueueSoon(
      (threadId) => drainThreadMessageQueue(deps, threadId),
      () => {
        kicks += 1;
      },
      'thread-9',
    );
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(kicks).toBe(1);
    expect(lifecycle.runs.get('run-live')?.status).toBe('running');
  });
});
