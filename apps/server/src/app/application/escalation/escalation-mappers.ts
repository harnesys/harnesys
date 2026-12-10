import type {
  EscalationEventKind,
  EscalationEventPublic,
  EscalationIssuePreview,
  EscalationPolicyPublic,
  EscalationPolicySummary,
  EscalationStepPublic,
} from '@harnesys/contracts';
import type {
  EscalationEventRecord,
  EscalationPolicyRecord,
  EscalationStepRecord,
} from '../../domain/escalation/escalation.ts';

export function toEscalationPolicyPublic(record: EscalationPolicyRecord): EscalationPolicyPublic {
  return {
    id: record.id,
    orgId: record.orgId,
    departmentId: record.departmentId,
    ...(record.boardId === undefined || record.boardId === null ? {} : { boardId: record.boardId }),
    name: record.name,
    event: record.event,
    ...(record.statusKeys === undefined || record.statusKeys === null
      ? {}
      : { statuses: record.statusKeys }),
    enabled: record.enabled,
    effectiveFrom: record.effectiveFrom,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
    steps: record.steps.map(toEscalationStepPublic),
  };
}

export function toEscalationPolicySummary(record: EscalationPolicyRecord): EscalationPolicySummary {
  return {
    id: record.id,
    name: record.name,
    event: record.event,
    departmentId: record.departmentId,
    ...(record.boardId === undefined || record.boardId === null ? {} : { boardId: record.boardId }),
    ...(record.statusKeys === undefined || record.statusKeys === null
      ? {}
      : { statuses: record.statusKeys }),
  };
}

export function toEscalationStepPublic(record: EscalationStepRecord): EscalationStepPublic {
  return {
    id: record.id,
    policyId: record.policyId,
    position: record.position,
    afterMinutes: record.afterMinutes,
    target: record.target,
    action: record.action,
  };
}

export function emptyEscalationIssuePreview(input: {
  issueId: string;
  event: EscalationEventKind | null;
  reason: string;
  policy?: EscalationPolicyRecord;
}): EscalationIssuePreview {
  return {
    issueId: input.issueId,
    event: input.event,
    policy: input.policy === undefined ? null : toEscalationPolicySummary(input.policy),
    anchorAt: null,
    step: null,
    targets: [],
    reason: input.reason,
    options: ['reassign', 'edit-policy'],
    advance: null,
  };
}

export function toEscalationEventPublic(record: EscalationEventRecord): EscalationEventPublic {
  return {
    id: record.id,
    orgId: record.orgId,
    policyId: record.policyId,
    policyName: record.policyName,
    stepId: record.stepId,
    stepPosition: record.stepPosition,
    subjectKind: record.subjectKind,
    subjectId: record.subjectId,
    anchorAt: record.anchorAt,
    state: record.state,
    attempts: record.attempts,
    actionKind: record.actionKind,
    targetActorId: record.targetActorId,
    detail: record.detail,
    lastError: record.lastError,
    claimedAt: record.claimedAt,
    finishedAt: record.finishedAt,
  };
}
