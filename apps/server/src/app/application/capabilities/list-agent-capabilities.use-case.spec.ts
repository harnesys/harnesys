import { describe, expect, test } from 'bun:test';
import {
  type CursorMcpJson,
  definePack,
  type McpServerInfo,
  registerPack,
  type SkillRegistry,
  type ToolDefinition,
} from 'harnesys';
import type { AgentRecord } from '../../domain/agent/agent.ts';
import { AgentRegistryPort } from '../../domain/agent/agent-registry.port.ts';
import { PluginRuntimePort } from '../../domain/plugin/plugin-runtime.port.ts';
import { LocalExecutorPort } from '../../domain/thread/local-executor.port.ts';
import { FakePackRegistry } from '../../infra/addons/families/testing/fakes.ts';
import { ListAgentCapabilitiesUseCase } from './list-agent-capabilities.use-case.ts';

function toolOf(name: string): ToolDefinition {
  return {
    name,
    description: name,
    input: { type: 'object', properties: {} },
    execute: () => 'ok',
  };
}

function packOf(name: string, tools: string[]) {
  return registerPack(
    definePack<Record<string, unknown>, Record<string, unknown>>({
      name,
      version: '1.0.0',
      description: name,
      meta: {
        tools: tools.map((tool) => ({ name: tool, description: tool })),
        skills: [],
        hasSettings: false,
      },
      create: () => ({ tools: tools.map(toolOf) }),
    }),
  );
}

const EMPTY_SKILLS: SkillRegistry = {
  list: () => [],
  load: () => undefined,
  loadFile: () => ({ path: '', content: '' }),
  reload: () => {},
};

class FakeAgents extends AgentRegistryPort {
  constructor(private readonly agent: AgentRecord) {
    super();
  }
  async list(): Promise<AgentRecord[]> {
    return [this.agent];
  }
  async findById(_orgId: string, id: string): Promise<AgentRecord | undefined> {
    return id === this.agent.id ? this.agent : undefined;
  }
  async findByName(): Promise<AgentRecord | undefined> {
    return undefined;
  }
  async insert(rec: AgentRecord): Promise<AgentRecord> {
    return rec;
  }
  async update(): Promise<AgentRecord> {
    throw new Error('not used');
  }
  async delete(): Promise<void> {}
}

class FakePlugins extends PluginRuntimePort {
  constructor(private readonly mcpJson: CursorMcpJson = { mcpServers: {} }) {
    super();
  }
  async bundle() {
    return {
      entries: [],
      skills: EMPTY_SKILLS,
      mcpJson: this.mcpJson,
      agents: [],
      lspServers: [],
    };
  }
  invalidate(): void {}
}

function notUsed(): never {
  throw new Error('not used');
}

class FakeMcpExecutor extends LocalExecutorPort {
  constructor(private readonly servers: McpServerInfo[] = []) {
    super();
  }
  override lifecycle = notUsed;
  override events = notUsed;
  override sessionFor = notUsed;
  override send = notUsed;
  override enqueueThreadMessage = notUsed;
  override compact = notUsed;
  override undoThreadCompact = notUsed;
  override drainMessageQueue = notUsed;
  override cancel = notUsed;
  override retry = notUsed;
  override truncateThreadFrom = notUsed;
  override removeThreadEvent = notUsed;
  override stream = notUsed;
  override tickWaitTimers = notUsed;
  override wakeRuns = notUsed;
  override countWaitingTimers = notUsed;
  override listMcpServers = async (): Promise<McpServerInfo[]> => this.servers;
  override invalidateRuntime = async (): Promise<void> => {};
}

function mcpServer(serverId: string, tools: string[]): McpServerInfo {
  return {
    serverId,
    transport: 'stdio',
    connected: true,
    tools: tools.map((name) => ({ name, description: `${name} tool` })),
    resources: [],
  };
}

const REMOTE_MCP_JSON: CursorMcpJson = { mcpServers: { remote: { command: 'remote-mcp' } } };

