import { describe, expect, test } from 'bun:test';
import type { ThreadKind } from '@harnesys/contracts';
import type { CapabilityScope } from 'harnesys';
import type {
  EnqueueLocalThreadMessageInput,
  EnqueueLocalThreadMessageResult,
  QueuedThreadMessage,
  ThreadQueueDrainResult,
} from '../../../domain/thread/local-executor.port.ts';
import { LocalExecutorPort } from '../../../domain/thread/local-executor.port.ts';
import type { ThreadRecord } from '../../../domain/thread/thread.ts';
import { OrgThreadsPort } from './org-threads.port.ts';
import {
  addAgentMember,
  MemoryActorStore,
  MemoryAgents,
  MemoryThreadMembers,
  MemoryThreads,
} from './wire-org-packs.fakes.ts';

const SCOPE: CapabilityScope = {
  orgId: 'org-1',
  agentId: 'agent-1',
  sourceIds: [],
  threadId: 'thread-1',
};

function thread(id: string, kind: ThreadKind = 'chat'): ThreadRecord {
  return {
    id,
    orgId: 'org-1',
    title: id,
    kind,
    visibility: 'org',
    dmKey: null,
    autoReplyAgentId: null,
    policy: { version: 1 },
    lastThreadSeq: 0,
    conversationCount: 0,
    parentThreadId: null,
    forkAt: null,
    inheritedEventCount: 0,
    metadata: {},
    runProfileId: null,
    workspaceRef: null,
    archivedAt: null,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  };
}

function queued(itemId: string, patch: Partial<QueuedThreadMessage> = {}): QueuedThreadMessage {
  return {
    itemId,
    threadId: 'thread-2',
    targetAgentId: 'agent-9',
    targetRunId: null,
    text: `note ${itemId}`,
    origin: 'agent',
    clientEventId: null,
    mentionedActorIds: [],
    queuedAt: '2026-01-01T00:00:00.000Z',
    deliveredAt: null,
    ...patch,
  };
}

interface ExecutorCalls {
  enqueued: Array<{ orgId: string; input: EnqueueLocalThreadMessageInput }>;
  drains: Array<{ orgId: string; threadId: string }>;
  lists: Array<{ orgId: string; threadId: string; limit?: number }>;
}

function fakeExecutor(options: {
  calls: ExecutorCalls;
  duplicate?: boolean;
  drain?: ThreadQueueDrainResult;
  queue?: QueuedThreadMessage[];
}): LocalExecutorPort {
  const fake = Object.create(LocalExecutorPort.prototype) as LocalExecutorPort;
  fake.enqueueThreadMessage = (orgId: string, input: EnqueueLocalThreadMessageInput) => {
    options.calls.enqueued.push({ orgId, input });
    const result: EnqueueLocalThreadMessageResult = {
      threadSeq: null,
      itemIds: options.duplicate ? [] : ['item-1'],
      duplicate: options.duplicate === true,
    };
    return Promise.resolve(result);
  };
  fake.drainMessageQueue = (orgId: string, threadId: string) => {
    options.calls.drains.push({ orgId, threadId });
    return Promise.resolve(options.drain ?? { status: 'empty' });
  };
  fake.listThreadQueue = (orgId: string, threadId: string, limit?: number) => {
    options.calls.lists.push({ orgId, threadId, limit });
    const rows = options.queue ?? [];
    return Promise.resolve(limit === undefined ? rows : rows.slice(0, limit));
  };
  return fake;
}

function setup(executor?: LocalExecutorPort) {
  const threads = new MemoryThreads();
  threads.rows = [
    thread('thread-1'),
    thread('thread-2'),
    thread('thread-3', 'group'),
    { ...thread('thread-9'), orgId: 'org-9' },
  ];
  const threadMembers = new MemoryThreadMembers();
  const actors = new MemoryActorStore();
  addAgentMember(threadMembers, actors, 'org-1', 'thread-2', 'agent-9');
  addAgentMember(threadMembers, actors, 'org-1', 'thread-3', 'agent-9');
  const port = new OrgThreadsPort({
    threads,
    threadMembers,
    actors,
    agents: new MemoryAgents(),
    ...(executor === undefined ? {} : { executor }),
  });
  return { port, threads, threadMembers };
}

function calls(): ExecutorCalls {
  return { enqueued: [], drains: [], lists: [] };
}

