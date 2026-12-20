import type { WorkspaceRef, WorkflowWorktreeResult, WorkflowWorkspaceRef } from '@harnesys/contracts';
import type { WorkflowWorkspaceResolverPort } from '../../../domain/workflow/run/workflow-workspace.port.ts';
import type { WorkflowExecutionSession } from './workflow-execution.session.ts';

/**
 * Finds the nearest foreach item worktree affecting `pathKey`, restoring it from the
 * resolver after a coordinator restart when the in-memory session cache is empty.
 */
export async function itemWorktreeForPath(input: {
  session: WorkflowExecutionSession;
  pathKey: string;
  workspaces?: WorkflowWorkspaceResolverPort;
}): Promise<WorkflowWorktreeResult | undefined> {
  const cached = input.session.itemWorktreeFor(input.pathKey);
  if (cached !== undefined || input.workspaces === undefined) {
    return cached;
  }
  const prefixes = input.session.itemScopePrefixesOf(input.pathKey);
  for (let index = prefixes.length - 1; index >= 0; index -= 1) {
    const prefix = prefixes[index];
    if (prefix === undefined) {
      continue;
    }
    const found = await input.workspaces.findItemWorktree({
      orgId: input.session.run.orgId,
      runId: input.session.run.id,
      itemPathKey: prefix,
    });
    if (found !== undefined) {
      input.session.setItemWorktree(prefix, found);
      return found;
    }
  }
  return undefined;
}

export function worktreeWorkspaceRef(
  worktree: WorkflowWorktreeResult,
): Extract<WorkspaceRef, { kind: 'worktree' }> {
  return {
    kind: 'worktree',
    sourceId: worktree.sourceId,
    worktreeId: worktree.worktreeId,
  };
}

/** Item worktrees apply to body nodes that inherit their workspace or omit one. */
export function effectiveNodeWorkspace(input: {
  workspace?: WorkflowWorkspaceRef;
  itemWorktree?: WorkflowWorktreeResult;
}): WorkflowWorkspaceRef | undefined {
  const workspace = input.workspace;
  if (
    input.itemWorktree !== undefined &&
    (workspace === undefined ||
      workspace.kind === 'inherit' ||
      workspace.kind === 'thread' ||
      workspace.kind === 'worktree-per-item')
  ) {
    return worktreeWorkspaceRef(input.itemWorktree);
  }
  return workspace;
}

export function attachItemWorktree(
  output: unknown,
  worktree: WorkflowWorktreeResult,
): unknown {
  if (output !== null && typeof output === 'object' && !Array.isArray(output)) {
    return { ...(output as Record<string, unknown>), worktree };
  }
  return { value: output, worktree };
}
