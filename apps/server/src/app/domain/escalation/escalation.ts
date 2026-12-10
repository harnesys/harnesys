import type {
  EscalationAction,
  EscalationActionKind,
  EscalationEventKind,
  EscalationEventState,
  EscalationSubjectKind,
  EscalationTarget,
  EscalationTargetKind,
} from '@harnesys/contracts';

export interface EscalationStepRecord {
  id: string;
  orgId: string;
  policyId: string;
  position: number;
  afterMinutes: number;
  target: EscalationTarget;
  action: EscalationAction;
}

export interface EscalationPolicyRecord {
  id: string;
  orgId: string;
  departmentId: string | null;
  boardId?: string | null;
  name: string;
  event: EscalationEventKind;
  statusKeys?: string[] | null;
  enabled: boolean;
  effectiveFrom: string;
  createdAt: string;
  updatedAt: string;
  steps: EscalationStepRecord[];
}

export interface EscalationEventRecord {
  id: string;
  orgId: string;
  policyId: string;
  policyName: string;
  stepId: string;
  stepPosition: number;
  subjectKind: EscalationSubjectKind;
  subjectId: string;
  anchorAt: string;
  state: EscalationEventState;
  attempts: number;
  actionKind: EscalationActionKind;
  targetActorId: string | null;
  detail: string | null;
  lastError: string | null;
  claimedAt: string;
  finishedAt: string | null;
}

export interface EscalationSubjectCandidate {
  subjectKind: EscalationSubjectKind;
  subjectId: string;
  anchorAt: string;
  owningDepartmentId: string | null;
  assigneeActorId: string | null;
  responsibleAgentId: string | null;
  boardId?: string | null;
  statusKey?: string | null;
}

export interface EscalationUnitFilter {
  kind: 'include' | 'exclude';
  departmentIds: string[];
}

export type EscalationStepOutcomeState = Extract<
  EscalationEventState,
  'done' | 'skipped' | 'failed'
>;

export type { EscalationTarget, EscalationTargetKind };
