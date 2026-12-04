import { ForbiddenException, Injectable } from '@harnesys/brix';
import type { ActorUnitRole, EscalationEventKind } from '@harnesys/contracts';
import { ActorDirectoryPort } from '../../domain/actor/actor-directory.port.ts';
import { AgentRegistryPort } from '../../domain/agent/agent-registry.port.ts';
import { EscalationPolicyRepositoryPort } from '../../domain/escalation/escalation.port.ts';
import { authorize } from '../../domain/identity/authorize.ts';
import type { Principal } from '../../domain/identity/principal.ts';
import { IssueAssignmentPort } from '../../domain/issue/issue-assignment.port.ts';
import { ThreadMemberRepositoryPort } from '../../domain/thread/thread-member-repository.port.ts';
import { ThreadRepositoryPort } from '../../domain/thread/thread-repository.port.ts';

export interface DepartureUnitRef {
  id: string;
  name: string;
  role: ActorUnitRole;
  isPrimary: boolean;
}

export interface DepartureAgentRef {
  id: string;
  name: string;
}

export interface DepartureEscalationStepRef {
  policyId: string;
  policyName: string;
  event: EscalationEventKind;
  position: number;
  enabled: boolean;
}

export interface DepartureImpact {
  actorId: string | null;
  units: DepartureUnitRef[];
  openAssignments: number;
  ownedAgents: DepartureAgentRef[];
  chatThreads: number;
  ownedChatThreads: number;
  escalationSteps: DepartureEscalationStepRef[];
}

export interface DepartureImpactRequest {
  principal?: Principal;
  orgId: string;
  userId: string;
}

@Injectable()
export class MemberDepartureImpactUseCase {
  constructor(
    private readonly actors: ActorDirectoryPort,
    private readonly assignments: IssueAssignmentPort,
    private readonly agents: AgentRegistryPort,
    private readonly threads: ThreadRepositoryPort,
    private readonly threadMembers: ThreadMemberRepositoryPort,
    private readonly policies: EscalationPolicyRepositoryPort,
  ) {}

  async execute(request: DepartureImpactRequest): Promise<DepartureImpact> {
    if (
      request.principal !== undefined &&
      !authorize(request.principal, 'member.manage', { orgId: request.orgId })
    ) {
      throw new ForbiddenException('member.manage capability is required');
    }
    return await this.compute(request.orgId, request.userId);
  }

  async compute(orgId: string, userId: string): Promise<DepartureImpact> {
    const actor = await this.actors.findByRef(orgId, 'user', userId);
    if (actor === null) {
      return {
        actorId: null,
        units: [],
        openAssignments: 0,
        ownedAgents: [],
        chatThreads: 0,
        ownedChatThreads: 0,
        escalationSteps: [],
      };
    }
    const [units, assignmentCounts, agentRows, policies, threadIds] = await Promise.all([
      this.actors.listUnitsByActorIds(orgId, [actor.id]),
      this.assignments.countOpenAssignments(orgId, [actor.id]),
      this.agents.list(orgId),
      this.policies.list(orgId),
      this.threadMembers.listThreadIdsByActor(orgId, actor.id),
    ]);
    const chats = await this.listDepartedChats(orgId, actor.id, threadIds);
    return {
      actorId: actor.id,
      units: units.map((unit) => ({
        id: unit.unitId,
        name: unit.unitName,
        role: unit.role,
        isPrimary: unit.isPrimary,
      })),
      openAssignments: assignmentCounts[0]?.count ?? 0,
      ownedAgents: agentRows
        .filter((agent) => agent.ownerActorId === actor.id)
        .map((agent) => ({ id: agent.id, name: agent.name })),
      chatThreads: chats.total,
      ownedChatThreads: chats.owned,
      escalationSteps: policies.flatMap((policy) =>
        policy.steps
          .filter((step) => step.target.kind === 'actor' && step.target.actorId === actor.id)
          .map((step) => ({
            policyId: policy.id,
            policyName: policy.name,
            event: policy.event,
            position: step.position,
            enabled: policy.enabled,
          })),
      ),
    };
  }

  private async listDepartedChats(
    orgId: string,
    actorId: string,
    threadIds: readonly string[],
  ): Promise<{ total: number; owned: number }> {
    let total = 0;
    let owned = 0;
    for (const threadId of threadIds) {
      const thread = await this.threads.findById(orgId, threadId);
      if (thread === undefined || !departureCleansKind(thread.kind)) {
        continue;
      }
      const membership = await this.threadMembers.find(orgId, threadId, actorId);
      if (membership === undefined) {
        continue;
      }
      total += 1;
      if (membership.role === 'owner') {
        owned += 1;
      }
    }
    return { total, owned };
  }
}

function departureCleansKind(kind: string): boolean {
  return kind === 'chat' || kind === 'group';
}
