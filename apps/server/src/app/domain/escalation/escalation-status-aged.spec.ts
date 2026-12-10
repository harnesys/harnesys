import { describe, expect, test } from 'bun:test';
import type { EscalationEventKind } from '@harnesys/contracts';
import type { DepartmentRecord } from '../department/department.ts';
import { EscalationStatusAgedInvalid, EscalationStatusSetOverlap } from './escalation.error.ts';
import type { EscalationPolicyRecord, EscalationStepRecord } from './escalation.ts';
import {
  escalationStatusScopeKind,
  validateEscalationStatusAgedScopeOverlap,
  winningEscalationStatusAgedPolicy,
} from './escalation-status-aged.ts';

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

function statusAgedPolicy(
  id: string,
  scope: { departmentId: string | null; boardId: string | null; statusKeys?: string[] },
  enabled = true,
): EscalationPolicyRecord {
  return {
    id,
    orgId: 'org-1',
    departmentId: scope.departmentId,
    boardId: scope.boardId,
    statusKeys: scope.statusKeys ?? ['blocked'],
    name: id,
    event: 'issue.status_aged' satisfies EscalationEventKind,
    enabled,
    effectiveFrom: NOW,
    createdAt: NOW,
    updatedAt: NOW,
    steps: [step(`${id}-step`)],
  };
}

function entry(
  id: string,
  scope: {
    departmentId: string | null;
    boardId: string | null;
    statusKeys: string[];
  },
) {
  return {
    policyId: id,
    name: id,
    statusKeys: scope.statusKeys,
    scope: { orgId: 'org-1', departmentId: scope.departmentId, boardId: scope.boardId },
  };
}

describe('status_aged policy scope priority', () => {
  const departments = [unit('root', null), unit('child', 'root'), unit('grandchild', 'child')];

  test('a board policy wins over unit and org policies for its own board', () => {
    const policies = [
      statusAgedPolicy('org-policy', { departmentId: null, boardId: null }),
      statusAgedPolicy('unit-policy', { departmentId: 'child', boardId: null }),
      statusAgedPolicy('board-policy', { departmentId: null, boardId: 'board-1' }),
    ];
    expect(
      winningEscalationStatusAgedPolicy({
        policies,
        statusKey: 'blocked',
        boardId: 'board-1',
        owningDepartmentId: 'grandchild',
        departments,
      })?.id,
    ).toBe('board-policy');
  });

  test('a board policy that does not watch the status does not shadow a covering unit policy', () => {
    const policies = [
      statusAgedPolicy('board-policy', {
        departmentId: null,
        boardId: 'board-1',
        statusKeys: ['review'],
      }),
      statusAgedPolicy('unit-policy', { departmentId: 'child', boardId: null }),
      statusAgedPolicy('org-policy', { departmentId: null, boardId: null }),
    ];
    expect(
      winningEscalationStatusAgedPolicy({
        policies,
        statusKey: 'blocked',
        boardId: 'board-1',
        owningDepartmentId: 'grandchild',
        departments,
      })?.id,
    ).toBe('unit-policy');
  });

  test('no policy wins when none watches the status', () => {
    const policies = [
      statusAgedPolicy('board-policy', {
        departmentId: null,
        boardId: 'board-1',
        statusKeys: ['review'],
      }),
      statusAgedPolicy('org-policy', {
        departmentId: null,
        boardId: null,
        statusKeys: ['waiting'],
      }),
    ];
    expect(
      winningEscalationStatusAgedPolicy({
        policies,
        statusKey: 'blocked',
        boardId: 'board-1',
        owningDepartmentId: 'grandchild',
        departments,
      }),
    ).toBeNull();
  });

  test('outside board coverage the nearest unit policy wins over the org policy', () => {
    const policies = [
      statusAgedPolicy('org-policy', { departmentId: null, boardId: null }),
      statusAgedPolicy('unit-policy', { departmentId: 'child', boardId: null }),
      statusAgedPolicy('board-policy', { departmentId: null, boardId: 'board-1' }),
    ];
    expect(
      winningEscalationStatusAgedPolicy({
        policies,
        statusKey: 'blocked',
        boardId: 'board-2',
        owningDepartmentId: 'grandchild',
        departments,
      })?.id,
    ).toBe('unit-policy');
    expect(
      winningEscalationStatusAgedPolicy({
        policies,
        statusKey: 'blocked',
        boardId: 'board-2',
        owningDepartmentId: 'root',
        departments,
      })?.id,
    ).toBe('org-policy');
  });

  test('issues without a unit fall back to the org policy unless a board policy covers the board', () => {
    const policies = [
      statusAgedPolicy('org-policy', { departmentId: null, boardId: null }),
      statusAgedPolicy('unit-policy', { departmentId: 'child', boardId: null }),
    ];
    expect(
      winningEscalationStatusAgedPolicy({
        policies,
        statusKey: 'blocked',
        boardId: 'board-2',
        owningDepartmentId: null,
        departments,
      })?.id,
    ).toBe('org-policy');
    expect(
      winningEscalationStatusAgedPolicy({
        policies: [
          ...policies,
          statusAgedPolicy('board-policy', { departmentId: null, boardId: 'board-2' }),
        ],
        statusKey: 'blocked',
        boardId: 'board-2',
        owningDepartmentId: null,
        departments,
      })?.id,
    ).toBe('board-policy');
  });

  test('disabled policies never win', () => {
    const policies = [
      statusAgedPolicy('board-policy', { departmentId: null, boardId: 'board-1' }, false),
      statusAgedPolicy('unit-policy', { departmentId: 'child', boardId: null }, false),
      statusAgedPolicy('org-policy', { departmentId: null, boardId: null }, false),
    ];
    expect(
      winningEscalationStatusAgedPolicy({
        policies,
        statusKey: 'blocked',
        boardId: 'board-1',
        owningDepartmentId: 'grandchild',
        departments,
      }),
    ).toBeNull();
  });
});

