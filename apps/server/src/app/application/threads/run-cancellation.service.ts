import { Injectable } from '@harnesys/brix';
import { RUN_TERMINAL_STATUSES } from 'harnesys';
import { EventClaimPort } from '../../domain/fleet/event-claim.port.ts';
import { FleetEventsPort } from '../../domain/fleet/fleet-events.port.ts';
import { NodeCommandQueuePort } from '../../domain/fleet/node-command-queue.port.ts';
import { PendingPlacementPort } from '../../domain/fleet/pending-placement.port.ts';
import { IssueEventsPort } from '../../domain/issue/issue-events.port.ts';
import { IssueExecutionPort } from '../../domain/issue/issue-execution.port.ts';
import { RepositoryWorktreePort } from '../../domain/source/repository-worktree.port.ts';
import { LocalExecutorPort } from '../../domain/thread/local-executor.port.ts';
import { RunNotFoundException } from '../../domain/thread/thread.error.ts';
import { releaseIssueExecution } from '../issues/release-issue-execution.ts';

export interface RunCancellationOptions {
  fromCancellation?: boolean;
}

@Injectable()
export class RunCancellationService {
  constructor(
    private readonly executor: LocalExecutorPort,
    private readonly pending: PendingPlacementPort,
    private readonly fleetEvents: FleetEventsPort,
    private readonly claims: EventClaimPort,
    private readonly commands: NodeCommandQueuePort,
    private readonly issueExecutions: IssueExecutionPort,
    private readonly issueEvents: IssueEventsPort,
    private readonly worktrees: RepositoryWorktreePort,
  ) {}

  async cancel(
    orgId: string,
    runId: string,
    reason: string,
    options: RunCancellationOptions = {},
  ): Promise<void> {
    const hadPending = (await this.pending.findByRun(orgId, runId)) !== null;
    if (hadPending) {
      await this.pending.remove(orgId, runId);
    }
    await this.queueWorkerCancel(orgId, runId, reason);
    try {
      await this.executor.cancel(orgId, runId, reason);
    } catch (error) {
      if (!(error instanceof RunNotFoundException)) {
        if (hadPending) {
          this.fleetEvents.emit(orgId);
        }
        throw error;
      }
    }
    if (hadPending) {
      this.fleetEvents.emit(orgId);
    }
    const rec = await (await this.executor.lifecycle(orgId)).get(runId);
    if (rec !== null && !RUN_TERMINAL_STATUSES.has(rec.status)) {
      return;
    }
    await releaseIssueExecution(
      {
        orgId,
        issueExecutions: this.issueExecutions,
        events: this.issueEvents,
        worktrees: this.worktrees,
      },
      runId,
      new Date().toISOString(),
      { kind: 'cancelled', message: reason },
      { fromCancellation: options.fromCancellation === true },
    );
  }

  private async queueWorkerCancel(orgId: string, runId: string, reason: string): Promise<void> {
    const claim = await this.claims.findByRun(orgId, runId);
    const now = new Date().toISOString();
    if (!claim || claim.doneAt !== null || claim.leaseUntil <= now) {
      return;
    }
    await this.commands.removeByRunPlace(orgId, claim.nodeId, runId);
    await this.commands.enqueue(orgId, claim.nodeId, {
      type: 'WORK_CANCEL',
      runId,
      reason,
    });
  }
}
