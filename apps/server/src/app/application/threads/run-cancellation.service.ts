import { Injectable, Logger } from '@harnesys/brix';
import { RUN_TERMINAL_STATUSES } from 'harnesys';
import { EventClaimPort, type EventClaimRecord } from '../../domain/fleet/event-claim.port.ts';
import { FleetEventsPort } from '../../domain/fleet/fleet-events.port.ts';
import { FleetHubPort } from '../../domain/fleet/fleet-hub.port.ts';
import { NodeCommandQueuePort } from '../../domain/fleet/node-command-queue.port.ts';
import { PendingPlacementPort } from '../../domain/fleet/pending-placement.port.ts';
import { IssueEventsPort } from '../../domain/issue/issue-events.port.ts';
import { IssueExecutionPort } from '../../domain/issue/issue-execution.port.ts';
import { IssueExecutionJournalPort } from '../../domain/issue/issue-execution-journal.port.ts';
import { RepositoryWorktreePort } from '../../domain/source/repository-worktree.port.ts';
import { LocalExecutorPort } from '../../domain/thread/local-executor.port.ts';
import { RunConflictException, RunNotFoundException } from '../../domain/thread/thread.error.ts';
import { releaseIssueExecution } from '../issues/release-issue-execution.ts';

export interface RunCancellationOptions {
  fromCancellation?: boolean;
}

@Injectable()
export class RunCancellationService {
  private readonly log: Logger;

  constructor(
    private readonly executor: LocalExecutorPort,
    private readonly pending: PendingPlacementPort,
    private readonly fleetEvents: FleetEventsPort,
    private readonly claims: EventClaimPort,
    private readonly commands: NodeCommandQueuePort,
    private readonly hub: FleetHubPort,
    private readonly issueExecutions: IssueExecutionPort,
    private readonly issueEvents: IssueEventsPort,
    private readonly worktrees: RepositoryWorktreePort,
    logger: Logger,
    private readonly executionJournal?: IssueExecutionJournalPort,
  ) {
    this.log = logger.child('run-cancellation');
  }

  async cancel(
    orgId: string,
    runId: string,
    reason: string,
    options: RunCancellationOptions = {},
  ): Promise<void> {
    const workerClaim = await this.claims.findByRun(orgId, runId);
    const hadPending = (await this.pending.findByRun(orgId, runId)) !== null;
    if (hadPending) {
      await this.pending.remove(orgId, runId);
    }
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
    const lifecycle = await this.executor.lifecycle(orgId);
    const rec = await lifecycle.get(runId);
    if (rec !== null && !RUN_TERMINAL_STATUSES.has(rec.status)) {
      throw new RunConflictException(`run ${runId} is still ${rec.status} after cancellation`, {
        runId,
      });
    }
    await releaseIssueExecution(
      {
        orgId,
        issueExecutions: this.issueExecutions,
        ...(this.executionJournal === undefined ? {} : { journal: this.executionJournal }),
        events: this.issueEvents,
        runs: lifecycle,
        worktrees: this.worktrees,
      },
      runId,
      new Date().toISOString(),
      { kind: 'cancelled', message: reason },
      { fromCancellation: options.fromCancellation === true },
    );
    if (workerClaim !== null && workerClaim.doneAt === null) {
      await this.notifyWorkerCancel(orgId, runId, reason, workerClaim);
    }
  }

  private async notifyWorkerCancel(
    orgId: string,
    runId: string,
    reason: string,
    claim: EventClaimRecord,
  ): Promise<void> {
    try {
      const command = { type: 'WORK_CANCEL', runId, reason } as const;
      await this.commands.removeByRunPlace(orgId, claim.nodeId, runId);
      await this.hub.routeCommand(orgId, claim.nodeId, command);
      await this.claims.markDone(orgId, runId, claim.nodeId, new Date().toISOString());
    } catch (error) {
      this.log.warn(
        {
          orgId,
          runId,
          nodeId: claim.nodeId,
          error: error instanceof Error ? error.message : String(error),
        },
        'worker cancellation delivery failed',
      );
    }
  }
}
