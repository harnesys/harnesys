import type { SessionEvent } from 'harnesys';
import type {
  IssueBudgetExhaustion,
  IssueEventsPort,
} from '../../domain/issue/issue-events.port.ts';
import type { IssueExecutionPort } from '../../domain/issue/issue-execution.port.ts';
import type { IssueExecution } from '../../domain/issue/issue-execution.ts';
import type { RepositoryWorktreePort } from '../../domain/source/repository-worktree.port.ts';

export interface ReleaseIssueExecutionDeps {
  orgId: string;
  issueExecutions?: IssueExecutionPort;
  events?: IssueEventsPort;
  worktrees?: RepositoryWorktreePort;
}

export function budgetDeathOf(events: SessionEvent[]): IssueBudgetExhaustion | undefined {
  for (const event of events) {
    if (event.type === 'run.failed' && event.code === 'budget_exceeded') {
      return { message: event.message };
    }
  }
  return undefined;
}

export async function releaseIssueExecution(
  deps: ReleaseIssueExecutionDeps,
  runId: string,
  at: string,
  budgetExhaustion?: IssueBudgetExhaustion,
): Promise<IssueExecution | null> {
  const released = (await deps.issueExecutions?.releaseByRunId(deps.orgId, runId, at)) ?? null;
  await deps.worktrees?.clearActiveRun(deps.orgId, runId, at);
  if (released !== null) {
    deps.events?.emit(deps.orgId, {
      type: 'issue-execution-settled',
      issueId: released.issueId,
      runId,
      agentId: released.agentId,
      ...(budgetExhaustion === undefined ? {} : { budgetExhaustion }),
    });
  }
  return released;
}
