import type { WorkflowBudget, WorkflowErrorCode, WorkflowRunError, WorkflowStopReason } from '@harnesys/contracts';
import { WORKFLOW_FANOUT_MAX_ITEMS, WORKFLOW_MAX_AGENT_CALLS } from '@harnesys/contracts';
import type { WorkflowExecutionSession } from './workflow-execution.session.ts';

export type BudgetCheckResult =
  | { kind: 'ok' }
  | {
      kind: 'blocked';
      code: WorkflowErrorCode;
      message: string;
      stopReason: WorkflowStopReason;
      details: Record<string, unknown>;
      policy: 'ask' | 'error' | 'close';
      error: WorkflowRunError;
    };

export function runtimeLimitsOf(budget: WorkflowBudget | undefined): {
  maxAgentCalls: number;
  maxSteps: number | null;
  maxTokens: number | null;
  maxCostUsd: number | null;
  deadlineMs: number | null;
  onExhaustion: 'ask' | 'error' | 'close';
} {
  return {
    maxAgentCalls: Math.min(budget?.maxAgentCalls ?? WORKFLOW_MAX_AGENT_CALLS, WORKFLOW_MAX_AGENT_CALLS),
    maxSteps: budget?.maxSteps ?? null,
    maxTokens: budget?.maxTokens ?? null,
    maxCostUsd: budget?.maxCostUsd ?? null,
    deadlineMs: budget?.deadlineMs ?? null,
    onExhaustion: budget?.onExhaustion ?? 'error',
  };
}

export function checkRunBudgetBeforeAttempt(
  session: WorkflowExecutionSession,
  nodeType: string,
): BudgetCheckResult {
  const budget = session.run.budget;
  const limits = runtimeLimitsOf(budget);
  const usage = session.run.usage;
  if (limits.deadlineMs !== null) {
    const startIso = session.run.startedAt ?? session.run.createdAt;
    const startMs = Date.parse(startIso);
    const deadlineAt = Number.isFinite(startMs) ? startMs + limits.deadlineMs : Number.NaN;
    if (Number.isFinite(deadlineAt) && session.nowMs() >= deadlineAt) {
      return blocked({
        code: 'deadline_exceeded',
        message: `workflow run exceeded deadline ${limits.deadlineMs}ms`,
        stopReason: 'deadline',
        details: { deadlineMs: limits.deadlineMs, startedAt: startIso },
        policy: limits.onExhaustion,
      });
    }
  }
  if (limits.maxSteps !== null && usage.steps >= limits.maxSteps) {
    return blocked({
      code: 'budget_max_steps',
      message: `workflow budget maxSteps (${limits.maxSteps}) exhausted`,
      stopReason: 'budget-exhausted',
      details: { limit: 'maxSteps', maxSteps: limits.maxSteps, usageSteps: usage.steps },
      policy: limits.onExhaustion,
    });
  }
  if (limits.maxTokens !== null && usage.tokens >= limits.maxTokens) {
    return blocked({
      code: 'budget_max_tokens',
      message: `workflow budget maxTokens (${limits.maxTokens}) exhausted`,
      stopReason: 'budget-exhausted',
      details: { limit: 'maxTokens', maxTokens: limits.maxTokens, usageTokens: usage.tokens },
      policy: limits.onExhaustion,
    });
  }
  if (limits.maxCostUsd !== null && usage.usd >= limits.maxCostUsd) {
    return blocked({
      code: 'budget_max_cost',
      message: `workflow budget maxCostUsd ($${limits.maxCostUsd}) exhausted`,
      stopReason: 'budget-exhausted',
      details: { limit: 'maxCostUsd', maxCostUsd: limits.maxCostUsd, usageUsd: usage.usd },
      policy: limits.onExhaustion,
    });
  }
  if (nodeType === 'agent' && usage.agentCalls >= limits.maxAgentCalls) {
    const fromBudget = budget?.maxAgentCalls !== undefined;
    return blocked({
      code: 'limit_max_agent_calls',
      message: `agent call limit reached: ${usage.agentCalls} of ${limits.maxAgentCalls} (limit_max_agent_calls${fromBudget ? ', workflow budget maxAgentCalls' : ', workflow setting maxAgentCalls'})`,
      stopReason: fromBudget ? 'budget-exhausted' : 'step-error',
      details: {
        limit: 'maxAgentCalls',
        maxAgentCalls: limits.maxAgentCalls,
        usage: usage.agentCalls,
        setting: 'workflow.maxAgentCalls',
      },
      policy: limits.onExhaustion,
    });
  }
  return { kind: 'ok' };
}

export function maxItemsLimitOf(nodeMaxItems: number): number {
  return Math.min(nodeMaxItems, WORKFLOW_FANOUT_MAX_ITEMS);
}

export function budgetFieldForCode(code: WorkflowErrorCode): keyof WorkflowBudget | null {
  switch (code) {
    case 'budget_max_steps':
      return 'maxSteps';
    case 'budget_max_tokens':
      return 'maxTokens';
    case 'budget_max_cost':
      return 'maxCostUsd';
    case 'limit_max_agent_calls':
      return 'maxAgentCalls';
    case 'deadline_exceeded':
      return 'deadlineMs';
    default:
      return null;
  }
}

function blocked(input: {
  code: WorkflowErrorCode;
  message: string;
  stopReason: WorkflowStopReason;
  details: Record<string, unknown>;
  policy: 'ask' | 'error' | 'close';
}): BudgetCheckResult {
  return {
    kind: 'blocked',
    code: input.code,
    message: input.message,
    stopReason: input.stopReason,
    details: input.details,
    policy: input.policy,
    error: {
      code: input.code,
      message: input.message,
      details: input.details,
    },
  };
}
