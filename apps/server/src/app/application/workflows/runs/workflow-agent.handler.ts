import type {
  AgentNode,
  WorkspaceRef,
  WorkflowErrorCode,
  WorkflowWorkspaceRef,
} from '@harnesys/contracts';
import type { PermissionMap } from 'harnesys';
import { effectiveStepTimeoutMs } from 'harnesys';
import type { WorkflowAgentStepPort } from '../../../domain/workflow/run/workflow-agent-step.port.ts';
import type {
  AttemptContext,
  AttemptOutcome,
} from './workflow-node-context.ts';
import type { AgentHandlerDeps } from './workflow-agent-admission.ts';
import { issueIdOfWorkflowRun } from '../../../domain/workflow/run/workflow-workspace.port.ts';
import {
  effectiveNodeWorkspace,
  itemWorktreeForPath,
} from './workflow-workspace.context.ts';

export type { AgentHandlerDeps };

function permissionsOf(node: AgentNode): PermissionMap | undefined {
  const allow = node.permissions?.allow;
  const deny = node.permissions?.deny;
  if ((allow === undefined || allow.length === 0) && (deny === undefined || deny.length === 0)) {
    return undefined;
  }
  const map: PermissionMap = {};
  for (const key of allow ?? []) {
    map[key] = 'allow';
  }
  for (const key of deny ?? []) {
    map[key] = 'deny';
  }
  return map;
}

export async function executeAgentAttempt(
  ctx: AttemptContext,
  deps: AgentHandlerDeps,
): Promise<AttemptOutcome> {
  const node = ctx.node as AgentNode;
  const itemWorktree = await itemWorktreeForPath({
    session: ctx.session,
    pathKey: ctx.pathKey,
    ...(deps.workspaces === undefined ? {} : { workspaces: deps.workspaces }),
  });
  const workspace = effectiveNodeWorkspace({
    ...(node.workspace === undefined ? {} : { workspace: node.workspace }),
    ...(itemWorktree === undefined ? {} : { itemWorktree }),
  });
  let workspaceRef: WorkspaceRef | undefined;
  if (deps.workspaces === undefined) {
    if (workspace?.kind === 'issue' || workspace?.kind === 'worktree-per-item') {
      return {
        kind: 'failed',
        error: {
          code: 'workspace_unavailable',
          message: `agent workspace kind "${workspace.kind}" requires an issue/worktree resolver before starting the step`,
          nodeId: node.id,
          pathKey: ctx.pathKey,
          details: { code: 'workspace_unavailable', workspaceKind: workspace.kind },
        },
        failureKind: 'failed',
      };
    }
    workspaceRef = workspace as WorkspaceRef | undefined;
  } else {
    const issueId = issueIdOfWorkflowRun(ctx.session.run);
    const resolved = await deps.workspaces.resolveAgentWorkspace({
      orgId: ctx.session.run.orgId,
      run: ctx.session.run,
      ...(workspace === undefined ? {} : { workspace }),
      ...(issueId === undefined ? {} : { issueId }),
      ...(itemWorktree === undefined ? {} : { itemWorktree }),
    });
    if (!resolved.ok) {
      return {
        kind: 'failed',
        error: {
          code: 'workspace_unavailable',
          message: resolved.message,
          nodeId: node.id,
          pathKey: ctx.pathKey,
          details: {
            ...(resolved.details ?? {}),
            code: 'workspace_unavailable',
            workspaceKind: workspace?.kind ?? node.workspace?.kind ?? null,
          },
        },
        failureKind: 'failed',
      };
    }
    workspaceRef = resolved.workspaceRef;
  }
  const outputSchema = node.outputSchema;
  const prompt = typeof ctx.input === 'string' ? ctx.input : JSON.stringify(ctx.input ?? null);
  const capabilities = {
    ...(node.tools === undefined ? {} : { tools: node.tools }),
  };
  const permissions = permissionsOf(node);
  if (
    ctx.attempt.childRunId !== null &&
    ctx.attempt.childRunId !== undefined &&
    ctx.attempt.childThreadId
  ) {
    const state = await deps.stepRunner.inspect({
      orgId: ctx.session.run.orgId,
      runId: ctx.attempt.childRunId,
      threadId: ctx.attempt.childThreadId,
      ...(outputSchema === undefined ? {} : { outputSchema }),
    });
    return await applyState(ctx, node, state, deps);
  }
  const outcome = await deps.stepRunner.start({
    orgId: ctx.session.run.orgId,
    workflowRunId: ctx.session.run.id,
    stepPathKey: ctx.pathKey,
    attempt: ctx.attempt.attempt,
    agentId: node.agentId,
    prompt,
    ...(outputSchema === undefined ? {} : { outputSchema }),
    ...(workspaceRef === undefined ? {} : { workspaceRef }),
    capabilities,
    ...(permissions === undefined ? {} : { permissions }),
  });
  await ctx.patchAttempt({
    childRunId: outcome.runId,
    childThreadId: outcome.threadId,
  });
  return await applyState(ctx, node, outcome.state, deps);
}

