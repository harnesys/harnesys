import { describe, expect, test } from 'bun:test';
import type {
  CapabilityScope,
  EpisodicHit,
  EpisodicSearchInput,
  RunEventStore,
  SessionEvent,
} from 'harnesys';
import type { AgentRecord } from '../../../domain/agent/agent.ts';
import type { ThreadKind, ThreadRecord } from '../../../domain/thread/thread.ts';
import { FakeTail } from './org-manager.port.fakes.ts';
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

function thread(id: string, orgId = 'org-1', kind: ThreadKind = 'chat'): ThreadRecord {
  return {
    id,
    orgId,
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

function agent(id: string): AgentRecord {
  return {
    id,
    orgId: 'org-1',
    name: id,
    role: 'coder',
    instructions: '',
    budgetUsdDaily: 10,
    level: 'top',
    parentId: null,
    departmentId: null,
    ownerActorId: null,
    executionProfileId: null,
    status: 'active',
    sharedSourceIds: [],
    sourceLevels: {},
    secretNames: [],
    skills: [],
    mcpServers: [],
    enabledPlugins: {},
    defaultModeId: null,
    config: {},
    hooks: [],
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  };
}

function message(threadSeq: number, text: string): SessionEvent {
  return { type: 'user', text, threadSeq, conversational: true };
}

class FakeEvents implements RunEventStore {
  byThread = new Map<string, SessionEvent[]>();

  async listByThread(threadId: string): Promise<SessionEvent[]> {
    return this.byThread.get(threadId) ?? [];
  }

  async eventAt(threadId: string, threadSeq: number): Promise<SessionEvent | null> {
    return (
      (this.byThread.get(threadId) ?? []).find((event) => event.threadSeq === threadSeq) ?? null
    );
  }

  append(): Promise<SessionEvent[]> {
    throw new Error('not used');
  }

  tail(): Promise<SessionEvent[]> {
    throw new Error('not used');
  }

  latestSeq(): Promise<number> {
    throw new Error('not used');
  }

  listByRun(): Promise<SessionEvent[]> {
    throw new Error('not used');
  }

  hasRun(): Promise<boolean> {
    throw new Error('not used');
  }

  appendForThread(): SessionEvent[] {
    throw new Error('not used');
  }

  truncateThreadFrom(): Promise<never> {
    throw new Error('not used');
  }

  removeEvent(): Promise<never> {
    throw new Error('not used');
  }
  removeEventRange(): Promise<never> {
    throw new Error('not used');
  }

  next(): number {
    throw new Error('not used');
  }
}

class FakeEpisodic {
  calls: EpisodicSearchInput[] = [];
  hits: EpisodicHit[] = [];

  async search(input: EpisodicSearchInput): Promise<EpisodicHit[]> {
    this.calls.push(input);
    return this.hits;
  }
}

function setup() {
  const threads = new MemoryThreads();
  threads.rows = [thread('thread-1'), thread('thread-2'), thread('thread-9', 'org-9')];
  const threadMembers = new MemoryThreadMembers();
  const actors = new MemoryActorStore();
  const agents = new MemoryAgents();
  agents.rows = [agent('agent-1')];
  addAgentMember(threadMembers, actors, 'org-1', 'thread-1', 'agent-1');
  addAgentMember(threadMembers, actors, 'org-1', 'thread-2', 'agent-1');
  const events = new FakeEvents();
  const episodes = new FakeEpisodic();
  const tail = new FakeTail();
  const port = new OrgThreadsPort({
    threads,
    threadMembers,
    actors,
    agents,
    events: events,
    episodic: episodes,
    tail,
  });
  return { port, events, episodes, tail };
}

describe('OrgThreadsPort history', () => {
  test('reads the current thread by default', async () => {
    const { port, events } = setup();
    events.byThread.set('thread-1', [message(1, 'hello'), message(2, 'world')]);
    const page = await port.history(SCOPE, {});
    expect(page.messages.map((row) => row.text)).toEqual(['hello', 'world']);
  });

  test('rejects a thread from another org', async () => {
    const { port } = setup();
    await expect(port.history(SCOPE, { threadId: 'thread-9' })).rejects.toThrow(
      'thread not found: thread-9',
    );
  });
});

describe('OrgThreadsPort search', () => {
  test('searches the current thread transcript by default', async () => {
    const { port, events, episodes } = setup();
    events.byThread.set('thread-1', [message(1, 'deploy checklist')]);
    const result = await port.search(SCOPE, { query: 'deploy' });
    expect(result.hits.map((row) => row.text)).toEqual(['deploy checklist']);
    expect(episodes.calls).toHaveLength(0);
  });

  test('scope=org delegates to episodic with conversational-only rows', async () => {
    const { port, episodes } = setup();
    episodes.hits = [
      { threadId: 'thread-2', threadSeq: 4, role: 'assistant', text: 'done: deploy' },
    ];
    const result = await port.search(SCOPE, { query: 'deploy', scope: 'org' });
    expect(episodes.calls).toEqual([
      {
        orgId: 'org-1',
        query: 'deploy',
        limit: 10,
        conversationalOnly: true,
      },
    ]);
    expect(result.hits).toEqual([
      { threadId: 'thread-2', threadSeq: 4, role: 'assistant', text: 'done: deploy' },
    ]);
    expect(result.hasMore).toBe(false);
  });

  test('scope=org validates a narrowing threadId against the org', async () => {
    const { port, episodes } = setup();
    await expect(
      port.search(SCOPE, { query: 'deploy', scope: 'org', threadId: 'thread-9' }),
    ).rejects.toThrow('thread not found: thread-9');
    expect(episodes.calls).toHaveLength(0);
  });
});

describe('OrgThreadsPort tail', () => {
  test('clamps the limit and checks the org boundary', async () => {
    const { port, tail } = setup();
    await port.tail(SCOPE, { threadId: 'thread-2', limit: 500 });
    expect(tail.calls).toEqual([{ orgId: 'org-1', threadId: 'thread-2', limit: 100 }]);
    await expect(port.tail(SCOPE, { threadId: 'thread-9', limit: 10 })).rejects.toThrow(
      'thread not found: thread-9',
    );
  });

  test('reads the current thread when threadId is omitted', async () => {
    const { port, tail } = setup();
    await port.tail(SCOPE, { limit: 10 });
    expect(tail.calls).toEqual([{ orgId: 'org-1', threadId: 'thread-1', limit: 10 }]);
  });
});

describe('OrgThreadsPort hidden workflow threads', () => {
  test('hidden workflow threads are excluded from lists, search hits and direct lookup', async () => {
    const { port, episodes } = setup();
    const threads = new MemoryThreads();
    threads.rows = [thread('thread-1'), thread('thread-hidden', 'org-1', 'workflow')];
    const threadMembers = new MemoryThreadMembers();
    const actors = new MemoryActorStore();
    const agents = new MemoryAgents();
    agents.rows = [agent('agent-1')];
    addAgentMember(threadMembers, actors, 'org-1', 'thread-1', 'agent-1');
    const events = new FakeEvents();
    episodes.hits = [
      { threadId: 'thread-hidden', threadSeq: 1, role: 'assistant', text: 'secret' },
      { threadId: 'thread-1', threadSeq: 2, role: 'assistant', text: 'visible' },
    ];
    const hiddenPort = new OrgThreadsPort({
      threads,
      threadMembers,
      actors,
      agents,
      events,
      episodic: episodes,
      tail: new FakeTail(),
    });
    const listed = await hiddenPort.list(SCOPE);
    expect(listed.map((item) => item.id)).toEqual(['thread-1']);
    const searched = await hiddenPort.search(SCOPE, { query: 'secret', scope: 'org' });
    expect(searched.hits.map((hit) => hit.threadId)).toEqual(['thread-1']);
    await expect(hiddenPort.history(SCOPE, { threadId: 'thread-hidden' })).rejects.toThrow(
      'thread not found: thread-hidden',
    );
    void port;
  });

  test('subagent threads are searchable when their parent is visible and hidden under workflow', async () => {
    const threads = new MemoryThreads();
    threads.rows = [
      thread('thread-1'),
      { ...thread('thread-child', 'org-1', 'subagent'), parentThreadId: 'thread-1' },
      thread('thread-hidden', 'org-1', 'workflow'),
      { ...thread('thread-hidden-child', 'org-1', 'subagent'), parentThreadId: 'thread-hidden' },
    ];
    const threadMembers = new MemoryThreadMembers();
    const actors = new MemoryActorStore();
    const agents = new MemoryAgents();
    agents.rows = [agent('agent-1')];
    addAgentMember(threadMembers, actors, 'org-1', 'thread-1', 'agent-1');
    const events = new FakeEvents();
    events.byThread.set('thread-child', [message(1, 'deploy child')]);
    const episodes = new FakeEpisodic();
    episodes.hits = [
      { threadId: 'thread-hidden-child', threadSeq: 1, role: 'assistant', text: 'deploy hidden' },
      { threadId: 'thread-child', threadSeq: 1, role: 'assistant', text: 'deploy child' },
    ];
    const childPort = new OrgThreadsPort({
      threads,
      threadMembers,
      actors,
      agents,
      events,
      episodic: episodes,
      tail: new FakeTail(),
    });
    const explicit = await childPort.search(SCOPE, { query: 'deploy', threadId: 'thread-child' });
    expect(explicit.hits.map((hit) => hit.threadId)).toEqual(['thread-child']);
    await expect(
      childPort.search(SCOPE, { query: 'deploy', threadId: 'thread-hidden' }),
    ).rejects.toThrow('thread not found: thread-hidden');
    const orgWide = await childPort.search(SCOPE, { query: 'deploy', scope: 'org' });
    expect(orgWide.hits.map((hit) => hit.threadId)).toEqual(['thread-child']);
  });
});
