import { ForbiddenException, Injectable } from '@harnesys/brix';
import type { ListDepartmentsResponse } from '@harnesys/contracts';
import { ActorDirectoryPort } from '../../domain/actor/actor-directory.port.ts';
import { DepartmentMembershipPort } from '../../domain/department/department-membership.port.ts';
import { DepartmentRegistryPort } from '../../domain/department/department-registry.port.ts';
import { authorize } from '../../domain/identity/authorize.ts';
import type { Principal } from '../../domain/identity/principal.ts';
import { actorMapById, membersByDepartment, toDepartmentPublic } from './department.helpers.ts';

export interface ListDepartmentsRequest {
  principal?: Principal;
  orgId: string;
}

@Injectable()
export class ListDepartmentsUseCase {
  constructor(
    private readonly departments: DepartmentRegistryPort,
    private readonly memberships: DepartmentMembershipPort,
    private readonly actors: ActorDirectoryPort,
  ) {}

  async execute(request: ListDepartmentsRequest): Promise<ListDepartmentsResponse> {
    if (
      request.principal !== undefined &&
      !authorize(request.principal, 'desk.read', { orgId: request.orgId })
    ) {
      throw new ForbiddenException('desk.read capability is required');
    }
    const [departments, memberships, actors] = await Promise.all([
      this.departments.list(request.orgId),
      this.memberships.listByOrg(request.orgId),
      this.actors.listAll(request.orgId),
    ]);
    const byDepartment = membersByDepartment(memberships);
    const actorMap = actorMapById(actors);
    return {
      items: departments.map((department) =>
        toDepartmentPublic(department, byDepartment.get(department.id) ?? [], actorMap),
      ),
    };
  }
}
