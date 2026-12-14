import type { Logger, RunLifecycleStore, SessionEvent } from 'harnesys';
import { issueRunOutcomeOf } from '../../application/issues/issue-run-outcome.ts';
import { releaseIssueExecution } from '../../application/issues/release-issue-execution.ts';
import { IssueEventsPort } from '../../domain/issue/issue-events.port.ts';
import { IssueExecutionPort } from '../../domain/issue/issue-execution.port.ts';
import { IssueExecutionJournalPort } from '../../domain/issue/issue-execution-journal.port.ts';
import { RepositoryWorktreePort } from '../../domain/source/repository-worktree.port.ts';

export interface ObserveRunTerminalDeps {
  orgId: string;
  issueExecutions?: IssueExecutionPort;
  journal?: IssueExecutionJournalPort;
  events?: IssueEventsPort;
  worktrees?: RepositoryWorktreePort;
  runs?: Pick<RunLifecycleStore, 'get'>;
  logger?: Logger;
}

export async function observeRunTerminal(
  deps: ObserveRunTerminalDeps,
  runId: string,
  events: SessionEvent[],
): Promise<void> {
  if (!deps.issueExecutions && !deps.worktrees) {
    return;
  }
  const outcome = issueRunOutcomeOf(events);
  if (outcome === null) {
    return;
  }
  const at = new Date().toISOString();
  try {
    await releaseIssueExecution(deps, runId, at, outcome);
  } catch (error) {
    deps.logger?.warn('terminal release of issue execution failed', {
      orgId: deps.orgId,
      runId,
      reason: error instanceof Error ? error.message : String(error),
    });
  }
}
