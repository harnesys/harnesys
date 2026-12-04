import { describe, expect, test } from 'bun:test';
import { validateToolInput } from '../../application/tool-registry.ts';
import type { AgentDefinition } from '../../domain/agent-definition.ts';
import type { CapabilityScope } from '../../domain/pack.ts';
import type {
  AgentCatalogCreateInput,
  AgentCatalogPatch,
  AgentCatalogSummary,
  PackInventoryGroup,
} from '../../ports/agents-catalog.ts';
import type { ToolContext } from '../../ports/tools.ts';
import { createAgentLifecycleTools } from './create-agent-lifecycle-tools.ts';
import { type CreateAgentsToolsParams, createAgentsTools } from './create-agents-tools.ts';

const ctx = {} as ToolContext;

const INSTRUCTIONS = 'full worker system instructions text';
const BUDGET = {
  maxSteps: 40,
  policy: 'ask',
  warnAtSteps: 5,
  closeOnExhaustion: true,
  extendDefaultPct: 50,
} as const;

function listingRows(): AgentCatalogSummary[] {
  return [
    { id: 'a1', name: 'Worker', role: 'dev', instructions: INSTRUCTIONS, parentId: null },
    { id: 'a2', name: 'Lead', role: 'dev', instructions: 'lead instructions text', parentId: null },
  ];
}

function listingDeps(
  calls: Array<{ id: string; patch: AgentCatalogPatch }>,
): Parameters<typeof createAgentsTools>[0] {
  const rows = listingRows();
  const definition: AgentDefinition = {
    id: 'a1',
    prompts: { main: { instructions: INSTRUCTIONS } },
    graph: {
      nodes: {
        think: {
          type: 'llm:generate',
          prompt: 'main',
          model: {
            provider: 'openai',
            model: 'gpt-5',
            effort: 'high',
            generation: { temperature: 0.2 },
          },
        },
      },
      edges: [],
      primary: 'think',
    },
    budget: BUDGET,
    packs: { files: true },
    packDeclarations: { files: true, shell: false },
    tools: ['read_file'],
  };
  return {
    agents: {
      list: async (_scope, filter) =>
        rows.filter(
          (row) =>
            (filter?.role === undefined || row.role === filter.role) &&
            (filter?.name === undefined || row.name === filter.name),
        ),
      get: async (_scope, id) => (id === 'a1' ? definition : null),
      create: async () => {
        throw new Error('not used');
      },
      patch: async (_scope, id, patch) => {
        calls.push({ id, patch });
      },
    },
    resolveScope: (): CapabilityScope => ({
      orgId: 'org-1',
      agentId: 'caller-1',
      sourceIds: [],
      threadId: 'thread-1',
    }),
  };
}

function toolOf<T extends { name: string }>(tools: T[], name: string): T {
  const found = tools.find((row) => row.name === name);
  if (!found) {
    throw new Error(`${name} tool missing`);
  }
  return found;
}

