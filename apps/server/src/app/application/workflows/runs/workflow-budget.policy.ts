import type {
  WorkflowBudget,
  WorkflowErrorCode,
  WorkflowRunError,
  WorkflowRunUsage,
  WorkflowStopReason,
} from '@harnesys/contracts';
import { WORKFLOW_FANOUT_MAX_ITEMS, WORKFLOW_MAX_AGENT_CALLS } from '@harnesys/contracts';
import type { WorkflowExecutionSession } from './workflow-execution.session.ts';

export interface BlockedBudgetResult {
  kind: 'blocked';
  code: WorkflowErrorCode;
  message: string;
  stopReason: WorkflowStopReason;
  details: Record<string, unknown>;
  policy: 'ask' | 'error' | 'close';
  error: WorkflowRunError;
}

export type BudgetCheckResult = { kind: 'ok' } | BlockedBudgetResult;

interface RuntimeLimits {
  maxAgentCalls: number;
  maxSteps: number | null;
  maxTokens: number | null;
  maxCostUsd: number | null;
  deadlineMs: number | null;
  onExhaustion: 'ask' | 'error' | 'close';
}

export function runtimeLimitsOf(budget: WorkflowBudget | undefined): RuntimeLimits {
  return {
    maxAgentCalls: Math.min(
      budget?.maxAgentCalls ?? WORKFLOW_MAX_AGENT_CALLS,
      WORKFLOW_MAX_AGENT_CALLS,
    ),
    maxSteps: budget?.maxSteps ?? null,
    maxTokens: budget?.maxTokens ?? null,
    maxCostUsd: budget?.maxCostUsd ?? null,
    deadlineMs: budget?.deadlineMs ?? null,
    onExhaustion: budget?.onExhaustion ?? 'error',
  };
}

function deadlineBlock(
  session: WorkflowExecutionSession,
  limits: RuntimeLimits,
): BudgetCheckResult | undefined {
  if (limits.deadlineMs === null) {
    return undefined;
  }
  const startIso = session.run.startedAt ?? session.run.createdAt;
  const startMs = Date.parse(startIso);
  const deadlineAt = Number.isFinite(startMs) ? startMs + limits.deadlineMs : Number.NaN;
  if (!Number.isFinite(deadlineAt) || session.nowMs() < deadlineAt) {
    return undefined;
  }
  return blocked({
    code: 'deadline_exceeded',
    message: `workflow run exceeded deadline ${limits.deadlineMs}ms`,
    stopReason: 'deadline',
    details: { deadlineMs: limits.deadlineMs, startedAt: startIso },
    policy: limits.onExhaustion,
  });
}

function stepsBlock(limits: RuntimeLimits, usage: WorkflowRunUsage): BudgetCheckResult | undefined {
  if (limits.maxSteps === null || usage.steps < limits.maxSteps) {
    return undefined;
  }
  return blocked({
    code: 'budget_max_steps',
    message: `workflow budget maxSteps (${limits.maxSteps}) exhausted`,
    stopReason: 'budget-exhausted',
    details: { limit: 'maxSteps', maxSteps: limits.maxSteps, usageSteps: usage.steps },
    policy: limits.onExhaustion,
  });
}

function tokensBlock(
  limits: RuntimeLimits,
  usage: WorkflowRunUsage,
): BudgetCheckResult | undefined {
  if (limits.maxTokens === null || usage.tokens < limits.maxTokens) {
    return undefined;
  }
  return blocked({
    code: 'budget_max_tokens',
    message: `workflow budget maxTokens (${limits.maxTokens}) exhausted`,
    stopReason: 'budget-exhausted',
    details: { limit: 'maxTokens', maxTokens: limits.maxTokens, usageTokens: usage.tokens },
    policy: limits.onExhaustion,
  });
}

function costBlock(limits: RuntimeLimits, usage: WorkflowRunUsage): BudgetCheckResult | undefined {
  if (limits.maxCostUsd === null || usage.usd < limits.maxCostUsd) {
    return undefined;
  }
  return blocked({
    code: 'budget_max_cost',
    message: `workflow budget maxCostUsd ($${limits.maxCostUsd}) exhausted`,
    stopReason: 'budget-exhausted',
    details: { limit: 'maxCostUsd', maxCostUsd: limits.maxCostUsd, usageUsd: usage.usd },
    policy: limits.onExhaustion,
  });
}

function agentCallsBlock(
  budget: WorkflowBudget | undefined,
  limits: RuntimeLimits,
  usage: WorkflowRunUsage,
  nodeType: string,
): BudgetCheckResult | undefined {
  if (nodeType !== 'agent' || usage.agentCalls < limits.maxAgentCalls) {
    return undefined;
  }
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

export function checkRunBudgetBeforeAttempt(
  session: WorkflowExecutionSession,
  nodeType: string,
): BudgetCheckResult {
  const budget = session.run.budget;
  const limits = runtimeLimitsOf(budget);
  const usage = session.run.usage;
  const deadline = deadlineBlock(session, limits);
  if (deadline !== undefined) {
    return deadline;
  }
  const steps = stepsBlock(limits, usage);
  if (steps !== undefined) {
    return steps;
  }
  const tokens = tokensBlock(limits, usage);
  if (tokens !== undefined) {
    return tokens;
  }
  const cost = costBlock(limits, usage);
  if (cost !== undefined) {
    return cost;
  }
  return agentCallsBlock(budget, limits, usage, nodeType) ?? { kind: 'ok' };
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
}): BlockedBudgetResult {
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
