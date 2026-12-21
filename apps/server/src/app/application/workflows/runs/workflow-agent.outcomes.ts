import type { AgentNode, WorkflowErrorCode } from '@harnesys/contracts';
import { effectiveStepTimeoutMs } from 'harnesys';
import type {
  WorkflowAgentStepState,
  WorkflowAgentStepUsage,
} from '../../../domain/workflow/run/workflow-agent-step.port.ts';
import type { AgentHandlerDeps } from './workflow-agent-admission.ts';
import type { AttemptContext, AttemptOutcome } from './workflow-node-context.ts';

function isTerminalAgentState(state: WorkflowAgentStepState): boolean {
  return state.status === 'completed' || state.status === 'failed' || state.status === 'cancelled';
}

async function cancelChildAttempt(ctx: AttemptContext, deps: AgentHandlerDeps): Promise<void> {
  if (ctx.attempt.childRunId && ctx.attempt.childThreadId) {
    await deps.stepRunner
      .cancel({
        orgId: ctx.session.run.orgId,
        threadId: ctx.attempt.childThreadId,
        runId: ctx.attempt.childRunId,
        reason: 'workflow step timeout',
      })
      .catch(() => false);
  }
}

async function timeoutOutcome(
  ctx: AttemptContext,
  node: AgentNode,
  state: WorkflowAgentStepState,
  timeoutMs: number,
  deps: AgentHandlerDeps,
): Promise<AttemptOutcome | undefined> {
  if (isTerminalAgentState(state) || ctx.nowMs() - Date.parse(ctx.attempt.startedAt) < timeoutMs) {
    return undefined;
  }
  await cancelChildAttempt(ctx, deps);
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
    usage: usageOf(state),
  };
}

function agentErrorCodeOf(raw: string): WorkflowErrorCode {
  if (raw === 'invalid_structured_output' || raw === 'agent_invalid_output') {
    return 'agent_invalid_output';
  }
  if (raw === 'agent_stalled' || raw === 'stalled' || raw === 'stalled_restart_exhausted') {
    return 'agent_stalled';
  }
  return 'agent_failed';
}

function failureKindOf(code: WorkflowErrorCode): 'failed' | 'invalid-output' | 'stalled' {
  if (code === 'agent_invalid_output') {
    return 'invalid-output';
  }
  if (code === 'agent_stalled') {
    return 'stalled';
  }
  return 'failed';
}

function failedStateOutcome(
  ctx: AttemptContext,
  node: AgentNode,
  state: Extract<WorkflowAgentStepState, { status: 'failed' }>,
): AttemptOutcome {
  const code = agentErrorCodeOf(state.error.code);
  return {
    kind: 'failed',
    error: {
      code,
      message: state.error.message,
      nodeId: node.id,
      pathKey: ctx.pathKey,
      details: { agentCode: state.error.code, ...(state.error.details ?? {}) },
    },
    failureKind: failureKindOf(code),
    usage: usageOf(state),
  };
}

async function markWaiting(
  ctx: AttemptContext,
  status: 'waiting' | 'waiting_capacity',
  waitingReason: string,
  payload: Record<string, unknown>,
): Promise<void> {
  if (ctx.step.status !== status) {
    await ctx.patchStep({ status });
    await ctx.record('step.waiting', {
      pathKey: ctx.pathKey,
      nodeId: ctx.node.id,
      ...payload,
    });
  }
  if (ctx.session.run.status !== 'paused' && ctx.session.run.status !== status) {
    await ctx.updateRun({ status, waitingReason });
  } else if (ctx.session.run.waitingReason !== waitingReason) {
    await ctx.updateRun({ waitingReason });
  }
}

async function runningStateOutcome(ctx: AttemptContext, node: AgentNode): Promise<AttemptOutcome> {
  if (ctx.step.status !== 'running') {
    await ctx.patchStep({ status: 'running' });
    await ctx.record('step.started', {
      pathKey: ctx.pathKey,
      nodeId: node.id,
      attempt: ctx.attempt.attempt,
    });
  }
  return { kind: 'pending', stepStatus: 'running' };
}

async function deferredStateOutcome(
  ctx: AttemptContext,
  state: Extract<WorkflowAgentStepState, { status: 'deferred' }>,
): Promise<AttemptOutcome> {
  await ctx.patchAttempt({});
  await markWaiting(ctx, 'waiting_capacity', state.reason, {
    kind: 'agent_deferred',
    code: state.code,
    ...(state.details ?? {}),
  });
  return { kind: 'pending', stepStatus: 'waiting_capacity' };
}

async function unknownStateOutcome(ctx: AttemptContext, node: AgentNode): Promise<AttemptOutcome> {
  if (ctx.attempt.childRunId !== null && ctx.attempt.childRunId !== undefined) {
    return {
      kind: 'failed',
      error: {
        code: 'agent_failed',
        message: 'workflow agent run record disappeared while step was active',
        nodeId: node.id,
        pathKey: ctx.pathKey,
        details: { childRunId: ctx.attempt.childRunId },
      },
      failureKind: 'failed',
    };
  }
  await markWaiting(ctx, 'waiting', `agent:${ctx.pathKey}`, { kind: 'agent_starting' });
  return { kind: 'pending', stepStatus: 'waiting' };
}

async function agentStateOutcome(
  ctx: AttemptContext,
  node: AgentNode,
  state: WorkflowAgentStepState,
): Promise<AttemptOutcome> {
  switch (state.status) {
    case 'completed':
      return { kind: 'ok', output: state.output, usage: usageOf(state) };
    case 'failed':
      return failedStateOutcome(ctx, node, state);
    case 'cancelled':
      return {
        kind: 'cancelled',
        error: {
          code: 'cancelled',
          message: state.reason ?? 'agent step cancelled',
          nodeId: node.id,
          pathKey: ctx.pathKey,
        },
        usage: usageOf(state),
      };
    case 'needs_input':
      await markWaiting(ctx, 'waiting', `agent:${ctx.pathKey}`, {
        kind: 'agent_needs_input',
        interrupt: state.interrupt,
      });
      return { kind: 'pending', stepStatus: 'waiting' };
    case 'waiting':
      await markWaiting(ctx, 'waiting', `agent:${ctx.pathKey}`, {
        kind: 'agent_waiting',
        ...(state.wakeKey === undefined ? {} : { wakeKey: state.wakeKey }),
        ...(state.fireAt === undefined ? {} : { fireAt: state.fireAt }),
      });
      return { kind: 'pending', stepStatus: 'waiting' };
    case 'queued':
    case 'running':
      return await runningStateOutcome(ctx, node);
    case 'deferred':
      return await deferredStateOutcome(ctx, state);
    case 'unknown':
      return await unknownStateOutcome(ctx, node);
  }
}

export async function applyState(
  ctx: AttemptContext,
  node: AgentNode,
  state: WorkflowAgentStepState,
  deps: AgentHandlerDeps,
): Promise<AttemptOutcome> {
  const timeoutMs = effectiveStepTimeoutMs(node);
  if (timeoutMs !== undefined) {
    const timedOut = await timeoutOutcome(ctx, node, state, timeoutMs, deps);
    if (timedOut !== undefined) {
      return timedOut;
    }
  }
  return await agentStateOutcome(ctx, node, state);
}

function usageOf(state: { usage: WorkflowAgentStepUsage }) {
  return {
    costUsd: state.usage.costUsd,
    tokens: state.usage.inputTokens + state.usage.outputTokens,
    cacheReadTokens: state.usage.cacheReadTokens,
    cacheWriteTokens: state.usage.cacheWriteTokens,
  };
}
