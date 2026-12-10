import type { EvaluateIssueDispatchInput } from './dispatch-issue-evaluation.ts';
import type { IssueWorkspaceResolution } from './issue-dispatch-support.ts';
import { type IssueWorktreeBinding, observeWorktreeBinding } from './issue-worktree-binding.ts';

export async function resolveObservation(
  input: EvaluateIssueDispatchInput,
  workspace: IssueWorkspaceResolution,
): Promise<IssueWorktreeBinding | null> {
  if (workspace.worktree === null) {
    return null;
  }
  return observeWorktreeBinding(
    {
      orgId: input.orgId,
      machineConfig: input.machineConfig,
      layout: input.layout,
      driver: input.driver,
      ...(input.contentProxy ? { contentProxy: input.contentProxy } : {}),
    },
    workspace.worktree,
  );
}
