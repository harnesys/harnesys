import type { ActorRecord } from '../actor/actor.ts';
import type { ActingActor, ApprovalRecord } from './approval.ts';
import type { ApprovalEligibilitySnapshot } from './approval-eligibility.ts';

export abstract class ApprovalAuthorityPort {
  abstract snapshot(orgId: string): Promise<ApprovalEligibilitySnapshot>;
  abstract canDecide(orgId: string, actor: ActorRecord, approval: ApprovalRecord): Promise<boolean>;
  abstract canDecideWith(
    snapshot: ApprovalEligibilitySnapshot,
    actor: ActorRecord,
    approval: ApprovalRecord,
  ): boolean;
  abstract eligibleActorIds(orgId: string, approval: ApprovalRecord): Promise<string[]>;
  abstract eligibleActorIdsWith(
    snapshot: ApprovalEligibilitySnapshot,
    approval: ApprovalRecord,
  ): string[];
  abstract actorOf(orgId: string, acting: ActingActor): Promise<ActorRecord | null>;
  abstract requireDecisionActor(
    orgId: string,
    acting: ActingActor,
    approval: ApprovalRecord,
  ): Promise<ActorRecord>;
}
