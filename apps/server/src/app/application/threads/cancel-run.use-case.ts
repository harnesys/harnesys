import { Injectable } from '@harnesys/brix';
import type { CancelRunResponse } from '@harnesys/contracts';
import { EventClaimPort } from '../../domain/fleet/event-claim.port.ts';
import { FleetEventsPort } from '../../domain/fleet/fleet-events.port.ts';
import { NodeCommandQueuePort } from '../../domain/fleet/node-command-queue.port.ts';
import { PendingPlacementPort } from '../../domain/fleet/pending-placement.port.ts';
import type { Principal } from '../../domain/identity/principal.ts';
import { IssueEventsPort } from '../../domain/issue/issue-events.port.ts';
import { IssueExecutionPort } from '../../domain/issue/issue-execution.port.ts';
import { RepositoryWorktreePort } from '../../domain/source/repository-worktree.port.ts';
import { LocalExecutorPort } from '../../domain/thread/local-executor.port.ts';
import { ThreadNotFoundException } from '../../domain/thread/thread.error.ts';
import { ThreadRepositoryPort } from '../../domain/thread/thread-repository.port.ts';
import { releaseIssueExecution } from '../issues/release-issue-execution.ts';
import { ThreadAccessService } from './thread-access.service.ts';

export interface CancelRunRequest {
  orgId: string;
  threadId: string;
  runId: string;
  principal?: Principal;
}

@Injectable()
export class CancelRunUseCase {
  constructor(
    private readonly threads: ThreadRepositoryPort,
    private readonly executor: LocalExecutorPort,
    private readonly pending: PendingPlacementPort,
    private readonly fleetEvents: FleetEventsPort,
    private readonly worktrees: RepositoryWorktreePort,
    private readonly issueExecutions: IssueExecutionPort,
    private readonly issueEvents: IssueEventsPort,
    private readonly claims: EventClaimPort,
    private readonly commands: NodeCommandQueuePort,
    private readonly access: ThreadAccessService,
  ) {}

  async execute(request: CancelRunRequest): Promise<CancelRunResponse> {
    const thread = await this.threads.findById(request.orgId, request.threadId);
    if (!thread) {
      throw new ThreadNotFoundException(request.threadId);
    }
    if (request.principal) {
      await this.access.assertWrite(request.orgId, thread, request.principal);
    }
    const lifecycle = await this.executor.lifecycle(request.orgId);
    const rec = await lifecycle.get(request.runId);
    if (!rec || rec.threadId !== request.threadId) {
      throw new ThreadNotFoundException(request.runId);
    }
    const hadPending = (await this.pending.findByRun(request.orgId, request.runId)) !== null;
    if (hadPending) {
      await this.pending.remove(request.orgId, request.runId);
    }
    await this.queueWorkerCancel(request.orgId, request.runId);
    const result = await this.executor.cancel(request.orgId, request.runId);
    const now = new Date().toISOString();
    await releaseIssueExecution(
      {
        orgId: request.orgId,
        issueExecutions: this.issueExecutions,
        events: this.issueEvents,
        worktrees: this.worktrees,
      },
      request.runId,
      now,
      { kind: 'cancelled' },
    );
    if (hadPending) {
      this.fleetEvents.emit(request.orgId);
    }
    return result;
  }

  private async queueWorkerCancel(orgId: string, runId: string): Promise<void> {
    const claim = await this.claims.findByRun(orgId, runId);
    const now = new Date().toISOString();
    if (!claim || claim.doneAt !== null || claim.leaseUntil <= now) {
      return;
    }
    await this.commands.removeByRunPlace(orgId, claim.nodeId, runId);
    await this.commands.enqueue(orgId, claim.nodeId, { type: 'WORK_CANCEL', runId });
  }
}
