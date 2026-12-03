import type { ActorRecord } from '../../domain/actor/actor.ts';
import type { ActingActor, ApprovalRecord } from '../../domain/approval/approval.ts';
import { ApprovalAuthorityPort } from '../../domain/approval/approval-authority.port.ts';
import type { ApprovalEligibilitySnapshot } from '../../domain/approval/approval-eligibility.ts';

export const APPROVAL_TEST_ACTOR: ActorRecord = {
  id: 'actor-1',
  orgId: 'org-1',
  kind: 'user',
  refId: 'user-1',
  displayName: 'User One',
  handle: null,
  avatar: null,
  color: null,
  status: 'active',
  listed: true,
  createdAt: new Date(0).toISOString(),
  updatedAt: new Date(0).toISOString(),
};

export const APPROVAL_TEST_ACTING: ActingActor = { kind: 'user', refId: 'user-1' };

export class StubApprovalAuthority extends ApprovalAuthorityPort {
  async snapshot(): Promise<ApprovalEligibilitySnapshot> {
    return {
      actors: [APPROVAL_TEST_ACTOR],
      actorById: new Map([[APPROVAL_TEST_ACTOR.id, APPROVAL_TEST_ACTOR]]),
      agents: new Map(),
      departments: [],
      departmentMembers: [],
      agentActorIdByAgentId: new Map(),
      userActorIdByUserId: new Map([[APPROVAL_TEST_ACTOR.refId, APPROVAL_TEST_ACTOR.id]]),
      orgUpdateActorIds: new Set(),
      deskWriteActorIds: new Set(),
    };
  }

  async canDecide(): Promise<boolean> {
    return true;
  }

  canDecideWith(): boolean {
    return true;
  }

  async eligibleActorIds(): Promise<string[]> {
    return [APPROVAL_TEST_ACTOR.id];
  }

  eligibleActorIdsWith(): string[] {
    return [APPROVAL_TEST_ACTOR.id];
  }

  async actorOf(_orgId: string, acting: ActingActor): Promise<ActorRecord | null> {
    return acting.kind === 'user' && acting.refId === APPROVAL_TEST_ACTOR.refId
      ? APPROVAL_TEST_ACTOR
      : null;
  }

  async requireDecisionActor(
    orgId: string,
    acting: ActingActor,
    _approval: ApprovalRecord,
  ): Promise<ActorRecord> {
    const actor = await this.actorOf(orgId, acting);
    if (actor === null) {
      throw new Error('approval forbidden');
    }
    return actor;
  }
}
