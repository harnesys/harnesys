import { activateFiredRun } from './dispatch-issue-activation.ts';
import type {
  DispatchIssueExecutionInput,
  DispatchIssueExecutionResult,
} from './dispatch-issue-execution.ts';
import type { IssueWorktreeBinding } from './issue-worktree-binding.ts';

export async function fireReservedExecution(args: {
  input: DispatchIssueExecutionInput;
  reservedId: string;
  binding: IssueWorktreeBinding | null;
  sourceId: string | null;
  workspaceSubpath: string | null;
  branch: string | null;
  correlationId: string;
}): Promise<DispatchIssueExecutionResult> {
  const { input, reservedId, binding, sourceId, workspaceSubpath, branch, correlationId } = args;
  if (binding) {
    await input.executions.setWorktree(
      input.orgId,
      reservedId,
      binding.worktreeId,
      new Date().toISOString(),
    );
  }
  const fired = await input.fire.fire({
    orgId: input.orgId,
    issueId: input.issue.id,
    agentId: input.agentId,
    statusKey: input.statusKey,
    reason: input.reason,
    matchedLabelId: input.matchedLabelId,
    ...(input.ruleId ? { ruleId: input.ruleId } : {}),
    ownerUserId: input.ownerUserId ?? null,
    correlationId,
    issueRuleProfileId: input.issueRuleProfileId ?? null,
    ...(sourceId !== null ? { sourceId } : {}),
    ...(workspaceSubpath !== null ? { workspaceSubpath } : {}),
    ...(branch !== null ? { branch } : {}),
    ...(binding ? { worktreeId: binding.worktreeId } : {}),
  });
  if (fired.outcome === 'fired') {
    return (
      (await activateFiredRun(input, reservedId, fired.runId)) ?? {
        kind: 'dispatched',
        runId: fired.runId,
        outcome: fired.outcome,
      }
    );
  }
  if (fired.outcome === 'queued') {
    return (
      (await activateFiredRun(input, reservedId, fired.runId)) ?? {
        kind: 'queued',
        runId: fired.runId,
        reason: fired.reason,
      }
    );
  }
  await input.executions.release(input.orgId, reservedId, new Date().toISOString());
  return {
    kind: 'dispatched',
    runId: null,
    outcome: fired.outcome,
    ...(fired.outcome === 'failed' && fired.error ? { error: fired.error } : {}),
  };
}
