import { describe, expect, test } from 'bun:test';
import type { Principal } from '../../domain/identity/principal.ts';
import type { DepartureImpact } from './member-departure-impact.use-case.ts';
import { RemoveMembershipUseCase } from './remove-membership.use-case.ts';

const ORG = 'org-1';
const USER = 'user-1';
const PRINCIPAL = {
  kind: 'user',
  userId: 'admin-1',
  orgId: ORG,
  capabilities: ['member.manage'],
} as Principal;

const EMPTY_IMPACT: DepartureImpact = {
  actorId: 'actor-user',
  units: [],
  openAssignments: 0,
  ownedAgents: [],
  chatThreads: 0,
  ownedChatThreads: 0,
  escalationSteps: [],
};

function build(overrides: {
  impact?: Partial<DepartureImpact>;
  otherMemberships?: number;
  calls?: string[];
}) {
  const calls = overrides.calls ?? [];
  const impact: DepartureImpact = { ...EMPTY_IMPACT, ...overrides.impact };
  const useCase = new RemoveMembershipUseCase(
    {
      findByUserAndOrg: async () => ({
        userId: USER,
        orgId: ORG,
        capabilities: [],
        updatedAt: '2026-01-01T00:00:00.000Z',
      }),
      listByOrg: async () => [],
      listByUser: async () =>
        Array.from({ length: overrides.otherMemberships ?? 0 }, (_unused, index) => ({
          userId: USER,
          orgId: `org-${index}`,
          capabilities: [],
          updatedAt: '2026-01-01T00:00:00.000Z',
        })),
      remove: async () => {
        calls.push('membership.remove');
      },
    } as never,
    {
      revokeUserFamilies: async () => {
        calls.push('sessions.revoke');
      },
    } as never,
    { append: async () => {} } as never,
    {
      afterUserRemoval: async () => {
        calls.push('actor.depart');
      },
    } as never,
    {
      findByRef: async () => ({ id: 'actor-user', orgId: ORG }),
    } as never,
    {
      removeActor: async () => {
        calls.push('units.remove');
      },
    } as never,
    {
      departActor: async (input: { orgId: string; actorId: string }) => {
        calls.push(`assignments.depart:${input.orgId}:${input.actorId}`);
        return { actorId: input.actorId, issueIds: ['issue-1'] };
      },
    } as never,
    {
      departActor: async (orgId: string, actorId: string) => {
        calls.push(`threads.depart:${orgId}:${actorId}`);
        return { actorId, threadIds: ['thread-1'], promotedThreadIds: [] };
      },
    } as never,
    {
      compute: async () => impact,
    } as never,
    {
      deleteByActor: async (orgId: string, actorId: string) => {
        calls.push(`push.delete:${orgId}:${actorId}`);
        return 1;
      },
    } as never,
    {
      deleteByActor: async (orgId: string, actorId: string) => {
        calls.push(`prefs.delete:${orgId}:${actorId}`);
        return 1;
      },
    } as never,
    {
      deleteByActor: async (orgId: string, actorId: string) => {
        calls.push(`queue.delete:${orgId}:${actorId}`);
        return 1;
      },
    } as never,
    { child: () => ({ warn: () => {} }) } as never,
  );
  return { useCase, calls };
}

describe('RemoveMembershipUseCase', () => {
  test('unassigns the departing person before removing their unit memberships', async () => {
    const { useCase, calls } = build({ otherMemberships: 1 });
    await useCase.execute({ principal: PRINCIPAL, orgId: ORG, userId: USER });
    expect(calls).toEqual([
      'membership.remove',
      'actor.depart',
      'assignments.depart:org-1:actor-user',
      'units.remove',
      'threads.depart:org-1:actor-user',
      'push.delete:org-1:actor-user',
      'prefs.delete:org-1:actor-user',
      'queue.delete:org-1:actor-user',
    ]);
  });

  test('refuses an unacknowledged impact before touching any store', async () => {
    const { useCase, calls } = build({ impact: { openAssignments: 3 } });
    await expect(
      useCase.execute({ principal: PRINCIPAL, orgId: ORG, userId: USER }),
    ).rejects.toThrow(/3 open cards become unassigned.*acknowledge=true/);
    expect(calls).toEqual([]);
  });

  test('proceeds once acknowledge is set', async () => {
    const { useCase, calls } = build({ impact: { openAssignments: 3 } });
    await useCase.execute({ principal: PRINCIPAL, orgId: ORG, userId: USER, acknowledge: true });
    expect(calls).toContain('membership.remove');
  });

  test('revokes sessions only when the removed org was the last membership', async () => {
    const last = build({ otherMemberships: 0 });
    await last.useCase.execute({ principal: PRINCIPAL, orgId: ORG, userId: USER });
    expect(last.calls).toContain('sessions.revoke');

    const notLast = build({ otherMemberships: 1 });
    await notLast.useCase.execute({ principal: PRINCIPAL, orgId: ORG, userId: USER });
    expect(notLast.calls).not.toContain('sessions.revoke');
  });
});
