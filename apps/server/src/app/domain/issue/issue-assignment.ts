import type { ActorRef, AssignmentReason } from '@harnesys/contracts';

export type { AssignmentReason, AssignmentTarget } from '@harnesys/contracts';

export interface IssueAssignmentRecord {
  id: string;
  orgId: string;
  issueId: string;
  fromActorId: string | null;
  from: ActorRef | null;
  toActorId: string | null;
  to: ActorRef | null;
  byActorId: string | null;
  by: ActorRef | null;
  reason: AssignmentReason;
  ruleId: string | null;
  escalationEventId: string | null;
  note: string | null;
  createdAt: string;
}

export interface OpenAssignmentCount {
  actorId: string;
  count: number;
}
