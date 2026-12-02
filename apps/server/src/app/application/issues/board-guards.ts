import type { IssueBoardRecord } from '../../domain/issue/board.ts';
import type { IssueBoardRepositoryPort } from '../../domain/issue/board-repository.port.ts';
import {
  IssueBoardArchivedException,
  IssueBoardNotFoundException,
} from '../../domain/issue/issue.error.ts';

export async function loadEditableBoard(
  boards: IssueBoardRepositoryPort,
  orgId: string,
  boardId: string,
): Promise<IssueBoardRecord> {
  const board = await boards.findById(orgId, boardId);
  if (!board) {
    throw new IssueBoardNotFoundException(boardId);
  }
  if (board.status === 'archived') {
    throw new IssueBoardArchivedException(board.id);
  }
  return board;
}
