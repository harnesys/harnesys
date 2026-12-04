import { Injectable } from '@harnesys/brix';
import { ActorDirectoryPort } from '../../domain/actor/actor-directory.port.ts';
import { AgentRegistryPort } from '../../domain/agent/agent-registry.port.ts';
import { DepartmentMembershipPort } from '../../domain/department/department-membership.port.ts';
import { DepartmentRegistryPort } from '../../domain/department/department-registry.port.ts';
import type { EscalationDirectorySnapshot } from '../../domain/escalation/escalation-target-resolver.ts';
import { MembershipRepository } from '../../domain/identity/membership-repository.port.ts';
import { orgRoleCapability } from '../../domain/identity/org-role-capability.ts';

@Injectable()
export class EscalationDirectoryService {
  constructor(
    private readonly actors: ActorDirectoryPort,
    private readonly departments: DepartmentRegistryPort,
    private readonly memberships: DepartmentMembershipPort,
    private readonly agents: AgentRegistryPort,
    private readonly orgMemberships: MembershipRepository,
  ) {}

  async snapshot(orgId: string): Promise<EscalationDirectorySnapshot> {
    const [departments, memberships, agents, orgMemberships] = await Promise.all([
      this.departments.list(orgId),
      this.memberships.listByOrg(orgId),
      this.agents.list(orgId),
      this.orgMemberships.listByOrg(orgId),
    ]);
    const ownerIds: string[] = [];
    const adminIds: string[] = [];
    for (const membership of orgMemberships) {
      if (
        !membership.capabilities.includes(orgRoleCapability('owner')) &&
        !membership.capabilities.includes(orgRoleCapability('admin'))
      ) {
        continue;
      }
      const actor = await this.actors.findByRef(orgId, 'user', membership.userId);
      if (actor === null || actor.status !== 'active') {
        continue;
      }
      if (membership.capabilities.includes(orgRoleCapability('owner'))) {
        ownerIds.push(actor.id);
      }
      if (membership.capabilities.includes(orgRoleCapability('admin'))) {
        adminIds.push(actor.id);
      }
    }
    return {
      actors: await this.actors.listAll(orgId),
      departments,
      memberships,
      agents,
      orgRoleActorIds: {
        owner: [...new Set(ownerIds)],
        admin: [...new Set(adminIds)],
      },
    };
  }
}
