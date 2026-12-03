import { describe, expect, test } from 'bun:test';
import type { EscalationEventKind } from '@harnesys/contracts';
import type { DepartmentRecord } from '../department/department.ts';
import type { EscalationPolicyRecord, EscalationStepRecord } from './escalation.ts';
import { escalationUnitFilterForPolicy, winningEscalationPolicy } from './escalation-policy.ts';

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

function step(id: string): EscalationStepRecord {
  return {
    id,
    orgId: 'org-1',
    policyId: `policy-${id}`,
    position: 0,
    afterMinutes: 60,
    target: { kind: 'subject-lead' },
    action: { kind: 'notify' },
  };
}

function policy(
  id: string,
  event: EscalationEventKind,
  departmentId: string | null,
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
    steps: [step(`${id}-step`)],
  };
}

function disabled(record: EscalationPolicyRecord): EscalationPolicyRecord {
  return { ...record, enabled: false };
}

describe('escalation policy selection with paused policies', () => {
  const departments = [unit('root', null), unit('child', 'root'), unit('grandchild', 'child')];

  test('a disabled child policy leaves the enabled org policy winning', () => {
    const policies = [
      policy('org-policy', 'issue.unassigned', null),
      disabled(policy('child-policy', 'issue.unassigned', 'child')),
    ];
    for (const owningDepartmentId of ['child', 'grandchild', null]) {
      expect(
        winningEscalationPolicy({
          policies,
          event: 'issue.unassigned',
          owningDepartmentId,
          departments,
        })?.id,
      ).toBe('org-policy');
    }
  });

  test('an enabled child policy wins over the org policy', () => {
    const policies = [
      policy('org-policy', 'issue.unassigned', null),
      policy('child-policy', 'issue.unassigned', 'child'),
    ];
    for (const owningDepartmentId of ['child', 'grandchild']) {
      expect(
        winningEscalationPolicy({
          policies,
          event: 'issue.unassigned',
          owningDepartmentId,
          departments,
        })?.id,
      ).toBe('child-policy');
    }
  });

  test('disabled unit and org policies produce no escalation', () => {
    const policies = [
      disabled(policy('org-policy', 'issue.unassigned', null)),
      disabled(policy('child-policy', 'issue.unassigned', 'child')),
    ];
    for (const owningDepartmentId of ['child', 'grandchild', null]) {
      expect(
        winningEscalationPolicy({
          policies,
          event: 'issue.unassigned',
          owningDepartmentId,
          departments,
        }),
      ).toBeNull();
    }
  });

  test('re-enabling a child policy restores it as the winner', () => {
    const orgPolicy = policy('org-policy', 'issue.unassigned', null);
    const childPolicy = policy('child-policy', 'issue.unassigned', 'child');
    expect(
      winningEscalationPolicy({
        policies: [orgPolicy, disabled(childPolicy)],
        event: 'issue.unassigned',
        owningDepartmentId: 'grandchild',
        departments,
      })?.id,
    ).toBe('org-policy');
    expect(
      winningEscalationPolicy({
        policies: [orgPolicy, { ...childPolicy, enabled: true }],
        event: 'issue.unassigned',
        owningDepartmentId: 'grandchild',
        departments,
      })?.id,
    ).toBe('child-policy');
  });

  test('a disabled org policy stops org escalation and re-enabling restores it', () => {
    const orgPolicy = policy('org-policy', 'issue.unassigned', null);
    expect(
      winningEscalationPolicy({
        policies: [disabled(orgPolicy)],
        event: 'issue.unassigned',
        owningDepartmentId: null,
        departments,
      }),
    ).toBeNull();
    expect(
      winningEscalationPolicy({
        policies: [orgPolicy],
        event: 'issue.unassigned',
        owningDepartmentId: null,
        departments,
      })?.id,
    ).toBe('org-policy');
  });

  test('the org exclusion set only covers enabled unit policies and recalculates', () => {
    const orgPolicy = policy('org-policy', 'issue.unassigned', null);
    const childPolicy = policy('child-policy', 'issue.unassigned', 'child');
    const excludedFor = (policies: readonly EscalationPolicyRecord[]): string[] => {
      const filter = escalationUnitFilterForPolicy({ policy: orgPolicy, policies, departments });
      return filter.kind === 'exclude' ? filter.departmentIds.sort() : [];
    };
    expect(excludedFor([orgPolicy, childPolicy])).toEqual(['child', 'grandchild']);
    expect(excludedFor([orgPolicy, disabled(childPolicy)])).toEqual([]);
    expect(
      excludedFor([orgPolicy, disabled(policy('stalled-policy', 'issue.stalled', 'child'))]),
    ).toEqual([]);
  });
});
