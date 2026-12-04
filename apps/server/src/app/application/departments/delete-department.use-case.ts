import { ForbiddenException, Injectable } from '@harnesys/brix';
import { DepartmentHasChildrenException } from '../../domain/department/department.error.ts';
import { DepartmentRegistryPort } from '../../domain/department/department-registry.port.ts';
import { authorize } from '../../domain/identity/authorize.ts';
import type { Principal } from '../../domain/identity/principal.ts';
import { requireDepartment } from './department.helpers.ts';

export interface DeleteDepartmentRequest {
  principal?: Principal;
  orgId: string;
  departmentId: string;
}

@Injectable()
export class DeleteDepartmentUseCase {
  constructor(private readonly departments: DepartmentRegistryPort) {}

  async execute(request: DeleteDepartmentRequest): Promise<void> {
    if (
      request.principal !== undefined &&
      !authorize(request.principal, 'member.manage', { orgId: request.orgId })
    ) {
      throw new ForbiddenException('member.manage capability is required');
    }
    await requireDepartment(this.departments, request.orgId, request.departmentId);
    const children = (await this.departments.list(request.orgId)).filter(
      (department) => department.parentId === request.departmentId,
    );
    if (children.length > 0) {
      throw new DepartmentHasChildrenException(request.departmentId, children.length);
    }
    await this.departments.delete(request.orgId, request.departmentId);
  }
}
