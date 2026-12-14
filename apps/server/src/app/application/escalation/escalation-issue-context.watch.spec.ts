import { describe, expect, test } from 'bun:test';
import type { DepartmentRecord } from '../../domain/department/department.ts';
import type { DepartmentMembershipPort } from '../../domain/department/department-membership.port.ts';
import type { DepartmentRegistryPort } from '../../domain/department/department-registry.port.ts';
import type {
  EscalationEventRepositoryPort,
  EscalationPolicyRepositoryPort,
} from '../../domain/escalation/escalation.port.ts';
import type {
  EscalationEventRecord,
  EscalationPolicyRecord,
} from '../../domain/escalation/escalation.ts';
import { issueEscalationWatch } from './escalation-issue-context.watch.ts';

const NOW = '2026-12-03T12:00:00.000Z';
const ENTERED = '2026-12-03T09:00:00.000Z';

function department(id: string, parentId: string | null): DepartmentRecord {
  return {
    id,
    orgId: 'org-1',
    name: id,
    kind: 'team',
    description: '',
    parentId,
    createdAt: NOW,
    updatedAt: NOW,
  };
}

function statusAgedPolicy(input: {
  id: string;
  statusKeys: string[];
  departmentId?: string | null;
  boardId?: string | null;
  effectiveFrom?: string;
  afterMinutes?: number;
  enabled?: boolean;
}): EscalationPolicyRecord {
  return {
    id: input.id,
    orgId: 'org-1',
    departmentId: input.departmentId ?? null,
    boardId: input.boardId ?? undefined,
    name: `Watchdog ${input.id}`,
    event: 'issue.status_aged',
    statusKeys: input.statusKeys,
    enabled: input.enabled ?? true,
    effectiveFrom: input.effectiveFrom ?? '2026-12-01T00:00:00.000Z',
    createdAt: NOW,
    updatedAt: NOW,
    steps: [
      {
        id: `${input.id}-step-1`,
        orgId: 'org-1',
        policyId: input.id,
        position: 0,
        afterMinutes: input.afterMinutes ?? 240,
        target: { kind: 'org-role', role: 'owner' },
        action: { kind: 'notify' },
      },
    ],
  };
}

function issue(patch: Record<string, unknown> = {}) {
  return {
    id: 'issue-1',
    orgId: 'org-1',
    boardId: 'board-1',
    statusKey: 'blocked',
    assigneeActorId: null,
    closedAt: null,
    archivedAt: null,
    statusEnteredAt: ENTERED,
    ...patch,
  } as never;
}

function deps(input: {
  policies: EscalationPolicyRecord[];
  departments?: DepartmentRecord[];
  memberships?: { actorId: string; departmentId: string; isPrimary: boolean }[];
  events?: EscalationEventRecord[];
}): {
  policies: EscalationPolicyRepositoryPort;
  departments: DepartmentRegistryPort;
  memberships: DepartmentMembershipPort;
  events: EscalationEventRepositoryPort;
} {
  return {
    policies: { list: async () => input.policies } as never,
    departments: { list: async () => input.departments ?? [] } as never,
    memberships: {
      listByActor: async () =>
        (input.memberships ?? []).map((member) => ({
          orgId: 'org-1',
          departmentId: member.departmentId,
          actorId: member.actorId,
          role: 'member',
          isPrimary: member.isPrimary,
          joinedAt: NOW,
        })),
    } as never,
    events: { listBySubject: async () => input.events ?? [] } as never,
  };
}