function listEntries(out: unknown): Array<Record<string, unknown>> {
  return out as Array<Record<string, unknown>>;
}
describe('agents_list', () => {
  test('omits instructions by default and keeps compact fields', async () => {
    const tool = toolOf(createAgentsTools(listingDeps([])), 'agents_list');
    const out = listEntries(await tool.execute({}, ctx));
    expect(out).toHaveLength(2);
    const worker = out.find((row) => row.name === 'Worker');
    expect(worker?.instructions).toBeUndefined();
    expect(worker?.packs).toEqual(['files']);
    expect(worker?.packsDisabled).toEqual(['shell']);
    expect(worker?.tools).toEqual(['read_file']);
    expect(worker?.budget).toEqual(BUDGET);
    expect(worker?.level).toBe('top');
    const json = JSON.stringify(out);
    expect(json).not.toContain(INSTRUCTIONS);
    expect(json).not.toContain('lead instructions');
  });
  test('returns model as a wire object with effort and no extra fields', async () => {
    const tool = toolOf(createAgentsTools(listingDeps([])), 'agents_list');
    const out = listEntries(await tool.execute({ name: 'Worker' }, ctx));
    expect(out).toHaveLength(1);
    expect(out[0]?.model).toEqual({ provider: 'openai', model: 'gpt-5', effort: 'high' });
    expect(JSON.stringify(out[0]?.model)).not.toContain('temperature');
  });
  test('a name filter isolating one agent includes full instructions', async () => {
    const tool = toolOf(createAgentsTools(listingDeps([])), 'agents_list');
    const out = listEntries(await tool.execute({ name: 'Worker' }, ctx));
    expect(out).toHaveLength(1);
    expect(out[0]?.instructions).toBe(INSTRUCTIONS);
  });
  test('a role filter matching several agents stays compact', async () => {
    const tool = toolOf(createAgentsTools(listingDeps([])), 'agents_list');
    const out = listEntries(await tool.execute({ role: 'dev' }, ctx));
    expect(out).toHaveLength(2);
    for (const row of out) {
      expect(row.instructions).toBeUndefined();
    }
  });
  test('verbose:true includes instructions without a filter', async () => {
    const tool = toolOf(createAgentsTools(listingDeps([])), 'agents_list');
    const out = listEntries(await tool.execute({ verbose: true }, ctx));
    expect(out).toHaveLength(2);
    expect(out.map((row) => row.instructions)).toEqual([INSTRUCTIONS, 'lead instructions text']);
  });
});
describe('agents_list → agents_update wire roundtrip', () => {
  test('listed model and budget objects pass the update schema and persist', async () => {
    const calls: Array<{ id: string; patch: AgentCatalogPatch }> = [];
    const deps = listingDeps(calls);
    const listed = listEntries(
      await toolOf(createAgentsTools(deps), 'agents_list').execute({ name: 'Worker' }, ctx),
    );
    const entry = listed[0] ?? {};
    const update = toolOf(createAgentLifecycleTools(deps), 'agents_update');
    const input = { agentId: 'Worker', model: entry.model, budget: entry.budget };
    expect(validateToolInput(update.input, input)).toEqual({ ok: true });
    expect(await update.execute(input, ctx)).toEqual({ agentId: 'a1' });
    expect(calls).toHaveLength(1);
    expect(calls[0]?.patch.model).toEqual({ provider: 'openai', model: 'gpt-5', effort: 'high' });
    expect(calls[0]?.patch.budget).toEqual(BUDGET);
  });
});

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
          packs: Object.keys(input.packs ?? {}),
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
      sourceIds: [],
      threadId: 'thread-1',
    }),
    ...(options?.ownDelegatesOnly !== undefined
      ? { ownDelegatesOnly: options.ownDelegatesOnly }
      : {}),
  };
}

