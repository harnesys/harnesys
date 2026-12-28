import { describe, expect, test } from 'bun:test';
import { AgentPublicSchema, CreateAgentBodySchema } from './agent.ts';
import { AgentBundleAgentSchema } from './agent-bundle.ts';

const AGENT_ID = '00000000-0000-4000-8000-000000000001';
const ORG_ID = '00000000-0000-4000-8000-000000000002';

function agentPublic(budgetUsdDaily: unknown) {
  return {
    id: AGENT_ID,
    orgId: ORG_ID,
    name: 'Bot',
    role: 'Operator',
    instructions: '',
    primaryModel: null,
    budgetUsdDaily,
    level: 'top',
    parentId: null,
    departmentId: null,
    owner: null,
    executionProfileId: null,
    status: 'active',
    skills: [],
    mcpServers: [],
    enabledPlugins: {},
    defaultModeId: null,
    defaultWorkspaceRef: null,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  };
}

function bundleAgent(budgetUsdDaily: unknown) {
  return {
    name: 'Bot',
    role: 'Operator',
    instructions: '',
    budgetUsdDaily,
  };
}

const cases = [
  ['zero', 0, true],
  ['positive', 12.5, true],
  ['null', null, true],
  ['negative', -1, false],
  ['negative fraction', -0.01, false],
  ['NaN', Number.NaN, false],
  ['Infinity', Number.POSITIVE_INFINITY, false],
  ['-Infinity', Number.NEGATIVE_INFINITY, false],
] as const;

describe('budgetUsdDaily contract validation', () => {
  for (const [label, value, accepted] of cases) {
    test(`AgentPublicSchema ${label}`, () => {
      expect(AgentPublicSchema.safeParse(agentPublic(value)).success).toBe(accepted);
    });

    test(`CreateAgentBodySchema ${label}`, () => {
      expect(CreateAgentBodySchema.safeParse({ name: 'Bot', budgetUsdDaily: value }).success).toBe(
        accepted,
      );
    });

    test(`AgentBundleAgentSchema ${label}`, () => {
      expect(AgentBundleAgentSchema.safeParse(bundleAgent(value)).success).toBe(accepted);
    });
  }

  test('optional budgetUsdDaily may be omitted', () => {
    expect(CreateAgentBodySchema.safeParse({ name: 'Bot' }).success).toBe(true);
    const { budgetUsdDaily: _omitted, ...withoutBudget } = bundleAgent(undefined);
    expect(AgentBundleAgentSchema.safeParse(withoutBudget).success).toBe(true);
  });
});