describe('OrgThreadsPort wake', () => {
  test('enqueues a queue-only item for the thread agent and reports delivery', async () => {
    const received = calls();
    const { port } = setup(
      fakeExecutor({
        calls: received,
        drain: { status: 'delivered', runId: 'run-9' },
      }),
    );
    const result = await port.wake(SCOPE, 'thread-2', { text: 'resume', dedupKey: 'retry-1' });
    expect(result).toEqual({ status: 'delivered', runId: 'run-9' });
    expect(received.enqueued).toEqual([
      {
        orgId: 'org-1',
        input: {
          threadId: 'thread-2',
          text: 'resume',
          origin: 'agent',
          targetAgentIds: ['agent-9'],
          clientEventId: 'agent-wake:agent-1:retry-1',
        },
      },
    ]);
    expect(received.drains).toEqual([{ orgId: 'org-1', threadId: 'thread-2' }]);
  });

  test('without a dedupKey enqueues with a null clientEventId', async () => {
    const received = calls();
    const { port } = setup(fakeExecutor({ calls: received }));
    await port.wake(SCOPE, 'thread-2', { text: 'again' });
    expect(received.enqueued[0]?.input.clientEventId).toBeNull();
  });

  test('a store duplicate maps to coalesced without draining', async () => {
    const received = calls();
    const { port } = setup(fakeExecutor({ calls: received, duplicate: true }));
    expect(await port.wake(SCOPE, 'thread-2', { text: 'hi', dedupKey: 'k' })).toEqual({
      status: 'coalesced',
    });
    expect(received.drains).toHaveLength(0);
  });

  test('busy and empty drain results map to queued reasons', async () => {
    const busy = calls();
    const portBusy = setup(fakeExecutor({ calls: busy, drain: { status: 'busy' } })).port;
    expect(await portBusy.wake(SCOPE, 'thread-2', { text: 'hi' })).toEqual({
      status: 'queued',
      reason: 'active_run',
    });
    const parked = calls();
    const portParked = setup(
      fakeExecutor({ calls: parked, drain: { status: 'busy', reason: 'pending_ask' } }),
    ).port;
    expect(await portParked.wake(SCOPE, 'thread-2', { text: 'hi' })).toEqual({
      status: 'queued',
      reason: 'pending_ask',
    });
    const empty = calls();
    const portEmpty = setup(fakeExecutor({ calls: empty, drain: { status: 'empty' } })).port;
    expect(await portEmpty.wake(SCOPE, 'thread-2', { text: 'hi' })).toEqual({
      status: 'queued',
      reason: 'active_run',
    });
  });

  test('rejects unknown threads with a threads list hint', async () => {
    const { port } = setup(fakeExecutor({ calls: calls() }));
    await expect(port.wake(SCOPE, 'thread-8', { text: 'hi' })).rejects.toThrow(
      'thread not found: thread-8 — list threads with threads action "list"',
    );
  });

  test('rejects group threads before touching the queue', async () => {
    const received = calls();
    const { port } = setup(fakeExecutor({ calls: received }));
    await expect(port.wake(SCOPE, 'thread-3', { text: 'hi' })).rejects.toThrow(
      'threads action "wake" is not available in group threads: thread-3 — address the agent in the group chat instead',
    );
    expect(received.enqueued).toHaveLength(0);
  });

  test('errors when the thread has no agent', async () => {
    const { port } = setup(fakeExecutor({ calls: calls() }));
    await expect(port.wake(SCOPE, 'thread-1', { text: 'hi' })).rejects.toThrow(
      'thread thread-1 has no agent member to wake; add an agent in thread settings first',
    );
  });

  test('degrades when the executor is not wired', async () => {
    const { port } = setup();
    await expect(port.wake(SCOPE, 'thread-2', { text: 'hi' })).rejects.toThrow(
      'threads action "wake" is unavailable: executor is not wired',
    );
  });
});

describe('OrgThreadsPort queue', () => {
  test('lists undelivered items with a clamped limit', async () => {
    const received = calls();
    const { port } = setup(
      fakeExecutor({
        calls: received,
        queue: [
          queued('item-1'),
          queued('item-2', { targetRunId: 'run-7', origin: 'background-agent' }),
        ],
      }),
    );
    const items = await port.queue(SCOPE, { threadId: 'thread-2', limit: 500 });
    expect(received.lists).toEqual([{ orgId: 'org-1', threadId: 'thread-2', limit: 100 }]);
    const current = await port.queue({ ...SCOPE, threadId: 'thread-2' }, { limit: 10 });
    expect(current).toEqual(items);
    expect(received.lists.at(-1)).toEqual({ orgId: 'org-1', threadId: 'thread-2', limit: 10 });
    expect(items).toEqual([
      {
        itemId: 'item-1',
        text: 'note item-1',
        origin: 'agent',
        targetRunId: null,
        clientEventId: null,
        queuedAt: '2026-01-01T00:00:00.000Z',
      },
      {
        itemId: 'item-2',
        text: 'note item-2',
        origin: 'background-agent',
        targetRunId: 'run-7',
        clientEventId: null,
        queuedAt: '2026-01-01T00:00:00.000Z',
      },
    ]);
  });

  test('checks the org boundary and degrades without an executor', async () => {
    const { port } = setup(fakeExecutor({ calls: calls() }));
    await expect(port.queue(SCOPE, { threadId: 'thread-9', limit: 10 })).rejects.toThrow(
      'thread not found: thread-9',
    );
    const bare = setup();
    await expect(bare.port.queue(SCOPE, { threadId: 'thread-2', limit: 10 })).rejects.toThrow(
      'threads action "inbox" is unavailable: executor is not wired',
    );
  });
});
