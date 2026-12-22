import type { BoardStatus, BoardStatusInput } from '@harnesys/contracts';
import type {
  BoardRuleWrite,
  IssueBoardInsert,
  IssueBoardPatch,
  IssueBoardRecord,
  SavedBoardRule,
} from './board.ts';

export abstract class IssueBoardRepositoryPort {
  abstract listByOrg(
    orgId: string,
    options?: { includeArchived?: boolean },
  ): Promise<IssueBoardRecord[]>;
  abstract findById(orgId: string, id: string): Promise<IssueBoardRecord | undefined>;
  abstract insert(rec: IssueBoardInsert): Promise<IssueBoardRecord>;
  abstract update(orgId: string, id: string, patch: IssueBoardPatch): Promise<IssueBoardRecord>;
  abstract delete(orgId: string, id: string): Promise<void>;
  abstract addStatus(orgId: string, boardId: string, input: BoardStatusInput): Promise<BoardStatus>;
  abstract updateStatus(
    orgId: string,
    boardId: string,
    key: string,
    input: BoardStatusInput,
  ): Promise<BoardStatus>;
  abstract removeStatus(orgId: string, boardId: string, key: string): Promise<void>;
  abstract reorderStatuses(orgId: string, boardId: string, order: string[]): Promise<void>;
  abstract saveRule(orgId: string, boardId: string, input: BoardRuleWrite): Promise<SavedBoardRule>;
  abstract removeRule(orgId: string, boardId: string, ruleId: string): Promise<void>;
  abstract reorderRules(orgId: string, boardId: string, order: string[]): Promise<void>;
}
