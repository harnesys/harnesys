import { Injectable, Logger } from '@harnesys/brix';
import { IssueExecutionActiveException } from '../../domain/issue/issue.error.ts';
import type { IssueCommentInsert } from '../../domain/issue/issue.ts';
import { IssueCommentRepositoryPort } from '../../domain/issue/issue-comment-repository.port.ts';
import { IssueEventsPort } from '../../domain/issue/issue-events.port.ts';
import { IssueExecutionPort } from '../../domain/issue/issue-execution.port.ts';
import { IssueRepositoryPort } from '../../domain/issue/issue-repository.port.ts';
import {
  IssueRunControlPort,
  type StopIssueRunInput,
} from '../../domain/issue/issue-run-control.port.ts';
import { issueRunStopReasonText } from '../../domain/issue/issue-run-stop-reason.ts';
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
    logger: Logger,
  ) {
    super();
    this.log = logger.child('issue-run-control');
  }

  async stopActiveRun(input: StopIssueRunInput): Promise<boolean> {
    const active = await this.executions.findActiveByIssue(input.orgId, input.issueId);
    if (active === null) {
      return false;
    }
    const at = new Date().toISOString();
    const reason = issueRunStopReasonText(input.reason);
    if (active.runId === null) {
      await this.executions.release(input.orgId, active.id, at);
    } else {
      await this.cancellation.cancel(input.orgId, active.runId, reason, {
        fromCancellation: true,
      });
      const remaining = await this.executions.findActiveByIssue(input.orgId, input.issueId);
      if (remaining !== null) {
        throw new IssueExecutionActiveException(input.issueId, remaining.id);
      }
    }
    await this.dropQueuedMessages(input.orgId, input.issueId);
    if (input.comment !== false) {
      try {
        await this.writeComment(input.orgId, input.issueId, active.agentId, reason);
      } catch (error) {
        this.log.warn(
          {
            orgId: input.orgId,
            issueId: input.issueId,
            error: error instanceof Error ? error.message : String(error),
          },
          'issue run stop could not write the cancellation comment',
        );
      }
    }
    return true;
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
