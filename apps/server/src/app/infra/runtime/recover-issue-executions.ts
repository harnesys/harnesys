import type { RunLifecycleStore } from 'harnesys';
import { releaseIssueExecution } from '../../application/issues/release-issue-execution.ts';
import type { IssueEventsPort, IssueRunOutcomeKind } from '../../domain/issue/issue-events.port.ts';
import type { IssueExecutionPort } from '../../domain/issue/issue-execution.port.ts';
import { reconcileIssueExecution } from '../../domain/issue/issue-execution.ts';
import { IssueExecutionJournalPort } from '../../domain/issue/issue-execution-journal.port.ts';

export interface RecoverIssueExecutionsDeps {
  orgId: string;
  executions: IssueExecutionPort;
  lifecycle: RunLifecycleStore;
  journal?: IssueExecutionJournalPort;
  events?: IssueEventsPort;
}

export async function recoverIssueExecutionsIfPresent(input: {
  orgId: string;
  executions: IssueExecutionPort | undefined;
  lifecycle: RunLifecycleStore;
  journal?: IssueExecutionJournalPort;
  events?: IssueEventsPort;
}): Promise<number> {
  if (!input.executions) {
    return 0;
  }
  return recoverIssueExecutions({
    orgId: input.orgId,
    executions: input.executions,
    lifecycle: input.lifecycle,
    ...(input.journal === undefined ? {} : { journal: input.journal }),
    ...(input.events === undefined ? {} : { events: input.events }),
  });
}

export async function recoverIssueExecutions(deps: RecoverIssueExecutionsDeps): Promise<number> {
  const active = await deps.executions.listActive(deps.orgId);
  const now = new Date().toISOString();
  let released = 0;
  for (const execution of active) {
    let runStatus: string | null = null;
    if (execution.runId) {
      const rec = await deps.lifecycle.get(execution.runId).catch(() => null);
      runStatus = rec?.status ?? null;
    }
    const action = reconcileIssueExecution({
      execution,
      runStatus,
      startup: true,
    });
    if (action.kind !== 'release') {
      continue;
    }
    if (execution.runId === null || runStatus === null) {
      await deps.executions.release(deps.orgId, execution.id, now);
      released += 1;
      continue;
    }
    const releasedExecution = await releaseIssueExecution(
      {
        orgId: deps.orgId,
        issueExecutions: deps.executions,
        ...(deps.journal === undefined ? {} : { journal: deps.journal }),
        ...(deps.events === undefined ? {} : { events: deps.events }),
        runs: deps.lifecycle,
      },
      execution.runId,
      now,
      { kind: outcomeOfRunStatus(runStatus) },
    );
    if (releasedExecution !== null) {
      released += 1;
    }
  }
  return released;
}

function outcomeOfRunStatus(status: string): IssueRunOutcomeKind {
  if (status === 'completed') {
    return 'completed';
  }
  if (status === 'cancelled') {
    return 'cancelled';
  }
  return 'failed';
}
