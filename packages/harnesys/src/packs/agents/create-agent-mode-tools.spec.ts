import { describe, expect, test } from 'bun:test';
import { AskUserInterrupt } from '../../domain/errors.ts';
import type { CapabilityScope } from '../../domain/pack.ts';
import type { AgentLocalModes, AgentsCatalogPort } from '../../ports/agents-catalog.ts';
import type { ToolContext, ToolDefinition } from '../../ports/tools.ts';
import { createAgentModeTools } from './create-agent-mode-tools.ts';
import type { CreateAgentsToolsParams } from './create-agents-tools.ts';

const ctx = {} as ToolContext;
const scope: CapabilityScope = {
  orgId: 'org-1',
  agentId: 'agent-1',
  hostId: 'host-1',
  sourceIds: [],
  threadId: 'thread-1',
};

function listTool(local: AgentLocalModes): ToolDefinition {
  const agents: AgentsCatalogPort = {
    list: async () => [],
    get: async () => null,
    create: async () => {
      throw new Error('not used');
    },
    listLocalModes: async () => local,
  };
  const deps: CreateAgentsToolsParams = { agents, resolveScope: () => scope };
  const found = createAgentModeTools(deps).find((tool) => tool.name === 'modes_list');
  if (found === undefined) {
    throw new Error('modes_list is not registered');
  }
  return found;
}

async function listPayload(local: AgentLocalModes): Promise<Record<string, unknown>> {
  return (await listTool(local).execute({}, ctx)) as Record<string, unknown>;
}

describe('modes_list', () => {
  test('carries the active mode and its source from the host view', async () => {
    const tool = listTool({
      modes: [{ id: 'genie-ops', name: 'Genie Ops' }],
      modeId: 'chat',
      active: { modeId: 'genie-ops', source: 'thread' },
    });
    expect(await tool.execute({}, ctx)).toEqual({
      agentId: 'agent-1',
      modeId: 'chat',
      modes: [{ id: 'genie-ops', name: 'Genie Ops' }],
      presets: [],
      active: { modeId: 'genie-ops', source: 'thread' },
    });
  });

  test('carries the agent-default attribution when the thread binds nothing', async () => {
    const result = await listPayload({
      modes: [],
      modeId: 'chat',
      active: { modeId: 'chat', source: 'agent-default' },
    });
    expect(result).toEqual({
      agentId: 'agent-1',
      modeId: 'chat',
      modes: [],
      presets: [],
      active: { modeId: 'chat', source: 'agent-default' },
    });
  });

  test('omits the active key when the host returns no attribution', async () => {
    const result = await listPayload({ modes: [], modeId: null });
    expect('active' in result).toBe(false);
    expect(result.modeId).toBeNull();
  });

  test('describes exactly the sources the seam can emit', () => {
    const description = listTool({ modes: [], modeId: null }).description ?? '';
    for (const source of ['thread', 'agent-default', 'none']) {
      expect(description).toContain(`"${source}"`);
    }
    expect(description).not.toContain('"run"');
    expect(description).toContain('active is omitted');
  });
});

describe('mode changes that need approval', () => {
  const delta = {
    added: ['agents_spawn'],
    removed: [],
    directAdded: [],
    permissionsEscalated: [],
    skillsAdded: [],
    budgetExpanded: [],
    sourcesAdded: [],
    sourceLevelsUpgraded: [],
    secretsAdded: [],
    pluginsEnabled: [],
    mcpServersAdded: [],
    modeChanged: false,
  };

  function updateTool(): ToolDefinition {
    const agents: AgentsCatalogPort = {
      list: async () => [],
      get: async () => null,
      create: async () => {
        throw new Error('not used');
      },
      listLocalModes: async () => ({
        modes: [{ id: 'genie-issue', name: 'Issue', tools: ['issue_list'] }],
        modeId: 'genie-issue',
      }),
      changeSet: async () => ({
        changeId: 'change-1',
        status: 'pending_approval',
        effectiveFrom: 'after-approval',
        note: 'pending',
        capabilityDelta: delta,
        diff: {},
        approvalId: 'approval-1',
        expiresAt: new Date(0).toISOString(),
      }),
    };
    const found = createAgentModeTools({ agents, resolveScope: () => scope }).find(
      (tool) => tool.name === 'modes',
    );
    if (found === undefined) {
      throw new Error('modes is not registered');
    }
    return found;
  }

  test('parks the run when a mode expansion needs owner approval', async () => {
    let thrown: unknown;
    try {
      await updateTool().execute(
        {
          action: 'update',
          id: 'genie-issue',
          tools: ['issue_list', 'agents_spawn'],
          reason: 'delegate',
        },
        ctx,
      );
    } catch (error) {
      thrown = error;
    }
    expect(thrown).toBeInstanceOf(AskUserInterrupt);
    expect((thrown as AskUserInterrupt).interruptId).toBe('change-1');
  });
});

