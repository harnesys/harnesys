import { Injectable } from '@harnesys/brix';
import type { IssueExportIssue, IssueExportResponse, IssueExportRun } from '@harnesys/contracts';
import { IssueBoardRepositoryPort } from '../../domain/issue/board-repository.port.ts';
import { IssueBoardNotFoundException } from '../../domain/issue/issue.error.ts';
import {
  type IssueAttachmentRecord,
  type IssueCommentRecord,
  type IssueRecord,
} from '../../domain/issue/issue.ts';
import { IssueAttachmentRepositoryPort } from '../../domain/issue/issue-attachment-repository.port.ts';
import { IssueCommentRepositoryPort } from '../../domain/issue/issue-comment-repository.port.ts';
import type { IssueExecution } from '../../domain/issue/issue-execution.ts';
import { IssueExecutionJournalPort } from '../../domain/issue/issue-execution-journal.port.ts';
import { IssueExportValidationException } from '../../domain/issue/issue-export.error.ts';
import { IssueRepositoryPort } from '../../domain/issue/issue-repository.port.ts';
import type { UsageRunCost } from '../../domain/usage/usage-port.ts';
import { clampRunsLimit, clampRunsOffset, UsagePort } from '../../domain/usage/usage-port.ts';

export interface ExportIssuesRequest {
  orgId: string;
  boardId: string;
  from: string;
  to: string;
  statusKey?: string;
  limit?: number;
  offset?: number;
}

@Injectable()
export class ExportIssuesUseCase {
  constructor(
    private readonly issues: IssueRepositoryPort,
    private readonly boards: IssueBoardRepositoryPort,
    private readonly comments: IssueCommentRepositoryPort,
    private readonly attachments: IssueAttachmentRepositoryPort,
    private readonly journal: IssueExecutionJournalPort,
    private readonly usage: UsagePort,
  ) {}

  async execute(request: ExportIssuesRequest): Promise<IssueExportResponse> {
    const { orgId, boardId, from, to } = request;
    if (Number.isNaN(Date.parse(from))) {
      throw new IssueExportValidationException(`from is not a valid ISO date: ${from}`);
    }
    if (Number.isNaN(Date.parse(to))) {
      throw new IssueExportValidationException(`to is not a valid ISO date: ${to}`);
    }
    const board = await this.boards.findById(orgId, boardId);
    if (board === undefined) {
      throw new IssueBoardNotFoundException(boardId);
    }
    const limit = clampRunsLimit(request.limit);
    const offset = clampRunsOffset(request.offset);
    const { items: page, total } = await this.issues.listByBoardWindow(orgId, {
      boardId,
      from,
      to,
      ...(request.statusKey === undefined ? {} : { statusKey: request.statusKey }),
      limit,
      offset,
    });
    const pageIds = page.map((issue) => issue.id);
    const [executionRows, commentsByIssue, attachmentsByIssue] = await Promise.all([
      this.journal.listByIssues(orgId, pageIds),
      this.commentsForPage(orgId, page),
      this.attachmentsForPage(orgId, page),
    ]);
    const executionsByIssue = groupByIssue(executionRows);
    const runIds = executionRows
      .map((execution) => execution.runId)
      .filter((runId): runId is string => runId !== null);
    const costs = new Map(
      (await this.usage.runCostsByRunIds(orgId, runIds)).map((row) => [row.runId, row]),
    );
    const items = page.map((issue) =>
      this.exportIssue(
        issue,
        executionsByIssue.get(issue.id) ?? [],
        commentsByIssue.get(issue.id) ?? [],
        attachmentsByIssue.get(issue.id) ?? [],
        costs,
      ),
    );
    return {
      items,
      rowsTotal: total,
      from,
      to,
    };
  }

  private commentsForPage(
    orgId: string,
    page: IssueRecord[],
  ): Promise<Map<string, IssueCommentRecord[]>> {
    return Promise.all(
      page.map(
        async (issue) => [issue.id, await this.comments.listByIssue(orgId, issue.id)] as const,
      ),
    ).then((entries) => new Map(entries));
  }

  private attachmentsForPage(
    orgId: string,
    page: IssueRecord[],
  ): Promise<Map<string, IssueAttachmentRecord[]>> {
    return Promise.all(
      page.map(
        async (issue) => [issue.id, await this.attachments.listByIssue(orgId, issue.id)] as const,
      ),
    ).then((entries) => new Map(entries));
  }

  private exportIssue(
    issue: IssueRecord,
    executions: IssueExecution[],
    comments: IssueCommentRecord[],
    attachments: IssueAttachmentRecord[],
    costs: ReadonlyMap<string, UsageRunCost>,
  ): IssueExportIssue {
    const runs = executions
      .slice()
      .reverse()
      .map((execution): IssueExportRun => {
        const cost: UsageRunCost | undefined =
          execution.runId === null ? undefined : costs.get(execution.runId);
        return {
          runId: execution.runId,
          agentId: execution.agentId,
          state: execution.state,
          requestedStatus: execution.requestedStatus,
          outcome: execution.outcome ?? null,
          verdict: execution.verdict ?? null,
          stopReason: execution.stopReason ?? null,
          settledAt: execution.settledAt ?? null,
          costUsd: cost?.costUsd ?? 0,
        };
      });
    return {
      issueId: issue.id,
      boardId: issue.boardId,
      title: issue.title,
      statusKey: issue.statusKey,
      priority: issue.priority,
      type: issue.type,
      labels: issue.labels,
      assigneeAgentId: issue.assigneeAgentId,
      clientKey: issue.clientKey,
      createdAt: issue.createdAt,
      updatedAt: issue.updatedAt,
      closedAt: issue.closedAt,
      archivedAt: issue.archivedAt,
      fireTrail: issue.fireTrail,
      comments: comments.map((comment) => ({
        id: comment.id,
        authorType: comment.authorType,
        authorAgentId: comment.authorAgentId,
        authorActorId: comment.authorActorId,
        body: comment.body,
        createdAt: comment.createdAt,
      })),
      attachments: attachments.map((attachment) => ({
        id: attachment.id,
        kind: attachment.kind,
        name: attachment.name,
        mediaType: attachment.mediaType,
        sizeBytes: attachment.sizeBytes,
        createdAt: attachment.createdAt,
      })),
      runs,
      costUsd: runs.reduce((sum, run) => sum + run.costUsd, 0),
    };
  }
}

function groupByIssue(executions: IssueExecution[]): Map<string, IssueExecution[]> {
  const grouped = new Map<string, IssueExecution[]>();
  for (const execution of executions) {
    const rows = grouped.get(execution.issueId);
    if (rows === undefined) {
      grouped.set(execution.issueId, [execution]);
    } else {
      rows.push(execution);
    }
  }
  return grouped;
}
