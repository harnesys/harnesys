import { describe, expect, test } from 'bun:test';
import type { Principal } from '../../domain/identity/principal.ts';
import { RemoveMembershipUseCase } from './remove-membership.use-case.ts';

const ORG = 'org-1';
const USER = 'user-1';

describe('RemoveMembershipUseCase', () => {
  test('unassigns the departing person before removing their unit memberships', async () => {
    const calls: string[] = [];
    const principal: Principal = {
      kind: 'user',
      userId: 'admin-1',
      orgId: ORG,
      capabilities: ['member.manage'],
    };
    const useCase = new RemoveMembershipUseCase(
      {
        findByUserAndOrg: async () => ({
          userId: USER,
          orgId: ORG,
          capabilities: [],
          updatedAt: '2026-01-01T00:00:00.000Z',
        }),
        remove: async () => {
          calls.push('membership.remove');
        },
      } as never,
      { revokeUserFamilies: async () => {} } as never,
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
      { child: () => ({ warn: () => {} }) } as never,
    );
    await useCase.execute({ principal, orgId: ORG, userId: USER });
    expect(calls).toEqual([
      'membership.remove',
      'actor.depart',
      'assignments.depart:org-1:actor-user',
      'units.remove',
      'threads.depart:org-1:actor-user',
    ]);
  });
});
