import { describe, expect, test } from 'bun:test';
import { AskUserInterrupt } from '../../domain/errors.ts';
import type { CapabilityScope } from '../../domain/pack.ts';
import type { AgentChangeSetCatalogResult, AgentsCatalogPort } from '../../ports/agents-catalog.ts';
import type { ToolContext } from '../../ports/tools.ts';
import { createAgentChangeTools } from './agent-change-tools.ts';

const CALL_INPUT = { agentId: 'self', changes: { tools: ['read_file'] }, reason: 'need reading' };

const DELTA = {
  added: ['read_file'],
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

const DIFF = { tools: { before: [], after: ['read_file'] } };

function depsWith(result: AgentChangeSetCatalogResult) {
  const agents: AgentsCatalogPort = {
    list: async () => [],
    get: async () => null,
    create: async () => {
      throw new Error('not used');
    },
    changeSet: async () => result,
  };
  return {
    agents,
    resolveScope: (): CapabilityScope => ({
      orgId: 'org-1',
      agentId: 'self',
      hostId: 'host-1',
      sourceIds: [],
      threadId: 'thread-1',
    }),
  };
}

const ctx = { agentId: 'self', runId: 'run-1', threadId: 'thread-1' } as ToolContext;

function changeTool(result: AgentChangeSetCatalogResult) {
  const tool = createAgentChangeTools(depsWith(result)).find(
    (row) => row.name === 'agent_change_set',
  );
  if (tool === undefined) {
    throw new Error('agent_change_set is missing');
  }
  return tool;
}

describe('agent_change_set', () => {
  test('parks the run when the change needs owner approval', async () => {
    const tool = changeTool({
      changeId: 'change-1',
      status: 'pending_approval',
      effectiveFrom: 'after-approval',
      note: 'pending',
      capabilityDelta: DELTA,
      diff: DIFF,
      approvalId: 'approval-1',
      expiresAt: new Date(0).toISOString(),
    });
    let thrown: unknown;
    try {
      await tool.execute(CALL_INPUT, ctx);
    } catch (error) {
      thrown = error;
    }
    expect(thrown).toBeInstanceOf(AskUserInterrupt);
    const interrupt = thrown as AskUserInterrupt;
    expect(interrupt.source).toBe('agent_change');
    expect(interrupt.interruptId).toBe('change-1');
  });

  test('returns the applied change without parking', async () => {
    const tool = changeTool({
      changeId: 'change-2',
      status: 'applied',
      effectiveFrom: 'next-run',
      note: 'applied',
      capabilityDelta: DELTA,
      diff: DIFF,
    });
    const result = (await tool.execute(CALL_INPUT, ctx)) as { status: string };
    expect(result.status).toBe('applied');
  });
});
