import { describe, expect, test } from 'bun:test';
import {
  DailyBudgetExceededException,
  OrgDailyBudgetExceededException,
} from '../../domain/usage/daily-budget.error.ts';
import { UsagePort } from '../../domain/usage/usage-port.ts';
import {
  assertDailyBudget,
  assertOrgDailyBudget,
  assertStepDailyBudget,
  evaluateOrgDailyBudget,
} from './assert-daily-budget.ts';

class RecordedUsage extends UsagePort {
  readonly marks: Array<{ entityId: string; scope: string }> = [];
  readonly sums: string[] = [];

  constructor(private readonly spent: { org: number; agents: Record<string, number> }) {
    super();
  }

  override async sumOrgDayCostUsd() {
    this.sums.push('org');
    return this.spent.org;
  }

  async sumAgentDayCostUsd(_orgId: string, agentId: string) {
    this.sums.push(`agent:${agentId}`);
    return this.spent.agents[agentId] ?? 0;
  }

  async markBudgetMark(_orgId: string, entityId: string, scope: string): Promise<boolean> {
    this.marks.push({ entityId, scope });
    return true;
  }

  report(): never {
    throw new Error('not used');
  }

  summary(): never {
    throw new Error('not used');
  }

  record(): never {
    throw new Error('not used');
  }

  sumRunTokens(): never {
    throw new Error('not used');
  }

  sumCostUsdByRunIds(): never {
    throw new Error('not used');
  }

  runCostsByRunIds(): never {
    throw new Error('not used');
  }

  runsReport(): never {
    throw new Error('not used');
  }

  issuesReport(): never {
    throw new Error('not used');
  }

  reprice(): never {
    throw new Error('not used');
  }

  getPriceOverride(): never {
    throw new Error('not used');
  }

  listPriceOverrides(): never {
    throw new Error('not used');
  }

  setPriceOverride(): never {
    throw new Error('not used');
  }

  deletePriceOverride(): never {
    throw new Error('not used');
  }
}

function usageOf(spent: { org: number; agents: Record<string, number> }) {
  const usage = new RecordedUsage(spent);
  return { usage, marks: usage.marks, sums: usage.sums };
}

describe('daily budget guards', () => {
  test('org daily budget denies and marks the org scope', async () => {
    const { usage, marks } = usageOf({ org: 12, agents: {} });
    await expect(
      assertOrgDailyBudget({
        usage,
        orgId: 'org-1',
        limitUsd: 10,
        timezone: 'UTC',
      }),
    ).rejects.toBeInstanceOf(OrgDailyBudgetExceededException);
    expect(marks[0]?.scope).toBe('org_day');
  });

  test('unlimited org budget does not query usage', async () => {
    const { usage, sums } = usageOf({ org: 12, agents: {} });
    const result = await evaluateOrgDailyBudget({
      usage,
      orgId: 'org-1',
      limitUsd: null,
      timezone: 'UTC',
    });
    expect(result.exceeded).toBe(false);
    expect(sums).toEqual([]);
  });

  test('agent daily budget still throws the existing exception', async () => {
    const { usage } = usageOf({ org: 0, agents: { 'agent-1': 5 } });
    await expect(
      assertDailyBudget({
        usage,
        orgId: 'org-1',
        agent: { id: 'agent-1', budgetUsdDaily: 5 } as never,
        timezone: 'UTC',
      }),
    ).rejects.toBeInstanceOf(DailyBudgetExceededException);
  });

  test('step budget with no org limit skips org spend and checks the agent', async () => {
    const agentExceeded = usageOf({ org: 20, agents: { 'agent-1': 5 } });
    await expect(
      assertStepDailyBudget({
        usage: agentExceeded.usage,
        orgId: 'org-1',
        agent: { id: 'agent-1', budgetUsdDaily: 5 },
        timezone: 'UTC',
        orgDailyBudgetUsd: null,
      }),
    ).rejects.toBeInstanceOf(DailyBudgetExceededException);
    expect(agentExceeded.sums).toEqual(['agent:agent-1']);
  });

  test('step budget checks org first and still checks agent on retries', async () => {
    const orgExceeded = usageOf({ org: 20, agents: { 'agent-1': 0 } });
    await expect(
      assertStepDailyBudget({
        usage: orgExceeded.usage,
        orgId: 'org-1',
        agent: { id: 'agent-1', budgetUsdDaily: 5 },
        timezone: 'UTC',
        orgDailyBudgetUsd: 10,
      }),
    ).rejects.toBeInstanceOf(OrgDailyBudgetExceededException);
    expect(orgExceeded.sums).toEqual(['org']);

    const agentExceeded = usageOf({ org: 1, agents: { 'agent-1': 5 } });
    await expect(
      assertStepDailyBudget({
        usage: agentExceeded.usage,
        orgId: 'org-1',
        agent: { id: 'agent-1', budgetUsdDaily: 5 },
        timezone: 'UTC',
        orgDailyBudgetUsd: 10,
      }),
    ).rejects.toBeInstanceOf(DailyBudgetExceededException);
    expect(agentExceeded.sums).toEqual(['org', 'agent:agent-1']);
  });
});
