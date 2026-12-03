import { UnknownBoardStatusException } from '../../domain/issue/board.error.ts';
import type { IssueBoardRecord } from '../../domain/issue/board.ts';
import { IssueBoardRepositoryPort } from '../../domain/issue/board-repository.port.ts';

export function assertStatusOnBoard(board: IssueBoardRecord, statusKey: string): void {
  const keys = board.statuses.map((status) => status.key);
  if (!keys.includes(statusKey)) {
    throw new UnknownBoardStatusException(statusKey, keys);
  }
}

export async function statusCategoryOf(
  boards: IssueBoardRepositoryPort,
  orgId: string,
  boardId: string,
  statusKey: string,
): Promise<string | undefined> {
  const board = await boards.findById(orgId, boardId);
  return board?.statuses.find((status) => status.key === statusKey)?.category;
}
