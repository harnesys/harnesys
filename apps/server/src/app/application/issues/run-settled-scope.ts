import type { Logger } from '@harnesys/brix';
import type { IssueRecord } from '../../domain/issue/issue.ts';
import type { IssueExecutionPort } from '../../domain/issue/issue-execution.port.ts';
import type { IssueExecution } from '../../domain/issue/issue-execution.ts';
import type { IssueRepositoryPort } from '../../domain/issue/issue-repository.port.ts';

export interface SettledEventScope {
  issueId: string;
  runId: string;
}

export async function resolveSettledScope(input: {
  orgId: string;
  event: SettledEventScope;
  issues: IssueRepositoryPort;
  executions: IssueExecutionPort;
  log: Logger;
}): Promise<{ issue: IssueRecord; execution: IssueExecution } | null> {
  const { orgId, event } = input;
  const issue = await input.issues.findById(orgId, event.issueId);
  if (!issue) {
    return null;
  }
  const execution = await input.executions.findByRunId(orgId, event.runId);
  if (execution === null) {
    input.log.warn(
      { orgId, issueId: event.issueId, runId: event.runId },
      'settled run has no execution row: no rule evaluated',
    );
    return null;
  }
  if (issue.statusKey !== execution.requestedStatus) {
    input.log.info(
      {
        orgId,
        issueId: event.issueId,
        runId: event.runId,
        statusKey: issue.statusKey,
        requestedStatus: execution.requestedStatus,
      },
      'card left the settled run column: no rule evaluated',
    );
    return null;
  }
  return { issue, execution };
}
