import { describe, expect, test } from 'bun:test';
import { validateToolInput } from '../../application/tool-registry.ts';
import type { CapabilityScope } from '../../domain/pack.ts';
import { toolActionNames, toolActionOf } from '../../domain/tool-actions.ts';
import type {
  AgentCatalogCreateInput,
  AgentCatalogSummary,
  PackInventoryGroup,
} from '../../ports/agents-catalog.ts';
import type { ToolContext } from '../../ports/tools.ts';
import { type CreateAgentsToolsParams, createAgentsTools } from './create-agents-tools.ts';

const ctx = {} as ToolContext;
function toolOf<T extends { name: string }>(tools: T[], name: string): T {
  const found = tools.find((row) => row.name === name);
  if (!found) {
    throw new Error(`${name} tool missing`);
  }
  return found;
}

const CREATE_INVENTORY: PackInventoryGroup[] = [
  {
    source: 'pack:files',
    availability: 'enabled',
    tools: [
      { name: 'read_file', description: 'read' },
      { name: 'write_file', description: 'write' },
    ],
  },
  {
    source: 'pack:shell',
    availability: 'enabled',
    tools: [{ name: 'shell', description: 'shell' }],
  },
  {
    source: 'pack:core',
    availability: 'enabled',
    tools: [{ name: 'ask_user', description: 'ask' }],
  },
  {
    source: 'pack:agents',
    availability: 'enabled',
    tools: [{ name: 'agents_list', description: 'list' }],
  },
  {
    source: 'host',
    availability: 'enabled',
    tools: [{ name: 'threads_history', description: 'h' }],
  },
  {
    source: 'mcp:remote',
    availability: 'enabled',
    tools: [{ name: 'mcp_search', description: 'search' }],
  },
];

function createDeps(
  calls: AgentCatalogCreateInput[],
  options?: { ownDelegatesOnly?: boolean; rows?: AgentCatalogSummary[] },
): CreateAgentsToolsParams {
  const rows = options?.rows ?? [];
  return {
    agents: {
      list: async () => rows,
      get: async () => null,
      create: async (_scope, input) => {
        calls.push(input);
        return {
          id: 'created-1',
          name: input.name,
          role: input.role,
          instructions: input.instructions,
          tools: input.tools,
          ownerActorId: null,
          owner: null,
          ownerWarning: 'No owner is assigned',
        };
      },
      patch: async () => {},
      packInventory: async () => CREATE_INVENTORY,
    },
    resolveScope: (): CapabilityScope => ({
      orgId: 'org-1',
      agentId: 'caller-1',
      hostId: 'host-1',
      sourceIds: [],
      threadId: 'thread-1',
    }),
    ...(options?.ownDelegatesOnly !== undefined
      ? { ownDelegatesOnly: options.ownDelegatesOnly }
      : {}),
  };
}

