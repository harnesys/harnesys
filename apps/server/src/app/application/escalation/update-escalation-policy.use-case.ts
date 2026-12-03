import { ForbiddenException, Injectable } from '@harnesys/brix';
import type { EscalationPolicyPublic, UpdateEscalationPolicyBody } from '@harnesys/contracts';
import { authorize } from '../../domain/identity/authorize.ts';
import type { Principal } from '../../domain/identity/principal.ts';
import { toEscalationPolicyPublic } from './escalation-mappers.ts';
import { EscalationPolicyService } from './escalation-policy.service.ts';

export interface UpdateEscalationPolicyRequest {
  principal?: Principal;
  orgId: string;
  policyId: string;
  body: UpdateEscalationPolicyBody;
}

@Injectable()
export class UpdateEscalationPolicyUseCase {
  constructor(private readonly policies: EscalationPolicyService) {}

  async execute(request: UpdateEscalationPolicyRequest): Promise<EscalationPolicyPublic> {
    if (
      request.principal !== undefined &&
      !authorize(request.principal, 'org.update', { orgId: request.orgId })
    ) {
      throw new ForbiddenException('org.update capability is required');
    }
    const updated = await this.policies.update(request.orgId, request.policyId, request.body);
    return toEscalationPolicyPublic(updated);
  }
}
