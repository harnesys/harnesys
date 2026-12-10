import type { SetBoardWatchdogUseCase } from '../escalation/board-watchdog-set.use-case.ts';
import type { AddBoardStatusUseCase } from './add-board-status.use-case.ts';
import type { CreateIssueBoardUseCase } from './create-issue-board.use-case.ts';
import type { DeleteIssueBoardUseCase } from './delete-issue-board.use-case.ts';
import type { RemoveBoardRuleUseCase } from './remove-board-rule.use-case.ts';
import type { RemoveBoardStatusUseCase } from './remove-board-status.use-case.ts';
import type { ReorderBoardStatusesUseCase } from './reorder-board-statuses.use-case.ts';
import type { SaveBoardRuleUseCase } from './save-board-rule.use-case.ts';
import type { SetIssueBoardArchiveUseCase } from './set-issue-board-archive.use-case.ts';
import type { UpdateBoardStatusUseCase } from './update-board-status.use-case.ts';
import type { UpdateIssueBoardUseCase } from './update-issue-board.use-case.ts';

export interface BoardOperationsDeps {
  createBoard: Pick<CreateIssueBoardUseCase, 'execute'>;
  updateBoard: Pick<UpdateIssueBoardUseCase, 'execute'>;
  addBoardStatus: Pick<AddBoardStatusUseCase, 'execute'>;
  updateBoardStatus: Pick<UpdateBoardStatusUseCase, 'execute'>;
  removeBoardStatus: Pick<RemoveBoardStatusUseCase, 'execute'>;
  reorderBoardStatuses: Pick<ReorderBoardStatusesUseCase, 'execute'>;
  setBoardArchive: Pick<SetIssueBoardArchiveUseCase, 'execute'>;
  deleteBoard: Pick<DeleteIssueBoardUseCase, 'execute'>;
  saveBoardRule: Pick<SaveBoardRuleUseCase, 'execute'>;
  removeBoardRule: Pick<RemoveBoardRuleUseCase, 'execute'>;
  setBoardWatchdog: Pick<SetBoardWatchdogUseCase, 'execute'>;
}
