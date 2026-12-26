import { describe, expect, test } from 'bun:test';
import type { CapabilityScope, ManagerUsageReport } from 'harnesys';
import type { UsageGroupRow } from '../../../domain/usage/usage-port.ts';
import { FakeOrgSettings, FakeUsage, managerPort } from './org-manager.port.fakes.ts';
import { MemoryAgents } from './wire-org-packs.fakes.ts';

const SCOPE: CapabilityScope = {
  orgId: 'org-1',
  agentId: 'agent-1',
  sourceIds: [],
  threadId: 'thread-1',
};

async function insertAgent(agents: MemoryAgents): Promise<void> {
  await agents.insert({
    id: 'a1',
    orgId: 'org-1',
    name: 'coder',
    role: 'coder',
    instructions: '',
    budgetUsdDaily: 10,
    level: 'top',
    parentId: null,
    departmentId: null,
    ownerActorId: null,
    executionProfileId: null,
    status: 'active',
    sharedSourceIds: [],
    sourceLevels: {},
    secretNames: [],
    skills: [],
    mcpServers: [],
    enabledPlugins: {},
    defaultModeId: null,
    config: {},
    hooks: [],
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  });
}

describe('OrgManagerPort', () => {
  test('pulse aggregates per-agent spend through sumAgentDayCostUsd', async () => {
    const agents = new MemoryAgents();
    await insertAgent(agents);
    const usage = new FakeUsage();
    usage.spendByAgent.set('a1', 2.5);
    const { port } = managerPort({ agents, usage });
    const pulse = await port.pulse(SCOPE);
    expect(pulse.agents).toHaveLength(1);
    expect(pulse.agents[0]).toMatchObject({
      agentId: 'a1',
      name: 'coder',
      spentUsdToday: 2.5,
      budgetUsdDaily: 10,
      budgetPercent: 25,
    });
    expect(pulse.spendUsdToday).toBe(2.5);
  });

  test('pulse asks for the spend of the org timezone local day', async () => {
    const agents = new MemoryAgents();
    await insertAgent(agents);
    const usage = new FakeUsage();
    const orgSettings = new FakeOrgSettings();
    orgSettings.timezone = 'Europe/Moscow';
    const { port } = managerPort({ agents, usage, orgSettings });
    await port.pulse(SCOPE);
    const range = usage.dayRanges.at(0);
    expect(range?.agentId).toBe('a1');
    expect(range?.fromIso).toMatch(/T21:00:00\.000Z$/);
    expect(range?.toIso).toMatch(/T21:00:00\.000Z$/);
  });

  test('usage maps UsagePort.report to ManagerUsageReport', async () => {
    const usage = new FakeUsage();
    const rows: UsageGroupRow[] = [
      {
        key: '2026-10-18',
        label: null,
        inputTokens: 100,
        outputTokens: 20,
        cacheReadTokens: 0,
        cacheWriteTokens: 0,
        reasoningTokens: 0,
        uncachedInputTokens: 100,
        cachedInputTokens: 0,
        totalTokens: 120,
        costUsd: 1.5,
        unpriced: 0,
        zeroPriced: 1,
        calls: 4,
        runs: 3,
      },
      {
        key: '2026-10-17',
        label: null,
        inputTokens: 50,
        outputTokens: 10,
        cacheReadTokens: 0,
        cacheWriteTokens: 0,
        reasoningTokens: 0,
        uncachedInputTokens: 50,
        cachedInputTokens: 0,
        totalTokens: 60,
        costUsd: 0.5,
        unpriced: 1,
        zeroPriced: 0,
        calls: 2,
        runs: 2,
      },
    ];
    usage.reportResult = {
      rows,
      totals: {
        inputTokens: 150,
        outputTokens: 30,
        cacheReadTokens: 0,
        cacheWriteTokens: 0,
        reasoningTokens: 0,
        uncachedInputTokens: 150,
        cachedInputTokens: 0,
        totalTokens: 180,
        costUsd: 2,
        calls: 6,
        runs: 5,
        unpricedCalls: 1,
        zeroPricedCalls: 1,
      },
      byMember: [],
      byModel: [],
      byPurpose: [],
      byKind: [],
      pricing: { providerCalls: 0, manualCalls: 0, catalogCalls: 0, noneCalls: 1 },
      range: {
        from: '2026-10-01T00:00:00.000Z',
        to: '2026-10-31T23:59:59.999Z',
        timezone: 'UTC',
        groupBy: 'day',
      },
    };
    const { port } = managerPort({ usage });
    const report: ManagerUsageReport = await port.usage(SCOPE, { groupBy: 'day' });
    expect(report).toEqual({
      rows: [
        {
          key: '2026-10-18',
          inputTokens: 100,
          outputTokens: 20,
          costUsd: 1.5,
          unpriced: 0,
          zeroPriced: 1,
          runs: 3,
        },
        {
          key: '2026-10-17',
          inputTokens: 50,
          outputTokens: 10,
          costUsd: 0.5,
          unpriced: 1,
          zeroPriced: 0,
          runs: 2,
        },
      ],
      totalCostUsd: 2,
      totalRuns: 5,
    });
  });

  test('groupBy agent resolves names and keeps unpriced and zeroPriced', async () => {
    const agents = new MemoryAgents();
    await insertAgent(agents);
    const usage = new FakeUsage();
    usage.reportResult = {
      rows: [
        {
          key: 'a1',
          label: null,
          inputTokens: 10,
          outputTokens: 1,
          cacheReadTokens: 0,
          cacheWriteTokens: 0,
          reasoningTokens: 0,
          uncachedInputTokens: 10,
          cachedInputTokens: 0,
          totalTokens: 11,
          costUsd: 0,
          unpriced: 4,
          zeroPriced: 0,
          calls: 4,
          runs: 1,
        },
        {
          key: 'ghost-agent',
          label: null,
          inputTokens: 5,
          outputTokens: 1,
          cacheReadTokens: 0,
          cacheWriteTokens: 0,
          reasoningTokens: 0,
          uncachedInputTokens: 5,
          cachedInputTokens: 0,
          totalTokens: 6,
          costUsd: 0,
          unpriced: 0,
          zeroPriced: 1,
          calls: 1,
          runs: 1,
        },
      ],
      totals: {
        inputTokens: 15,
        outputTokens: 2,
        cacheReadTokens: 0,
        cacheWriteTokens: 0,
        reasoningTokens: 0,
        uncachedInputTokens: 15,
        cachedInputTokens: 0,
        totalTokens: 17,
        costUsd: 0,
        calls: 5,
        runs: 2,
        unpricedCalls: 4,
        zeroPricedCalls: 1,
      },
      byMember: [],
      byModel: [],
      byPurpose: [],
      byKind: [],
      pricing: { providerCalls: 0, manualCalls: 0, catalogCalls: 1, noneCalls: 4 },
      range: {
        from: '2026-10-01T00:00:00.000Z',
        to: '2026-10-31T23:59:59.999Z',
        timezone: 'UTC',
        groupBy: 'agent',
      },
    };
    const { port } = managerPort({ agents, usage });
    const report = await port.usage(SCOPE, { groupBy: 'agent' });
    expect(report.rows[0]).toMatchObject({
      key: 'a1',
      name: 'coder',
      level: 'top',
      unpriced: 4,
      zeroPriced: 0,
    });
    expect(report.rows[1]).toMatchObject({
      key: 'ghost-agent',
      name: '(deleted agent ghost-ag)',
      unpriced: 0,
      zeroPriced: 1,
    });
  });
});
