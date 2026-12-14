import { Injectable } from '@harnesys/brix';
import { EventClaimPort } from '../../domain/fleet/event-claim.port.ts';
import {
  isWorkerOwnedRunStatus,
  WORKER_LEASE_EXPIRED_MESSAGE,
} from '../../domain/fleet/expired-claim-reaping.ts';
import { PendingPlacementPort } from '../../domain/fleet/pending-placement.port.ts';
import { IssueEventsPort } from '../../domain/issue/issue-events.port.ts';
import { IssueExecutionPort } from '../../domain/issue/issue-execution.port.ts';
import { IssueExecutionJournalPort } from '../../domain/issue/issue-execution-journal.port.ts';
import { RepositoryWorktreePort } from '../../domain/source/repository-worktree.port.ts';
import { LocalExecutorPort } from '../../domain/thread/local-executor.port.ts';
import { releaseIssueExecution } from '../issues/release-issue-execution.ts';

export interface ReapExpiredRunClaimsInput {
  orgId: string;
}

export interface ReapExpiredRunClaimsResult {
  reaped: number;
}

@Injectable()
export class ReapExpiredRunClaimsUseCase {
  constructor(
    private readonly claims: EventClaimPort,
    private readonly executor: LocalExecutorPort,
    private readonly pending: PendingPlacementPort,
    private readonly worktrees: RepositoryWorktreePort,
    private readonly issueExecutions: IssueExecutionPort,
    private readonly issueEvents: IssueEventsPort,
    private readonly executionJournal?: IssueExecutionJournalPort,
  ) {}

  async execute(input: ReapExpiredRunClaimsInput): Promise<ReapExpiredRunClaimsResult> {
    const now = new Date().toISOString();
    const expired = await this.claims.findExpired(input.orgId, now);
    let reaped = 0;
    for (const claim of expired) {
      if (await this.reapRun(input.orgId, claim.runId)) {
        reaped += 1;
      }
    }
    if (reaped > 0) {
      await this.claims.releaseExpired(input.orgId, now);
    }
    return { reaped };
  }

  private async reapRun(orgId: string, runId: string): Promise<boolean> {
    const lifecycle = await this.executor.lifecycle(orgId).catch(() => null);
    if (lifecycle === null) {
      return false;
    }
    const record = await lifecycle.get(runId).catch(() => null);
    if (record === null || !isWorkerOwnedRunStatus(record.status)) {
      return false;
    }
    const now = new Date().toISOString();
    try {
      await lifecycle.transition(record.runId, record.leaseEpoch, {
        from: record.status,
        to: 'failed',
        interruptId: null,
        waitFireAt: null,
        events: [{ type: 'run.failed', message: WORKER_LEASE_EXPIRED_MESSAGE }],
      });
    } catch {
      return false;
    }
    await this.pending.remove(orgId, record.runId);
    await releaseIssueExecution(
      {
        orgId,
        issueExecutions: this.issueExecutions,
        ...(this.executionJournal === undefined ? {} : { journal: this.executionJournal }),
        events: this.issueEvents,
        worktrees: this.worktrees,
        runs: lifecycle,
      },
      record.runId,
      now,
      {
        kind: 'failed',
        message: WORKER_LEASE_EXPIRED_MESSAGE,
        code: 'worker_lease_expired',
      },
    );
    return true;
  }
}