describe('modes', () => {
  test('rejects an unknown action with the valid action list', async () => {
    const tool = createAgentModeTools({
      agents: {
        list: async () => [],
        get: async () => null,
        create: async () => {
          throw new Error('not used');
        },
      },
      resolveScope: () => scope,
    }).find((candidate) => candidate.name === 'modes');
    if (tool === undefined) {
      throw new Error('modes is not registered');
    }
    const result = (await tool.execute({ action: 'bogus' }, ctx)) as { error?: string };
    expect(result.error).toContain('unknown action: "bogus"');
    expect(result.error).toContain('valid actions: create, update, delete, switch');
  });

  test('reports write side effect and no operations for every action', () => {
    const tool = createAgentModeTools({
      agents: {
        list: async () => [],
        get: async () => null,
        create: async () => {
          throw new Error('not used');
        },
      },
      resolveScope: () => scope,
    }).find((candidate) => candidate.name === 'modes');
    if (tool === undefined) {
      throw new Error('modes is not registered');
    }
    for (const action of ['create', 'update', 'delete', 'switch']) {
      expect(tool.sideEffectFor?.({ action })).toBe('write');
      expect(tool.operationsFor?.({ action })).toEqual([]);
    }
  });
});

describe('modes action switch', () => {
  const emptyDelta = {
    added: [],
    removed: [],
    directAdded: [],
    permissionsEscalated: [],
    skillsAdded: [],
    budgetExpanded: [],
    sourcesAdded: [],
    sourceLevelsUpgraded: [],
    secretsAdded: [],
    pluginsEnabled: [],
    mcpServersAdded: [],
    modeChanged: true,
  };

  test('parks the run with the thread of the current run', async () => {
    const seen: unknown[] = [];
    const agents: AgentsCatalogPort = {
      list: async () => [],
      get: async () => null,
      create: async () => {
        throw new Error('not used');
      },
      switchThreadMode: async function (_scope, input, runId, threadId) {
        if (this !== agents) {
          throw new Error('switchThreadMode lost its receiver');
        }
        seen.push({ input, runId, threadId });
        return {
          changeId: 'change-9',
          status: 'pending_approval',
          effectiveFrom: 'after-approval',
          note: 'pending',
          diff: { runMode: { before: 'genie-issue', after: 'genie-ops' } },
          capabilityDelta: emptyDelta,
          approvalId: 'approval-9',
          expiresAt: new Date(0).toISOString(),
        };
      },
    };
    const found = createAgentModeTools({ agents, resolveScope: () => scope }).find(
      (tool) => tool.name === 'modes',
    );
    if (found === undefined) {
      throw new Error('modes is not registered');
    }
    let thrown: unknown;
    try {
      await found.execute(
        {
          action: 'switch',
          modeId: 'genie-ops',
          reason: 'need the issue tools of the wider mode',
        },
        { runId: 'run-1', threadId: 'thread-1' } as ToolContext,
      );
    } catch (error) {
      thrown = error;
    }
    expect(thrown).toBeInstanceOf(AskUserInterrupt);
    expect((thrown as AskUserInterrupt).interruptId).toBe('change-9');
    expect(seen).toEqual([
      {
        input: { modeId: 'genie-ops', reason: 'need the issue tools of the wider mode' },
        runId: 'run-1',
        threadId: 'thread-1',
      },
    ]);
  });
});
