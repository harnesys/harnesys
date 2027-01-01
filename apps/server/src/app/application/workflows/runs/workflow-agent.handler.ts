import type {
  AgentNode,
  WorkflowJsonSchema,
  WorkflowWorkspaceRef,
  WorkspaceRef,
} from '@harnesys/contracts';
import type { PermissionMap } from 'harnesys';
import { issueIdOfWorkflowRun } from '../../../domain/workflow/run/workflow-workspace.port.ts';
import { applyState } from './workflow-agent.outcomes.ts';
import type { AgentHandlerDeps } from './workflow-agent-admission.ts';
import type { AttemptContext, AttemptOutcome } from './workflow-node-context.ts';
import { effectiveNodeWorkspace, itemWorktreeForPath } from './workflow-workspace.context.ts';

export type { AgentHandlerDeps };

interface WorkspaceResolutionOk {
  ok: true;
  workspaceRef: WorkspaceRef | undefined;
}

interface WorkspaceResolutionFailed {
  ok: false;
  outcome: AttemptOutcome;
}

type WorkspaceResolution = WorkspaceResolutionOk | WorkspaceResolutionFailed;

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

function workspaceFailureOutcome(input: {
  ctx: AttemptContext;
  node: AgentNode;
  message: string;
  details: Record<string, unknown>;
}): AttemptOutcome {
  return {
    kind: 'failed',
    error: {
      code: 'workspace_unavailable',
      message: input.message,
      nodeId: input.node.id,
      pathKey: input.ctx.pathKey,
      details: input.details,
    },
    failureKind: 'failed',
  };
}

async function resolveAgentWorkspace(input: {
  ctx: AttemptContext;
  node: AgentNode;
  deps: AgentHandlerDeps;
  workspace: ReturnType<typeof effectiveNodeWorkspace>;
  itemWorktree: Awaited<ReturnType<typeof itemWorktreeForPath>>;
}): Promise<WorkspaceResolution> {
  const { ctx, node, deps, workspace, itemWorktree } = input;
  if (deps.workspaces === undefined) {
    if (workspace?.kind === 'issue' || workspace?.kind === 'worktree-per-item') {
      return {
        ok: false,
        outcome: workspaceFailureOutcome({
          ctx,
          node,
          message: `agent workspace kind "${workspace.kind}" requires an issue/worktree resolver before starting the step`,
          details: { code: 'workspace_unavailable', workspaceKind: workspace.kind },
        }),
      };
    }
    return { ok: true, workspaceRef: workspace as WorkspaceRef | undefined };
  }
  const issueId = issueIdOfWorkflowRun(ctx.session.run);
  const resolved = await deps.workspaces.resolveAgentWorkspace({
    orgId: ctx.session.run.orgId,
    run: ctx.session.run,
    ...(workspace === undefined ? {} : { workspace }),
    ...(issueId === undefined ? {} : { issueId }),
    ...(itemWorktree === undefined ? {} : { itemWorktree }),
  });
  if (!resolved.ok) {
    const workspaceKind = workspace?.kind ?? node.workspace?.kind ?? null;
    return {
      ok: false,
      outcome: workspaceFailureOutcome({
        ctx,
        node,
        message: resolved.message,
        details: {
          ...(resolved.details ?? {}),
          code: 'workspace_unavailable',
          workspaceKind,
        },
      }),
    };
  }
  return { ok: true, workspaceRef: resolved.workspaceRef };
}

async function continueChildAttempt(input: {
  ctx: AttemptContext;
  node: AgentNode;
  deps: AgentHandlerDeps;
  outputSchema: WorkflowJsonSchema | undefined;
}): Promise<AttemptOutcome | undefined> {
  const { ctx, node, deps, outputSchema } = input;
  const childRunId = ctx.attempt.childRunId;
  const childThreadId = ctx.attempt.childThreadId;
  if (childRunId === null || childRunId === undefined || !childThreadId) {
    return undefined;
  }
  const state = await deps.stepRunner.inspect({
    orgId: ctx.session.run.orgId,
    runId: childRunId,
    threadId: childThreadId,
    ...(outputSchema === undefined ? {} : { outputSchema }),
  });
  return await applyState(ctx, node, state, deps);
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
  const resolution = await resolveAgentWorkspace({ ctx, node, deps, workspace, itemWorktree });
  if (!resolution.ok) {
    return resolution.outcome;
  }
  const workspaceRef = resolution.workspaceRef;
  const outputSchema = node.outputSchema;
  const prompt = typeof ctx.input === 'string' ? ctx.input : JSON.stringify(ctx.input ?? null);
  const capabilities = {
    ...(node.tools === undefined ? {} : { tools: node.tools }),
  };
  const permissions = permissionsOf(node);
  const existingOutcome = await continueChildAttempt({ ctx, node, deps, outputSchema });
  if (existingOutcome !== undefined) {
    return existingOutcome;
  }
  const outcome = await deps.stepRunner.start({
    orgId: ctx.session.run.orgId,
    workflowRunId: ctx.session.run.id,
    stepPathKey: ctx.pathKey,
    attempt: ctx.attempt.attempt,
    agentId: node.agentId,
    prompt,
    ...(node.modeId === undefined ? {} : { modeId: node.modeId }),
    ...(node.skills === undefined || node.skills.length === 0 ? {} : { skills: node.skills }),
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

export type { WorkflowWorkspaceRef };
