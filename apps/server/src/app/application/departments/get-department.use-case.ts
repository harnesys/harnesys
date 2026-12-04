import { ForbiddenException, Injectable } from '@harnesys/brix';
import type { DepartmentPublic } from '@harnesys/contracts';
import { ActorDirectoryPort } from '../../domain/actor/actor-directory.port.ts';
import { DepartmentMembershipPort } from '../../domain/department/department-membership.port.ts';
import { DepartmentRegistryPort } from '../../domain/department/department-registry.port.ts';
import { authorize } from '../../domain/identity/authorize.ts';
import type { Principal } from '../../domain/identity/principal.ts';
import { loadDepartmentPublic, requireDepartment } from './department.helpers.ts';

export interface GetDepartmentRequest {
  principal?: Principal;
  orgId: string;
  departmentId: string;
}

@Injectable()
export class GetDepartmentUseCase {
  constructor(
    private readonly departments: DepartmentRegistryPort,
    private readonly memberships: DepartmentMembershipPort,
    private readonly actors: ActorDirectoryPort,
  ) {}

  async execute(request: GetDepartmentRequest): Promise<DepartmentPublic> {
    if (
      request.principal !== undefined &&
      !authorize(request.principal, 'desk.read', { orgId: request.orgId })
    ) {
      throw new ForbiddenException('desk.read capability is required');
    }
    const department = await requireDepartment(
      this.departments,
      request.orgId,
      request.departmentId,
    );
    return loadDepartmentPublic(this.memberships, this.actors, request.orgId, department);
  }
}
