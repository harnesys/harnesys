import type { IssueRecord } from '../../domain/issue/issue.ts';
import type { DispatchIssueExecutionResult } from './dispatch-issue-execution.ts';
import {
  clearReconcileState,
  type ReconcileStatePorts,
  recordBlockedAttempt,
} from './reconcile-issue-state.ts';

export interface DispatchResultContext {
  ports: ReconcileStatePorts;
  orgId: string;
  issue: IssueRecord;
  agentId: string;
  ruleId: string | null;
  now: string;
}

export async function applyDispatchResult(
  context: DispatchResultContext,
  result: DispatchIssueExecutionResult,
): Promise<void> {
  if (result.kind === 'blocked' || result.kind === 'worktree-failed') {
    await recordBlockedAttempt({
      ports: context.ports,
      orgId: context.orgId,
      issue: context.issue,
      agentId: context.agentId,
      ruleId: context.ruleId,
      now: context.now,
      notification: result.notification,
    });
    return;
  }
  if (result.kind === 'idempotent') {
    const settled =
      (await context.ports.issues.findById(context.orgId, context.issue.id)) ?? context.issue;
    await clearReconcileState(context.ports, context.orgId, settled, context.now);
  }
}
