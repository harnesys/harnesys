import { describe, expect, test } from 'bun:test';
import type { ActorRecord } from '../actor/actor.ts';
import type { DepartmentMemberRecord, DepartmentRecord } from './department.ts';
import { primaryDepartmentIdOf, resolveDepartmentChain } from './department-chain.ts';

const ORG = 'org-1';

function department(id: string, parentId: string | null, name = id): DepartmentRecord {
  return {
    id,
    orgId: ORG,
    name,
    kind: 'department',
    description: '',
    parentId,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  };
}

function actor(
  id: string,
  kind: 'user' | 'agent',
  status: 'active' | 'inactive' | 'departed' = 'active',
): ActorRecord {
  return {
    id,
    orgId: ORG,
    kind,
    refId: id,
    displayName: id,
    handle: id,
    avatar: null,
    color: null,
    status,
    listed: true,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  };
}

function member(
  departmentId: string,
  actorId: string,
  role: 'lead' | 'deputy' | 'member',
  isPrimary = false,
  joinedAt = '2026-01-01T00:00:00.000Z',
): DepartmentMemberRecord {
  return { orgId: ORG, departmentId, actorId, role, isPrimary, joinedAt };
}

describe('DepartmentChain', () => {
  test('accountable skips agent leads and resolves the human deputy; any resolves the agent lead', () => {
    const input = {
      departments: [department('dep-1', 'dep-2'), department('dep-2', null)],
      memberships: [
        member('dep-1', 'agent-lead', 'lead'),
        member('dep-1', 'human-deputy', 'deputy'),
      ],
      actors: [actor('agent-lead', 'agent'), actor('human-deputy', 'user')],
      startDepartmentId: 'dep-1',
    };
    const accountable = resolveDepartmentChain({ ...input, mode: 'accountable' });
    expect(accountable.steps[0]).toMatchObject({ status: 'active' });
    expect(accountable.resolved?.id).toBe('human-deputy');

    const any = resolveDepartmentChain({ ...input, mode: 'any' });
    expect(any.resolved?.id).toBe('agent-lead');
  });

  test('deputy is the fallback, leaderless is explicit, and a departed lead is reported', () => {
    const deprecated = resolveDepartmentChain({
      departments: [department('dep-1', null)],
      memberships: [member('dep-1', 'departed-lead', 'lead')],
      actors: [actor('departed-lead', 'user', 'departed')],
      startDepartmentId: 'dep-1',
      mode: 'accountable',
    });
    expect(deprecated.steps[0]?.status).toBe('departed-lead');
    expect(deprecated.issues.map((issue) => issue.code)).toContain('departed-lead');
    expect(deprecated.resolved).toBeNull();

    const leaderless = resolveDepartmentChain({
      departments: [department('dep-1', null)],
      memberships: [],
      actors: [],
      startDepartmentId: 'dep-1',
      mode: 'accountable',
    });
    expect(leaderless.steps[0]?.status).toBe('leaderless');
    expect(leaderless.issues.map((issue) => issue.code)).toContain('leaderless');

    const deputy = resolveDepartmentChain({
      departments: [department('dep-1', null)],
      memberships: [member('dep-1', 'deputy-1', 'deputy')],
      actors: [actor('deputy-1', 'user')],
      startDepartmentId: 'dep-1',
      mode: 'accountable',
    });
    expect(deputy.steps[0]?.deputy?.id).toBe('deputy-1');
    expect(deputy.resolved?.id).toBe('deputy-1');
  });

  test('walks to parent steps and reports a cycle', () => {
    const chain = resolveDepartmentChain({
      departments: [department('dep-1', 'dep-2'), department('dep-2', 'dep-1')],
      memberships: [member('dep-2', 'parent-lead', 'lead')],
      actors: [actor('parent-lead', 'user')],
      startDepartmentId: 'dep-1',
      mode: 'accountable',
    });
    expect(chain.steps.map((step) => step.unit.id)).toEqual(['dep-1', 'dep-2', 'dep-1']);
    expect(chain.steps.at(-1)?.status).toBe('cycle');
    expect(chain.issues.map((issue) => issue.code)).toContain('cycle');
    expect(chain.resolved?.id).toBe('parent-lead');
  });

  test('primary unit comes only from the primary membership', () => {
    const memberships = [
      member('dep-1', 'actor-1', 'member', true),
      member('dep-2', 'actor-1', 'member', false),
    ];
    expect(primaryDepartmentIdOf(memberships, 'actor-1')).toBe('dep-1');
    expect(primaryDepartmentIdOf(memberships, 'actor-2')).toBeNull();
  });
});
