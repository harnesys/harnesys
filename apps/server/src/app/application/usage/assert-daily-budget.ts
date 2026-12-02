import type { AgentRecord } from '../../domain/agent/agent.ts';
import { DailyBudgetExceededException } from '../../domain/usage/daily-budget.error.ts';
import {
  DAILY_BUDGET_FULL_PERCENT,
  DAILY_BUDGET_SCOPE,
  dailyBudgetExceeded,
  localDayRange,
} from '../../domain/usage/daily-budget.ts';
import { UsagePort } from '../../domain/usage/usage-port.ts';

export async function assertDailyBudget(input: {
  usage: UsagePort;
  orgId: string;
  agent: AgentRecord;
  timezone: string;
}): Promise<void> {
  const range = localDayRange(input.timezone, new Date());
  const spent = await input.usage.sumAgentDayCostUsd(
    input.orgId,
    input.agent.id,
    range.startIso,
    range.endIso,
  );
  const limitUsd = input.agent.budgetUsdDaily;
  if (limitUsd === null || !dailyBudgetExceeded(limitUsd, spent)) {
    return;
  }
  await input.usage.markBudgetMark(
    input.orgId,
    `${input.agent.id}:${range.day}`,
    DAILY_BUDGET_SCOPE,
    DAILY_BUDGET_FULL_PERCENT,
    new Date().toISOString(),
  );
  throw new DailyBudgetExceededException({
    agentId: input.agent.id,
    day: range.day,
    spentUsd: spent,
    limitUsd,
  });
}
