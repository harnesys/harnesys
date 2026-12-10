import { HttpException } from '@harnesys/brix';
import type { WorkerOrgOperation } from '@harnesys/contracts';
import type { BoardOperationsDeps } from '../issues/board-operations.deps.ts';

export const BOARD_WRITE_KINDS: ReadonlySet<string> = new Set([
  'issue.createBoard',
  'issue.updateBoard',
  'issue.deleteBoard',
  'issue.addBoardStatus',
  'issue.updateBoardStatus',
  'issue.removeBoardStatus',
  'issue.reorderBoardStatuses',
  'issue.archiveBoard',
  'issue.saveBoardRule',
  'issue.deleteBoardRule',
  'issue.setBoardWatchdog',
]);

export async function dispatchWorkerBoardOperation(
  orgId: string,
  operation: WorkerOrgOperation,
  issues: BoardOperationsDeps,
): Promise<unknown> {
  switch (operation.kind) {
    case 'issue.createBoard':
      return issues.createBoard.execute({ orgId, body: operation.body });
    case 'issue.updateBoard':
      return issues.updateBoard.execute({
        orgId,
        boardId: operation.boardId,
        body: operation.body,
      });
    case 'issue.addBoardStatus':
      return issues.addBoardStatus.execute({
        orgId,
        boardId: operation.boardId,
        input: operation.body,
      });
    case 'issue.updateBoardStatus':
      return issues.updateBoardStatus.execute({
        orgId,
        boardId: operation.boardId,
        statusKey: operation.statusKey,
        input: operation.body,
      });
    case 'issue.removeBoardStatus':
      return issues.removeBoardStatus.execute({
        orgId,
        boardId: operation.boardId,
        statusKey: operation.statusKey,
      });
    case 'issue.reorderBoardStatuses':
      return issues.reorderBoardStatuses.execute({
        orgId,
        boardId: operation.boardId,
        order: operation.order,
      });
    case 'issue.archiveBoard':
      return issues.setBoardArchive.execute({
        orgId,
        boardId: operation.boardId,
        archived: operation.archived,
      });
    case 'issue.deleteBoard':
      return issues.deleteBoard.execute({ orgId, boardId: operation.boardId });
    case 'issue.saveBoardRule':
      return issues.saveBoardRule.execute({
        orgId,
        boardId: operation.boardId,
        ...(operation.ruleId !== undefined ? { ruleId: operation.ruleId } : {}),
        input: operation.body,
      });
    case 'issue.deleteBoardRule':
      return issues.removeBoardRule.execute({
        orgId,
        boardId: operation.boardId,
        ruleId: operation.ruleId,
      });
    case 'issue.setBoardWatchdog':
      return issues.setBoardWatchdog.execute({
        orgId,
        boardId: operation.boardId,
        ...(operation.policyId !== undefined ? { policyId: operation.policyId } : {}),
        body: operation.body,
      });
    default:
      throw new HttpException(400, 'ORG_OPERATION_UNKNOWN', 'unsupported operation');
  }
}