describe('issueEscalationWatch', () => {
  test('board policy beats unit beats org and reports the next step time', async () => {
    const boardPolicy = statusAgedPolicy({
      id: 'policy-board',
      statusKeys: ['blocked'],
      boardId: 'board-1',
      afterMinutes: 60,
    });
    const unitPolicy = statusAgedPolicy({
      id: 'policy-unit',
      statusKeys: ['blocked'],
      departmentId: 'unit-1',
    });
    const orgPolicy = statusAgedPolicy({ id: 'policy-org', statusKeys: ['blocked'] });
    const watch = await issueEscalationWatch(
      deps({ policies: [orgPolicy, unitPolicy, boardPolicy], departments: [] }),
      { orgId: 'org-1', issue: issue(), boardDepartmentId: null },
    );
    expect(watch?.policyId).toBe('policy-board');
    expect(watch?.scope).toBe('board');
    expect(watch?.boardId).toBe('board-1');
    expect(watch?.statuses).toEqual(['blocked']);
    expect(watch?.inStatusSince).toBe(ENTERED);
    expect(watch?.nextAfterMinutes).toBe(60);
    expect(watch?.nextStepAt).toBe('2026-12-03T10:00:00.000Z');
    expect(watch?.nextActionKind).toBe('notify');
  });

  test('falls back to the unit of the board owning unit chain, then org', async () => {
    const unitPolicy = statusAgedPolicy({
      id: 'policy-unit',
      statusKeys: ['blocked'],
      departmentId: 'unit-1',
    });
    const orgPolicy = statusAgedPolicy({ id: 'policy-org', statusKeys: ['blocked'] });
    const watch = await issueEscalationWatch(
      deps({
        policies: [orgPolicy, unitPolicy],
        departments: [department('unit-1', null)],
      }),
      { orgId: 'org-1', issue: issue(), boardDepartmentId: 'unit-1' },
    );
    expect(watch?.policyId).toBe('policy-unit');
    expect(watch?.scope).toBe('unit');
  });

  test('the reported policy must cover the current status: board misses, unit covers', async () => {
    const boardPolicy = statusAgedPolicy({
      id: 'policy-board',
      statusKeys: ['review'],
      boardId: 'board-1',
    });
    const unitPolicy = statusAgedPolicy({
      id: 'policy-unit',
      statusKeys: ['blocked'],
      departmentId: 'unit-1',
    });
    const orgPolicy = statusAgedPolicy({ id: 'policy-org', statusKeys: ['blocked'] });
    const watch = await issueEscalationWatch(
      deps({
        policies: [orgPolicy, unitPolicy, boardPolicy],
        departments: [department('unit-1', null)],
      }),
      { orgId: 'org-1', issue: issue(), boardDepartmentId: 'unit-1' },
    );
    expect(watch?.policyId).toBe('policy-unit');
    expect(watch?.scope).toBe('unit');
  });

  test('no watchdog is reported when no policy covers the current status', async () => {
    const boardPolicy = statusAgedPolicy({
      id: 'policy-board',
      statusKeys: ['review'],
      boardId: 'board-1',
    });
    const orgPolicy = statusAgedPolicy({ id: 'policy-org', statusKeys: ['review'] });
    const watch = await issueEscalationWatch(deps({ policies: [orgPolicy, boardPolicy] }), {
      orgId: 'org-1',
      issue: issue(),
      boardDepartmentId: null,
    });
    expect(watch).toBeNull();
  });

  test('reports null next steps once every step has fired for this anchor', async () => {
    const policy = statusAgedPolicy({ id: 'policy-org', statusKeys: ['blocked'] });
    const events: EscalationEventRecord[] = [
      {
        id: 'event-1',
        orgId: 'org-1',
        policyId: policy.id,
        policyName: policy.name,
        stepId: `${policy.id}-step-1`,
        stepPosition: 0,
        subjectKind: 'issue',
        subjectId: 'issue-1',
        anchorAt: ENTERED,
        state: 'done',
        attempts: 1,
        actionKind: 'notify',
        targetActorId: null,
        detail: null,
        lastError: null,
        claimedAt: NOW,
        finishedAt: NOW,
      },
    ];
    const watch = await issueEscalationWatch(deps({ policies: [policy], events }), {
      orgId: 'org-1',
      issue: issue(),
      boardDepartmentId: null,
    });
    expect(watch?.policyId).toBe('policy-org');
    expect(watch?.nextStepPosition).toBeNull();
    expect(watch?.nextStepAt).toBeNull();
  });

  test('a card that entered its status before the policy took effect is not scheduled', async () => {
    const policy = statusAgedPolicy({
      id: 'policy-org',
      statusKeys: ['blocked'],
      effectiveFrom: '2026-12-03T10:00:00.000Z',
    });
    const watch = await issueEscalationWatch(deps({ policies: [policy] }), {
      orgId: 'org-1',
      issue: issue(),
      boardDepartmentId: null,
    });
    expect(watch?.policyId).toBe('policy-org');
    expect(watch?.nextStepAt).toBeNull();
  });

  test('a card with open blockers has no escalation watch', async () => {
    const policy = statusAgedPolicy({ id: 'policy-org', statusKeys: ['blocked'] });
    const watch = await issueEscalationWatch(deps({ policies: [policy] }), {
      orgId: 'org-1',
      issue: issue(),
      boardDepartmentId: null,
      openBlockers: true,
    });
    expect(watch).toBeNull();
  });

  test('a blocker-close anchor shifts the next step time and skips steps fired at it', async () => {
    const policy = statusAgedPolicy({
      id: 'policy-org',
      statusKeys: ['blocked'],
      afterMinutes: 60,
    });
    const anchor = '2026-12-03T10:30:00.000Z';
    const pending = await issueEscalationWatch(deps({ policies: [policy] }), {
      orgId: 'org-1',
      issue: issue(),
      boardDepartmentId: null,
      anchorAt: anchor,
    });
    expect(pending?.inStatusSince).toBe(anchor);
    expect(pending?.nextStepPosition).toBe(0);
    expect(pending?.nextStepAt).toBe('2026-12-03T11:30:00.000Z');
    const fired = await issueEscalationWatch(
      deps({
        policies: [policy],
        events: [
          {
            id: 'event-1',
            orgId: 'org-1',
            policyId: policy.id,
            policyName: policy.name,
            stepId: `${policy.id}-step-1`,
            stepPosition: 0,
            subjectKind: 'issue',
            subjectId: 'issue-1',
            anchorAt: anchor,
            state: 'done',
            attempts: 1,
            actionKind: 'notify',
            targetActorId: null,
            detail: null,
            lastError: null,
            claimedAt: anchor,
            finishedAt: anchor,
          },
        ],
      }),
      { orgId: 'org-1', issue: issue(), boardDepartmentId: null, anchorAt: anchor },
    );
    expect(fired?.nextStepPosition).toBeNull();
    expect(fired?.nextStepAt).toBeNull();
  });

  test('closed, archived and never-transitioned cards have no escalation watch', async () => {
    const policy = statusAgedPolicy({ id: 'policy-org', statusKeys: ['blocked'] });
    const depsValue = deps({ policies: [policy] });
    expect(
      await issueEscalationWatch(depsValue, {
        orgId: 'org-1',
        issue: issue({ closedAt: NOW }),
        boardDepartmentId: null,
      }),
    ).toBeNull();
    expect(
      await issueEscalationWatch(depsValue, {
        orgId: 'org-1',
        issue: issue({ archivedAt: NOW }),
        boardDepartmentId: null,
      }),
    ).toBeNull();
    expect(
      await issueEscalationWatch(depsValue, {
        orgId: 'org-1',
        issue: issue({ statusEnteredAt: null }),
        boardDepartmentId: null,
      }),
    ).toBeNull();
  });
});
