import { ForbiddenException, Injectable } from '@harnesys/brix';
import { authorize } from '../../domain/identity/authorize.ts';
import { type Principal } from '../../domain/identity/principal.ts';
import { OrgMachineStore } from '../../domain/machine/org-machine-store.port.ts';
import { OrgNotFoundException } from '../../domain/org/org.error.ts';

export interface ActivateOrgInput {
  orgId: string;
  principal: Principal;
}

@Injectable()
export class ActivateOrgUseCase {
  constructor(private readonly store: OrgMachineStore) {}

  execute(input: ActivateOrgInput): void {
    if (!authorize(input.principal, 'org.read', { orgId: input.orgId })) {
      throw new ForbiddenException('org.read capability is required');
    }
    const entry = this.store.get(input.orgId);
    if (!entry) {
      throw new OrgNotFoundException(input.orgId);
    }
    this.store.setActive(input.orgId);
  }
}