async function applyState(
  ctx: AttemptContext,
  node: AgentNode,
  state: Awaited<ReturnType<WorkflowAgentStepPort['inspect']>>,
  deps: AgentHandlerDeps,
): Promise<AttemptOutcome> {
  const timeoutMs = effectiveStepTimeoutMs(node);
  if (
    timeoutMs !== undefined &&
    state.status !== 'completed' &&
    state.status !== 'failed' &&
    state.status !== 'cancelled' &&
    ctx.nowMs() - Date.parse(ctx.attempt.startedAt) >= timeoutMs
  ) {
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
  switch (state.status) {
    case 'completed':
      return { kind: 'ok', output: state.output, usage: usageOf(state) };
    case 'failed': {
      const raw = state.error.code;
      const code: WorkflowErrorCode =
        raw === 'invalid_structured_output' || raw === 'agent_invalid_output'
          ? 'agent_invalid_output'
          : raw === 'agent_stalled' || raw === 'stalled' || raw === 'stalled_restart_exhausted'
            ? 'agent_stalled'
            : 'agent_failed';
      const failureKind =
        code === 'agent_invalid_output'
          ? 'invalid-output'
          : code === 'agent_stalled'
            ? 'stalled'
            : 'failed';
      return {
        kind: 'failed',
        error: {
          code,
          message: state.error.message,
          nodeId: node.id,
          pathKey: ctx.pathKey,
          details: { agentCode: state.error.code, ...(state.error.details ?? {}) },
        },
        failureKind,
        usage: usageOf(state),
      };
    }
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
      if (ctx.step.status !== 'running') {
        await ctx.patchStep({ status: 'running' });
        await ctx.record('step.started', {
          pathKey: ctx.pathKey,
          nodeId: node.id,
          attempt: ctx.attempt.attempt,
        });
      }
      return { kind: 'pending', stepStatus: 'running' };
    case 'deferred':
      await ctx.patchAttempt({});
      await markWaiting(ctx, 'waiting_capacity', state.reason, {
        kind: 'agent_deferred',
        code: state.code,
        ...(state.details ?? {}),
      });
      return { kind: 'pending', stepStatus: 'waiting_capacity' };
    case 'unknown':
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

function usageOf(state: {
  usage: {
    inputTokens: number;
    outputTokens: number;
    cacheReadTokens: number;
    cacheWriteTokens: number;
    costUsd: number;
  };
}) {
  return {
    costUsd: state.usage.costUsd,
    tokens: state.usage.inputTokens + state.usage.outputTokens,
    cacheReadTokens: state.usage.cacheReadTokens,
    cacheWriteTokens: state.usage.cacheWriteTokens,
  };
}

export type { WorkflowWorkspaceRef };
