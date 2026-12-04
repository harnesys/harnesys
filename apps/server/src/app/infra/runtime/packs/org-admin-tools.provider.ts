import { Injectable } from '@harnesys/brix';
import { CollaborationActorResolver } from '../../../application/actors/collaboration-actor.resolver.ts';
import { DepartmentMembershipService } from '../../../application/departments/department-membership.service.ts';
import { ActorDirectoryPort } from '../../../domain/actor/actor-directory.port.ts';
import { AgentRegistryPort } from '../../../domain/agent/agent-registry.port.ts';
import { OrgAdminPackPort } from './org-admin.port.ts';
import { OrgAdminUseCases } from './org-admin.use-cases.ts';
import { setOrgAdminToolsDeps } from './org-admin-tools.holder.ts';

@Injectable()
export class OrgAdminToolsProvider {
  constructor(
    useCases: OrgAdminUseCases,
    actors: ActorDirectoryPort,
    agents: AgentRegistryPort,
    memberships: DepartmentMembershipService,
    actingActors: CollaborationActorResolver,
  ) {
    setOrgAdminToolsDeps(new OrgAdminPackPort(useCases, actors, agents, memberships, actingActors));
  }
}
