import type { IssueEventsPort } from '../../domain/issue/issue-events.port.ts';
import type { IssueExecutionPort } from '../../domain/issue/issue-execution.port.ts';
import type { IssueExecution } from '../../domain/issue/issue-execution.ts';
import type { RepositoryWorktreePort } from '../../domain/source/repository-worktree.port.ts';
import type { IssueRunOutcome } from './issue-run-outcome.ts';

export interface ReleaseIssueExecutionDeps {
  orgId: string;
  issueExecutions?: IssueExecutionPort;
  events?: IssueEventsPort;
  worktrees?: RepositoryWorktreePort;
}

export interface ReleaseIssueExecutionOptions {
  fromCancellation?: boolean;
}

export async function releaseIssueExecution(
  deps: ReleaseIssueExecutionDeps,
  runId: string,
  at: string,
  outcome: IssueRunOutcome,
  options: ReleaseIssueExecutionOptions = {},
): Promise<IssueExecution | null> {
  const released = (await deps.issueExecutions?.releaseByRunId(deps.orgId, runId, at)) ?? null;
  await deps.worktrees?.clearActiveRun(deps.orgId, runId, at);
  if (released !== null) {
    deps.events?.emit(deps.orgId, {
      type: 'issue-execution-settled',
      issueId: released.issueId,
      runId,
      agentId: released.agentId,
      outcome: outcome.kind,
      ...(outcome.message === undefined ? {} : { message: outcome.message }),
      ...(outcome.code === undefined ? {} : { code: outcome.code }),
      startedAt: released.createdAt,
      settledAt: at,
      ...(options.fromCancellation === true ? { fromCancellation: true } : {}),
      ...(outcome.kind === 'budget-exhausted'
        ? { budgetExhaustion: { message: outcome.message ?? 'budget exhausted' } }
        : {}),
    });
  }
  return released;
}
