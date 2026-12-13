import { Injectable, Logger } from '@harnesys/brix';
import type { IssueVerdictBody, IssueVerdictResult } from '@harnesys/contracts';
import {
  IssueValidationException,
  IssueVerdictRequiresActiveRunException,
  IssueVerdictSettledException,
} from '../../domain/issue/issue.error.ts';
import { IssueExecutionPort } from '../../domain/issue/issue-execution.port.ts';
import { AddIssueCommentUseCase } from './add-issue-comment.use-case.ts';

export interface RecordIssueVerdictRequest {
  orgId: string;
  issueId: string;
  runId: string;
  actorAgentId: string;
  body: IssueVerdictBody;
}

@Injectable()
export class RecordIssueVerdictUseCase {
  constructor(
    private readonly executions: IssueExecutionPort,
    private readonly comments: AddIssueCommentUseCase,
    logger: Logger,
  ) {
    this.log = logger.child('record-issue-verdict');
  }

  private readonly log: Logger;

  async execute(request: RecordIssueVerdictRequest): Promise<IssueVerdictResult> {
    if (request.body.issueId !== request.issueId) {
      throw new IssueValidationException(
        `verdict body issueId ${request.body.issueId} does not match request issueId ${request.issueId}`,
      );
    }
    const execution = await this.executions.findByRunId(request.orgId, request.runId);
    if (
      execution === null ||
      execution.issueId !== request.issueId ||
      execution.agentId !== request.actorAgentId
    ) {
      throw new IssueVerdictRequiresActiveRunException(request.issueId, request.runId);
    }
    if (execution.state === 'released' || (execution.outcome ?? null) !== null) {
      throw new IssueVerdictSettledException(request.issueId, request.runId);
    }
    if (execution.state !== 'active' && execution.state !== 'handoff') {
      throw new IssueVerdictRequiresActiveRunException(request.issueId, request.runId);
    }
    const updated = await this.executions.setVerdict(
      request.orgId,
      execution.id,
      request.body.verdict,
      new Date().toISOString(),
    );
    if (updated === null) {
      throw new IssueVerdictSettledException(request.issueId, request.runId);
    }
    const result = {
      issueId: request.issueId,
      runId: request.runId,
      verdict: request.body.verdict,
      recordedAt: updated.updatedAt,
    };
    const note = request.body.note?.trim();
    if (note === undefined || note.length === 0) {
      return { ...result, notePosted: false };
    }
    try {
      const comments = await this.comments.execute({
        orgId: request.orgId,
        issueId: request.issueId,
        authorType: 'agent',
        authorAgentId: request.actorAgentId,
        body: { body: note },
      });
      const commentId = comments.items.at(-1)?.id;
      return {
        ...result,
        notePosted: true,
        ...(commentId === undefined ? {} : { commentId }),
      };
    } catch (error) {
      this.log.warn(
        {
          orgId: request.orgId,
          issueId: request.issueId,
          runId: request.runId,
          error: error instanceof Error ? error.message : String(error),
        },
        'verdict recorded but its note could not be posted',
      );
      return { ...result, notePosted: false };
    }
  }
}
