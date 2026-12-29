import type { AgentNode, WorkflowErrorCode } from '@harnesys/contracts';
import { effectiveStepTimeoutMs } from 'harnesys';
import type { WorkflowAgentStepState } from '../../../domain/workflow/run/workflow-agent-step.port.ts';
import type { AgentHandlerDeps } from './workflow-agent-admission.ts';
import { permissionGuidance, permissionInterruptView } from './workflow-agent-permission.ts';
import { cancelChildAttempt, timeoutOutcome, usageOf } from './workflow-agent-timeout.ts';
import type { AttemptContext, AttemptOutcome } from './workflow-node-context.ts';

function agentErrorCodeOf(raw: string): WorkflowErrorCode {
  if (raw === 'invalid_structured_output' || raw === 'agent_invalid_output') {
    return 'agent_invalid_output';
  }
  if (raw === 'schema_repair_exhausted') {
    return 'schema_repair_exhausted';
  }
  if (raw === 'agent_not_found') {
    return 'agent_not_found';
  }
  if (raw === 'permission_denied') {
    return 'permission_denied';
  }
  if (raw === 'agent_stalled' || raw === 'stalled' || raw === 'stalled_restart_exhausted') {
    return 'agent_stalled';
  }
  return 'agent_failed';
}

function failureKindOf(code: WorkflowErrorCode): 'failed' | 'invalid-output' | 'stalled' {
  if (code === 'agent_invalid_output' || code === 'schema_repair_exhausted') {
    return 'invalid-output';
  }
  if (code === 'permission_denied') {
    return 'failed';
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

function needsInputDetails(
  interrupt: {
    askId: string;
    source?: string;
    reason?: string;
    tool?: unknown;
  },
  view: ReturnType<typeof permissionInterruptView>,
  isPermission: boolean,
): Record<string, unknown> {
  return {
    askId: interrupt.askId,
    ...(interrupt.source === undefined ? {} : { interruptSource: interrupt.source }),
    ...(interrupt.reason === undefined ? {} : { reason: interrupt.reason }),
    ...(view.toolName === undefined ? {} : { toolName: view.toolName }),
    ...(view.operation === undefined ? {} : { operation: view.operation }),
    ...(view.path === undefined ? {} : { path: view.path }),
    ...(view.fileAction === undefined ? {} : { fileAction: view.fileAction }),
    ...(isPermission && view.operation !== undefined ? { requiredAllowKey: view.operation } : {}),
    ...(interrupt.tool === undefined ? {} : { tool: interrupt.tool }),
  };
}

async function needsInputOutcome(
  ctx: AttemptContext,
  node: AgentNode,
  state: Extract<WorkflowAgentStepState, { status: 'needs_input' }>,
  deps: AgentHandlerDeps,
): Promise<AttemptOutcome> {
  const interrupt = state.interrupt;
  const isPermission = interrupt.source === 'permission';
  await cancelChildAttempt(
    ctx,
    deps,
    isPermission
      ? 'workflow step permission ask denied (no interactive user)'
      : 'workflow step requested user input (no interactive user)',
  );
  const view = permissionInterruptView(interrupt);
  const message = isPermission
    ? `agent step "${node.id}" requested permission: ${view.label}. Workflow agent steps have no interactive user. ${permissionGuidance(view)}`
    : `agent step "${node.id}" requested user input (${interrupt.source ?? 'interrupt'}: ${view.label}). Workflow agent steps cannot ask users; use a human node or remove the tool that asks, then retry.`;
  return {
    kind: 'failed',
    error: {
      code: isPermission ? 'permission_denied' : 'agent_failed',
      message,
      nodeId: node.id,
      pathKey: ctx.pathKey,
      details: needsInputDetails(interrupt, view, isPermission),
    },
    failureKind: 'failed',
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
  deps: AgentHandlerDeps,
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
      return await needsInputOutcome(ctx, node, state, deps);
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
  return await agentStateOutcome(ctx, node, state, deps);
}
