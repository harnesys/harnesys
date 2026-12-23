import type {
  WorkflowBudget,
  WorkflowErrorCode,
  WorkflowRunError,
  WorkflowStopReason,
} from '@harnesys/contracts';
import type { WorkflowExecutionSession } from './workflow-execution.session.ts';
import type { AttemptContext, AttemptOutcome } from './workflow-node-context.ts';

export interface NodeBudgetUsage {
  attempts: number;
  tokens: number;
  costUsd: number;
  firstStartedAtMs?: number;
}

export interface BlockedNodeBudget {
  kind: 'blocked';
  code: WorkflowErrorCode;
  message: string;
  stopReason: WorkflowStopReason;
  details: Record<string, unknown>;
  policy: 'error';
  error: WorkflowRunError;
}

export async function nodeBudgetUsageOf(
  session: WorkflowExecutionSession,
  nodeId: string,
): Promise<NodeBudgetUsage> {
  let attempts = 0;
  let tokens = 0;
  let costUsd = 0;
  let firstStartedAtMs: number | undefined;
  for (const step of session.allSteps()) {
    if (step.nodeId !== nodeId) {
      continue;
    }
    for (const attempt of await session.listAttempts(step)) {
      attempts += 1;
      tokens += attempt.tokens;
      costUsd += attempt.costUsd;
      const started = Date.parse(attempt.startedAt);
      if (
        Number.isFinite(started) &&
        (firstStartedAtMs === undefined || started < firstStartedAtMs)
      ) {
        firstStartedAtMs = started;
      }
    }
  }
  return {
    attempts,
    tokens,
    costUsd,
    ...(firstStartedAtMs === undefined ? {} : { firstStartedAtMs }),
  };
}

function nodeBlocked(input: {
  nodeId: string;
  code: WorkflowErrorCode;
  limitName: string;
  limit: number;
  used: number;
  usedKey: string;
}): BlockedNodeBudget {
  const message = `node "${input.nodeId}" budget ${input.limitName} (${input.limit}) exhausted; ${input.usedKey} is ${input.used}`;
  const details = {
    scope: 'node',
    nodeId: input.nodeId,
    limit: input.limitName,
    [input.limitName]: input.limit,
    [input.usedKey]: input.used,
  };
  return {
    kind: 'blocked',
    code: input.code,
    message,
    stopReason: 'budget-exhausted',
    details,
    policy: 'error',
    error: { code: input.code, message, details },
  };
}

