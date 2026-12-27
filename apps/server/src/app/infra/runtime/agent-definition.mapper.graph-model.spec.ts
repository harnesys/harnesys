import { describe, expect, test } from 'bun:test';
import { toAgentDefinition } from './agent-definition.mapper.ts';

function recordOf(config: Record<string, unknown>) {
  return {
    id: 'agent-1',
    orgId: 'org-1',
    name: 'Agent',
    role: 'worker',
    instructions: 'work',
    budgetUsdDaily: null,
    level: 'delegate' as const,
    parentId: null,
    departmentId: null,
    ownerActorId: null,
    executionProfileId: null,
    status: 'active' as const,
    sharedSourceIds: [],
    sourceLevels: {},
    secretNames: [],
    skills: [],
    mcpServers: [],
    enabledPlugins: {},
    defaultModeId: null,
    config,
    hooks: [],
    createdAt: '2026-01-01T00:00:00Z',
    updatedAt: '2026-01-01T00:00:00Z',
  };
}

const graphJson = {
  nodes: {
    start: { type: 'core:start' },
    think: {
      type: 'llm:generate',
      prompt: 'main',
      messages: '$state.messages',
      model: { provider: 'openai', model: 'gpt-4.1', effort: 'high' },
    },
    end: { type: 'core:end' },
  },
  edges: [
    { from: 'start', to: 'think' },
    { from: 'think', to: 'end' },
  ],
  primary: 'think',
};

describe('toAgentDefinition graph model and fallbacks', () => {
  test('maps the graph primary node model onto the definition model', () => {
    const def = toAgentDefinition(recordOf({ graphJson }));
    expect(def.model).toEqual({ provider: 'openai', model: 'gpt-4.1', effort: 'high' });
  });

  test('maps fallbackJson entries onto the definition fallback list', () => {
    const def = toAgentDefinition(
      recordOf({
        graphJson,
        fallbackJson: [
          { provider: 'anthropic', model: 'claude-sonnet-4' },
          { provider: 'openai', model: 'gpt-4.1-mini' },
        ],
      }),
    );
    expect(def.fallback).toEqual([
      { provider: 'anthropic', model: 'claude-sonnet-4' },
      { provider: 'openai', model: 'gpt-4.1-mini' },
    ]);
  });

  test('malformed fallbackJson warns and is ignored', () => {
    const warnings: string[] = [];
    const def = toAgentDefinition(
      recordOf({ graphJson, fallbackJson: [{ provider: 'openai' }] }),
      (reason) => warnings.push(reason),
    );
    expect(def.fallback).toBeUndefined();
    expect(warnings.some((reason) => reason.includes('fallback config ignored'))).toBe(true);
  });
});
