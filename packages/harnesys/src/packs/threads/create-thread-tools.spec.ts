import { describe, expect, test } from 'bun:test';
import { validateToolInput } from '../../application/tool-registry.ts';
import type { CapabilityScope } from '../../domain/pack.ts';
import type {
  ThreadCreateInput,
  ThreadQueueItem,
  ThreadSummary,
  ThreadsPort,
  ThreadUpdateInput,
  ThreadWakeResult,
} from '../../ports/threads.ts';
import { createThreadTools } from './create-thread-tools.ts';

const scope: CapabilityScope = {
  orgId: 'org-1',
  agentId: 'agent-1',
  sourceIds: [],
  threadId: 'thread-1',
};

const ctx = { cwd: '/tmp', paths: { allow: [] }, agentId: 'agent-1' };
type ThreadsListOut = { threads: Array<Record<string, unknown>> } & Record<string, unknown>;

class FakeThreads implements ThreadsPort {
  calls: Array<{ method: string; scope: CapabilityScope }> = [];
  wakeCalls: Array<{ threadId: string; text: string; dedupKey?: string }> = [];
  wakeResult: ThreadWakeResult = { status: 'delivered', runId: 'run-9' };
  wakeFailure?: Error;
  tailCalls: Array<{ threadId?: string; limit: number }> = [];
  queueCalls: Array<{ threadId?: string; limit: number }> = [];
  queueItems: ThreadQueueItem[] = [];
  createCalls: ThreadCreateInput[] = [];
  updateCalls: Array<{ threadId: string; input: ThreadUpdateInput }> = [];
  removeCalls: string[] = [];
  listRows: ThreadSummary[] = [
    {
      id: 'thread-1',
      title: 'current',
      kind: 'chat',
      agentId: 'agent-1',
      agentName: 'coder',
      members: [
        {
          actorId: 'actor-agent-1',
          kind: 'agent' as const,
          displayName: 'coder',
          handle: null,
          agentId: 'agent-1',
          role: 'member' as const,
        },
      ],
    },
  ];

  private summary(): ThreadSummary {
    return {
      id: 'thread-9',
      title: 'new thread',
      kind: 'group',
      agentId: 'agent-1',
      agentName: 'coder',
      members: [],
    };
  }

  create(input: CapabilityScope, body: ThreadCreateInput): Promise<ThreadSummary> {
    this.calls.push({ method: 'create', scope: input });
    this.createCalls.push(body);
    return Promise.resolve(this.summary());
  }

  update(
    input: CapabilityScope,
    threadId: string,
    body: ThreadUpdateInput,
  ): Promise<ThreadSummary> {
    this.calls.push({ method: 'update', scope: input });
    this.updateCalls.push({ threadId, input: body });
    return Promise.resolve(this.summary());
  }

  remove(input: CapabilityScope, threadId: string): Promise<void> {
    this.calls.push({ method: 'remove', scope: input });
    this.removeCalls.push(threadId);
    return Promise.resolve();
  }

  list(input: CapabilityScope): Promise<ThreadSummary[]> {
    this.calls.push({ method: 'list', scope: input });
    return Promise.resolve(this.listRows);
  }

  history(input: CapabilityScope) {
    this.calls.push({ method: 'history', scope: input });
    return Promise.resolve({ messages: [], hasMore: false, oldestSeq: null });
  }

  search(input: CapabilityScope) {
    this.calls.push({ method: 'search', scope: input });
    return Promise.resolve({ hits: [], hasMore: false });
  }

  tail(input: CapabilityScope, query: { threadId?: string; limit: number }) {
    this.calls.push({ method: 'tail', scope: input });
    this.tailCalls.push(query);
    return Promise.resolve([]);
  }

  wake(input: CapabilityScope, threadId: string, message: { text: string; dedupKey?: string }) {
    this.calls.push({ method: 'wake', scope: input });
    this.wakeCalls.push({ threadId, ...message });
    if (this.wakeFailure !== undefined) {
      return Promise.reject(this.wakeFailure);
    }
    return Promise.resolve(this.wakeResult);
  }

  queue(input: CapabilityScope, query: { threadId?: string; limit: number }) {
    this.calls.push({ method: 'queue', scope: input });
    this.queueCalls.push(query);
    return Promise.resolve(this.queueItems);
  }
}

function toolMap(port: ThreadsPort) {
  return new Map(
    createThreadTools({ threads: port, resolveScope: () => scope }).map((tool) => [
      tool.name,
      tool,
    ]),
  );
}

