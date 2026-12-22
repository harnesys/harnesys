import { Injectable } from '@harnesys/brix';
import type { BoardStatus, ListIssueBoardsResponse } from '@harnesys/contracts';
import { IssueBoardRepositoryPort } from '../../domain/issue/board-repository.port.ts';
import {
  type IssueBoardStatusAttemptsRow,
  IssueExecutionJournalPort,
} from '../../domain/issue/issue-execution-journal.port.ts';
import { toBoardPublic } from './issue-mappers.ts';

type BoardStatusWithAttempts = BoardStatus & { attempts: number };

@Injectable()
export class ListIssueBoardsUseCase {
  constructor(
    private readonly boards: IssueBoardRepositoryPort,
    private readonly journal: IssueExecutionJournalPort,
  ) {}

  async execute(
    orgId: string,
    options?: { includeArchived?: boolean },
  ): Promise<ListIssueBoardsResponse> {
    const boards = await this.boards.listByOrg(orgId, options);
    const attempts = await this.journal.listBoardStatusAttempts(orgId);
    const byBoard = attemptsByBoard(attempts);
    return {
      items: boards.map((board) => {
        const counts = byBoard.get(board.id);
        const boardPublic = toBoardPublic(board);
        return {
          ...boardPublic,
          statuses: boardPublic.statuses.map((status) =>
            withAttempts(status, counts?.get(status.key) ?? 0),
          ),
        };
      }),
    };
  }
}

function withAttempts(status: BoardStatus, attempts: number): BoardStatusWithAttempts {
  return { ...status, attempts };
}

function attemptsByBoard(rows: IssueBoardStatusAttemptsRow[]): Map<string, Map<string, number>> {
  const byBoard = new Map<string, Map<string, number>>();
  for (const row of rows) {
    let byStatus = byBoard.get(row.boardId);
    if (byStatus === undefined) {
      byStatus = new Map<string, number>();
      byBoard.set(row.boardId, byStatus);
    }
    byStatus.set(row.statusKey, row.attempts);
  }
  return byBoard;
}
