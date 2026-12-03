import { ForbiddenException, Injectable } from '@harnesys/brix';
import { DepartmentRegistryPort } from '../../domain/department/department-registry.port.ts';
import { authorize } from '../../domain/identity/authorize.ts';
import type { Principal } from '../../domain/identity/principal.ts';
import { requireDepartment } from './department.helpers.ts';
import { DepartmentMembershipService } from './department-membership.service.ts';

export interface RemoveDepartmentMemberRequest {
  principal?: Principal;
  orgId: string;
  departmentId: string;
  actorId: string;
}

@Injectable()
export class RemoveDepartmentMemberUseCase {
  constructor(
    private readonly departments: DepartmentRegistryPort,
    private readonly memberships: DepartmentMembershipService,
  ) {}

  async execute(request: RemoveDepartmentMemberRequest): Promise<void> {
    if (
      request.principal !== undefined &&
      !authorize(request.principal, 'member.manage', { orgId: request.orgId })
    ) {
      throw new ForbiddenException('member.manage capability is required');
    }
    await requireDepartment(this.departments, request.orgId, request.departmentId);
    await this.memberships.remove({
      orgId: request.orgId,
      departmentId: request.departmentId,
      actorId: request.actorId,
    });
  }
}
