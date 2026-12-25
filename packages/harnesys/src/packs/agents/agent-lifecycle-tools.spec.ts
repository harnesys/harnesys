import { describe, expect, test } from 'bun:test';
import type { CapabilityScope } from '../../domain/pack.ts';
import type {
  AgentCatalogPatch,
  AgentCatalogSummary,
  PackInventoryGroup,
} from '../../ports/agents-catalog.ts';
import type { ToolContext } from '../../ports/tools.ts';
import { createAgentLifecycleTools } from './create-agent-lifecycle-tools.ts';

const INVENTORY: PackInventoryGroup[] = [
  {
    source: 'pack:files',
    availability: 'enabled',
    tools: [{ name: 'read_file', description: 'read' }],
  },
];

const ctx = {} as ToolContext;

function summary(parts: Partial<AgentCatalogSummary>): AgentCatalogSummary {
  return {
    id: 'agent-1',
    name: 'LeadIntake',
    role: 'intake',
    instructions: '',
    parentId: null,
    ...parts,
  };
}

type Deps = Parameters<typeof createAgentLifecycleTools>[0];

function depsWith(
  rows: AgentCatalogSummary[],
  calls: Array<{ id: string; patch: AgentCatalogPatch }>,
  opts: {
    ownDelegatesOnly?: boolean;
    removes?: string[];
    noPatch?: boolean;
    noRemove?: boolean;
    removeResult?: { ok: true } | { error: string };
  } = {},
): Deps {
  return {
    agents: {
      list: async () => rows,
      get: async () => null,
      create: async () => {
        throw new Error('not used');
      },
      ...(opts.noPatch === true
        ? {}
        : {
            patch: async (_scope: CapabilityScope, id: string, patch: AgentCatalogPatch) => {
              calls.push({ id, patch });
            },
          }),
      ...(opts.noRemove === true
        ? {}
        : {
            remove: async (_scope: CapabilityScope, id: string) => {
              opts.removes?.push(id);
              return opts.removeResult ?? { ok: true as const };
            },
          }),
      packInventory: async () => INVENTORY,
    },
    resolveScope: (): CapabilityScope => ({
      orgId: 'org-1',
      agentId: 'caller-1',
      hostId: 'host-1',
      sourceIds: [],
      threadId: 'thread-1',
    }),
    ...(opts.ownDelegatesOnly === true ? { ownDelegatesOnly: true } : {}),
  };
}

function manageTool(deps: Deps) {
  const tool = createAgentLifecycleTools(deps).find((row) => row.name === 'agents_manage');
  if (!tool) {
    throw new Error('agents_manage tool missing');
  }
  return tool;
}

describe('agents_manage action update', () => {
  test('patches a top-level agent (no ownership gate)', async () => {
    const calls: Array<{ id: string; patch: AgentCatalogPatch }> = [];
    const deps = depsWith([summary({})], calls);
    const out = await manageTool(deps).execute(
      {
        action: 'update',
        agentId: 'LeadIntake',
        instructions: 'step 3: pass sourceId in issue_create',
      },
      ctx,
    );
    expect(out).toEqual({ agentId: 'agent-1' });
    expect(calls).toEqual([
      {
        id: 'agent-1',
        patch: { instructions: 'step 3: pass sourceId in issue_create' },
      },
    ]);
  });

  test('patches delegates of other agents and model ref maps to patch', async () => {
    const calls: Array<{ id: string; patch: AgentCatalogPatch }> = [];
    const deps = depsWith([summary({ id: 'a9', name: 'Helper', parentId: 'other-agent' })], calls);
    const out = await manageTool(deps).execute(
      {
        action: 'update',
        agentId: 'Helper',
        model: { provider: 'openai', model: 'gpt-5' },
        status: 'archived',
      },
      ctx,
    );
    expect(out).toEqual({ agentId: 'a9' });
    expect(calls[0]?.patch.model).toEqual({ provider: 'openai', model: 'gpt-5' });
    expect(calls[0]?.patch.status).toBe('archived');
  });

  test('rejects plugin agents and unknown targets', async () => {
    const calls: Array<{ id: string; patch: AgentCatalogPatch }> = [];
    const deps = depsWith([summary({ id: 'plugin:x', name: 'Plug', plugin: true })], calls);
    const out = await manageTool(deps).execute(
      { action: 'update', agentId: 'Plug', role: 'x' },
      ctx,
    );
    expect(out).toEqual({
      error: 'unknown agent target "Plug". Available agents: (none)',
    });
    expect(calls).toEqual([]);
  });

  test('rejects empty patch', async () => {
    const calls: Array<{ id: string; patch: AgentCatalogPatch }> = [];
    const deps = depsWith([summary({})], calls);
    const out = await manageTool(deps).execute({ action: 'update', agentId: 'agent-1' }, ctx);
    expect(out).toEqual({ error: 'nothing to update' });
    expect(calls).toEqual([]);
  });

  test('permissions flow into the patch and force the approval ask', async () => {
    const calls: Array<{ id: string; patch: AgentCatalogPatch }> = [];
    const row = manageTool(depsWith([summary({})], calls));
    const out = await row.execute(
      { action: 'update', agentId: 'LeadIntake', permissions: { 'tool:write_file': 'allow' } },
      ctx,
    );
    expect(out).toEqual({ agentId: 'agent-1' });
    expect(calls[0]?.patch.permissions).toEqual({ 'tool:write_file': 'allow' });
    expect(row.gate?.({ action: 'update', agentId: 'x', permissions: {} }, { cwd: '' })).toEqual({
      decision: 'ask',
    });
  });

  test('gate stays silent when permissions are untouched or action is delete', () => {
    const calls: Array<{ id: string; patch: AgentCatalogPatch }> = [];
    const row = manageTool(depsWith([summary({})], calls));
    expect(
      row.gate?.({ action: 'update', agentId: 'x', instructions: 'y' }, { cwd: '' }),
    ).toBeUndefined();
    expect(
      row.gate?.({ action: 'delete', agentId: 'x', permissions: {} }, { cwd: '' }),
    ).toBeUndefined();
  });

  test('non-object permissions fails without a patch call', async () => {
    const calls: Array<{ id: string; patch: AgentCatalogPatch }> = [];
    const row = manageTool(depsWith([summary({})], calls));
    const out = await row.execute(
      { action: 'update', agentId: 'LeadIntake', permissions: 'fs.write=allow' },
      ctx,
    );
    expect(out).toEqual({
      error:
        'permissions must be an object mapping tool:<toolName> or tool:<toolName>:<action> to allow|ask|deny',
    });
    expect(calls).toEqual([]);
  });
});