function agentOf(overrides: Partial<AgentRecord> = {}): AgentRecord {
  return {
    id: 'agent-1',
    orgId: 'org-1',
    name: 'Agent',
    role: 'dev',
    instructions: '',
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
    defaultModeId: null,
    config: {
      capabilitiesJson: { files: true, shell: false, ghost: true },
      toolsJson: ['read_file'],
    },
    hooks: [],
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}

describe('ListAgentCapabilitiesUseCase', () => {
  test('distinguishes owner-disabled, not-granted, runtime-unavailable and allowlist trims', async () => {
    const packs = new FakePackRegistry();
    packs.register('files', packOf('files', ['read_file', 'write_file']));
    packs.register('shell', packOf('shell', ['shell']));
    const useCase = new ListAgentCapabilitiesUseCase(
      new FakeAgents(agentOf()),
      packs,
      new FakePlugins(),
      new FakeMcpExecutor(),
    );
    const view = await useCase.execute({ orgId: 'org-1', agentId: 'agent-1' });
    const statusOf = (item: string) => view.explain.find((entry) => entry.item === item)?.status;
    expect(statusOf('read_file')).toBe('granted');
    expect(statusOf('write_file')).toBe('disabled');
    expect(view.explain.find((entry) => entry.item === 'write_file')?.reason).toBe(
      'not in agent tools allowlist',
    );
    expect(statusOf('shell')).toBe('disabled');
    expect(statusOf('ghost')).toBe('denied-by-universe');
    expect(view.tools).toEqual({
      requested: ['read_file'],
      granted: ['read_file', 'threads_history'],
      missing: [],
    });
  });

  test('host and attached MCP tools are not reported missing', async () => {
    const packs = new FakePackRegistry();
    packs.register('files', packOf('files', ['read_file']));
    const mcpJson: CursorMcpJson = {
      mcpServers: {
        remote: { command: 'remote-mcp' },
        detached: { url: 'https://detached.example', toolPrefix: 'det__' },
      },
    };
    const useCase = new ListAgentCapabilitiesUseCase(
      new FakeAgents(
        agentOf({
          mcpServers: ['remote'],
          config: {
            capabilitiesJson: { files: true },
            toolsJson: [
              'read_file',
              'threads_history',
              'remote__search',
              'remote__ghost',
              'det__lookup',
            ],
          },
        }),
      ),
      packs,
      new FakePlugins(mcpJson),
      new FakeMcpExecutor([mcpServer('remote', ['remote__search'])]),
    );
    const view = await useCase.execute({ orgId: 'org-1', agentId: 'agent-1' });
    expect(view.tools?.missing).toEqual(['remote__ghost', 'det__lookup']);
    expect(view.tools?.granted).toEqual(['read_file', 'threads_history', 'remote__search']);
    expect(view.registry).toContainEqual({
      name: 'threads_history',
      exposure: 'direct',
      source: 'host',
      defaultGate: 'allow',
    });
    expect(view.registry).toContainEqual({
      name: 'remote__search',
      exposure: 'deferred',
      source: 'mcp:remote',
      defaultGate: 'ask',
    });
    expect(view.registry).toContainEqual({
      name: 'read_file',
      exposure: 'direct',
      source: 'pack:files',
      defaultGate: 'allow',
    });
    expect(view.explain.find((entry) => entry.item === 'det__lookup')?.status).toBe(
      'denied-by-universe',
    );
    const ghost = view.explain.find((entry) => entry.item === 'remote__ghost');
    expect(ghost?.status).toBe('denied-by-universe');
    expect(ghost?.reason).toBe('connected mcp server does not expose this tool');
  });

  test('an all-tools agent sees host, plugin-host and attached MCP tools without an allowlist', async () => {
    const packs = new FakePackRegistry();
    packs.register('files', packOf('files', ['read_file']));
    const mcpJson: CursorMcpJson = {
      mcpServers: {
        remote: { command: 'remote-mcp' },
        'plugin:demo:tools': {
          command: 'plugin-mcp',
          toolPrefix: 'mcp__plugin_demo_tools__',
        },
        detached: { command: 'detached-mcp' },
      },
    };
    const useCase = new ListAgentCapabilitiesUseCase(
      new FakeAgents(
        agentOf({
          mcpServers: ['remote', 'plugin:demo:tools'],
          config: { capabilitiesJson: { files: true } },
        }),
      ),
      packs,
      new FakePlugins(mcpJson),
      new FakeMcpExecutor([
        mcpServer('remote', ['remote__search']),
        mcpServer('plugin:demo:tools', ['mcp__plugin_demo_tools__lookup']),
        mcpServer('detached', ['detached__secret']),
      ]),
    );
    const view = await useCase.execute({ orgId: 'org-1', agentId: 'agent-1' });
    expect(view.tools).toEqual({
      requested: [],
      granted: ['read_file', 'threads_history', 'remote__search', 'mcp__plugin_demo_tools__lookup'],
      missing: [],
    });
    expect(view.registry).toContainEqual({
      name: 'threads_history',
      exposure: 'direct',
      source: 'host',
      defaultGate: 'allow',
    });
    expect(view.registry).toContainEqual({
      name: 'remote__search',
      exposure: 'deferred',
      source: 'mcp:remote',
      defaultGate: 'ask',
    });
    expect(view.registry).toContainEqual({
      name: 'mcp__plugin_demo_tools__lookup',
      exposure: 'deferred',
      source: 'mcp:plugin:demo:tools',
      defaultGate: 'ask',
    });
    expect(view.registry.some((entry) => entry.name === 'detached__secret')).toBe(false);
    expect(view.explain.find((entry) => entry.item === 'threads_history')?.status).toBe('granted');
    expect(view.explain.find((entry) => entry.item === 'remote__search')?.status).toBe('deferred');
    expect(
      view.explain.find((entry) => entry.item === 'mcp__plugin_demo_tools__lookup')?.status,
    ).toBe('deferred');
  });

  test('invalid pack values render as misconfigured, not owner-disabled', async () => {
    const packs = new FakePackRegistry();
    packs.register('files', packOf('files', ['read_file']));
    const useCase = new ListAgentCapabilitiesUseCase(
      new FakeAgents(
        agentOf({
          config: {
            capabilitiesJson: { files: { disabledTools: 'write_file' } },
            capabilitiesExplicit: true,
          },
        }),
      ),
      packs,
      new FakePlugins(),
      new FakeMcpExecutor(),
    );
    const view = await useCase.execute({ orgId: 'org-1', agentId: 'agent-1' });
    const packEntry = view.explain.find((entry) => entry.item === 'files');
    expect(packEntry?.status).toBe('misconfigured');
    expect(packEntry?.reason).toContain('invalid pack configuration');
    expect(view.explain.find((entry) => entry.item === 'read_file')?.status).toBe('misconfigured');
    expect(view.registry.some((entry) => entry.name === 'read_file')).toBe(false);
    expect(view.issues).toEqual([
      { pack: 'files', reason: 'disabledTools must be an array of strings' },
    ]);
  });

  test('a live-but-disconnected attached MCP server is runtime-unavailable, not missing', async () => {
    const useCase = new ListAgentCapabilitiesUseCase(
      new FakeAgents(
        agentOf({
          mcpServers: ['remote'],
          config: { capabilitiesJson: { files: true }, toolsJson: ['remote__search'] },
        }),
      ),
      new FakePackRegistry(),
      new FakePlugins(REMOTE_MCP_JSON),
      new FakeMcpExecutor([{ ...mcpServer('remote', ['remote__search']), connected: false }]),
    );
    const view = await useCase.execute({ orgId: 'org-1', agentId: 'agent-1' });
    expect(view.tools?.missing).toEqual([]);
    const entry = view.explain.find((item) => item.item === 'remote__search');
    expect(entry?.status).toBe('runtime-unavailable');
    expect(entry?.reason).toContain('disconnected');
  });
});
