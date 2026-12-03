import { ForbiddenException, Injectable } from '@harnesys/brix';
import type { DepartmentPublic, UpdateDepartmentMemberBody } from '@harnesys/contracts';
import { ActorDirectoryPort } from '../../domain/actor/actor-directory.port.ts';
import { DepartmentMembershipPort } from '../../domain/department/department-membership.port.ts';
import { DepartmentRegistryPort } from '../../domain/department/department-registry.port.ts';
import { authorize } from '../../domain/identity/authorize.ts';
import type { Principal } from '../../domain/identity/principal.ts';
import { loadDepartmentPublic, requireDepartment } from './department.helpers.ts';
import { DepartmentMembershipService } from './department-membership.service.ts';

export interface UpdateDepartmentMemberRequest {
  principal?: Principal;
  orgId: string;
  departmentId: string;
  actorId: string;
  body: UpdateDepartmentMemberBody;
}

@Injectable()
export class UpdateDepartmentMemberUseCase {
  constructor(
    private readonly departments: DepartmentRegistryPort,
    private readonly membershipPort: DepartmentMembershipPort,
    private readonly memberships: DepartmentMembershipService,
    private readonly actors: ActorDirectoryPort,
  ) {}

  async execute(request: UpdateDepartmentMemberRequest): Promise<DepartmentPublic> {
    if (
      request.principal !== undefined &&
      !authorize(request.principal, 'member.manage', { orgId: request.orgId })
    ) {
      throw new ForbiddenException('member.manage capability is required');
    }
    const department = await requireDepartment(
      this.departments,
      request.orgId,
      request.departmentId,
    );
    await this.memberships.update({
      orgId: request.orgId,
      departmentId: request.departmentId,
      actorId: request.actorId,
      ...(request.body.role !== undefined ? { role: request.body.role } : {}),
      ...(request.body.isPrimary !== undefined ? { isPrimary: request.body.isPrimary } : {}),
    });
    return loadDepartmentPublic(this.membershipPort, this.actors, request.orgId, department);
  }
}