describe('status_aged scope validation', () => {
  test('overlapping status sets in one scope are rejected', () => {
    expect(() =>
      validateEscalationStatusAgedScopeOverlap([
        entry('p1', { departmentId: null, boardId: null, statusKeys: ['blocked', 'review'] }),
        entry('p2', { departmentId: null, boardId: null, statusKeys: ['review', 'waiting'] }),
      ]),
    ).toThrow(EscalationStatusSetOverlap);
  });

  test('disjoint sets in one scope are allowed', () => {
    expect(() =>
      validateEscalationStatusAgedScopeOverlap([
        entry('p1', { departmentId: null, boardId: null, statusKeys: ['blocked'] }),
        entry('p2', { departmentId: null, boardId: null, statusKeys: ['review', 'waiting'] }),
      ]),
    ).not.toThrow();
  });

  test('the same status may be watched in different scopes', () => {
    expect(() =>
      validateEscalationStatusAgedScopeOverlap([
        entry('p1', { departmentId: null, boardId: null, statusKeys: ['blocked'] }),
        entry('p2', { departmentId: 'unit-1', boardId: null, statusKeys: ['blocked'] }),
        entry('p3', { departmentId: null, boardId: 'board-1', statusKeys: ['blocked'] }),
      ]),
    ).not.toThrow();
  });

  test('a policy cannot live in both a board and a unit scope', () => {
    expect(() =>
      validateEscalationStatusAgedScopeOverlap([
        entry('p1', { departmentId: 'unit-1', boardId: 'board-1', statusKeys: ['blocked'] }),
      ]),
    ).toThrow(EscalationStatusAgedInvalid);
  });

  test('an empty status set is rejected', () => {
    expect(() =>
      validateEscalationStatusAgedScopeOverlap([
        entry('p1', { departmentId: null, boardId: null, statusKeys: [] }),
      ]),
    ).toThrow(EscalationStatusAgedInvalid);
  });

  test('scope kinds are board, unit, org', () => {
    expect(escalationStatusScopeKind({ departmentId: null, boardId: 'board-1' })).toBe('board');
    expect(escalationStatusScopeKind({ departmentId: 'unit-1', boardId: null })).toBe('unit');
    expect(escalationStatusScopeKind({ departmentId: null, boardId: null })).toBe('org');
  });
});
