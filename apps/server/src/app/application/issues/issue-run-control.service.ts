import { Injectable, Logger } from '@harnesys/brix';
import { IssueEventsPort } from '../../domain/issue/issue-events.port.ts';
import { IssueExecutionPort } from '../../domain/issue/issue-execution.port.ts';
import { IssueRunControlPort } from '../../domain/issue/issue-run-control.port.ts';
import { RepositoryWorktreePort } from '../../domain/source/repository-worktree.port.ts';
import { LocalExecutorPort } from '../../domain/thread/local-executor.port.ts';
import { releaseIssueExecution } from './release-issue-execution.ts';

@Injectable()
export class IssueRunControlService extends IssueRunControlPort {
  private readonly log: Logger;

  constructor(
    private readonly executions: IssueExecutionPort,
    private readonly executor: LocalExecutorPort,
    private readonly events: IssueEventsPort,
    private readonly worktrees: RepositoryWorktreePort,
    logger: Logger,
  ) {
    super();
    this.log = logger.child('issue-run-control');
  }

  async stopActiveRun(orgId: string, issueId: string): Promise<boolean> {
    const active = await this.executions.findActiveByIssue(orgId, issueId);
    if (active === null) {
      return false;
    }
    const at = new Date().toISOString();
    if (active.runId === null) {
      await this.executions.release(orgId, active.id, at);
      return true;
    }
    try {
      await this.executor.cancel(orgId, active.runId);
    } catch (error) {
      this.log.warn(
        {
          orgId,
          issueId,
          runId: active.runId,
          error: error instanceof Error ? error.message : String(error),
        },
        'issue run cancel failed; releasing the execution',
      );
    }
    await releaseIssueExecution(
      {
        orgId,
        issueExecutions: this.executions,
        events: this.events,
        worktrees: this.worktrees,
      },
      active.runId,
      at,
      { kind: 'cancelled' },
    );
    return true;
  }
}