const CREATE_BASE = { name: 'Worker', role: 'dev', instructions: 'work' };
describe('agents_create action agent', () => {
  test('tools is required', async () => {
    const tool = toolOf(createAgentsTools(createDeps([])), 'agents_create');
    const out = (await tool.execute({ ...CREATE_BASE, action: 'agent' }, ctx)) as { error: string };
    expect(out.error).toContain('tools is required');
  });
  test('infers packs from tools, adds core for top-level, and echoes unverified tools', async () => {
    const calls: AgentCatalogCreateInput[] = [];
    const tool = toolOf(createAgentsTools(createDeps(calls)), 'agents_create');
    const out = (await tool.execute(
      { ...CREATE_BASE, action: 'agent', tools: ['Read', 'threads_history'] },
      ctx,
    )) as { tools?: string[]; unverifiedTools?: string[] };
    expect(calls[0]?.packs).toEqual({ files: true, core: true });
    expect(calls[0]?.tools).toEqual(['read_file', 'threads_history']);
    expect(out.tools).toEqual(['read_file', 'threads_history']);
    expect(out.unverifiedTools).toEqual(['threads_history']);
  });
  test('validates guards and passes normalized rules to the catalog', async () => {
    const calls: AgentCatalogCreateInput[] = [];
    const tool = toolOf(createAgentsTools(createDeps(calls)), 'agents_create');
    const out = (await tool.execute(
      {
        ...CREATE_BASE,
        action: 'agent',
        tools: ['read_file'],
        guards: [{ id: 'protect', tool: ' edit_* ', path: ' **/*.spec.ts ', decision: 'deny' }],
      },
      ctx,
    )) as { error?: string };
    expect(out.error).toBeUndefined();
    expect(calls[0]?.guards).toEqual([
      { id: 'protect', tool: 'edit_*', path: '**/*.spec.ts', decision: 'deny' },
    ]);

    const invalid = (await tool.execute(
      {
        ...CREATE_BASE,
        action: 'agent',
        tools: ['read_file'],
        guards: [{ tool: '', decision: 'deny' }],
      },
      ctx,
    )) as { error?: string };
    expect(invalid.error).toBe('guards[0].tool is required and must be a non-empty string');
  });

  test('accepts auto-granted core service tools without marking them unverified', async () => {
    const calls: AgentCatalogCreateInput[] = [];
    const tool = toolOf(createAgentsTools(createDeps(calls)), 'agents_create');
    const out = (await tool.execute(
      {
        ...CREATE_BASE,
        action: 'agent',
        tools: ['load_tools', 'load_skill', 'skills_list', 'Skill', 'threads_history'],
      },
      ctx,
    )) as { tools?: string[]; unverifiedTools?: string[] };
    expect(out.tools).toEqual([
      'load_tools',
      'load_skill',
      'skills_list',
      'Skill',
      'threads_history',
    ]);
    expect(out.unverifiedTools).toEqual(['threads_history']);
  });
  test('unknown tools fail with nearest matches', async () => {
    const tool = toolOf(createAgentsTools(createDeps([])), 'agents_create');
    const out = (await tool.execute(
      { ...CREATE_BASE, action: 'agent', tools: ['read_fil'] },
      ctx,
    )) as {
      error: string;
    };
    expect(out.error).toContain('unknown tool "read_fil"');
    expect(out.error).toContain('read_file');
  });
  test('empty tools means no pack/host tools but still enables core for top-level', async () => {
    const calls: AgentCatalogCreateInput[] = [];
    const tool = toolOf(createAgentsTools(createDeps(calls)), 'agents_create');
    await tool.execute({ ...CREATE_BASE, action: 'agent', tools: [] }, ctx);
    expect(calls[0]?.packs).toEqual({ core: true });
  });
});
describe('agents_create action subagent', () => {
  test('does not auto-add core, infers only the tool packs, and passes the model ref', async () => {
    const calls: AgentCatalogCreateInput[] = [];
    const tool = toolOf(createAgentsTools(createDeps(calls)), 'agents_create');
    await tool.execute(
      {
        ...CREATE_BASE,
        action: 'subagent',
        tools: ['read_file'],
        model: { provider: 'openai', model: 'gpt-5', effort: 'high' },
      },
      ctx,
    );
    expect(calls[0]?.packs).toEqual({ files: true });
    expect(calls[0]?.tools).toEqual(['read_file']);
    expect(calls[0]?.model).toEqual({ provider: 'openai', model: 'gpt-5', effort: 'high' });
    expect('action' in (calls[0] ?? {})).toBe(false);
  });
  test('rejects tools that belong to the agents pack', async () => {
    const tool = toolOf(createAgentsTools(createDeps([])), 'agents_create');
    const out = (await tool.execute(
      { ...CREATE_BASE, action: 'subagent', tools: ['agents_list'] },
      ctx,
    )) as {
      error: string;
    };
    expect(out.error).toContain('forbidden for subagents');
  });
});
describe('agents_create action validation and per-action gates', () => {
  test('rejects missing and unknown action with the valid actions list', async () => {
    const tool = toolOf(createAgentsTools(createDeps([])), 'agents_create');
    const missing = (await tool.execute({ ...CREATE_BASE, tools: [] }, ctx)) as {
      error: string;
    };
    expect(missing.error).toContain('unknown action: undefined');
    expect(missing.error).toContain('valid actions: agent, subagent');
    const bogus = (await tool.execute({ ...CREATE_BASE, action: 'worker', tools: [] }, ctx)) as {
      error: string;
    };
    expect(bogus.error).toContain('unknown action: "worker"');
    expect(bogus.error).toContain('valid actions: agent, subagent');
  });
  test('schema requires action and only accepts agent or subagent', () => {
    const tool = toolOf(createAgentsTools(createDeps([])), 'agents_create');
    expect(
      validateToolInput(tool.input, {
        action: 'agent',
        ...CREATE_BASE,
        tools: [],
      }).ok,
    ).toBe(true);
    expect(
      validateToolInput(tool.input, {
        action: 'subagent',
        ...CREATE_BASE,
        tools: [],
      }).ok,
    ).toBe(true);
    expect(validateToolInput(tool.input, { ...CREATE_BASE, tools: [] }).ok).toBe(false);
    expect(validateToolInput(tool.input, { action: 'worker', ...CREATE_BASE, tools: [] }).ok).toBe(
      false,
    );
  });
  test('rejects action-specific fields and subagent budget ask', async () => {
    const calls: AgentCatalogCreateInput[] = [];
    const tool = toolOf(createAgentsTools(createDeps(calls)), 'agents_create');
    const modeAgent = (await tool.execute(
      { ...CREATE_BASE, action: 'agent', tools: [], modeId: 'core' },
      ctx,
    )) as { error: string };
    expect(modeAgent.error).toContain('"modeId" is not accepted for action "agent"');
    const mcpSubagent = (await tool.execute(
      { ...CREATE_BASE, action: 'subagent', tools: [], mcpServers: ['remote'] },
      ctx,
    )) as { error: string };
    expect(mcpSubagent.error).toContain('"mcpServers" is not accepted for action "subagent"');
    const askSubagent = (await tool.execute(
      { ...CREATE_BASE, action: 'subagent', tools: [], budget: { maxSteps: 5, policy: 'ask' } },
      ctx,
    )) as { error: string };
    expect(askSubagent.error).toContain('budget.policy "ask" is unavailable for action "subagent"');
    expect(calls).toEqual([]);
  });
  test('permissions approval gate applies only to action agent', () => {
    const tool = toolOf(createAgentsTools(createDeps([])), 'agents_create');
    expect(tool.gate?.({ action: 'agent', permissions: {} }, { cwd: '' })).toEqual({
      decision: 'ask',
    });
    expect(tool.gate?.({ action: 'subagent', permissions: {} }, { cwd: '' })).toBeUndefined();
    expect(tool.gate?.({ action: 'agent' }, { cwd: '' })).toBeUndefined();
  });
  test('exposes flat action enum for per-action policies', () => {
    const tool = toolOf(createAgentsTools(createDeps([])), 'agents_create');
    expect(toolActionNames(tool.input)).toEqual(['agent', 'subagent']);
    expect(toolActionOf(tool.input, { action: 'agent' })).toBe('agent');
    expect(toolActionOf(tool.input, { action: 'subagent' })).toBe('subagent');
  });
});

describe('agents pack spawn tool registry', () => {
  test('registers agents_spawn and excludes the legacy spawn tool', () => {
    const names = createAgentsTools(createDeps([])).map((tool) => tool.name);
    expect(names).toContain('agents_spawn');
    expect(names).not.toContain('agents_spawn_legacy');
  });
});