describe('agents_manage action update ownDelegatesOnly', () => {
  test('patches own delegate', async () => {
    const calls: Array<{ id: string; patch: AgentCatalogPatch }> = [];
    const deps = depsWith([summary({ id: 'd1', name: 'Worker', parentId: 'caller-1' })], calls, {
      ownDelegatesOnly: true,
    });
    const out = await manageTool(deps).execute(
      { action: 'update', agentId: 'Worker', role: 'worker' },
      ctx,
    );
    expect(out).toEqual({ agentId: 'd1' });
    expect(calls[0]?.patch.role).toBe('worker');
  });

  test('rejects a top-level agent', async () => {
    const calls: Array<{ id: string; patch: AgentCatalogPatch }> = [];
    const deps = depsWith([summary({ id: 'top', name: 'Planner', parentId: null })], calls, {
      ownDelegatesOnly: true,
    });
    const out = await manageTool(deps).execute(
      { action: 'update', agentId: 'Planner', role: 'x' },
      ctx,
    );
    expect(out).toEqual({
      error:
        '"Planner" is not your delegate; this host limits agents_manage action "update" to delegates created by you (top-level agents are managed in the project UI).',
    });
    expect(calls).toEqual([]);
  });

  test("rejects another agent's delegate", async () => {
    const calls: Array<{ id: string; patch: AgentCatalogPatch }> = [];
    const deps = depsWith([summary({ id: 'a9', name: 'Helper', parentId: 'other-agent' })], calls, {
      ownDelegatesOnly: true,
    });
    const out = await manageTool(deps).execute(
      { action: 'update', agentId: 'Helper', role: 'x' },
      ctx,
    );
    expect(out).toEqual({
      error:
        '"Helper" is not your delegate; this host limits agents_manage action "update" to delegates created by you (top-level agents are managed in the project UI).',
    });
    expect(calls).toEqual([]);
  });

  test('description states the scope without contradicting itself', () => {
    const calls: Array<{ id: string; patch: AgentCatalogPatch }> = [];
    const scoped = manageTool(depsWith([], calls, { ownDelegatesOnly: true }));
    const unscoped = manageTool(depsWith([], calls));
    expect(scoped.description).toContain('Patch delegates created by you');
    expect(scoped.description).not.toContain('Patch any agent in the org');
    expect(unscoped.description).toContain('Patch any agent in the org (top-level and delegates');
    expect(unscoped.description).not.toContain('limits agents_manage');
  });
});

describe('agents_manage action update rejects capability and owner-only fields', () => {
  test('points capability fields at agent_change_set and owner fields at the project UI', async () => {
    const calls: Array<{ id: string; patch: AgentCatalogPatch }> = [];
    const update = manageTool(depsWith([summary({})], calls));
    const tools = (await update.execute(
      { action: 'update', agentId: 'LeadIntake', tools: ['Read'] },
      ctx,
    )) as {
      error: string;
    };
    expect(tools.error).toContain('managed through agent_change_set');
    expect(tools.error).toContain('self-administration enabled');
    const parent = (await update.execute(
      { action: 'update', agentId: 'LeadIntake', parentId: null },
      ctx,
    )) as {
      error: string;
    };
    expect(parent.error).toContain('owner action in the project UI');
    const packs = (await update.execute(
      { action: 'update', agentId: 'LeadIntake', packs: { files: true } },
      ctx,
    )) as {
      error: string;
    };
    expect(packs.error).toContain('owner-only config escape');
    const graph = (await update.execute(
      { action: 'update', agentId: 'LeadIntake', graph: { nodes: {} } },
      ctx,
    )) as {
      error: string;
    };
    expect(graph.error).toContain('owner-only config escape');
    const typo = (await update.execute(
      { action: 'update', agentId: 'LeadIntake', tols: ['read_file'] },
      ctx,
    )) as {
      error: string;
    };
    expect(typo.error).toContain('unknown field "tols"');
    const sources = (await update.execute(
      { action: 'update', agentId: 'LeadIntake', sharedSourcePaths: ['/repo'] },
      ctx,
    )) as { error: string };
    expect(sources.error).toContain('changes: { sharedSourcePaths: ... }');
    const legacySources = (await update.execute(
      { action: 'update', agentId: 'LeadIntake', sharedSourceIds: ['src-1'] },
      ctx,
    )) as { error: string };
    expect(legacySources.error).toContain('changes: { sharedSourcePaths: ... }');
    expect(calls).toHaveLength(0);
  });
});
