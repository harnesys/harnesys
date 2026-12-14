import { Injectable, Logger } from '@harnesys/brix';
import { IssueExecutionActiveException } from '../../domain/issue/issue.error.ts';
import type { IssueCommentInsert } from '../../domain/issue/issue.ts';
import { IssueCommentRepositoryPort } from '../../domain/issue/issue-comment-repository.port.ts';
import { IssueEventsPort } from '../../domain/issue/issue-events.port.ts';
import { IssueExecutionPort } from '../../domain/issue/issue-execution.port.ts';
import type { IssueExecution } from '../../domain/issue/issue-execution.ts';
import { IssueRepositoryPort } from '../../domain/issue/issue-repository.port.ts';
import {
  IssueRunControlPort,
  type StopIssueRunInput,
} from '../../domain/issue/issue-run-control.port.ts';
import { issueRunStopReasonText } from '../../domain/issue/issue-run-stop-reason.ts';
import {
  RunLifecycleReaderPort,
  type RunSummaryRecord,
} from '../../domain/thread/run-lifecycle-reader.port.ts';
import { ThreadMessageQueuePort } from '../../domain/thread/thread-message-queue.port.ts';
import { ThreadRepositoryPort } from '../../domain/thread/thread-repository.port.ts';
import { RunCancellationService } from '../threads/run-cancellation.service.ts';

const COMMENT_EVENT_TEXT_LIMIT = 500;

@Injectable()
export class IssueRunControlService extends IssueRunControlPort {
  private readonly log: Logger;

  constructor(
    private readonly executions: IssueExecutionPort,
    private readonly cancellation: RunCancellationService,
    private readonly comments: IssueCommentRepositoryPort,
    private readonly issues: IssueRepositoryPort,
    private readonly events: IssueEventsPort,
    private readonly threads: ThreadRepositoryPort,
    private readonly queue: ThreadMessageQueuePort,
    private readonly runs: RunLifecycleReaderPort,
    logger: Logger,
  ) {
    super();
    this.log = logger.child('issue-run-control');
  }

  async stopActiveRun(input: StopIssueRunInput): Promise<boolean> {
    const { orgId, issueId } = input;
    const active = await this.executions.findActiveByIssue(orgId, issueId);
    const reason = issueRunStopReasonText(input.reason);
    const stoppedRunIds = new Set<string>();
    const stoppedAgentIds = new Set<string>();
    if (active !== null) {
      const stoppedRunId = await this.stopExecutionRun(orgId, issueId, active, reason);
      if (stoppedRunId !== null) {
        stoppedRunIds.add(stoppedRunId);
      }
      stoppedAgentIds.add(active.agentId);
    }
    const threadRuns =
      input.reason.kind === 'card-closed'
        ? await this.stopIssueThreadRuns(orgId, issueId, reason, stoppedRunIds)
        : [];
    for (const run of threadRuns) {
      if (run.agentId !== null) {
        stoppedAgentIds.add(run.agentId);
      }
    }
    if (active === null && threadRuns.length === 0) {
      return false;
    }
    await this.dropQueuedMessages(orgId, issueId);
    if (input.comment !== false) {
      await this.writeStopComment(orgId, issueId, stoppedAgentIds, reason);
    }
    return true;
  }

  private async stopExecutionRun(
    orgId: string,
    issueId: string,
    active: IssueExecution,
    reason: string,
  ): Promise<string | null> {
    if (active.runId === null) {
      await this.executions.release(orgId, active.id, new Date().toISOString());
      return null;
    }
    await this.cancellation.cancel(orgId, active.runId, reason, { fromCancellation: true });
    const remaining = await this.executions.findActiveByIssue(orgId, issueId);
    if (remaining !== null) {
      throw new IssueExecutionActiveException(issueId, remaining.id, remaining.runId);
    }
    return active.runId;
  }

  private async writeStopComment(
    orgId: string,
    issueId: string,
    stoppedAgentIds: Set<string>,
    reason: string,
  ): Promise<void> {
    const authorAgentId = stoppedAgentIds.values().next().value;
    if (authorAgentId === undefined) {
      this.log.warn({ orgId, issueId }, 'issue run stop has no agent to author the comment');
      return;
    }
    try {
      await this.writeComment(orgId, issueId, authorAgentId, reason);
    } catch (error) {
      this.log.warn(
        {
          orgId,
          issueId,
          error: error instanceof Error ? error.message : String(error),
        },
        'issue run stop could not write the cancellation comment',
      );
    }
  }

  private async stopIssueThreadRuns(
    orgId: string,
    issueId: string,
    reason: string,
    alreadyStopped: Set<string>,
  ): Promise<RunSummaryRecord[]> {
    const threadIds = (await this.threads.listByIssue(orgId, issueId)).map((thread) => thread.id);
    const active = await this.runs.listActiveByThreads(orgId, threadIds);
    const stopped: RunSummaryRecord[] = [];
    let failure: unknown = null;
    for (const run of active) {
      if (alreadyStopped.has(run.runId)) {
        continue;
      }
      try {
        await this.cancellation.cancel(orgId, run.runId, reason, { fromCancellation: true });
        alreadyStopped.add(run.runId);
        stopped.push(run);
      } catch (error) {
        failure ??= error;
        this.log.warn(
          {
            orgId,
            issueId,
            runId: run.runId,
            error: error instanceof Error ? error.message : String(error),
          },
          'issue thread run cancellation failed',
        );
      }
    }
    if (failure !== null) {
      throw failure;
    }
    return stopped;
  }

  private async dropQueuedMessages(orgId: string, issueId: string): Promise<void> {
    try {
      for (const thread of await this.threads.listByIssue(orgId, issueId)) {
        for (const item of await this.queue.list(orgId, thread.id)) {
          await this.queue.remove(orgId, thread.id, item.itemId);
        }
      }
    } catch (error) {
      this.log.warn(
        {
          orgId,
          issueId,
          error: error instanceof Error ? error.message : String(error),
        },
        'issue run stop could not drop queued messages',
      );
    }
  }

  private async writeComment(
    orgId: string,
    issueId: string,
    agentId: string,
    reason: string,
  ): Promise<void> {
    const now = new Date().toISOString();
    const body = `Run stopped: ${reason}.`;
    const record: IssueCommentInsert = {
      id: crypto.randomUUID(),
      orgId,
      issueId,
      authorType: 'agent',
      authorAgentId: agentId,
      authorActorId: null,
      body,
      createdAt: now,
    };
    const comment = await this.comments.insert(record);
    const issue = await this.issues.findById(orgId, issueId);
    if (!issue) {
      return;
    }
    this.events.emit(orgId, {
      type: 'issue',
      issue,
      change: 'comment',
      comment: {
        id: comment.id,
        text: comment.body.slice(0, COMMENT_EVENT_TEXT_LIMIT),
        ...(comment.authorAgentId === null ? {} : { authorAgentId: comment.authorAgentId }),
      },
    });
  }
}
