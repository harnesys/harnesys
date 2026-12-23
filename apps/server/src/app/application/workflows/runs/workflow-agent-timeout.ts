import type { AgentNode } from '@harnesys/contracts';
import type {
  WorkflowAgentStepState,
  WorkflowAgentStepUsage,
} from '../../../domain/workflow/run/workflow-agent-step.port.ts';
import type { WorkflowAttemptRecord } from '../../../domain/workflow/run/workflow-run.ts';
import type { AgentHandlerDeps } from './workflow-agent-admission.ts';
import type { AttemptContext, AttemptOutcome, AttemptUsagePatch } from './workflow-node-context.ts';

function isTerminalAgentState(state: WorkflowAgentStepState): boolean {
  return state.status === 'completed' || state.status === 'failed' || state.status === 'cancelled';
}

function timestampMs(value: string | undefined): number | undefined {
  if (value === undefined) {
    return undefined;
  }
  const ms = Date.parse(value);
  return Number.isFinite(ms) ? ms : undefined;
}

function hasUsage(usage: AttemptUsagePatch): boolean {
  return (
    (usage.costUsd ?? 0) > 0 ||
    (usage.tokens ?? 0) > 0 ||
    (usage.cacheReadTokens ?? 0) > 0 ||
    (usage.cacheWriteTokens ?? 0) > 0
  );
}

function usageOfAttempt(attempt: WorkflowAttemptRecord): AttemptUsagePatch {
  return {
    costUsd: attempt.costUsd,
    tokens: attempt.tokens,
    cacheReadTokens: attempt.cacheReadTokens,
    cacheWriteTokens: attempt.cacheWriteTokens,
  };
}

async function latestAttemptOf(ctx: AttemptContext): Promise<WorkflowAttemptRecord | undefined> {
  const attempts = await ctx.session.listAttempts(ctx.step);
  return attempts.find((entry) => entry.attempt === ctx.attempt.attempt) ?? ctx.attempt;
}

/**
 * A terminal agent state can arrive on a tick after the deadline (workflow runs
 * are swept every second) even though the child actually finished before or
 * after it. Use the child run completion timestamp from `inspectAgentStep`
 * when available; if it is missing, fall back to the observation time.
 */
function agentTimedOut(
  ctx: AttemptContext,
  state: WorkflowAgentStepState,
  timeoutMs: number,
): boolean {
  const startedMs = timestampMs(ctx.attempt.startedAt);
  if (startedMs === undefined) {
    return false;
  }
  const deadlineMs = startedMs + timeoutMs;
  if (isTerminalAgentState(state)) {
    const completedMs = timestampMs(state.completedAt) ?? ctx.nowMs();
    return completedMs > deadlineMs;
  }
  return ctx.nowMs() >= deadlineMs;
}

/**
 * Usage is aggregated from persisted `model.usage` events in the hidden child
 * thread (`inspectThreadWork`). A model call still in flight when the timeout
 * cancels the child has not emitted usage yet, so zero usage is correct there;
 * completed model calls are flushed immediately and remain visible after
 * cancel. Prefer a fresh post-cancel inspection snapshot, falling back to the
 * pre-cancel state and recorded attempt totals; snapshots are never added
 * together, so usage cannot be double-counted.
 */
async function timeoutUsage(
  ctx: AttemptContext,
  node: AgentNode,
  state: WorkflowAgentStepState,
  deps: AgentHandlerDeps,
): Promise<AttemptUsagePatch> {
  const direct = usageOf(state);
  const attempt = await latestAttemptOf(ctx);
  if (attempt?.childRunId && attempt.childThreadId) {
    try {
      const inspected = await deps.stepRunner.inspect({
        orgId: ctx.session.run.orgId,
        runId: attempt.childRunId,
        threadId: attempt.childThreadId,
        ...(node.outputSchema === undefined ? {} : { outputSchema: node.outputSchema }),
      });
      const inspectedUsage = usageOf(inspected);
      if (hasUsage(inspectedUsage)) {
        return inspectedUsage;
      }
    } catch {
      // The child run may already be gone; fall back to captured usage below.
    }
  }
  if (hasUsage(direct)) {
    return direct;
  }
  if (attempt !== undefined) {
    const attemptUsage = usageOfAttempt(attempt);
    if (hasUsage(attemptUsage)) {
      return attemptUsage;
    }
  }
  return direct;
}

export async function cancelChildAttempt(
  ctx: AttemptContext,
  deps: AgentHandlerDeps,
  reason: string,
): Promise<void> {
  const attempts = await ctx.session.listAttempts(ctx.step);
  const latest = attempts.find((entry) => entry.attempt === ctx.attempt.attempt) ?? ctx.attempt;
  if (latest.childRunId && latest.childThreadId) {
    await deps.stepRunner
      .cancel({
        orgId: ctx.session.run.orgId,
        threadId: latest.childThreadId,
        runId: latest.childRunId,
        reason,
      })
      .catch(() => false);
  }
}

export async function timeoutOutcome(
  ctx: AttemptContext,
  node: AgentNode,
  state: WorkflowAgentStepState,
  timeoutMs: number,
  deps: AgentHandlerDeps,
): Promise<AttemptOutcome | undefined> {
  if (!agentTimedOut(ctx, state, timeoutMs)) {
    return undefined;
  }
  if (!isTerminalAgentState(state)) {
    await cancelChildAttempt(ctx, deps, 'workflow step timeout');
  }
  return {
    kind: 'failed',
    error: {
      code: 'agent_failed',
      message: `agent step timed out after ${timeoutMs}ms`,
      nodeId: node.id,
      pathKey: ctx.pathKey,
      details: { timeoutMs },
    },
    failureKind: 'timeout',
    usage: await timeoutUsage(ctx, node, state, deps),
  };
}

export function usageOf(state: { usage: WorkflowAgentStepUsage }) {
  return {
    costUsd: state.usage.costUsd,
    tokens: state.usage.inputTokens + state.usage.outputTokens,
    cacheReadTokens: state.usage.cacheReadTokens,
    cacheWriteTokens: state.usage.cacheWriteTokens,
  };
}
