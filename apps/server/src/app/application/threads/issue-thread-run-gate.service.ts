import { Injectable } from '@harnesys/brix';
import { IssueBoardRepositoryPort } from '../../domain/issue/board-repository.port.ts';
import { IssueRepositoryPort } from '../../domain/issue/issue-repository.port.ts';
import { IssueThreadRunGatePort } from '../../domain/issue/issue-thread-run-gate.port.ts';
import { ThreadRepositoryPort } from '../../domain/thread/thread-repository.port.ts';

@Injectable()
export class IssueThreadRunGateService extends IssueThreadRunGatePort {
  constructor(
    private readonly threads: ThreadRepositoryPort,
    private readonly issues: IssueRepositoryPort,
    private readonly boards: IssueBoardRepositoryPort,
  ) {
    super();
  }

  async canStartRun(orgId: string, threadId: string): Promise<boolean> {
    const thread = await this.threads.findById(orgId, threadId);
    if (!thread) {
      return true;
    }
    if ((thread.archivedAt ?? null) !== null) {
      return false;
    }
    if (thread.issueId === null || thread.issueId === undefined) {
      return true;
    }
    const issue = await this.issues.findById(orgId, thread.issueId);
    if (!issue) {
      return true;
    }
    if (issue.archivedAt !== null || issue.closedAt !== null) {
      return false;
    }
    const board = await this.boards.findById(orgId, issue.boardId);
    if (!board) {
      return true;
    }
    const category = board.statuses.find((status) => status.key === issue.statusKey)?.category;
    return category !== 'finished' && category !== 'cancelled';
  }
}
