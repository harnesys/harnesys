import { ForbiddenException, Injectable } from '@harnesys/brix';
import { authorize } from '../../domain/identity/authorize.ts';
import type { Principal } from '../../domain/identity/principal.ts';
import { EscalationPolicyService } from './escalation-policy.service.ts';

export interface DeleteEscalationPolicyRequest {
  principal?: Principal;
  orgId: string;
  policyId: string;
}

@Injectable()
export class DeleteEscalationPolicyUseCase {
  constructor(private readonly policies: EscalationPolicyService) {}

  async execute(request: DeleteEscalationPolicyRequest): Promise<void> {
    if (
      request.principal !== undefined &&
      !authorize(request.principal, 'org.update', { orgId: request.orgId })
    ) {
      throw new ForbiddenException('org.update capability is required');
    }
    await this.policies.delete(request.orgId, request.policyId);
  }
}
