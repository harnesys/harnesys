import { Injectable } from '@harnesys/brix';
import type { IssueReason, ListIssuesResponse } from '@harnesys/contracts';
import { ActorNotFound } from '../../domain/actor/actor.error.ts';
import { ActorDirectoryPort } from '../../domain/actor/actor-directory.port.ts';
import { UnknownBoardStatusException } from '../../domain/issue/board.error.ts';
import type { IssueBoardRecord } from '../../domain/issue/board.ts';
import { IssueBoardRepositoryPort } from '../../domain/issue/board-repository.port.ts';
import { IssueBoardNotFoundException } from '../../domain/issue/issue.error.ts';
import type { IssueDependencyRecord, IssueRecord } from '../../domain/issue/issue.ts';
import { IssueAttachmentRepositoryPort } from '../../domain/issue/issue-attachment-repository.port.ts';
import { IssueCommentRepositoryPort } from '../../domain/issue/issue-comment-repository.port.ts';
import { IssueDependencyRepositoryPort } from '../../domain/issue/issue-dependency-repository.port.ts';
import type { IssueExecution } from '../../domain/issue/issue-execution.ts';
import { IssueExecutionJournalPort } from '../../domain/issue/issue-execution-journal.port.ts';
import { IssueRepositoryPort } from '../../domain/issue/issue-repository.port.ts';
import { IssueLabelRepositoryPort } from '../../domain/issue/label-repository.port.ts';
import { toDependencyPublic } from './issue-mappers.ts';
import { IssuePublicService } from './issue-public.service.ts';
import { buildIssueReasons, issueJournalFacts } from './issue-reason.ts';
import { boardStatusIsClosed } from './issue-rule-support.ts';
import { RuleDirectoryService } from './rule-directory.service.ts';

export interface ListIssuesRequest {
  orgId: string;
  boardId?: string | null;
  statusKey?: string;
  includeArchived?: boolean;
  assigneeActorId?: string;
  assigneeKind?: 'user' | 'agent' | 'none';
}

interface IssueReasonContext {
  request: ListIssuesRequest;
  filtered: IssueRecord[];
  issues: IssueRecord[];
  boards: IssueBoardRecord[];
  boardMap: ReadonlyMap<string, IssueBoardRecord>;
  dependenciesByIssue: ReadonlyMap<string, IssueDependencyRecord[]>;
}

@Injectable()
export class ListIssuesUseCase {
  constructor(
    private readonly issues: IssueRepositoryPort,
    private readonly attachments: IssueAttachmentRepositoryPort,
    private readonly comments: IssueCommentRepositoryPort,
    private readonly boards: IssueBoardRepositoryPort,
    private readonly publics: IssuePublicService,
    private readonly actors: ActorDirectoryPort,
    private readonly journal: IssueExecutionJournalPort,
    private readonly dependencies: IssueDependencyRepositoryPort,
    private readonly labels: IssueLabelRepositoryPort,
    private readonly ruleDirectory: RuleDirectoryService,
  ) {}

