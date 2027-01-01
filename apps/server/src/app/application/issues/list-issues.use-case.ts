import { Injectable } from '@harnesys/brix';
import type { IssueLastRun, IssueReason, ListIssuesResponse } from '@harnesys/contracts';
import { issueMatchesSearch } from 'harnesys';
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
import { toDependencyPublic, toIssueLastRun } from './issue-mappers.ts';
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
  query?: string;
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
    const boards = await this.boards.listByOrg(
      request.orgId,
      request.includeArchived === true ? { includeArchived: true } : undefined,
    );
    const boardId = request.boardId ?? undefined;
    await this.validateRequest(request, boards, boardId);
    const filtered = await this.loadFilteredIssues(request, boardId);
    if (filtered.length === 0) {
      return { items: [] };
    }
    const filteredIds = filtered.map((issue) => issue.id);
    const filteredIdSet = new Set(filteredIds);
    const [attachmentCounts, commentCounts, dependencyRows] = await this.loadIssueAux(
      request.orgId,
      filteredIds,
      filteredIdSet,
    );
    const blockerIssues = await this.loadMissingBlockers(
      request.orgId,
      dependencyRows,
      filteredIdSet,
    );
    const counts = new Map(attachmentCounts.map((row) => [row.issueId, row.count]));
    const commentsByIssue = new Map(commentCounts.map((row) => [row.issueId, row.count]));
    const boardMap = new Map(boards.map((item) => [item.id, item]));
    const dependenciesByIssue = dependenciesByIssueMap(dependencyRows);
    const [publics, reasonFacts] = await Promise.all([
      this.publics.many(request.orgId, filtered, boardMap),
      this.reasonsById({
        request,
        filtered,
        issues: [...filtered, ...blockerIssues],
        boards,
        boardMap,
        dependenciesByIssue,
      }),
    ]);
    return {
      items: publics.map((issue) => {
        const reason = reasonFacts.reasons.get(issue.id);
        const lastRun = reasonFacts.lastRuns.get(issue.id);
        const dependencies = dependenciesByIssue.get(issue.id) ?? [];
        return {
          ...issue,
          attachmentCount: counts.get(issue.id) ?? 0,
          commentCount: commentsByIssue.get(issue.id) ?? 0,
          ...(reason === undefined || reason === null ? {} : { reason }),
          ...(lastRun === undefined ? {} : { lastRun }),
          ...(dependencies.length === 0
            ? {}
            : { dependencies: dependencies.map(toDependencyPublic) }),
        };
      }),
    };
  }

  private async validateRequest(
    request: ListIssuesRequest,
    boards: readonly IssueBoardRecord[],
    boardId: string | undefined,
  ): Promise<void> {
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
  }

  private async loadFilteredIssues(
    request: ListIssuesRequest,
    boardId: string | undefined,
  ): Promise<IssueRecord[]> {
    const filter = {
      ...(boardId === undefined ? {} : { boardId }),
      ...(request.statusKey === undefined ? {} : { statusKey: request.statusKey }),
      ...(request.includeArchived === undefined
        ? {}
        : { includeArchived: request.includeArchived }),
      ...(request.assigneeActorId === undefined
        ? {}
        : { assigneeActorId: request.assigneeActorId }),
      ...(request.assigneeKind === undefined ? {} : { assigneeKind: request.assigneeKind }),
      ...(request.query === undefined ? {} : { query: request.query }),
    };
    if (typeof this.issues.listFiltered === 'function') {
      return await this.issues.listFiltered(request.orgId, filter);
    }
    return filterIssuesInMemory(await this.issues.listByOrg(request.orgId), request, boardId);
  }

  private async loadIssueAux(
    orgId: string,
    filteredIds: readonly string[],
    filteredIdSet: ReadonlySet<string>,
  ) {
    return await Promise.all([
      typeof this.attachments.countsByIssues === 'function'
        ? this.attachments.countsByIssues(orgId, filteredIds)
        : (await this.attachments.countsByIssue(orgId)).filter((row) =>
            filteredIdSet.has(row.issueId),
          ),
      typeof this.comments.countsByIssues === 'function'
        ? this.comments.countsByIssues(orgId, filteredIds)
        : (await this.comments.countsByIssue(orgId)).filter((row) =>
            filteredIdSet.has(row.issueId),
          ),
      typeof this.dependencies.listByIssues === 'function'
        ? this.dependencies.listByIssues(orgId, filteredIds)
        : (await this.dependencies.listAll(orgId)).filter((row) => filteredIdSet.has(row.issueId)),
    ]);
  }

  private async loadMissingBlockers(
    orgId: string,
    dependencyRows: readonly IssueDependencyRecord[],
    filteredIdSet: ReadonlySet<string>,
  ): Promise<IssueRecord[]> {
    const missingBlockerIds = [
      ...new Set(
        dependencyRows
          .map((row) => row.dependsOnIssueId)
          .filter((depId) => !filteredIdSet.has(depId)),
      ),
    ];
    if (missingBlockerIds.length === 0) {
      return [];
    }
    if (typeof this.issues.listByIds === 'function') {
      return await this.issues.listByIds(orgId, missingBlockerIds);
    }
    return (await this.issues.listByOrg(orgId)).filter((issue) =>
      missingBlockerIds.includes(issue.id),
    );
  }

  private async reasonsById(context: IssueReasonContext): Promise<{
    reasons: Map<string, IssueReason | null>;
    lastRuns: Map<string, IssueLastRun>;
  }> {
    const { request, filtered, issues, boards, boardMap, dependenciesByIssue } = context;
    if (filtered.length === 0) {
      return { reasons: new Map(), lastRuns: new Map() };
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
    const facts = filtered.map((issue) => {
      const executions = executionsByIssue.get(issue.id) ?? [];
      return {
        issue,
        executions,
        journal: issueJournalFacts(issue, executions),
      };
    });
    const reasons = await buildIssueReasons(
      { labels: this.labels, snapshot },
      facts.map(({ issue, executions, journal }) => ({
        facts: {
          orgId: request.orgId,
          issue,
          board: boardMap.get(issue.boardId) ?? null,
          activeExecution: journal.activeExecution,
          attempts: journal.attempts,
          dependencies: dependenciesByIssue.get(issue.id) ?? [],
          lastSettled: journal.lastSettled,
          isDependencyClosed,
        },
        executions,
      })),
    );
    const lastRuns = new Map<string, IssueLastRun>();
    for (const { issue, journal } of facts) {
      if (journal.lastSettled !== null) {
        lastRuns.set(issue.id, toIssueLastRun(journal.lastSettled));
      }
    }
    return {
      reasons: new Map(filtered.map((issue, index) => [issue.id, reasons[index] ?? null])),
      lastRuns,
    };
  }
}

function filterIssuesInMemory(
  issues: readonly IssueRecord[],
  request: ListIssuesRequest,
  boardId: string | undefined,
): IssueRecord[] {
  return issues
    .filter((issue) => (request.includeArchived ? true : issue.archivedAt === null))
    .filter((issue) => (boardId !== undefined ? issue.boardId === boardId : true))
    .filter((issue) => (request.statusKey ? issue.statusKey === request.statusKey : true))
    .filter((issue) => issueMatchesSearch(issue, request.query))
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
