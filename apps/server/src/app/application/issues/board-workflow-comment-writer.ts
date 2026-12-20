import { randomUUID } from 'node:crypto';
import type { Logger } from '@harnesys/brix';
import type { IssueCommentInsert, IssueRecord } from '../../domain/issue/issue.ts';
import { IssueCommentRepositoryPort } from '../../domain/issue/issue-comment-repository.port.ts';
import { IssueEventsPort } from '../../domain/issue/issue-events.port.ts';
import { IssueRepositoryPort } from '../../domain/issue/issue-repository.port.ts';
import type { IssueWorkflowRun } from '../../domain/issue/issue-workflow-run.ts';
import { boardWorkflowCommentBody } from './board-workflow-settlement.ts';

const COMMENT_TEXT_LIMIT = 500;

export async function postBoardWorkflowComment(input: {
  orgId: string;
  run: IssueWorkflowRun;
  knownIssue?: IssueRecord;
  issues: IssueRepositoryPort;
  comments: IssueCommentRepositoryPort;
  events: IssueEventsPort;
  logger: Logger;
}): Promise<void> {
  const { orgId, run } = input;
  const outcome = run.outcome ?? 'failed';
  if (run.comment === 'never' || (run.comment === 'on_failure' && outcome === 'completed')) {
    return;
  }
  const issue = input.knownIssue ?? (await input.issues.findById(orgId, run.issueId));
  if (issue === undefined) {
    return;
  }
  try {
    const record: IssueCommentInsert = {
      id: randomUUID(),
      orgId,
      issueId: run.issueId,
      authorType: 'agent',
      authorAgentId: null,
      authorActorId: null,
      body: boardWorkflowCommentBody(run),
      createdAt: new Date().toISOString(),
    };
    const comment = await input.comments.insert(record);
    input.events.emit(orgId, {
      type: 'issue',
      issue,
      change: 'comment',
      comment: { id: comment.id, text: comment.body.slice(0, COMMENT_TEXT_LIMIT) },
    });
  } catch (error) {
    input.logger.warn(
      {
        orgId,
        issueId: run.issueId,
        step: run.step,
        error: error instanceof Error ? error.message : String(error),
      },
      'board workflow comment could not be posted',
    );
  }
}
