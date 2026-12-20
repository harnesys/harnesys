import type { AgentRecord } from '../../domain/agent/agent.ts';
import {
  DailyBudgetExceededException,
  OrgDailyBudgetExceededException,
} from '../../domain/usage/daily-budget.error.ts';
import {
  DAILY_BUDGET_FULL_PERCENT,
  DAILY_BUDGET_ORG_SCOPE,
  DAILY_BUDGET_SCOPE,
  dailyBudgetExceeded,
  localDayRange,
} from '../../domain/usage/daily-budget.ts';
import { UsagePort } from '../../domain/usage/usage-port.ts';

export interface DailyBudgetEvaluation {
  exceeded: boolean;
  day: string;
  startIso: string;
  endIso: string;
  spentUsd: number;
  limitUsd: number | null;
}

export async function evaluateAgentDailyBudget(input: {
  usage: UsagePort;
  orgId: string;
  agent: Pick<AgentRecord, 'id' | 'budgetUsdDaily'>;
  timezone: string;
}): Promise<DailyBudgetEvaluation> {
  const range = localDayRange(input.timezone, new Date());
  const spent = await input.usage.sumAgentDayCostUsd(
    input.orgId,
    input.agent.id,
    range.startIso,
    range.endIso,
  );
  const limitUsd = input.agent.budgetUsdDaily ?? null;
  return {
    exceeded: dailyBudgetExceeded(limitUsd, spent),
    day: range.day,
    startIso: range.startIso,
    endIso: range.endIso,
    spentUsd: spent,
    limitUsd,
  };
}

export async function assertDailyBudget(input: {
  usage: UsagePort;
  orgId: string;
  agent: AgentRecord;
  timezone: string;
}): Promise<void> {
  const result = await evaluateAgentDailyBudget(input);
  if (!result.exceeded || result.limitUsd === null) {
    return;
  }
  await input.usage.markBudgetMark(
    input.orgId,
    `${input.agent.id}:${result.day}`,
    DAILY_BUDGET_SCOPE,
    DAILY_BUDGET_FULL_PERCENT,
    new Date().toISOString(),
  );
  throw new DailyBudgetExceededException({
    agentId: input.agent.id,
    day: result.day,
    spentUsd: result.spentUsd,
    limitUsd: result.limitUsd,
  });
}

export async function evaluateOrgDailyBudget(input: {
  usage: UsagePort;
  orgId: string;
  limitUsd: number | null | undefined;
  timezone: string;
}): Promise<DailyBudgetEvaluation> {
  const range = localDayRange(input.timezone, new Date());
  const limitUsd =
    typeof input.limitUsd === 'number' && Number.isFinite(input.limitUsd) && input.limitUsd > 0
      ? input.limitUsd
      : null;
  if (limitUsd === null) {
    return {
      exceeded: false,
      day: range.day,
      startIso: range.startIso,
      endIso: range.endIso,
      spentUsd: 0,
      limitUsd: null,
    };
  }
  const spent = await input.usage.sumOrgDayCostUsd(
    input.orgId,
    range.startIso,
    range.endIso,
  );
  return {
    exceeded: dailyBudgetExceeded(limitUsd, spent),
    day: range.day,
    startIso: range.startIso,
    endIso: range.endIso,
    spentUsd: spent,
    limitUsd,
  };
}

export async function assertOrgDailyBudget(input: {
  usage: UsagePort;
  orgId: string;
  limitUsd: number | null | undefined;
  timezone: string;
}): Promise<void> {
  const result = await evaluateOrgDailyBudget(input);
  if (!result.exceeded || result.limitUsd === null) {
    return;
  }
  await input.usage.markBudgetMark(
    input.orgId,
    `${input.orgId}:${result.day}`,
    DAILY_BUDGET_ORG_SCOPE,
    DAILY_BUDGET_FULL_PERCENT,
    new Date().toISOString(),
  );
  throw new OrgDailyBudgetExceededException({
    orgId: input.orgId,
    day: result.day,
    spentUsd: result.spentUsd,
    limitUsd: result.limitUsd,
  });
}

/** Checks org then agent daily USD budgets before a step or attempt (including retries). */
export async function assertStepDailyBudget(input: {
  usage: UsagePort;
  orgId: string;
  agent: Pick<AgentRecord, 'id' | 'budgetUsdDaily'>;
  timezone: string;
  orgDailyBudgetUsd?: number | null;
}): Promise<void> {
  await assertOrgDailyBudget({
    usage: input.usage,
    orgId: input.orgId,
    limitUsd: input.orgDailyBudgetUsd,
    timezone: input.timezone,
  });
  const evaluation = await evaluateAgentDailyBudget({
    usage: input.usage,
    orgId: input.orgId,
    agent: input.agent,
    timezone: input.timezone,
  });
  if (evaluation.exceeded && evaluation.limitUsd !== null) {
    await input.usage.markBudgetMark(
      input.orgId,
      `${input.agent.id}:${evaluation.day}`,
      DAILY_BUDGET_SCOPE,
      DAILY_BUDGET_FULL_PERCENT,
      new Date().toISOString(),
    );
    throw new DailyBudgetExceededException({
      agentId: input.agent.id,
      day: evaluation.day,
      spentUsd: evaluation.spentUsd,
      limitUsd: evaluation.limitUsd,
    });
  }
}
