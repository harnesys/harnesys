import { describe, expect, test } from 'bun:test';
import type { CapabilityScope } from 'harnesys';
import type { AgentRecord } from '../../../domain/agent/agent.ts';
import { AgentRegistryPort } from '../../../domain/agent/agent-registry.port.ts';
import type { ThreadRecord } from '../../../domain/thread/thread.ts';
import { ThreadRepositoryPort } from '../../../domain/thread/thread-repository.port.ts';
import { listAgentLocalModes } from './org-agents-modes.ts';

const ORG_ID = 'org-1';
const THREAD_ID = 'thread-1';
const scope: CapabilityScope = {
  orgId: ORG_ID,
  agentId: 'agent-1',
  sourceIds: [],
  threadId: THREAD_ID,
};

class MemoryAgents extends AgentRegistryPort {
  constructor(private readonly agent: AgentRecord) {
    super();
  }
  async list(): Promise<AgentRecord[]> {
    return [this.agent];
  }
  async findById(): Promise<AgentRecord | undefined> {
    return this.agent;
  }
  async findByName(): Promise<AgentRecord | undefined> {
    return undefined;
  }
  async insert(): Promise<AgentRecord> {
    throw new Error('not used');
  }
  async update(): Promise<AgentRecord> {
    throw new Error('not used');
  }
  async delete(): Promise<void> {
    throw new Error('not used');
  }
}

class MemoryThreads extends ThreadRepositoryPort {
  public thread: ThreadRecord | undefined;
  async listByOrg(): Promise<ThreadRecord[]> {
    return this.thread === undefined ? [] : [this.thread];
  }
  async listActiveRuns(): Promise<never[]> {
    return [];
  }
  async findActiveRun(): Promise<undefined> {
    return undefined;
  }
  async findById(_orgId: string, _id: string): Promise<ThreadRecord | undefined> {
    return this.thread;
  }
  async findByDmKey(): Promise<ThreadRecord | undefined> {
    return undefined;
  }
  async findLatestChatWithAgent(): Promise<ThreadRecord | undefined> {
    return undefined;
  }
  async insert(): Promise<ThreadRecord> {
    throw new Error('not used');
  }
  async patch(): Promise<ThreadRecord> {
    throw new Error('not used');
  }
  async updateTitle(): Promise<ThreadRecord> {
    throw new Error('not used');
  }
  async touch(): Promise<void> {}
  async delete(): Promise<void> {
    throw new Error('not used');
  }
  async deleteByAgent(): Promise<void> {
    throw new Error('not used');
  }
  async listByIssue(): Promise<ThreadRecord[]> {
    return [];
  }
  async findByIssueAndAgent(): Promise<ThreadRecord | undefined> {
    return undefined;
  }
  async threadIdsWithRuns(): Promise<Set<string>> {
    return new Set();
  }
  async threadHasRuns(): Promise<boolean> {
    return false;
  }
  async lockForDeletion(): Promise<void> {}
}

function agentOf(defaultModeId: string | null): AgentRecord {
  const now = new Date().toISOString();
  return {
    id: 'agent-1',
    orgId: ORG_ID,
    name: 'Worker',
    role: 'dev',
    instructions: 'work',
    budgetUsdDaily: null,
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
    defaultModeId,
    defaultRunDirectory: null,
    config: {},
    hooks: [],
    createdAt: now,
    updatedAt: now,
  };
}

function threadOf(metadata: Record<string, unknown>): ThreadRecord {
  const now = new Date().toISOString();
  return {
    id: THREAD_ID,
    orgId: ORG_ID,
    title: 't',
    kind: 'chat',
    visibility: 'org',
    dmKey: null,
    autoReplyAgentId: null,
    policy: { version: 1 },
    lastThreadSeq: 0,
    conversationCount: 0,
    parentThreadId: null,
    forkAt: null,
    inheritedEventCount: 0,
    metadata,
    runProfileId: null,
    runDirectory: null,
    workspaceRef: null,
    createdAt: now,
    updatedAt: now,
  };
}

describe('listAgentLocalModes active attribution', () => {
  test('a thread-bound mode wins over the agent default and is attributed to the thread', async () => {
    const threads = new MemoryThreads();
    threads.thread = threadOf({ runMode: 'genie-ops' });
    const local = await listAgentLocalModes(
      new MemoryAgents(agentOf('chat')),
      threads,
      scope,
      'agent-1',
    );
    expect(local.active).toEqual({ modeId: 'genie-ops', source: 'thread' });
    expect(local.modeId).toBe('chat');
  });

  test('without a thread binding the active mode is the agent default', async () => {
    const threads = new MemoryThreads();
    threads.thread = threadOf({});
    const local = await listAgentLocalModes(
      new MemoryAgents(agentOf('chat')),
      threads,
      scope,
      'agent-1',
    );
    expect(local.active).toEqual({ modeId: 'chat', source: 'agent-default' });
  });

  test('no thread binding and no agent default resolves to none', async () => {
    const threads = new MemoryThreads();
    threads.thread = threadOf({});
    const local = await listAgentLocalModes(
      new MemoryAgents(agentOf(null)),
      threads,
      scope,
      'agent-1',
    );
    expect(local.active).toEqual({ modeId: null, source: 'none' });
  });

  test('a missing thread record falls through to the agent layer', async () => {
    const threads = new MemoryThreads();
    threads.thread = undefined;
    const local = await listAgentLocalModes(
      new MemoryAgents(agentOf('chat')),
      threads,
      scope,
      'agent-1',
    );
    expect(local.active).toEqual({ modeId: 'chat', source: 'agent-default' });
  });

  test('a host without a thread repository degrades to the agent layer', async () => {
    const local = await listAgentLocalModes(
      new MemoryAgents(agentOf(null)),
      undefined,
      scope,
      'agent-1',
    );
    expect(local.active).toEqual({ modeId: null, source: 'none' });
  });
});
