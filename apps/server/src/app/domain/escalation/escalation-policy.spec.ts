import { describe, expect, test } from 'bun:test';
import type { EscalationEventKind, EscalationStepInput } from '@harnesys/contracts';
import type { DepartmentRecord } from '../department/department.ts';
import { EscalationInvalidStep } from './escalation.error.ts';
import type {
  EscalationEventRecord,
  EscalationPolicyRecord,
  EscalationStepRecord,
} from './escalation.ts';
import {
  escalationUnitFilterForPolicy,
  isEscalationStepDue,
  pendingStepsAtAnchor,
  planManualEscalation,
  subtreeDepartmentIds,
  validateEscalationSteps,
  winningEscalationPolicy,
} from './escalation-policy.ts';

const NOW = '2026-12-03T12:00:00.000Z';

function unit(id: string, parentId: string | null): DepartmentRecord {
  return {
    id,
    orgId: 'org-1',
    name: id,
    kind: 'department',
    description: '',
    parentId,
    createdAt: NOW,
    updatedAt: NOW,
  };
}

function step(id: string, afterMinutes = 60): EscalationStepRecord {
  return {
    id,
    orgId: 'org-1',
    policyId: `policy-${id}`,
    position: 0,
    afterMinutes,
    target: { kind: 'subject-lead' },
    action: { kind: 'notify' },
  };
}

function policy(
  id: string,
  event: EscalationEventKind,
  departmentId: string | null,
  steps: EscalationStepRecord[] = [step(`${id}-step`)],
): EscalationPolicyRecord {
  return {
    id,
    orgId: 'org-1',
    departmentId,
    name: id,
    event,
    enabled: true,
    effectiveFrom: NOW,
    createdAt: NOW,
    updatedAt: NOW,
    steps,
  };
}

function eventRecord(stepId: string, anchorAt: string): EscalationEventRecord {
  return {
    id: `event-${stepId}-${anchorAt}`,
    orgId: 'org-1',
    policyId: 'policy-1',
    policyName: 'Policy',
    stepId,
    stepPosition: 0,
    subjectKind: 'issue',
    subjectId: 'issue-1',
    anchorAt,
    state: 'skipped',
    attempts: 1,
    actionKind: 'notify',
    targetActorId: null,
    detail: 'no-target',
    lastError: null,
    claimedAt: anchorAt,
    finishedAt: anchorAt,
  };
}