describe('threads pack tools', () => {
  test('registers focused thread tools instead of one god tool', () => {
    const tools = createThreadTools({ threads: new FakeThreads(), resolveScope: () => scope });
    expect(tools.map((tool) => tool.name)).toEqual([
      'threads_history',
      'threads_search',
      'threads_wake',
      'threads_member',
      'threads',
      'threads_manage',
    ]);
    const byName = toolMap(new FakeThreads());
    expect(byName.get('threads')?.input.properties?.action).toMatchObject({
      enum: ['list', 'tail', 'inbox'],
    });
    expect(byName.get('threads_manage')?.input.properties?.action).toMatchObject({
      enum: ['create', 'update', 'delete'],
    });
  });
  test('forwards the live scope and parsed input', async () => {
    const port = new FakeThreads();
    const byName = toolMap(port);
    const listed = await byName.get('threads')?.execute({ action: 'list' }, ctx);
    expect(listed).toMatchObject({
      threads: [
        {
          current: true,
          members: [
            {
              actorId: 'actor-agent-1',
              kind: 'agent',
              displayName: 'coder',
              agentId: 'agent-1',
              role: 'member',
            },
          ],
        },
      ],
    });
    await byName.get('threads_history')?.execute({ beforeSeq: 4, limit: 2 }, ctx);
    await byName.get('threads_search')?.execute({ query: 'deploy', scope: 'org' }, ctx);
    await byName.get('threads')?.execute({ action: 'tail', threadId: 'thread-2' }, ctx);
    expect(port.calls.map((call) => call.method)).toEqual(['list', 'history', 'search', 'tail']);
    expect(port.calls.every((call) => call.scope === scope)).toBe(true);
    expect(port.tailCalls).toEqual([{ threadId: 'thread-2', limit: 20 }]);
  });
  test('threads tail and inbox default to this chat without threadId', async () => {
    const port = new FakeThreads();
    const read = toolMap(port).get('threads');
    if (!read) {
      throw new Error('threads tool missing');
    }
    expect(validateToolInput(read.input, { action: 'tail' }).ok).toBe(true);
    expect(validateToolInput(read.input, { action: 'inbox' }).ok).toBe(true);
    await read.execute({ action: 'tail' }, ctx);
    await read.execute({ action: 'inbox' }, ctx);
    expect(port.tailCalls).toEqual([{ limit: 20 }]);
    expect(port.queueCalls).toEqual([{ limit: 20 }]);
  });
  test('threads_wake forwards threadId, text and dedupKey', async () => {
    const port = new FakeThreads();
    const result = await toolMap(port)
      .get('threads_wake')
      ?.execute({ threadId: 'thread-2', text: 'resume the migration', dedupKey: 'retry-1' }, ctx);
    expect(port.wakeCalls).toEqual([
      { threadId: 'thread-2', text: 'resume the migration', dedupKey: 'retry-1' },
    ]);
    expect(result).toEqual({ status: 'delivered', runId: 'run-9' });
  });
  test('threads_wake input schema bounds', () => {
    const wake = toolMap(new FakeThreads()).get('threads_wake');
    if (!wake) {
      throw new Error('threads_wake missing');
    }
    expect(validateToolInput(wake.input, { threadId: 't', text: 'hi' }).ok).toBe(true);
    expect(validateToolInput(wake.input, { threadId: 't' }).ok).toBe(false);
    expect(validateToolInput(wake.input, { text: 'hi' }).ok).toBe(false);
    expect(validateToolInput(wake.input, { threadId: 't', text: '' }).ok).toBe(false);
    expect(validateToolInput(wake.input, { threadId: 't', text: 'x'.repeat(8001) }).ok).toBe(false);
    expect(
      validateToolInput(wake.input, { threadId: 't', text: 'hi', dedupKey: 'k'.repeat(129) }).ok,
    ).toBe(false);
  });
  test('threads_wake maps port failures to { error }', async () => {
    const port = new FakeThreads();
    port.wakeFailure = new Error('threads_wake is not available in group threads: thread-2');
    const result = await toolMap(port)
      .get('threads_wake')
      ?.execute({ threadId: 'thread-2', text: 'hi' }, ctx);
    expect(result).toEqual({ error: 'threads_wake is not available in group threads: thread-2' });
  });
  test('threads inbox forwards the limit and defaults to 20', async () => {
    const port = new FakeThreads();
    port.queueItems = [
      {
        itemId: 'item-1',
        text: 'queued note',
        origin: 'agent',
        targetRunId: null,
        clientEventId: null,
        queuedAt: '2026-01-01T00:00:00.000Z',
      },
    ];
    const read = toolMap(port).get('threads');
    const listed = await read?.execute({ action: 'inbox', threadId: 'thread-2' }, ctx);
    expect(port.queueCalls).toEqual([{ threadId: 'thread-2', limit: 20 }]);
    expect(listed).toMatchObject([{ itemId: 'item-1' }]);
    await read?.execute({ action: 'inbox', threadId: 'thread-2', limit: 5 }, ctx);
    expect(port.queueCalls[1]).toEqual({ threadId: 'thread-2', limit: 5 });
  });
  test('threads_manage create, update and delete forward their input', async () => {
    const port = new FakeThreads();
    const manage = toolMap(port).get('threads_manage');
    const created = await manage?.execute(
      { action: 'create', title: 'sync', kind: 'group', agentIds: ['agent-1', 'agent-2'] },
      ctx,
    );
    expect(created).toMatchObject({ id: 'thread-9' });
    expect(port.createCalls).toEqual([
      { title: 'sync', kind: 'group', agentIds: ['agent-1', 'agent-2'] },
    ]);
    await manage?.execute(
      {
        action: 'update',
        threadId: 'thread-9',
        title: 'renamed',
        issueId: null,
        policy: { mentionGating: false },
      },
      ctx,
    );
    expect(port.updateCalls).toEqual([
      {
        threadId: 'thread-9',
        input: {
          issueId: null,
          policy: { mentionGating: false },
          meta: { title: 'renamed' },
        },
      },
    ]);
    await manage?.execute({ action: 'delete', threadId: 'thread-9' }, ctx);
    expect(port.removeCalls).toEqual(['thread-9']);
  });
  test('wake and inbox degrade on hosts without the port members', async () => {
    const bare: ThreadsPort = {
      list: () => Promise.resolve([]),
      history: () => Promise.resolve({ messages: [], hasMore: false, oldestSeq: null }),
      search: () => Promise.resolve({ hits: [], hasMore: false }),
      tail: () => Promise.resolve([]),
    };
    const byName = toolMap(bare);
    expect(
      await byName.get('threads_wake')?.execute({ threadId: 'thread-2', text: 'hi' }, ctx),
    ).toEqual({ error: 'threads_wake is unavailable: thread wake is not wired on this host' });
    expect(
      await byName.get('threads')?.execute({ action: 'inbox', threadId: 'thread-2' }, ctx),
    ).toMatchObject({
      error: 'threads action "inbox" is unavailable: thread queue is not wired on this host',
    });
  });
  test('threads list paginates and preserves currentThreadId when the current thread is off-page', async () => {
    const port = new FakeThreads();
    const base = port.listRows[0] as ThreadSummary;
    port.listRows = [
      base,
      { ...base, id: 'thread-2', title: 'second' },
      { ...base, id: 'thread-3', title: 'third' },
    ];
    const read = toolMap(port).get('threads');
    const page = (await read?.execute(
      { action: 'list', limit: 1, offset: 1 },
      ctx,
    )) as ThreadsListOut;
    expect(page.threads.map((row) => row.id)).toEqual(['thread-2']);
    expect(page.threads[0]?.current).toBe(false);
    expect(page).toMatchObject({ count: 1, total: 3, offset: 1, limit: 1, nextOffset: 2 });
    expect(page.currentThreadId).toBe('thread-1');
    expect(page.currentThreadInPage).toBe(false);
    const first = (await read?.execute({ action: 'list', limit: 1 }, ctx)) as ThreadsListOut;
    expect(first.threads[0]?.current).toBe(true);
    expect(first.currentThreadId).toBe('thread-1');
    expect(first.currentThreadInPage).toBeUndefined();
    const defaults = (await read?.execute({ action: 'list' }, ctx)) as ThreadsListOut;
    expect(defaults).toMatchObject({ count: 3, total: 3, offset: 0, limit: 50 });
    expect(defaults.nextOffset).toBeUndefined();
  });
  test('threads list compact omits members and returns memberCount', async () => {
    const out = (await toolMap(new FakeThreads())
      .get('threads')
      ?.execute({ action: 'list', compact: true }, ctx)) as ThreadsListOut;
    expect(out.threads[0]).toEqual({
      id: 'thread-1',
      title: 'current',
      kind: 'chat',
      agentId: 'agent-1',
      agentName: 'coder',
      current: true,
      memberCount: 1,
    });
  });

  test('threads list schema accepts pagination/compact and rejects unknown or invalid params', () => {
    const list = toolMap(new FakeThreads()).get('threads');
    if (!list) {
      throw new Error('threads missing');
    }
    expect(
      validateToolInput(list.input, { action: 'list', compact: true, limit: 10, offset: 0 }).ok,
    ).toBe(true);
    expect(validateToolInput(list.input, { action: 'list', unknown: true }).ok).toBe(false);
    expect(validateToolInput(list.input, { action: 'list', compact: 'yes' }).ok).toBe(false);
    expect(validateToolInput(list.input, { action: 'list', limit: 0 }).ok).toBe(false);
    expect(validateToolInput(list.input, { action: 'list', limit: 201 }).ok).toBe(false);
    expect(validateToolInput(list.input, { action: 'list', offset: -1 }).ok).toBe(false);
  });
});
