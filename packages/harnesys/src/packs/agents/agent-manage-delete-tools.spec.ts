import { describe, expect, test } from 'bun:test';
import { validateToolInput } from '../../application/tool-registry.ts';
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
  };
}

function manageTool(deps: Deps) {
  const tool = createAgentLifecycleTools(deps).find((row) => row.name === 'agents_manage');
  if (!tool) {
    throw new Error('agents_manage tool missing');
  }
  return tool;
}

describe('agents_manage action delete', () => {
  test('removes your own delegate and returns id and name', async () => {
    const calls: Array<{ id: string; patch: AgentCatalogPatch }> = [];
    const removes: string[] = [];
    const deps = depsWith([summary({ id: 'd1', name: 'Worker', parentId: 'caller-1' })], calls, {
      removes,
    });
    const out = await manageTool(deps).execute({ action: 'delete', agentId: 'Worker' }, ctx);
    expect(out).toEqual({ removed: 'd1', name: 'Worker' });
    expect(removes).toEqual(['d1']);
  });

  test('rejects top-level and other agents delegates', async () => {
    const calls: Array<{ id: string; patch: AgentCatalogPatch }> = [];
    const removes: string[] = [];
    const deps = depsWith(
      [
        summary({ id: 'top', name: 'Planner', parentId: null }),
        summary({ id: 'a9', name: 'Helper', parentId: 'other-agent' }),
      ],
      calls,
      { removes },
    );
    const top = (await manageTool(deps).execute({ action: 'delete', agentId: 'Planner' }, ctx)) as {
      error: string;
    };
    expect(top.error).toContain('"Planner" is not your delegate');
    const other = (await manageTool(deps).execute(
      { action: 'delete', agentId: 'Helper' },
      ctx,
    )) as {
      error: string;
    };
    expect(other.error).toContain('"Helper" is not your delegate');
    expect(removes).toEqual([]);
  });

  test('rejects update fields on delete', async () => {
    const calls: Array<{ id: string; patch: AgentCatalogPatch }> = [];
    const removes: string[] = [];
    const deps = depsWith([summary({ id: 'd1', name: 'Worker', parentId: 'caller-1' })], calls, {
      removes,
    });
    const out = (await manageTool(deps).execute(
      { action: 'delete', agentId: 'Worker', role: 'x' },
      ctx,
    )) as { error: string };
    expect(out.error).toContain('agents_manage action "delete" does not accept "role"');
    expect(removes).toEqual([]);
  });

  test('passes through a remove refusal such as an active run', async () => {
    const calls: Array<{ id: string; patch: AgentCatalogPatch }> = [];
    const deps = depsWith([summary({ id: 'd1', name: 'Worker', parentId: 'caller-1' })], calls, {
      removeResult: { error: 'agent has active runs' },
    });
    const out = (await manageTool(deps).execute({ action: 'delete', agentId: 'Worker' }, ctx)) as {
      error: string;
    };
    expect(out.error).toBe('agent has active runs');
  });

  test('returns actionable errors when an action is unavailable on the host', async () => {
    const calls: Array<{ id: string; patch: AgentCatalogPatch }> = [];
    const noPatch = manageTool(depsWith([summary({})], calls, { noPatch: true }));
    const update = (await noPatch.execute(
      { action: 'update', agentId: 'LeadIntake', role: 'x' },
      ctx,
    )) as { error: string };
    expect(update.error).toBe('agents_manage action "update" is not available in this host');
    const noRemove = manageTool(depsWith([summary({})], calls, { noRemove: true }));
    const del = (await noRemove.execute({ action: 'delete', agentId: 'LeadIntake' }, ctx)) as {
      error: string;
    };
    expect(del.error).toBe('agents_manage action "delete" is not available in this host');
    expect(
      createAgentLifecycleTools(depsWith([], calls, { noPatch: true, noRemove: true })),
    ).toEqual([]);
  });
});

describe('agents_manage action validation', () => {
  test('rejects missing and unknown actions with the valid actions list', async () => {
    const calls: Array<{ id: string; patch: AgentCatalogPatch }> = [];
    const tool = manageTool(depsWith([summary({})], calls));
    const missing = (await tool.execute({ agentId: 'LeadIntake', role: 'x' }, ctx)) as {
      error: string;
    };
    expect(missing.error).toContain('unknown action: undefined');
    expect(missing.error).toContain('valid actions: update, delete');
    const bogus = (await tool.execute({ action: 'remove', agentId: 'LeadIntake' }, ctx)) as {
      error: string;
    };
    expect(bogus.error).toContain('unknown action: "remove"');
    expect(bogus.error).toContain('valid actions: update, delete');
    expect(calls).toEqual([]);
  });

  test('is one flat schema with action enum and required action/agentId', () => {
    const calls: Array<{ id: string; patch: AgentCatalogPatch }> = [];
    const tool = manageTool(depsWith([], calls));
    expect(
      validateToolInput(tool.input, {
        action: 'update',
        agentId: 'LeadIntake',
        instructions: 'x',
      }).ok,
    ).toBe(true);
    expect(validateToolInput(tool.input, { action: 'delete', agentId: 'x' }).ok).toBe(true);
    expect(validateToolInput(tool.input, { action: 'bogus', agentId: 'x' }).ok).toBe(false);
    expect(validateToolInput(tool.input, { action: 'update' }).ok).toBe(false);
  });
});
