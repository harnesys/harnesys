import { BusinessRuleException, ForbiddenException, Injectable } from '@harnesys/brix';
import type {
  EscalationActionKind,
  EscalationAdvancePreview,
  EscalationEventKind,
  EscalationIssuePreview,
  EscalationPolicyPreviewResponse,
  EscalationPolicyPreviewStep,
  EscalationPolicyPreviewStepStatus,
  EscalationTarget,
  EscalationTargetKind,
} from '@harnesys/contracts';
import type {
  EscalationPolicyRecord,
  EscalationStepRecord,
  EscalationSubjectCandidate,
} from '../../domain/escalation/escalation.ts';
import type { EscalationTargetResolution } from '../../domain/escalation/escalation-target-resolver.ts';
import { authorize } from '../../domain/identity/authorize.ts';
import type { Principal } from '../../domain/identity/principal.ts';
import { EscalationIssueContextService } from './escalation-issue-context.service.ts';
import {
  toEscalationPolicyPublic,
  toEscalationPolicySummary,
  toEscalationStepPublic,
} from './escalation-mappers.ts';
import { EscalationPolicyService } from './escalation-policy.service.ts';
import { EscalationTargetsService } from './escalation-targets.service.ts';

export interface PreviewEscalationPolicyRequest {
  principal?: Principal;
  orgId: string;
  policyId: string;
  issueId?: string;
}

@Injectable()
export class PreviewEscalationPolicyUseCase {
  constructor(
    private readonly policies: EscalationPolicyService,
    private readonly targets: EscalationTargetsService,
    private readonly issueContext: EscalationIssueContextService,
  ) {}

  async execute(request: PreviewEscalationPolicyRequest): Promise<EscalationPolicyPreviewResponse> {
    if (
      request.principal !== undefined &&
      !authorize(request.principal, 'desk.read', { orgId: request.orgId })
    ) {
      throw new ForbiddenException('desk.read capability is required');
    }
    const policy = await this.policies.requirePolicy(request.orgId, request.policyId);
    if (request.issueId !== undefined && policy.event === 'approval.pending') {
      throw new BusinessRuleException(
        'approval.pending policies cannot preview against an issue; omit issueId because approvals have no assignee or board unit',
        { policyId: policy.id, event: policy.event, issueId: request.issueId },
      );
    }
    const candidate =
      request.issueId === undefined
        ? null
        : await this.issueContext.previewCandidate({
            orgId: request.orgId,
            issueId: request.issueId,
          });
    const subject = candidate ?? syntheticSubject(policy.event, policy.departmentId);
    const snapshot = await this.targets.snapshot(request.orgId);
    const steps: EscalationPolicyPreviewStep[] = policy.steps.map((step) => {
      const previewStep = toEscalationStepPublic(step);
      if (candidate === null && needsIssueSubject(step.target)) {
        return {
          step: previewStep,
          targets: [],
          status: 'subject-required',
          reason: subjectRequiredReason(policy.event, step.target.kind),
        };
      }
      const resolution = this.targets.resolveWithSnapshot({
        snapshot,
        target: step.target,
        action: step.action,
        subject,
      });
      return {
        step: previewStep,
        targets: this.targets.refs(resolution),
        status: statusOf(step.action.kind, resolution),
        reason: resolution.reason,
      };
    });
    return {
      policy: toEscalationPolicyPublic(policy),
      subject: candidate === null ? null : { kind: 'issue', id: candidate.subjectId },
      steps,
    };
  }
}

function syntheticSubject(
  event: EscalationEventKind,
  departmentId: string | null,
): EscalationSubjectCandidate {
  return {
    subjectKind: event === 'approval.pending' ? 'approval' : 'issue',
    subjectId: '',
    anchorAt: new Date().toISOString(),
    owningDepartmentId: departmentId,
    assigneeActorId: null,
    responsibleAgentId: null,
  };
}

function needsIssueSubject(target: EscalationTarget): boolean {
  switch (target.kind) {
    case 'assignee':
    case 'assignee-department-lead':
    case 'subject-lead':
      return true;
    case 'lead-chain':
      return target.departmentId === null || target.departmentId === undefined;
    default:
      return false;
  }
}

function statusOf(
  actionKind: EscalationActionKind,
  resolution: EscalationTargetResolution,
): EscalationPolicyPreviewStepStatus {
  if (actionKind === 'set_status') {
    return 'resolved';
  }
  return resolution.actors.length > 0 ? 'resolved' : 'unresolved';
}

function subjectRequiredReason(
  event: EscalationEventKind,
  targetKind: EscalationTargetKind,
): string {
  if (event === 'approval.pending') {
    return `${targetKind} resolves only at fire time against the approval subject; approval policies cannot take issueId. Target a unit, org role, unit members or an actor to preview a concrete recipient.`;
  }
  return `pass issueId to resolve ${targetKind} against a real issue; without a subject only unit, org role, unit member and actor targets resolve.`;
}

export interface IssuePreviewSource {
  issueId: string;
  context: { event: EscalationEventKind };
  policy: EscalationPolicyRecord;
  candidate: { anchorAt: string };
}

export function toIssueEscalationPreview(
  source: IssuePreviewSource,
  step: EscalationStepRecord,
  resolution: EscalationTargetResolution,
  advance: EscalationAdvancePreview | null,
  targets: EscalationTargetsService,
): EscalationIssuePreview {
  return {
    issueId: source.issueId,
    event: source.context.event,
    policy: toEscalationPolicySummary(source.policy),
    anchorAt: source.candidate.anchorAt,
    ...(source.context.event === 'issue.status_aged'
      ? { inStatusSince: source.candidate.anchorAt }
      : {}),
    step: toEscalationStepPublic(step),
    targets: targets.refs(resolution),
    reason: resolution.reason,
    options: [],
    advance,
  };
}
