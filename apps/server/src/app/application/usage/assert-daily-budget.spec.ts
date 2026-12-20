import { describe, expect, test } from 'bun:test';
import {
  DailyBudgetExceededException,
  OrgDailyBudgetExceededException,
} from '../../domain/usage/daily-budget.error.ts';
import type { UsagePort } from '../../domain/usage/usage-port.ts';
import {
  assertDailyBudget,
  assertOrgDailyBudget,
  assertStepDailyBudget,
  evaluateOrgDailyBudget,
} from './assert-daily-budget.ts';

function usageOf(spent: { org: number; agents: Record<string, number> }) {
  const marks: Array<{ entityId: string; scope: string }> = [];
  const sums: string[] = [];
  const usage = {
    async sumOrgDayCostUsd() {
      sums.push('org');
      return spent.org;
    },
    async sumAgentDayCostUsd(_orgId: string, agentId: string) {
      sums.push(`agent:${agentId}`);
      return spent.agents[agentId] ?? 0;
    },
    async markBudgetMark(
      _orgId: string,
      entityId: string,
      scope: string,
    ): Promise<boolean> {
      marks.push({ entityId, scope });
      return true;
    },
  } as unknown as UsagePort;
  return { usage, marks, sums };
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
