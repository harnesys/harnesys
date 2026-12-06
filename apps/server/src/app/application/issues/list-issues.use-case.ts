import { Injectable } from '@harnesys/brix';
import type { ListIssuesResponse } from '@harnesys/contracts';
import { ActorNotFound } from '../../domain/actor/actor.error.ts';
import { ActorDirectoryPort } from '../../domain/actor/actor-directory.port.ts';
import { UnknownBoardStatusException } from '../../domain/issue/board.error.ts';
import { IssueBoardRepositoryPort } from '../../domain/issue/board-repository.port.ts';
import { IssueBoardNotFoundException } from '../../domain/issue/issue.error.ts';
import { IssueAttachmentRepositoryPort } from '../../domain/issue/issue-attachment-repository.port.ts';
import { IssueCommentRepositoryPort } from '../../domain/issue/issue-comment-repository.port.ts';
import { IssueRepositoryPort } from '../../domain/issue/issue-repository.port.ts';
import { IssuePublicService } from './issue-public.service.ts';

export interface ListIssuesRequest {
  orgId: string;
  boardId?: string | null;
  statusKey?: string;
  includeArchived?: boolean;
  assigneeActorId?: string;
  assigneeKind?: 'user' | 'agent' | 'none';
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
  ) {}

  async execute(request: ListIssuesRequest): Promise<ListIssuesResponse> {
    const [attachmentCounts, commentCounts, issues, boards] = await Promise.all([
      this.attachments.countsByIssue(request.orgId),
      this.comments.countsByIssue(request.orgId),
      this.issues.listByOrg(request.orgId),
      this.boards.listByOrg(request.orgId),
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
    const publics = await this.publics.many(request.orgId, filtered, boardMap);
    return {
      items: publics.map((issue) => ({
        ...issue,
        attachmentCount: counts.get(issue.id) ?? 0,
        commentCount: commentsByIssue.get(issue.id) ?? 0,
      })),
    };
  }
}
