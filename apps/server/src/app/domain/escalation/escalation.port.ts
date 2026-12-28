import type {
  EscalationEventKind,
  EscalationStepInput,
  EscalationSubjectKind,
} from '@harnesys/contracts';
import type {
  EscalationEventRecord,
  EscalationPolicyRecord,
  EscalationStepOutcomeState,
  EscalationStepRecord,
  EscalationSubjectCandidate,
  EscalationUnitFilter,
} from './escalation.ts';

export interface EscalationPolicyCreateInput {
  orgId: string;
  departmentId: string | null;
  boardId?: string | null;
  name: string;
  event: EscalationEventKind;
  statuses?: readonly string[] | null;
  enabled: boolean;
  effectiveFrom: string;
  steps: readonly EscalationStepInput[];
  now: string;
}

export interface EscalationPolicyUpdateInput {
  orgId: string;
  policyId: string;
  name?: string;
  statuses?: readonly string[];
  enabled?: boolean;
  effectiveFrom?: string;
  steps?: readonly EscalationStepInput[];
  now: string;
}

export abstract class EscalationPolicyRepositoryPort {
  abstract list(orgId: string): Promise<EscalationPolicyRecord[]>;
  abstract findById(orgId: string, policyId: string): Promise<EscalationPolicyRecord | null>;
  abstract create(input: EscalationPolicyCreateInput): Promise<EscalationPolicyRecord>;
  abstract update(input: EscalationPolicyUpdateInput): Promise<EscalationPolicyRecord>;
  abstract delete(orgId: string, policyId: string): Promise<void>;
  abstract claimSeed(orgId: string, now: string): Promise<boolean>;
}

export interface EscalationClaimInput {
  orgId: string;
  policy: EscalationPolicyRecord;
  step: EscalationStepRecord;
  subjectKind: EscalationSubjectKind;
  subjectId: string;
  anchorAt: string;
  now: string;
}

export type EscalationClaimOutcomeKind =
  | 'claimed'
  | 'retried'
  | 'stale-exhausted'
  | 'already-claimed'
  | 'finished';

export interface EscalationClaimOutcome {
  outcome: EscalationClaimOutcomeKind;
  event: EscalationEventRecord | null;
}

export interface EscalationEventFinishInput {
  orgId: string;
  eventId: string;
  claimedAt: string;
  state: EscalationStepOutcomeState;
  targetActorId: string | null;
  detail: string | null;
  lastError: string | null;
  now: string;
}

export abstract class EscalationEventRepositoryPort {
  abstract claim(input: EscalationClaimInput): Promise<EscalationClaimOutcome>;
  abstract finish(input: EscalationEventFinishInput): Promise<EscalationEventRecord | null>;
  abstract listBySubject(
    orgId: string,
    subjectKind: EscalationSubjectKind,
    subjectId: string,
    limit: number,
  ): Promise<EscalationEventRecord[]>;
}

export interface EscalationSubjectQuery {
  orgId: string;
  step: EscalationStepRecord;
  now: string;
  cutoffAt: string;
  staleBefore?: string;
  effectiveFrom: string;
  unitFilter: EscalationUnitFilter;
  limit: number;
  statusKeys?: readonly string[] | null;
  boardId?: string | null;
}

export abstract class EscalationSubjectProviderPort {
  abstract readonly event: EscalationEventKind;
  abstract listDue(query: EscalationSubjectQuery): Promise<EscalationSubjectCandidate[]>;
  abstract findSubject(
    orgId: string,
    subjectId: string,
  ): Promise<EscalationSubjectCandidate | null>;
}

export abstract class EscalationSubjectsPort {
  abstract forEvent(event: EscalationEventKind): EscalationSubjectProviderPort;
}