export function checkNodeBudget(input: {
  nodeId: string;
  budget: WorkflowBudget | undefined;
  usage: NodeBudgetUsage;
  phase: 'before' | 'after';
  nowMs: number;
  pendingTokens?: number;
  pendingCostUsd?: number;
}): BlockedNodeBudget | undefined {
  const { budget, usage, nodeId, phase } = input;
  if (budget === undefined) {
    return undefined;
  }
  const tokens = usage.tokens + (input.pendingTokens ?? 0);
  const costUsd = usage.costUsd + (input.pendingCostUsd ?? 0);
  const exceeded = (used: number, limit: number): boolean =>
    phase === 'before' ? used >= limit : used > limit;
  if (budget.maxAgentCalls !== undefined && exceeded(usage.attempts, budget.maxAgentCalls)) {
    return nodeBlocked({
      nodeId,
      code: 'limit_max_agent_calls',
      limitName: 'maxAgentCalls',
      limit: budget.maxAgentCalls,
      used: usage.attempts,
      usedKey: 'usageAttempts',
    });
  }
  if (budget.maxSteps !== undefined && exceeded(usage.attempts, budget.maxSteps)) {
    return nodeBlocked({
      nodeId,
      code: 'budget_max_steps',
      limitName: 'maxSteps',
      limit: budget.maxSteps,
      used: usage.attempts,
      usedKey: 'usageSteps',
    });
  }
  if (budget.maxTokens !== undefined && exceeded(tokens, budget.maxTokens)) {
    return nodeBlocked({
      nodeId,
      code: 'budget_max_tokens',
      limitName: 'maxTokens',
      limit: budget.maxTokens,
      used: tokens,
      usedKey: 'usageTokens',
    });
  }
  if (budget.maxCostUsd !== undefined && exceeded(costUsd, budget.maxCostUsd)) {
    return nodeBlocked({
      nodeId,
      code: 'budget_max_cost',
      limitName: 'maxCostUsd',
      limit: budget.maxCostUsd,
      used: costUsd,
      usedKey: 'usageUsd',
    });
  }
  if (
    budget.deadlineMs !== undefined &&
    usage.firstStartedAtMs !== undefined &&
    exceeded(Math.max(0, input.nowMs - usage.firstStartedAtMs), budget.deadlineMs)
  ) {
    const elapsed = Math.max(0, input.nowMs - usage.firstStartedAtMs);
    const message = `node "${nodeId}" budget deadlineMs (${budget.deadlineMs}) exhausted; elapsed is ${elapsed}ms`;
    const details = {
      scope: 'node',
      nodeId,
      limit: 'deadlineMs',
      deadlineMs: budget.deadlineMs,
      elapsedMs: elapsed,
    };
    return {
      kind: 'blocked',
      code: 'deadline_exceeded',
      message,
      stopReason: 'deadline',
      details,
      policy: 'error',
      error: { code: 'deadline_exceeded', message, details },
    };
  }
  return undefined;
}

export function isNonRetryableBudgetError(error: WorkflowRunError): boolean {
  if (
    error.code === 'budget_max_tokens' ||
    error.code === 'budget_max_cost' ||
    error.code === 'budget_max_steps' ||
    error.code === 'deadline_exceeded'
  ) {
    return true;
  }
  return error.code === 'limit_max_agent_calls' && nodeScopeOf(error) === 'node';
}

export function budgetStopReasonOf(error: WorkflowRunError): WorkflowStopReason {
  if (error.code === 'limit_max_agent_calls' && nodeScopeOf(error) === 'node') {
    return 'budget-exhausted';
  }
  switch (error.code) {
    case 'deadline_exceeded':
      return 'deadline';
    case 'budget_max_cost':
    case 'budget_max_tokens':
    case 'budget_max_steps':
      return 'budget-exhausted';
    default:
      return 'step-error';
  }
}

function nodeScopeOf(error: WorkflowRunError): string | undefined {
  const details = error.details;
  if (typeof details !== 'object' || details === null) {
    return undefined;
  }
  const scope = (details as { scope?: unknown }).scope;
  return typeof scope === 'string' ? scope : undefined;
}

/**
 * Checks the node-level budget after an agent attempt completed and returns a
 * budget failure carrying the spent usage, or undefined when within budget.
 */
export async function agentBudgetExhaustedOutcome(
  ctx: AttemptContext,
  outcome: AttemptOutcome,
): Promise<Extract<AttemptOutcome, { kind: 'failed' }> | undefined> {
  if (outcome.kind !== 'ok' || ctx.node.type !== 'agent' || ctx.node.budget === undefined) {
    return undefined;
  }
  const usage = await nodeBudgetUsageOf(ctx.session, ctx.node.id);
  const blocked = checkNodeBudget({
    nodeId: ctx.node.id,
    budget: ctx.node.budget,
    usage,
    phase: 'after',
    nowMs: ctx.nowMs(),
    pendingTokens: outcome.usage?.tokens ?? 0,
    pendingCostUsd: outcome.usage?.costUsd ?? 0,
  });
  if (blocked === undefined) {
    return undefined;
  }
  return {
    kind: 'failed',
    error: { ...blocked.error, nodeId: ctx.node.id, pathKey: ctx.pathKey },
    failureKind: 'failed',
    ...(outcome.usage === undefined ? {} : { usage: outcome.usage }),
  };
}
