import { Inject, Injectable, Logger } from '@harnesys/brix';
import type { ActorRecord } from '../../domain/actor/actor.ts';
import { ApprovalAuthorityPort } from '../../domain/approval/approval-authority.port.ts';
import {
  type ApprovalEligibilitySnapshot,
  agentChainOf,
  isActivePerson,
} from '../../domain/approval/approval-eligibility.ts';
import { MembershipRepository } from '../../domain/identity/membership-repository.port.ts';
import { UserRepository } from '../../domain/identity/user-repository.port.ts';
import { RunLifecycleReaderPort } from '../../domain/thread/run-lifecycle-reader.port.ts';

export interface ApprovalTargetInput {
  runId: string;
  agentId: string;
}

@Injectable()
export class ApprovalTargetResolver {
  private readonly log: Logger;

  constructor(
    private readonly authority: ApprovalAuthorityPort,
    private readonly runs: RunLifecycleReaderPort,
    private readonly users: UserRepository,
    private readonly orgMemberships: MembershipRepository,
    @Inject(Logger) logger: Logger,
  ) {
    this.log = logger.child('approval-target');
  }

  async resolve(orgId: string, input: ApprovalTargetInput): Promise<string | null> {
    const [snapshot, run] = await Promise.all([
      this.authority.snapshot(orgId),
      this.runs.findAttribution(orgId, input.runId),
    ]);
    const starter = starterOf(snapshot.actorById, snapshot.userActorIdByUserId, run);
    if (starter !== null) {
      return starter;
    }
    const agent = snapshot.agents.get(input.agentId);
    const owner =
      agent?.ownerActorId === null || agent?.ownerActorId === undefined
        ? null
        : (snapshot.actorById.get(agent.ownerActorId) ?? null);
    if (isActivePerson(owner)) {
      return owner.id;
    }
    const chain = agentChainOf(snapshot, input.agentId);
    if (isActivePerson(chain?.resolved)) {
      return chain.resolved.id;
    }
    const oldestOwner = await this.oldestWithCapability(orgId, snapshot, 'org.delete');
    if (oldestOwner !== null) {
      return oldestOwner;
    }
    const oldestWriter = await this.oldestWithCapability(orgId, snapshot, 'desk.write');
    if (oldestWriter !== null) {
      return oldestWriter;
    }
    this.log.warn(
      { orgId, runId: input.runId, agentId: input.agentId },
      'no eligible human approver: no active run starter, agent owner, accountable lead, org owner, or desk.write holder; approval target stays NULL',
    );
    return null;
  }

  private async oldestWithCapability(
    orgId: string,
    snapshot: ApprovalEligibilitySnapshot,
    capability: 'org.delete' | 'desk.write',
  ): Promise<string | null> {
    const candidates: Array<{ userId: string; createdAt: string }> = [];
    for (const membership of await this.orgMemberships.listByOrg(orgId)) {
      if (!membership.capabilities.includes(capability)) {
        continue;
      }
      const user = await this.users.findById(membership.userId);
      if (user !== null) {
        candidates.push({ userId: user.id, createdAt: user.createdAt });
      }
    }
    candidates.sort(
      (left, right) =>
        left.createdAt.localeCompare(right.createdAt) || left.userId.localeCompare(right.userId),
    );
    for (const candidate of candidates) {
      const actorId = snapshot.userActorIdByUserId.get(candidate.userId);
      const actor = actorId === undefined ? undefined : snapshot.actorById.get(actorId);
      if (isActivePerson(actor)) {
        return actor.id;
      }
    }
    return null;
  }
}

function starterOf(
  actorById: Map<string, ActorRecord>,
  userActorIdByUserId: Map<string, string>,
  run: { startedByUserId: string | null } | null,
): string | null {
  if (run === null || run.startedByUserId === null) {
    return null;
  }
  const actorId = userActorIdByUserId.get(run.startedByUserId);
  const actor = actorId === undefined ? undefined : actorById.get(actorId);
  return isActivePerson(actor) ? actor.id : null;
}