  async execute(request: ListIssuesRequest): Promise<ListIssuesResponse> {
    const [attachmentCounts, commentCounts, issues, boards, dependencyRows] = await Promise.all([
      this.attachments.countsByIssue(request.orgId),
      this.comments.countsByIssue(request.orgId),
      this.issues.listByOrg(request.orgId),
      this.boards.listByOrg(request.orgId),
      this.dependencies.listAll(request.orgId),
    ]);
    const boardId = request.boardId ?? undefined;
    const board = boardId === undefined ? undefined : boards.find((item) => item.id === boardId);
    if (boardId !== undefined && board === undefined) {
      throw new IssueBoardNotFoundException(boardId);
    }
    if (request.statusKey !== undefined) {
      const scope = board === undefined ? boards : [board];
      const availableKeys = [
        ...new Set(scope.flatMap((item) => item.statuses.map((status) => status.key))),
      ];
      if (!availableKeys.some((key) => key === request.statusKey)) {
        throw new UnknownBoardStatusException(request.statusKey, availableKeys);
      }
    }
    if (request.assigneeActorId !== undefined) {
      const actor = await this.actors.findById(request.orgId, request.assigneeActorId);
      if (actor === null) {
        throw new ActorNotFound(request.assigneeActorId);
      }
    }
    const counts = new Map(attachmentCounts.map((row) => [row.issueId, row.count]));
    const commentsByIssue = new Map(commentCounts.map((row) => [row.issueId, row.count]));
    const filtered = issues
      .filter((issue) => (request.includeArchived ? true : issue.archivedAt === null))
      .filter((issue) => (request.boardId ? issue.boardId === request.boardId : true))
      .filter((issue) => (request.statusKey ? issue.statusKey === request.statusKey : true))
      .filter((issue) =>
        request.assigneeActorId ? issue.assigneeActorId === request.assigneeActorId : true,
      )
      .filter((issue) => {
        if (request.assigneeKind === undefined) {
          return true;
        }
        if (request.assigneeKind === 'none') {
          return issue.assignee === null;
        }
        return issue.assignee?.kind === request.assigneeKind;
      });
    const boardMap = new Map(boards.map((board) => [board.id, board]));
    const dependenciesByIssue = dependenciesByIssueMap(dependencyRows);
    const [publics, reasonById] = await Promise.all([
      this.publics.many(request.orgId, filtered, boardMap),
      this.reasonsById({
        request,
        filtered,
        issues,
        boards,
        boardMap,
        dependenciesByIssue,
      }),
    ]);
    return {
      items: publics.map((issue) => {
        const reason = reasonById.get(issue.id);
        const dependencies = dependenciesByIssue.get(issue.id) ?? [];
        return {
          ...issue,
          attachmentCount: counts.get(issue.id) ?? 0,
          commentCount: commentsByIssue.get(issue.id) ?? 0,
          ...(reason === undefined || reason === null ? {} : { reason }),
          ...(dependencies.length === 0
            ? {}
            : { dependencies: dependencies.map(toDependencyPublic) }),
        };
      }),
    };
  }

  private async reasonsById(context: IssueReasonContext): Promise<Map<string, IssueReason | null>> {
    const { request, filtered, issues, boards, boardMap, dependenciesByIssue } = context;
    if (filtered.length === 0) {
      return new Map();
    }
    const [executions, snapshot] = await Promise.all([
      this.journal.listByIssues(
        request.orgId,
        filtered.map((issue) => issue.id),
      ),
      this.ruleDirectory.snapshot(request.orgId),
    ]);
    const executionsByIssue = new Map<string, IssueExecution[]>();
    for (const row of executions) {
      const rows = executionsByIssue.get(row.issueId);
      if (rows === undefined) {
        executionsByIssue.set(row.issueId, [row]);
      } else {
        rows.push(row);
      }
    }
    const isDependencyClosed = dependencyClosureChecker(issues, boards);
    const reasons = await buildIssueReasons(
      { labels: this.labels, snapshot },
      filtered.map((issue) => {
        const executionsForIssue = executionsByIssue.get(issue.id) ?? [];
        const journalFacts = issueJournalFacts(issue, executionsForIssue);
        return {
          facts: {
            orgId: request.orgId,
            issue,
            board: boardMap.get(issue.boardId) ?? null,
            activeExecution: journalFacts.activeExecution,
            attempts: journalFacts.attempts,
            dependencies: dependenciesByIssue.get(issue.id) ?? [],
            lastSettled: journalFacts.lastSettled,
            isDependencyClosed,
          },
          executions: executionsForIssue,
        };
      }),
    );
    return new Map(filtered.map((issue, index) => [issue.id, reasons[index] ?? null]));
  }
}

function dependenciesByIssueMap(
  rows: readonly IssueDependencyRecord[],
): Map<string, IssueDependencyRecord[]> {
  const byIssue = new Map<string, IssueDependencyRecord[]>();
  for (const row of rows) {
    const existing = byIssue.get(row.issueId);
    if (existing === undefined) {
      byIssue.set(row.issueId, [row]);
    } else {
      existing.push(row);
    }
  }
  return byIssue;
}

function dependencyClosureChecker(
  issues: IssueRecord[],
  boards: IssueBoardRecord[],
): (issueId: string) => Promise<boolean> {
  const issuesById = new Map(issues.map((issue) => [issue.id, issue]));
  const boardsById = new Map(boards.map((board) => [board.id, board]));
  const memo = new Map<string, boolean>();
  return async (issueId) => {
    const known = memo.get(issueId);
    if (known !== undefined) {
      return known;
    }
    const issue = issuesById.get(issueId);
    const board = issue === undefined ? undefined : boardsById.get(issue.boardId);
    const closed =
      issue === undefined || board === undefined
        ? true
        : boardStatusIsClosed(board, issue.statusKey);
    memo.set(issueId, closed);
    return closed;
  };
}
