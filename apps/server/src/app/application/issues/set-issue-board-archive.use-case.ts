import { Injectable } from '@harnesys/brix';
import type { GetIssueBoardResponse } from '@harnesys/contracts';
import type { IssueBoardPatch } from '../../domain/issue/board.ts';
import { IssueBoardRepositoryPort } from '../../domain/issue/board-repository.port.ts';
import { IssueBoardNotFoundException } from '../../domain/issue/issue.error.ts';
import type { IssueRecord } from '../../domain/issue/issue.ts';
import { IssueEventsPort } from '../../domain/issue/issue-events.port.ts';
import { IssueRepositoryPort } from '../../domain/issue/issue-repository.port.ts';
import { toBoardPublic } from './issue-mappers.ts';
import { SetIssueArchiveUseCase } from './set-issue-archive.use-case.ts';

export interface SetIssueBoardArchiveRequest {
  orgId: string;
  boardId: string;
  archived: boolean;
}

@Injectable()
export class SetIssueBoardArchiveUseCase {
  constructor(
    private readonly boards: IssueBoardRepositoryPort,
    private readonly events: IssueEventsPort,
    private readonly issues: IssueRepositoryPort,
    private readonly setIssueArchive: SetIssueArchiveUseCase,
  ) {}

  async execute(request: SetIssueBoardArchiveRequest): Promise<GetIssueBoardResponse> {
    const board = await this.boards.findById(request.orgId, request.boardId);
    if (!board) {
      throw new IssueBoardNotFoundException(request.boardId);
    }
    if (request.archived) {
      await this.cascadeIssues(request.orgId, board.id, true);
    }
    const now = new Date().toISOString();
    const patch: IssueBoardPatch = {
      status: request.archived ? 'archived' : 'active',
      archivedAt: request.archived ? (board.archivedAt ?? now) : null,
      updatedAt: now,
    };
    const updated = await this.boards.update(request.orgId, board.id, patch);
    this.events.emit(request.orgId, { type: 'board', board: updated });
    if (!request.archived) {
      await this.cascadeIssues(request.orgId, board.id, false);
    }
    return { board: toBoardPublic(updated) };
  }

  private async cascadeIssues(orgId: string, boardId: string, archived: boolean): Promise<void> {
    const issues = parentFirst(
      (await this.issues.listByOrg(orgId)).filter(
        (issue) =>
          issue.boardId === boardId &&
          (archived ? issue.archivedAt === null : issue.archivedAt !== null),
      ),
    );
    for (const issue of issues) {
      const current = await this.issues.findById(orgId, issue.id);
      if (!current) {
        continue;
      }
      if (archived ? current.archivedAt !== null : current.archivedAt === null) {
        continue;
      }
      await this.setIssueArchive.execute({ orgId, issueId: issue.id, archived });
    }
  }
}

function parentFirst(issues: IssueRecord[]): IssueRecord[] {
  const byId = new Map(issues.map((issue) => [issue.id, issue]));
  const depth = (issue: IssueRecord): number => {
    let count = 0;
    let current = issue;
    const seen = new Set<string>([current.id]);
    while (current.parentIssueId !== null) {
      const parent = byId.get(current.parentIssueId);
      if (parent === undefined || seen.has(parent.id)) {
        break;
      }
      seen.add(parent.id);
      current = parent;
      count += 1;
    }
    return count;
  };
  return [...issues].sort((left, right) => depth(left) - depth(right));
}
