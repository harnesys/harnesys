import { Injectable } from '@harnesys/brix';
import { ActorDirectoryPort } from '../../domain/actor/actor-directory.port.ts';
import { AgentRegistryPort } from '../../domain/agent/agent-registry.port.ts';
import { DepartmentMembershipPort } from '../../domain/department/department-membership.port.ts';
import { DepartmentRegistryPort } from '../../domain/department/department-registry.port.ts';
import { MembershipRepository } from '../../domain/identity/membership-repository.port.ts';
import { orgRoleCapability } from '../../domain/identity/org-role-capability.ts';
import type { RuleDirectorySnapshot } from '../../domain/issue/rule-targets.ts';

@Injectable()
export class RuleDirectoryService {
  constructor(
    private readonly actors: ActorDirectoryPort,
    private readonly agents: AgentRegistryPort,
    private readonly departments: DepartmentRegistryPort,
    private readonly memberships: DepartmentMembershipPort,
    private readonly orgMemberships: MembershipRepository,
  ) {}

  async snapshot(orgId: string): Promise<RuleDirectorySnapshot> {
    const [actors, agents, departments, memberships, orgMemberships] = await Promise.all([
      this.actors.listAll(orgId),
      this.agents.list(orgId),
      this.departments.list(orgId),
      this.memberships.listByOrg(orgId),
      this.orgMemberships.listByOrg(orgId),
    ]);
    const userActorsByRef = new Map(
      actors
        .filter((actor) => actor.kind === 'user' && actor.status === 'active')
        .map((actor) => [actor.refId, actor.id]),
    );
    const ownerIds: string[] = [];
    const adminIds: string[] = [];
    for (const membership of orgMemberships) {
      const actorId = userActorsByRef.get(membership.userId);
      if (actorId === undefined) {
        continue;
      }
      if (membership.capabilities.includes(orgRoleCapability('owner'))) {
        ownerIds.push(actorId);
      }
      if (membership.capabilities.includes(orgRoleCapability('admin'))) {
        adminIds.push(actorId);
      }
    }
    return {
      actors,
      agents,
      departments,
      memberships,
      orgRoleActorIds: {
        owner: [...new Set(ownerIds)],
        admin: [...new Set(adminIds)],
      },
    };
  }
}
