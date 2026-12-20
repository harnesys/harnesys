import { Injectable } from '@harnesys/brix';
import {
  dailyBudgetExceeded,
  localDayRange,
  normalizeTimeZone,
} from '../../domain/usage/daily-budget.ts';
import { OrgDailyBudgetLimitPort } from '../../domain/usage/org-daily-budget.port.ts';
import { UsagePort } from '../../domain/usage/usage-port.ts';
import { OrgSettingsPort } from '../../domain/skills/org-settings.port.ts';
import {
  AgentStepAdmissionPort,
  type AgentStepAdmissionDecision,
  type AgentStepAdmissionRequest,
} from '../../domain/fleet/agent-step-admission.port.ts';
import {
  DAILY_BUDGET_FULL_PERCENT,
  DAILY_BUDGET_ORG_SCOPE,
  DAILY_BUDGET_SCOPE,
} from '../../domain/usage/daily-budget.ts';
import { AdmitRunCapacityUseCase } from './admit-run-capacity.use-case.ts';

/**
 * Admission hook for workflow agent steps and their retries. Runs the org and
 * agent daily USD checks plus the shared run-capacity scopes before every step
 * attempt; retries are checked exactly like first attempts.
 */
@Injectable()
export class AdmitAgentStepUseCase extends AgentStepAdmissionPort {
  constructor(
    private readonly settings: OrgSettingsPort,
    private readonly orgBudget: OrgDailyBudgetLimitPort,
    private readonly usage: UsagePort,
    private readonly admitRun: AdmitRunCapacityUseCase,
  ) {
    super();
  }

  override async admit(input: AgentStepAdmissionRequest): Promise<AgentStepAdmissionDecision> {
    const timezone = normalizeTimeZone(
      input.timezone ?? (await this.settings.load(input.orgId)).timezone,
    );
    const range = localDayRange(timezone, new Date());
    const orgLimit =
      input.orgDailyBudgetUsd !== undefined
        ? input.orgDailyBudgetUsd
        : await this.orgBudget.limitUsd(input.orgId);
    if (typeof orgLimit === 'number' && orgLimit > 0) {
      const spent = await this.usage.sumOrgDayCostUsd(
        input.orgId,
        range.startIso,
        range.endIso,
      );
      if (dailyBudgetExceeded(orgLimit, spent)) {
        await this.usage.markBudgetMark(
          input.orgId,
          `${input.orgId}:${range.day}`,
          DAILY_BUDGET_ORG_SCOPE,
          DAILY_BUDGET_FULL_PERCENT,
          new Date().toISOString(),
        );
        return {
          kind: 'denied',
          code: 'org_daily_budget_exceeded',
          message: `Daily org budget exceeded for org ${input.orgId}: spent $${spent.toFixed(
            2,
          )} of $${orgLimit.toFixed(2)} on ${range.day}`,
          details: {
            orgId: input.orgId,
            day: range.day,
            spentUsd: spent,
            limitUsd: orgLimit,
            stepPathKey: input.stepPathKey,
            attempt: input.attempt,
            retry: input.retry,
          },
        };
      }
    }
    const agentLimit =
      input.agentDailyBudgetUsd !== undefined
        ? input.agentDailyBudgetUsd
        : (input.agent.budgetUsdDaily ?? null);
    if (typeof agentLimit === 'number' && agentLimit > 0) {
      const spent = await this.usage.sumAgentDayCostUsd(
        input.orgId,
        input.agent.id,
        range.startIso,
        range.endIso,
      );
      if (dailyBudgetExceeded(agentLimit, spent)) {
        await this.usage.markBudgetMark(
          input.orgId,
          `${input.agent.id}:${range.day}`,
          DAILY_BUDGET_SCOPE,
          DAILY_BUDGET_FULL_PERCENT,
          new Date().toISOString(),
        );
        return {
          kind: 'denied',
          code: 'agent_daily_budget_exceeded',
          message: `Daily budget exceeded for agent ${input.agent.id}: spent $${spent.toFixed(
            2,
          )} of $${agentLimit.toFixed(2)} on ${range.day}`,
          details: {
            agentId: input.agent.id,
            day: range.day,
            spentUsd: spent,
            limitUsd: agentLimit,
            stepPathKey: input.stepPathKey,
            attempt: input.attempt,
            retry: input.retry,
          },
        };
      }
    }
    const capacity = await this.admitRun.execute({
      orgId: input.orgId,
      runId: input.runId,
      agent: input.agent,
      trigger: input.trigger,
      ...(input.extraScopes === undefined ? {} : { extraScopes: input.extraScopes }),
    });
    if (capacity.kind === 'queued') {
      return {
        kind: 'queued',
        reason: capacity.reason,
        scope: capacity.scope.kind,
        limit: capacity.limit,
        usage: capacity.usage,
        position: capacity.position,
      };
    }
    return { kind: 'allowed' };
  }
}
