import type { EscalationEventState, EscalationTarget } from '@harnesys/contracts';
import type { ActorRecord } from '../../domain/actor/actor.ts';
import type {
  EscalationClaimInput,
  EscalationEventFinishInput,
} from '../../domain/escalation/escalation.port.ts';
import type {
  EscalationEventRecord,
  EscalationPolicyRecord,
  EscalationStepRecord,
  EscalationSubjectCandidate,
} from '../../domain/escalation/escalation.ts';
import type { EscalationDirectorySnapshot } from '../../domain/escalation/escalation-target-resolver.ts';
import { EscalateIssueUseCase } from './escalate-issue.use-case.ts';
import type { EscalationActionInput } from './escalation-action.service.ts';
import { EscalationTargetsService } from './escalation-targets.service.ts';

export const NOW = '2026-12-03T12:00:00.000Z';

export function actor(id: string): ActorRecord {
  return {
    id,
    orgId: 'org-1',
    kind: 'user',
    refId: id,
    displayName: id,
    handle: id,
    avatar: null,
    color: null,
    status: 'active',
    listed: true,
    createdAt: NOW,
    updatedAt: NOW,
  };
}

export function step(id: string, position: number, target: EscalationTarget): EscalationStepRecord {
  return {
    id,
    orgId: 'org-1',
    policyId: 'policy-1',
    position,
    afterMinutes: 30,
    target,
    action: { kind: 'notify' },
  };
}

export const owner = actor('actor-owner');
export const admin = actor('actor-admin');
const steps = [
  step('step-lead', 0, { kind: 'subject-lead' }),
  step('step-owner', 1, { kind: 'org-role', role: 'owner' }),
];
export const policy: EscalationPolicyRecord = {
  id: 'policy-1',
  orgId: 'org-1',
  departmentId: null,
  name: 'Unassigned',
  event: 'issue.unassigned',
  enabled: true,
  effectiveFrom: NOW,
  createdAt: NOW,
  updatedAt: NOW,
  steps,
};
export const singleStepPolicy: EscalationPolicyRecord = {
  ...policy,
  steps: [step('step-owner', 0, { kind: 'org-role', role: 'owner' })],
};
export const candidate: EscalationSubjectCandidate = {
  subjectKind: 'issue',
  subjectId: 'issue-1',
  anchorAt: NOW,
  owningDepartmentId: null,
  assigneeActorId: null,
  responsibleAgentId: null,
};
export const snapshot: EscalationDirectorySnapshot = {
  actors: [owner, admin],
  departments: [],
  memberships: [],
  agents: [],
  orgRoleActorIds: { owner: [owner.id], admin: [admin.id] },
};

export function stepOf(record: EscalationPolicyRecord, id: string): EscalationStepRecord {
  const found = record.steps.find((row) => row.id === id);
  if (found === undefined) {
    throw new Error(`missing step ${id}`);
  }
  return found;
}

export function eventRecord(
  record: EscalationStepRecord,
  state: EscalationEventState,
): EscalationEventRecord {
  return {
    id: `event-${record.id}`,
    orgId: 'org-1',
    policyId: 'policy-1',
    policyName: 'Unassigned',
    stepId: record.id,
    stepPosition: record.position,
    subjectKind: 'issue',
    subjectId: 'issue-1',
    anchorAt: NOW,
    state,
    attempts: 1,
    actionKind: record.action.kind,
    targetActorId: null,
    detail: null,
    lastError: null,
    claimedAt: NOW,
    finishedAt: state === 'claimed' ? null : NOW,
  };
}

export interface HarnessOptions {
  events?: readonly EscalationEventRecord[];
  lostClaimStates?: Record<string, EscalationEventState>;
  activePolicy?: EscalationPolicyRecord;
}

export function harness(options: HarnessOptions = {}) {
  const store = new Map<string, EscalationEventRecord>(
    (options.events ?? []).map((event) => [event.id, event]),
  );
  const claims: string[] = [];
  const actionSteps: string[] = [];
  const activePolicy = options.activePolicy ?? policy;
  let sequence = 0;
  const events = {
    listBySubject: async () => [...store.values()],
    claim: async (input: EscalationClaimInput) => {
      claims.push(input.step.id);
      const existing = [...store.values()].find(
        (row) => row.stepId === input.step.id && row.anchorAt === input.anchorAt,
      );
      if (existing !== undefined) {
        return existing.state === 'claimed'
          ? { outcome: 'already-claimed' as const, event: null }
          : { outcome: 'finished' as const, event: null };
      }
      sequence += 1;
      const state = options.lostClaimStates?.[input.step.id] ?? 'claimed';
      const event: EscalationEventRecord = {
        id: `event-${sequence}`,
        orgId: input.orgId,
        policyId: input.policy.id,
        policyName: input.policy.name,
        stepId: input.step.id,
        stepPosition: input.step.position,
        subjectKind: input.subjectKind,
        subjectId: input.subjectId,
        anchorAt: input.anchorAt,
        state,
        attempts: 1,
        actionKind: input.step.action.kind,
        targetActorId: null,
        detail: null,
        lastError: null,
        claimedAt: input.now,
        finishedAt: state === 'claimed' ? null : input.now,
      };
      store.set(event.id, event);
      if (options.lostClaimStates?.[input.step.id] !== undefined) {
        return state === 'claimed'
          ? { outcome: 'already-claimed' as const, event: null }
          : { outcome: 'finished' as const, event: null };
      }
      return { outcome: 'claimed' as const, event };
    },
    finish: async (input: EscalationEventFinishInput) => {
      const current = store.get(input.eventId);
      if (current === undefined || current.state !== 'claimed') {
        return null;
      }
      const finished: EscalationEventRecord = {
        ...current,
        state: input.state,
        targetActorId: input.targetActorId,
        detail: input.detail,
        lastError: input.lastError,
        finishedAt: input.now,
      };
      store.set(finished.id, finished);
      return finished;
    },
  };
  const actions = {
    execute: async (input: EscalationActionInput) => {
      actionSteps.push(input.step.id);
      return {
        state: 'done' as const,
        targetActorId: owner.id,
        detail: 'notified:1:0',
        lastError: null,
      };
    },
  };
  const useCase = new EscalateIssueUseCase(
    {
      listWithDefaults: async () => [activePolicy],
      departmentsOf: async () => [],
    } as never,
    events as never,
    new EscalationTargetsService({ snapshot: async () => snapshot } as never),
    actions as never,
    {
      resolve: async () => ({
        issue: { id: 'issue-1' },
        board: { id: 'board-1' },
        context: { event: 'issue.unassigned', candidate, policy: activePolicy, reason: null },
      }),
    } as never,
  );
  return { useCase, claims, actionSteps };
}
