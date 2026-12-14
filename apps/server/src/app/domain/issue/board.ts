import type {
  BoardRuleInput,
  BoardStatus,
  BoardStatusInput,
  IssueBoardStatus,
  RuleAction,
  RuleCondition,
  RuleGuard,
  RuleTrigger,
} from '@harnesys/contracts';

export type BoardStatusRecord = BoardStatus & {
  maxRunsPerStatus?: number | null;
  maxConcurrentRuns?: number | null;
};

export interface IssueBoardRecord {
  id: string;
  orgId: string;
  name: string;
  description: string;
  color: string;
  icon: string;
  status: IssueBoardStatus;
  departmentId?: string | null;
  archivedAt: string | null;
  createdAt: string;
  updatedAt: string;
  statuses: BoardStatusRecord[];
  rules: BoardRuleRecord[];
  maxRunsPerStatus?: number;
  maxConcurrentRuns?: number | null;
}

export interface IssueBoardInsert {
  id: string;
  orgId: string;
  name: string;
  description: string;
  color: string;
  icon: string;
  status: IssueBoardStatus;
  departmentId?: string | null;
  archivedAt: string | null;
  createdAt: string;
  updatedAt: string;
  statuses: BoardStatus[];
  maxRunsPerStatus?: number;
  maxConcurrentRuns?: number | null;
}

export type IssueBoardPatch = Partial<{
  name: string;
  description: string;
  color: string;
  icon: string;
  status: IssueBoardStatus;
  archivedAt: string | null;
  departmentId: string | null;
  maxRunsPerStatus: number | null;
  maxConcurrentRuns: number | null;
  updatedAt: string;
}>;

export interface BoardRuleRecord {
  id: string;
  name?: string;
  trigger: RuleTrigger;
  conditions: RuleCondition[];
  guards: RuleGuard[];
  actions: RuleAction[];
  position: number;
  enabled: boolean;
  createdByUserId: string | null;
  createdByActorId: string | null;
  createdAt: string;
}

export interface BoardRuleWrite extends BoardRuleInput {
  id?: string;
  createdByUserId?: string | null;
  createdByActorId?: string | null;
}

export interface SavedBoardRule {
  rule: BoardRuleRecord;
  board: IssueBoardRecord;
}

export type { BoardRuleInput, BoardStatus, BoardStatusInput };
