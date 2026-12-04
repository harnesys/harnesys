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
  statuses: BoardStatus[];
  rules: BoardRuleRecord[];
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
}

export type IssueBoardPatch = Partial<{
  name: string;
  description: string;
  color: string;
  icon: string;
  status: IssueBoardStatus;
  archivedAt: string | null;
  departmentId: string | null;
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

export type { BoardRuleInput, BoardStatus, BoardStatusInput };
