import { ForbiddenException, Injectable } from '@harnesys/brix';
import type { DepartmentPublic, UpdateDepartmentBody } from '@harnesys/contracts';
import { ActorDirectoryPort } from '../../domain/actor/actor-directory.port.ts';
import {
  DepartmentConflictException,
  DepartmentValidationException,
} from '../../domain/department/department.error.ts';
import type { DepartmentPatch, DepartmentRecord } from '../../domain/department/department.ts';
import { DepartmentMembershipPort } from '../../domain/department/department-membership.port.ts';
import { DepartmentRegistryPort } from '../../domain/department/department-registry.port.ts';
import { authorize } from '../../domain/identity/authorize.ts';
import type { Principal } from '../../domain/identity/principal.ts';
import {
  assertParentAssignment,
  loadDepartmentPublic,
  requireDepartment,
} from './department.helpers.ts';
import { DepartmentMembershipService } from './department-membership.service.ts';

export interface UpdateDepartmentRequest {
  principal?: Principal;
  orgId: string;
  departmentId: string;
  body: UpdateDepartmentBody;
}

@Injectable()
export class UpdateDepartmentUseCase {
  constructor(
    private readonly departments: DepartmentRegistryPort,
    private readonly membershipPort: DepartmentMembershipPort,
    private readonly memberships: DepartmentMembershipService,
    private readonly actors: ActorDirectoryPort,
  ) {}

  async execute(request: UpdateDepartmentRequest): Promise<DepartmentPublic> {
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
    const all = await this.departments.list(request.orgId);
    const patch = await this.buildPatch(request, all);
    const leadActorId = request.body.leadActorId;
    const updated =
      Object.keys(patch).length === 0
        ? department
        : await this.departments.update(request.orgId, request.departmentId, patch);
    if (leadActorId !== undefined) {
      await this.memberships.setLead(request.orgId, request.departmentId, leadActorId);
    }
    return loadDepartmentPublic(this.membershipPort, this.actors, request.orgId, updated);
  }

  private async buildPatch(
    request: UpdateDepartmentRequest,
    all: readonly DepartmentRecord[],
  ): Promise<DepartmentPatch> {
    const patch: DepartmentPatch = {};
    const { body } = request;
    if (body.name !== undefined) {
      const name = body.name.trim();
      if (!name) {
        throw new DepartmentValidationException('department name cannot be empty');
      }
      if (all.some((row) => row.name === name && row.id !== request.departmentId)) {
        throw new DepartmentConflictException('department name taken in org');
      }
      patch.name = name;
    }
    if (body.kind !== undefined) {
      patch.kind = body.kind;
    }
    if (body.description !== undefined) {
      patch.description = body.description;
    }
    if (body.parentId !== undefined) {
      assertParentAssignment(all, request.departmentId, body.parentId);
      patch.parentId = body.parentId;
    }
    return patch;
  }
}
