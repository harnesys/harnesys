import { ForbiddenException, Injectable } from '@harnesys/brix';
import type { CreateEscalationPolicyBody, EscalationPolicyPublic } from '@harnesys/contracts';
import { authorize } from '../../domain/identity/authorize.ts';
import type { Principal } from '../../domain/identity/principal.ts';
import { toEscalationPolicyPublic } from './escalation-mappers.ts';
import { EscalationPolicyService } from './escalation-policy.service.ts';

export interface CreateEscalationPolicyRequest {
  principal?: Principal;
  orgId: string;
  body: CreateEscalationPolicyBody;
}

@Injectable()
export class CreateEscalationPolicyUseCase {
  constructor(private readonly policies: EscalationPolicyService) {}

  async execute(request: CreateEscalationPolicyRequest): Promise<EscalationPolicyPublic> {
    if (
      request.principal !== undefined &&
      !authorize(request.principal, 'org.update', { orgId: request.orgId })
    ) {
      throw new ForbiddenException('org.update capability is required');
    }
    const created = await this.policies.create(request.orgId, request.body);
    return toEscalationPolicyPublic(created);
  }
}
