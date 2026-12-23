import { describe, expect, test } from 'bun:test';
import { validateToolInput } from '../../application/tool-registry.ts';
import type { AgentDefinition } from '../../domain/agent-definition.ts';
import type { CapabilityScope } from '../../domain/pack.ts';
import type { AgentCatalogPatch, AgentCatalogSummary } from '../../ports/agents-catalog.ts';
import type { ToolContext } from '../../ports/tools.ts';
import { createAgentsTools } from './create-agents-tools.ts';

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
      hostId: 'host-1',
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

interface AgentListPayload {
  agents: Array<Record<string, unknown>>;
  subagents: Array<Record<string, unknown>>;
  otherSubagents?: Array<Record<string, unknown>>;
  count: number;
  total: number;
  offset: number;
  limit: number;
  nextOffset?: number;
}

const listPayload = (out: unknown): AgentListPayload => out as AgentListPayload;
function listingWithDelegates(foreignParent = 'other-agent'): AgentCatalogSummary[] {
  return [
    ...listingRows(),
    { id: 'own-1', name: 'Own Worker', role: 'dev', instructions: 'own', parentId: 'caller-1' },
    {
      id: 'foreign-1',
      name: 'Foreign Worker',
      role: 'dev',
      instructions: 'foreign',
      parentId: foreignParent,
    },
  ];
}
function depsWithRows(rows: AgentCatalogSummary[]): Parameters<typeof createAgentsTools>[0] {
  return {
    ...listingDeps([]),
    agents: { ...listingDeps([]).agents, list: async () => rows },
  };
}
describe('agents_list', () => {
  test('omits instructions by default and keeps compact fields', async () => {
    const tool = toolOf(createAgentsTools(listingDeps([])), 'agents_list');
    const out = listPayload(await tool.execute({}, ctx));
    expect(out.agents).toHaveLength(2);
    expect(out.subagents).toEqual([]);
    expect(out.otherSubagents).toBeUndefined();
    const worker = out.agents.find((row) => row.name === 'Worker');
    expect(worker?.instructions).toBeUndefined();
    expect(worker?.tools).toEqual(['read_file']);
    expect(worker?.budget).toEqual(BUDGET);
    expect(worker?.level).toBe('top');
    const json = JSON.stringify(out);
    expect(json).not.toContain(INSTRUCTIONS);
    expect(json).not.toContain('lead instructions');
  });
  test('returns model as a wire object with effort and no extra fields', async () => {
    const tool = toolOf(createAgentsTools(listingDeps([])), 'agents_list');
    const out = listPayload(await tool.execute({ name: 'Worker' }, ctx));
    expect(out.agents).toHaveLength(1);
    expect(out.agents[0]?.model).toEqual({ provider: 'openai', model: 'gpt-5', effort: 'high' });
    expect(JSON.stringify(out.agents[0]?.model)).not.toContain('temperature');
  });
  test('a name filter isolating one agent includes full instructions', async () => {
    const tool = toolOf(createAgentsTools(listingDeps([])), 'agents_list');
    const out = listPayload(await tool.execute({ name: 'Worker' }, ctx));
    expect(out.agents).toHaveLength(1);
    expect(out.agents[0]?.instructions).toBe(INSTRUCTIONS);
  });
  test('a role filter matching several agents stays compact', async () => {
    const tool = toolOf(createAgentsTools(listingDeps([])), 'agents_list');
    const out = listPayload(await tool.execute({ role: 'dev' }, ctx));
    expect(out.agents).toHaveLength(2);
    for (const row of out.agents) {
      expect(row.instructions).toBeUndefined();
    }
  });
  test('verbose:true includes instructions without a filter', async () => {
    const tool = toolOf(createAgentsTools(listingDeps([])), 'agents_list');
    const out = listPayload(await tool.execute({ verbose: true }, ctx));
    expect(out.agents).toHaveLength(2);
    expect(out.agents.map((row) => row.instructions)).toEqual([
      INSTRUCTIONS,
      'lead instructions text',
    ]);
  });
  test('separates top-level agents from own subagents and hides other agents subagents', async () => {
    const tool = toolOf(createAgentsTools(depsWithRows(listingWithDelegates())), 'agents_list');
    const out = listPayload(await tool.execute({}, ctx));
    expect(out.agents.map((row) => row.id)).toEqual(['a1', 'a2']);
    expect(out.subagents.map((row) => row.id)).toEqual(['own-1']);
    expect(out.otherSubagents).toBeUndefined();
    expect(JSON.stringify(out)).not.toContain('Foreign Worker');
  });
  test('scope org loads only top-level agents and scope subagents only own subagents', async () => {
    const tool = toolOf(createAgentsTools(depsWithRows(listingWithDelegates())), 'agents_list');
    const org = listPayload(await tool.execute({ scope: 'org' }, ctx));
    expect(org.agents.map((row) => row.id)).toEqual(['a1', 'a2']);
    expect(org.subagents).toEqual([]);
    const subagents = listPayload(await tool.execute({ scope: 'subagents' }, ctx));
    expect(subagents.agents).toEqual([]);
    expect(subagents.subagents.map((row) => row.id)).toEqual(['own-1']);
    const invalid = await tool.execute({ scope: 'everyone' }, ctx);
    expect(invalid).toEqual({
      error: 'invalid scope "everyone"; valid: visible, org, subagents, all',
    });
  });
  test('scope all opts in to subagents of other agents under otherSubagents', async () => {
    const tool = toolOf(createAgentsTools(depsWithRows(listingWithDelegates('a1'))), 'agents_list');
    const out = listPayload(await tool.execute({ scope: 'all' }, ctx));
    expect(out.agents.map((row) => row.id)).toEqual(['a1', 'a2']);
    expect(out.subagents.map((row) => row.id)).toEqual(['own-1']);
    expect(out.otherSubagents?.map((row) => row.id)).toEqual(['foreign-1']);
    expect(out.otherSubagents?.[0]?.parent).toBe('Worker');
    expect(out).toMatchObject({ count: 4, total: 4, offset: 0, limit: 100 });
    expect(out.nextOffset).toBeUndefined();
  });
  test('paginates flattened rows in agents, subagents, otherSubagents order and regroups', async () => {
    const tool = toolOf(createAgentsTools(depsWithRows(listingWithDelegates())), 'agents_list');
    const first = listPayload(await tool.execute({ scope: 'all', offset: 1, limit: 2 }, ctx));
    expect(first.agents.map((row) => row.id)).toEqual(['a2']);
    expect(first.subagents.map((row) => row.id)).toEqual(['own-1']);
    expect(first.otherSubagents).toBeUndefined();
    expect(first).toMatchObject({ count: 2, total: 4, offset: 1, limit: 2, nextOffset: 3 });
    const second = listPayload(await tool.execute({ scope: 'all', offset: 2, limit: 2 }, ctx));
    expect(second.agents).toEqual([]);
    expect(second.subagents.map((row) => row.id)).toEqual(['own-1']);
    expect(second.otherSubagents?.map((row) => row.id)).toEqual(['foreign-1']);
    expect(second.otherSubagents?.[0]?.parent).toBe('other-agent');
    expect(second).toMatchObject({ count: 2, total: 4, offset: 2, limit: 2 });
    expect(second.nextOffset).toBeUndefined();
  });
  test('compact returns light rows, ignores verbose and does not load definitions', async () => {
    const deps = depsWithRows(listingWithDelegates('a1'));
    let getCalls = 0;
    let definitionCalls = 0;
    deps.agents.get = async () => {
      getCalls += 1;
      return null;
    };
    deps.agents.listDefinitions = async () => {
      definitionCalls += 1;
      return [];
    };
    const tool = toolOf(createAgentsTools(deps), 'agents_list');
    const out = listPayload(
      await tool.execute({ compact: true, verbose: true, scope: 'all' }, ctx),
    );
    expect(getCalls).toBe(0);
    expect(definitionCalls).toBe(0);
    expect(out.agents).toHaveLength(2);
    const worker = out.agents.find((row) => row.name === 'Worker');
    expect(worker).toEqual({ id: 'a1', name: 'Worker', role: 'dev', level: 'top' });
    expect(out.subagents[0]).toEqual({
      id: 'own-1',
      name: 'Own Worker',
      role: 'dev',
      level: 'delegate',
      parent: 'caller-1',
    });
    expect(out.otherSubagents?.[0]).toMatchObject({
      id: 'foreign-1',
      parent: 'Worker',
      level: 'delegate',
    });
    const json = JSON.stringify(out);
    expect(json).not.toContain(INSTRUCTIONS);
    expect(json).not.toContain('read_file');
  });
  test('compact keeps avatar and parent fields and stays compact for a singleton filter', async () => {
    const rows: AgentCatalogSummary[] = [
      {
        id: 'a1',
        name: 'Worker',
        role: 'dev',
        instructions: INSTRUCTIONS,
        parentId: null,
        color: 'teal',
        avatarMode: 'emoji',
        avatarEmoji: 'cyclops',
      },
      {
        id: 'foreign-1',
        name: 'Foreign Worker',
        role: 'dev',
        instructions: 'foreign',
        parentId: 'a1',
      },
    ];
    const tool = toolOf(createAgentsTools(depsWithRows(rows)), 'agents_list');
    const filtered = listPayload(
      await tool.execute({ name: 'Worker', compact: true, scope: 'all' }, ctx),
    );
    expect(filtered.agents[0]).toEqual({
      id: 'a1',
      name: 'Worker',
      role: 'dev',
      level: 'top',
      color: 'teal',
      avatarMode: 'emoji',
      avatarEmoji: 'cyclops',
    });
    expect(filtered.agents[0]?.instructions).toBeUndefined();
    const all = listPayload(await tool.execute({ compact: true, scope: 'all' }, ctx));
    expect(all.otherSubagents?.[0]).toEqual({
      id: 'foreign-1',
      name: 'Foreign Worker',
      role: 'dev',
      level: 'delegate',
      parent: 'Worker',
    });
  });
  test('schema accepts pagination/compact params and rejects unknown or invalid ones', () => {
    const tool = toolOf(createAgentsTools(listingDeps([])), 'agents_list');
    expect(
      validateToolInput(tool.input, { compact: true, limit: 10, offset: 0, verbose: false }).ok,
    ).toBe(true);
    expect(validateToolInput(tool.input, { unknown: true }).ok).toBe(false);
    expect(validateToolInput(tool.input, { compact: 'yes' }).ok).toBe(false);
    expect(validateToolInput(tool.input, { limit: 0 }).ok).toBe(false);
    expect(validateToolInput(tool.input, { limit: 501 }).ok).toBe(false);
    expect(validateToolInput(tool.input, { offset: -1 }).ok).toBe(false);
  });
});
