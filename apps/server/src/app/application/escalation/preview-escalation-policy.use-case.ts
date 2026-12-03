import { ForbiddenException, Injectable } from '@harnesys/brix';
import type {
  EscalationPolicyPreviewResponse,
  EscalationPolicyPreviewStep,
} from '@harnesys/contracts';
import type { EscalationSubjectCandidate } from '../../domain/escalation/escalation.ts';
import { authorize } from '../../domain/identity/authorize.ts';
import type { Principal } from '../../domain/identity/principal.ts';
import { toEscalationPolicyPublic, toEscalationStepPublic } from './escalation-mappers.ts';
import { EscalationPolicyService } from './escalation-policy.service.ts';
import { EscalationTargetsService } from './escalation-targets.service.ts';

export interface PreviewEscalationPolicyRequest {
  principal?: Principal;
  orgId: string;
  policyId: string;
}

@Injectable()
export class PreviewEscalationPolicyUseCase {
  constructor(
    private readonly policies: EscalationPolicyService,
    private readonly targets: EscalationTargetsService,
  ) {}

  async execute(request: PreviewEscalationPolicyRequest): Promise<EscalationPolicyPreviewResponse> {
    if (
      request.principal !== undefined &&
      !authorize(request.principal, 'desk.read', { orgId: request.orgId })
    ) {
      throw new ForbiddenException('desk.read capability is required');
    }
    const policy = await this.policies.requirePolicy(request.orgId, request.policyId);
    const snapshot = await this.targets.snapshot(request.orgId);
    const subject: EscalationSubjectCandidate = {
      subjectKind: policy.event === 'approval.pending' ? 'approval' : 'issue',
      subjectId: '',
      anchorAt: new Date().toISOString(),
      owningDepartmentId: policy.departmentId,
      assigneeActorId: null,
      responsibleAgentId: null,
    };
    const steps: EscalationPolicyPreviewStep[] = policy.steps.map((step) => {
      const resolution = this.targets.resolveWithSnapshot({
        snapshot,
        target: step.target,
        action: step.action,
        subject,
      });
      return {
        step: toEscalationStepPublic(step),
        targets: this.targets.refs(resolution),
        reason: resolution.reason,
      };
    });
    return { policy: toEscalationPolicyPublic(policy), steps };
  }
}
