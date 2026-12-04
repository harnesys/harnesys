import { ForbiddenException, Injectable } from '@harnesys/brix';
import type { CreateDepartmentBody, DepartmentPublic } from '@harnesys/contracts';
import { ActorDirectoryPort } from '../../domain/actor/actor-directory.port.ts';
import { DepartmentConflictException } from '../../domain/department/department.error.ts';
import type { DepartmentRecord } from '../../domain/department/department.ts';
import { DepartmentMembershipPort } from '../../domain/department/department-membership.port.ts';
import { DepartmentRegistryPort } from '../../domain/department/department-registry.port.ts';
import { authorize } from '../../domain/identity/authorize.ts';
import type { Principal } from '../../domain/identity/principal.ts';
import {
  assertNonEmptyDepartmentName,
  assertParentAssignment,
  loadDepartmentPublic,
} from './department.helpers.ts';
import { DepartmentMembershipService } from './department-membership.service.ts';

export interface CreateDepartmentRequest {
  principal?: Principal;
  orgId: string;
  body: CreateDepartmentBody;
}

@Injectable()
export class CreateDepartmentUseCase {
  constructor(
    private readonly departments: DepartmentRegistryPort,
    private readonly membershipPort: DepartmentMembershipPort,
    private readonly memberships: DepartmentMembershipService,
    private readonly actors: ActorDirectoryPort,
  ) {}

  async execute(request: CreateDepartmentRequest): Promise<DepartmentPublic> {
    if (
      request.principal !== undefined &&
      !authorize(request.principal, 'member.manage', { orgId: request.orgId })
    ) {
      throw new ForbiddenException('member.manage capability is required');
    }
    const name = assertNonEmptyDepartmentName(request.body.name);
    const existing = await this.departments.list(request.orgId);
    if (existing.some((department) => department.name === name)) {
      throw new DepartmentConflictException('department name taken in org');
    }
    const id = crypto.randomUUID();
    assertParentAssignment(existing, id, request.body.parentId ?? null);
    const now = new Date().toISOString();
    const record: DepartmentRecord = {
      id,
      orgId: request.orgId,
      name,
      kind: request.body.kind ?? 'department',
      description: request.body.description ?? '',
      parentId: request.body.parentId ?? null,
      createdAt: now,
      updatedAt: now,
    };
    const created = await this.departments.insert(record);
    const leadActorId = request.body.leadActorId ?? null;
    if (leadActorId !== null) {
      await this.memberships.setLead(request.orgId, created.id, leadActorId);
    }
    return loadDepartmentPublic(this.membershipPort, this.actors, request.orgId, created);
  }
}
