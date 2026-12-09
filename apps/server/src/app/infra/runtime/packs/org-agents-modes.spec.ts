import { describe, expect, test } from 'bun:test';
import type { CapabilityScope } from 'harnesys';
import type { AgentRecord } from '../../../domain/agent/agent.ts';
import { AgentRegistryPort } from '../../../domain/agent/agent-registry.port.ts';
import type { ModePresetRecord } from '../../../domain/mode-presets/mode-preset.ts';
import { ModePresetRegistryPort } from '../../../domain/mode-presets/mode-preset-registry.port.ts';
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

class MemoryPresets extends ModePresetRegistryPort {
  constructor(private readonly presets: ModePresetRecord[] = []) {
    super();
  }
  async list(): Promise<ModePresetRecord[]> {
    return this.presets;
  }
  async findById(_orgId: string, id: string): Promise<ModePresetRecord | undefined> {
    return this.presets.find((preset) => preset.id === id);
  }
  async insert(): Promise<ModePresetRecord> {
    throw new Error('not used');
  }
  async update(): Promise<ModePresetRecord> {
    throw new Error('not used');
  }
  async delete(): Promise<void> {
    throw new Error('not used');
  }
  async ensureSeeded(): Promise<void> {}
}

function presetOf(id: string): ModePresetRecord {
  const now = new Date().toISOString();
  return {
    orgId: ORG_ID,
    id,
    name: id,
    description: '',
    instructions: '',
    skills: [],
    packs: {},
    permissions: {},
    builtin: false,
    installedByDefault: false,
    createdAt: now,
    updatedAt: now,
  };
}

function agentOf(defaultModeId: string | null, modes: unknown[] = []): AgentRecord {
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
    config: modes.length === 0 ? {} : { modesJson: modes },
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

function threadsWith(metadata: Record<string, unknown> | undefined): MemoryThreads {
  const threads = new MemoryThreads();
  threads.thread = metadata === undefined ? undefined : threadOf(metadata);
  return threads;
}

describe('listAgentLocalModes active attribution', () => {
  test('a thread-bound preset wins over the agent default and is attributed to the thread', async () => {
    const local = await listAgentLocalModes(
      {
        agents: new MemoryAgents(agentOf('chat')),
        threads: threadsWith({ runMode: 'genie-ops' }),
        presets: new MemoryPresets([presetOf('genie-ops'), presetOf('chat')]),
      },
      scope,
      'agent-1',
    );
    expect(local.active).toEqual({ modeId: 'genie-ops', source: 'thread' });
    expect(local.modeId).toBe('chat');
  });

  test('a thread-bound agent-local mode is attributed without touching the preset store', async () => {
    const local = await listAgentLocalModes(
      {
        agents: new MemoryAgents(agentOf('chat', [{ id: 'genie-ops', name: 'Genie Ops' }])),
        threads: threadsWith({ runMode: 'genie-ops' }),
        presets: new MemoryPresets([]),
      },
      scope,
      'agent-1',
    );
    expect(local.active).toEqual({ modeId: 'genie-ops', source: 'thread' });
  });

  test('without a thread binding the active mode is the agent default', async () => {
    const local = await listAgentLocalModes(
      {
        agents: new MemoryAgents(agentOf('chat')),
        threads: threadsWith({}),
        presets: new MemoryPresets([presetOf('chat')]),
      },
      scope,
      'agent-1',
    );
    expect(local.active).toEqual({ modeId: 'chat', source: 'agent-default' });
  });

  test('no thread binding and no agent default resolves to none', async () => {
    const local = await listAgentLocalModes(
      { agents: new MemoryAgents(agentOf(null)), threads: threadsWith({}) },
      scope,
      'agent-1',
    );
    expect(local.active).toEqual({ modeId: null, source: 'none' });
  });

  test('the built-in default sentinel yields none, not a mode the run never gets', async () => {
    const local = await listAgentLocalModes(
      {
        agents: new MemoryAgents(agentOf('chat')),
        threads: threadsWith({ runMode: 'default' }),
        presets: new MemoryPresets([presetOf('chat')]),
      },
      scope,
      'agent-1',
    );
    expect(local.active).toEqual({ modeId: null, source: 'none' });
  });

  test('a dangling thread binding yields none instead of naming a mode the run does not get', async () => {
    const local = await listAgentLocalModes(
      {
        agents: new MemoryAgents(agentOf('chat')),
        threads: threadsWith({ runMode: 'deleted-preset' }),
        presets: new MemoryPresets([presetOf('chat')]),
      },
      scope,
      'agent-1',
    );
    expect(local.active).toEqual({ modeId: null, source: 'none' });
  });

  test('a dangling agent default yields none', async () => {
    const local = await listAgentLocalModes(
      {
        agents: new MemoryAgents(agentOf('ghost')),
        threads: threadsWith({}),
        presets: new MemoryPresets([presetOf('chat')]),
      },
      scope,
      'agent-1',
    );
    expect(local.active).toEqual({ modeId: null, source: 'none' });
  });

  test('a missing thread record omits the attribution instead of guessing the agent layer', async () => {
    const local = await listAgentLocalModes(
      { agents: new MemoryAgents(agentOf('chat')), threads: threadsWith(undefined) },
      scope,
      'agent-1',
    );
    expect(local.active).toBeUndefined();
    expect('active' in local).toBe(false);
    expect(local.modeId).toBe('chat');
  });

  test('a host without a thread repository omits the attribution', async () => {
    const local = await listAgentLocalModes(
      { agents: new MemoryAgents(agentOf('chat')) },
      scope,
      'agent-1',
    );
    expect('active' in local).toBe(false);
  });

  test('an unconfirmable thread binding omits the attribution', async () => {
    const local = await listAgentLocalModes(
      {
        agents: new MemoryAgents(agentOf('chat')),
        threads: threadsWith({ runMode: 'maybe-a-preset' }),
      },
      scope,
      'agent-1',
    );
    expect('active' in local).toBe(false);
  });
});
