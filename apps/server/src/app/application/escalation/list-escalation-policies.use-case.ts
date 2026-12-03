import { ForbiddenException, Injectable } from '@harnesys/brix';
import type { ListEscalationPoliciesResponse } from '@harnesys/contracts';
import { authorize } from '../../domain/identity/authorize.ts';
import type { Principal } from '../../domain/identity/principal.ts';
import { toEscalationPolicyPublic } from './escalation-mappers.ts';
import { EscalationPolicyService } from './escalation-policy.service.ts';

export interface ListEscalationPoliciesRequest {
  principal?: Principal;
  orgId: string;
}

@Injectable()
export class ListEscalationPoliciesUseCase {
  constructor(private readonly policies: EscalationPolicyService) {}

  async execute(request: ListEscalationPoliciesRequest): Promise<ListEscalationPoliciesResponse> {
    if (
      request.principal !== undefined &&
      !authorize(request.principal, 'desk.read', { orgId: request.orgId })
    ) {
      throw new ForbiddenException('desk.read capability is required');
    }
    const records = await this.policies.listWithDefaults(request.orgId);
    return { items: records.map(toEscalationPolicyPublic) };
  }
}
