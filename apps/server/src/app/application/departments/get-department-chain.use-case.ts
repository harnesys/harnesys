import { ForbiddenException, Injectable } from '@harnesys/brix';
import type { DepartmentChainMode, DepartmentChainResponse } from '@harnesys/contracts';
import { toActorRef } from '../../domain/actor/actor.ts';
import { ActorDirectoryPort } from '../../domain/actor/actor-directory.port.ts';
import { resolveDepartmentChain } from '../../domain/department/department-chain.ts';
import { DepartmentMembershipPort } from '../../domain/department/department-membership.port.ts';
import { DepartmentRegistryPort } from '../../domain/department/department-registry.port.ts';
import { authorize } from '../../domain/identity/authorize.ts';
import type { Principal } from '../../domain/identity/principal.ts';
import { requireDepartment } from './department.helpers.ts';

export interface GetDepartmentChainRequest {
  principal?: Principal;
  orgId: string;
  departmentId: string;
  mode: DepartmentChainMode;
}

@Injectable()
export class GetDepartmentChainUseCase {
  constructor(
    private readonly departments: DepartmentRegistryPort,
    private readonly memberships: DepartmentMembershipPort,
    private readonly actors: ActorDirectoryPort,
  ) {}

  async execute(request: GetDepartmentChainRequest): Promise<DepartmentChainResponse> {
    if (
      request.principal !== undefined &&
      !authorize(request.principal, 'desk.read', { orgId: request.orgId })
    ) {
      throw new ForbiddenException('desk.read capability is required');
    }
    await requireDepartment(this.departments, request.orgId, request.departmentId);
    const [departments, memberships, actors] = await Promise.all([
      this.departments.list(request.orgId),
      this.memberships.listByOrg(request.orgId),
      this.actors.listAll(request.orgId),
    ]);
    const chain = resolveDepartmentChain({
      departments,
      memberships,
      actors,
      startDepartmentId: request.departmentId,
      mode: request.mode,
    });
    return {
      departmentId: chain.departmentId,
      mode: chain.mode,
      steps: chain.steps.map((step) => ({
        unit: step.unit,
        lead: step.lead === null ? null : toActorRef(step.lead),
        deputy: step.deputy === null ? null : toActorRef(step.deputy),
        status: step.status,
      })),
      resolved: chain.resolved === null ? null : toActorRef(chain.resolved),
      issues: chain.issues,
    };
  }
}