const CREATE_BASE = { name: 'Worker', role: 'dev', instructions: 'work' };
describe('agents_create tools', () => {
  test('tools is required', async () => {
    const tool = toolOf(createAgentsTools(createDeps([])), 'agents_create');
    const out = (await tool.execute({ ...CREATE_BASE }, ctx)) as { error: string };
    expect(out.error).toContain('tools is required');
  });
  test('infers packs from tools, adds core for top-level, and echoes unverified tools', async () => {
    const calls: AgentCatalogCreateInput[] = [];
    const tool = toolOf(createAgentsTools(createDeps(calls)), 'agents_create');
    const out = (await tool.execute(
      { ...CREATE_BASE, tools: ['Read', 'threads_history'] },
      ctx,
    )) as { tools?: string[]; unverifiedTools?: string[] };
    expect(calls[0]?.packs).toEqual({ files: true, core: true });
    expect(calls[0]?.tools).toEqual(['read_file', 'threads_history']);
    expect(out.tools).toEqual(['read_file', 'threads_history']);
    expect(out.unverifiedTools).toEqual(['threads_history']);
  });
  test('explicit packs reject a tool from a disabled pack', async () => {
    const tool = toolOf(createAgentsTools(createDeps([])), 'agents_create');
    const out = (await tool.execute(
      { ...CREATE_BASE, tools: ['read_file'], packs: { files: null } },
      ctx,
    )) as { error: string };
    expect(out.error).toContain('not enabled in packs');
  });
  test('disabledTools wins over an explicitly requested tool', async () => {
    const tool = toolOf(createAgentsTools(createDeps([])), 'agents_create');
    const out = (await tool.execute(
      {
        ...CREATE_BASE,
        tools: ['write_file'],
        packs: { files: { disabledTools: ['write_file'] } },
      },
      ctx,
    )) as { error: string };
    expect(out.error).toContain('disabledTools');
  });
  test('unknown tools fail with nearest matches', async () => {
    const tool = toolOf(createAgentsTools(createDeps([])), 'agents_create');
    const out = (await tool.execute({ ...CREATE_BASE, tools: ['read_fil'] }, ctx)) as {
      error: string;
    };
    expect(out.error).toContain('unknown tool "read_fil"');
    expect(out.error).toContain('read_file');
  });
  test('empty tools means no pack/host tools but still enables core for top-level', async () => {
    const calls: AgentCatalogCreateInput[] = [];
    const tool = toolOf(createAgentsTools(createDeps(calls)), 'agents_create');
    await tool.execute({ ...CREATE_BASE, tools: [] }, ctx);
    expect(calls[0]?.packs).toEqual({ core: true });
  });
});
describe('agents_create_subagent tools', () => {
  test('does not auto-add core and infers only the tool packs', async () => {
    const calls: AgentCatalogCreateInput[] = [];
    const tool = toolOf(createAgentsTools(createDeps(calls)), 'agents_create_subagent');
    await tool.execute({ ...CREATE_BASE, tools: ['read_file'] }, ctx);
    expect(calls[0]?.packs).toEqual({ files: true });
    expect(calls[0]?.tools).toEqual(['read_file']);
  });
  test('rejects tools that belong to the agents pack', async () => {
    const tool = toolOf(createAgentsTools(createDeps([])), 'agents_create_subagent');
    const out = (await tool.execute({ ...CREATE_BASE, tools: ['agents_list'] }, ctx)) as {
      error: string;
    };
    expect(out.error).toContain('forbidden for subagents');
  });
});
describe('agents_update tools', () => {
  const delegateRows: AgentCatalogSummary[] = [
    {
      id: 'delegate-1',
      name: 'Helper',
      role: 'dev',
      instructions: 'help',
      parentId: 'caller-1',
    },
  ];
  test('rejects tools on org-wide hosts', async () => {
    const calls: Array<{ id: string; patch: AgentCatalogPatch }> = [];
    const deps = createDeps([], { rows: delegateRows });
    deps.agents.patch = async (_scope, id, patch) => {
      calls.push({ id, patch });
    };
    const update = toolOf(createAgentLifecycleTools(deps), 'agents_update');
    const out = (await update.execute({ agentId: 'Helper', tools: ['read_file'] }, ctx)) as {
      error: string;
    };
    expect(out.error).toContain('own delegates');
    expect(calls).toHaveLength(0);
  });
  test('replaces tools for an own delegate when they belong to an enabled pack', async () => {
    const calls: Array<{ id: string; patch: AgentCatalogPatch }> = [];
    const deps = createDeps([], { rows: delegateRows, ownDelegatesOnly: true });
    deps.agents.patch = async (_scope, id, patch) => {
      calls.push({ id, patch });
    };
    const update = toolOf(createAgentLifecycleTools(deps), 'agents_update');
    expect(await update.execute({ agentId: 'Helper', tools: ['Read'] }, ctx)).toEqual({
      agentId: 'delegate-1',
    });
    expect(calls[0]?.patch.tools).toEqual(['read_file']);
  });
  test('rejects tools outside the target existing packs and cannot clear with null', async () => {
    const deps = createDeps([], { rows: delegateRows, ownDelegatesOnly: true });
    const update = toolOf(createAgentLifecycleTools(deps), 'agents_update');
    const outside = (await update.execute({ agentId: 'Helper', tools: ['mcp_search'] }, ctx)) as {
      error: string;
    };
    expect(outside.error).toContain('not provided by the target agent');
    const clear = (await update.execute({ agentId: 'Helper', tools: null }, ctx)) as {
      error: string;
    };
    expect(clear.error).toContain('tools must be an array');
  });
});