describe('escalation policy resolution', () => {
  const departments = [unit('root', null), unit('child', 'root'), unit('grandchild', 'child')];

  test('the nearest ancestor unit policy wins over org and sibling policies', () => {
    const policies = [
      policy('org-policy', 'issue.unassigned', null),
      policy('child-policy', 'issue.unassigned', 'child'),
      policy('other-policy', 'issue.stalled', 'root'),
    ];
    expect(
      winningEscalationPolicy({
        policies,
        event: 'issue.unassigned',
        owningDepartmentId: 'grandchild',
        departments,
      })?.id,
    ).toBe('child-policy');
    expect(
      winningEscalationPolicy({
        policies,
        event: 'issue.unassigned',
        owningDepartmentId: 'root',
        departments,
      })?.id,
    ).toBe('org-policy');
    expect(
      winningEscalationPolicy({
        policies,
        event: 'issue.unassigned',
        owningDepartmentId: null,
        departments,
      })?.id,
    ).toBe('org-policy');
    expect(
      winningEscalationPolicy({
        policies,
        event: 'issue.stalled',
        owningDepartmentId: 'grandchild',
        departments,
      })?.id,
    ).toBe('other-policy');
  });

  test('effective_from blocks older anchors while later anchors become due', () => {
    const record = step('step-1', 60);
    expect(
      isEscalationStepDue({
        step: record,
        anchorAt: '2026-12-03T10:30:00.000Z',
        effectiveFrom: NOW,
        now: '2026-12-04T00:00:00.000Z',
      }),
    ).toBe(false);
    expect(
      isEscalationStepDue({
        step: record,
        anchorAt: '2026-12-03T12:30:00.000Z',
        effectiveFrom: NOW,
        now: '2026-12-03T13:00:00.000Z',
      }),
    ).toBe(false);
    expect(
      isEscalationStepDue({
        step: record,
        anchorAt: '2026-12-03T12:30:00.000Z',
        effectiveFrom: NOW,
        now: '2026-12-03T13:30:00.000Z',
      }),
    ).toBe(true);
  });

  test('org policies exclude units covered by a more specific policy', () => {
    const policies = [
      policy('org-policy', 'issue.unassigned', null),
      policy('child-policy', 'issue.unassigned', 'child'),
    ];
    const orgFilter = escalationUnitFilterForPolicy({
      policy: policies[0] as EscalationPolicyRecord,
      policies,
      departments,
    });
    expect(orgFilter.kind).toBe('exclude');
    expect(orgFilter.departmentIds.sort()).toEqual(['child', 'grandchild']);
    const childFilter = escalationUnitFilterForPolicy({
      policy: policies[1] as EscalationPolicyRecord,
      policies,
      departments,
    });
    expect(childFilter).toEqual({ kind: 'include', departmentIds: ['child', 'grandchild'] });
    expect(subtreeDepartmentIds(departments, 'root')).toEqual(['root', 'child', 'grandchild']);
  });

  test('step validation rejects negative offsets and unsupported action-target pairs', () => {
    const negative: EscalationStepInput = {
      afterMinutes: -5,
      target: { kind: 'assignee' },
      action: { kind: 'notify' },
    };
    expect(() => validateEscalationSteps('issue.stalled', [negative])).toThrow(
      EscalationInvalidStep,
    );
    expect(() => validateEscalationSteps('issue.overdue', [negative])).not.toThrow();
    const approvalAssign: EscalationStepInput = {
      afterMinutes: 5,
      target: { kind: 'actor', actorId: 'actor-1' },
      action: { kind: 'assign' },
    };
    expect(() => validateEscalationSteps('approval.pending', [approvalAssign])).toThrow(
      EscalationInvalidStep,
    );
    const fansOut: EscalationStepInput = {
      afterMinutes: 5,
      target: { kind: 'department-members', departmentId: 'unit-1' },
      action: { kind: 'assign' },
    };
    expect(() => validateEscalationSteps('issue.unassigned', [fansOut])).toThrow(
      EscalationInvalidStep,
    );
    const eleven = Array.from({ length: 11 }, () => negative);
    expect(() => validateEscalationSteps('issue.overdue', eleven)).toThrow(EscalationInvalidStep);
  });

  test('a skipped earlier step does not block later steps at the same anchor', () => {
    const first = step('step-1');
    const second = { ...step('step-2'), position: 1 };
    const firstRound = pendingStepsAtAnchor([first, second], [eventRecord('step-1', NOW)], NOW);
    expect(firstRound.map((record) => record.id)).toEqual(['step-2']);
    expect(
      pendingStepsAtAnchor(
        [first, second],
        [eventRecord('step-1', NOW), eventRecord('step-2', NOW)],
        NOW,
      ),
    ).toEqual([]);
  });

  test('claimed steps stay pending while terminal events are consumed', () => {
    const first = step('step-1');
    const second = { ...step('step-2'), position: 1 };
    const claimed = { ...eventRecord('step-1', NOW), state: 'claimed' as const, finishedAt: null };
    expect(pendingStepsAtAnchor([first, second], [claimed], NOW).map((row) => row.id)).toEqual([
      'step-1',
      'step-2',
    ]);
  });

  test('manual planning blocks on an in-flight step instead of advancing past it', () => {
    const first = step('step-1');
    const second = { ...step('step-2'), position: 1 };
    const third = { ...step('step-3'), position: 2 };
    const record = policy('policy-1', 'issue.unassigned', null, [first, second, third]);
    const resolvability = [
      { stepId: first.id, resolvable: false, reason: 'No lead for the unit' },
      { stepId: second.id, resolvable: true, reason: null },
      { stepId: third.id, resolvable: true, reason: null },
    ];
    const claimedSecond: EscalationEventRecord = {
      ...eventRecord('step-2', NOW),
      state: 'claimed',
      finishedAt: null,
    };
    expect(
      planManualEscalation({
        policy: record,
        events: [claimedSecond],
        anchorAt: NOW,
        advance: true,
        resolvability,
      }),
    ).toMatchObject({ kind: 'in-flight', step: second });
  });

  test('manual planning fires, blocks, advances and reports all-unresolved', () => {
    const first = step('step-1');
    const second = { ...step('step-2'), position: 1 };
    const third = { ...step('step-3'), position: 2 };
    const record = policy('policy-1', 'issue.unassigned', null, [first, second, third]);
    const resolvability = [
      { stepId: first.id, resolvable: true, reason: null },
      { stepId: second.id, resolvable: true, reason: null },
      { stepId: third.id, resolvable: true, reason: null },
    ];
    expect(
      planManualEscalation({
        policy: record,
        events: [],
        anchorAt: NOW,
        advance: false,
        resolvability,
      }),
    ).toEqual({ kind: 'fire', step: first, skippedSteps: [] });
    const blockedPlan = planManualEscalation({
      policy: record,
      events: [],
      anchorAt: NOW,
      advance: false,
      resolvability: [
        { stepId: first.id, resolvable: false, reason: 'No lead for the unit' },
        ...resolvability.slice(1),
      ],
    });
    expect(blockedPlan).toEqual({
      kind: 'blocked',
      step: first,
      reason: 'No lead for the unit',
    });
    const advancePlan = planManualEscalation({
      policy: record,
      events: [],
      anchorAt: NOW,
      advance: true,
      resolvability: [
        { stepId: first.id, resolvable: false, reason: 'No lead for the unit' },
        { stepId: second.id, resolvable: false, reason: 'Lead is departed' },
        ...resolvability.slice(2),
      ],
    });
    expect(advancePlan).toEqual({
      kind: 'fire',
      step: third,
      skippedSteps: [first, second],
    });
    const allUnresolved = planManualEscalation({
      policy: record,
      events: [],
      anchorAt: NOW,
      advance: true,
      resolvability: resolvability.map((row) => ({
        ...row,
        resolvable: false,
        reason: 'Nobody resolves',
      })),
    });
    expect(allUnresolved).toMatchObject({
      kind: 'all-unresolved',
      step: first,
      steps: [first, second, third],
    });
    expect(
      planManualEscalation({
        policy: { ...record, effectiveFrom: '2026-12-03T13:00:00.000Z' },
        events: [],
        anchorAt: NOW,
        advance: true,
        resolvability,
      }),
    ).toEqual({ kind: 'none', reason: 'effective-from' });
    expect(
      planManualEscalation({
        policy: record,
        events: [
          eventRecord('step-1', NOW),
          eventRecord('step-2', NOW),
          eventRecord('step-3', NOW),
        ],
        anchorAt: NOW,
        advance: true,
        resolvability,
      }),
    ).toEqual({ kind: 'none', reason: 'no-step' });
  });
});
