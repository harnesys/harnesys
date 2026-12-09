import { describe, expect, test } from 'bun:test';
import type { CapabilityScope } from '../../domain/pack.ts';
import type { AgentLocalModes, AgentsCatalogPort } from '../../ports/agents-catalog.ts';
import type { ToolContext, ToolDefinition } from '../../ports/tools.ts';
import { createAgentModeTools } from './create-agent-mode-tools.ts';
import type { CreateAgentsToolsParams } from './create-agents-tools.ts';

const ctx = {} as ToolContext;
const scope: CapabilityScope = {
  orgId: 'org-1',
  agentId: 'agent-1',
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
    const tool = listTool({
      modes: [],
      modeId: 'chat',
      active: { modeId: 'chat', source: 'agent-default' },
    });
    expect(await tool.execute({}, ctx)).toEqual({
      agentId: 'agent-1',
      modeId: 'chat',
      modes: [],
      presets: [],
      active: { modeId: 'chat', source: 'agent-default' },
    });
  });

  test('leaves active absent when the host returns no attribution', async () => {
    const tool = listTool({ modes: [], modeId: null });
    expect(await tool.execute({}, ctx)).toEqual({
      agentId: 'agent-1',
      modeId: null,
      modes: [],
      presets: [],
      active: undefined,
    });
  });
});
