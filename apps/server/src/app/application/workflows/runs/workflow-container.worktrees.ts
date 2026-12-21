import type {
  WorkflowForeachNode,
  WorkflowRunError,
  WorkflowWorkspaceRef,
  WorkflowWorktreePolicy,
  WorkflowWorktreeResult,
} from '@harnesys/contracts';
import type { ForeachItem } from 'harnesys';
import type { WorkflowWorkspaceResolverPort } from '../../../domain/workflow/run/workflow-workspace.port.ts';
import type { WorkflowExecutionSession } from './workflow-execution.session.ts';

export async function restoreItemWorktree(input: {
  session: WorkflowExecutionSession;
  workspaces: WorkflowWorkspaceResolverPort;
  prefix: string;
  policy: WorkflowWorktreePolicy;
}): Promise<WorkflowWorktreeResult | undefined> {
  const cached = input.session.getItemWorktree(input.prefix);
  if (cached !== undefined) {
    return { ...cached, policy: input.policy };
  }
  const found = await input.workspaces.findItemWorktree({
    orgId: input.session.run.orgId,
    runId: input.session.run.id,
    itemPathKey: input.prefix,
  });
  if (found === undefined) {
    return undefined;
  }
  const restored = { ...found, policy: input.policy };
  input.session.setItemWorktree(input.prefix, restored);
  return restored;
}

export async function ensureItemWorktree(input: {
  session: WorkflowExecutionSession;
  workspaces: WorkflowWorkspaceResolverPort;
  node: WorkflowForeachNode;
  pathKey: string;
  workspace: WorkflowWorkspaceRef;
  policy: WorkflowWorktreePolicy;
  item: ForeachItem;
}): Promise<
  | { kind: 'ok'; result: WorkflowWorktreeResult }
  | { kind: 'pending' }
  | { kind: 'failed'; error: WorkflowRunError }
> {
  const restored = await restoreItemWorktree({
    session: input.session,
    workspaces: input.workspaces,
    prefix: input.pathKey,
    policy: input.policy,
  });
  if (restored !== undefined) {
    return { kind: 'ok', result: restored };
  }
  const outcome = await input.workspaces.ensureItemWorktree({
    orgId: input.session.run.orgId,
    run: input.session.run,
    itemPathKey: input.pathKey,
    itemKey: input.item.key ?? String(input.item.index),
    itemIndex: input.item.index,
    workspace: input.workspace,
    item: input.item.value,
    policy: input.policy,
  });
  if (!outcome.ok) {
    if (outcome.pending === true) {
      return { kind: 'pending' };
    }
    return {
      kind: 'failed',
      error: {
        code: 'workspace_unavailable',
        message: outcome.message,
        nodeId: input.node.id,
        pathKey: input.pathKey,
        details: {
          ...(outcome.details ?? {}),
          code: 'workspace_unavailable',
          workspaceKind: input.workspace.kind,
        },
      },
    };
  }
  return { kind: 'ok', result: outcome.result };
}
