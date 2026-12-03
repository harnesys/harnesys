import { describe, expect, test } from 'bun:test';
import type { IssueBoardPublic } from '@harnesys/contracts';
import { actor, agentRecord, harness, ORG, SCOPE, useCases } from './org-admin.port.fixture.ts';

describe('OrgAdminPackPort owners and boards', () => {
  test('sets and clears an agent owner after validating an active person actor', async () => {
    const owner = actor({ id: 'actor-owner', kind: 'user', refId: 'user-owner' });
    const target = agentRecord({ id: 'agent-target' });
    const { port, calls } = harness({
      actorRows: [actor(), owner],
      agentRows: [target],
    });
    const set = await port.agentOwnerSet(SCOPE, {
      agentId: 'agent-target',
      ownerActorId: 'actor-owner',
    });
    expect(set).toEqual({
      agentId: 'agent-target',
      ownerActorId: 'actor-owner',
      owner: {
        id: 'actor-owner',
        kind: 'user',
        displayName: 'Master',
        handle: null,
        avatar: null,
        color: null,
        status: 'active',
      },
    });
    const cleared = await port.agentOwnerSet(SCOPE, {
      agentId: 'agent-target',
      ownerActorId: null,
    });
    expect(cleared.owner).toBeNull();
    expect(calls.filter((call) => call.method === 'agents.update')).toHaveLength(2);
  });

  test('rejects an owner who is not an active person', async () => {
    const agentOwner = actor({ id: 'actor-agent', kind: 'agent', refId: 'agent-other' });
    const departed = actor({ id: 'actor-departed', kind: 'user', status: 'departed' });
    const { port } = harness({ actorRows: [actor(), agentOwner, departed] });
    await expect(
      port.agentOwnerSet(SCOPE, { agentId: 'agent-target', ownerActorId: 'actor-agent' }),
    ).rejects.toThrow('expected user');
    await expect(
      port.agentOwnerSet(SCOPE, { agentId: 'agent-target', ownerActorId: 'actor-departed' }),
    ).rejects.toThrow('departed');
    await expect(
      port.agentOwnerSet(SCOPE, { agentId: 'agent-target', ownerActorId: 'actor-missing' }),
    ).rejects.toThrow('not found');
  });

  test('board owning unit goes through UpdateIssueBoardUseCase', async () => {
    const calls: unknown[] = [];
    const board = { id: 'board-1', departmentId: 'unit-1' } as IssueBoardPublic;
    const port = harness({
      useCases: useCases({
        boards: {
          update: {
            execute: async (input: unknown) => {
              calls.push(input);
              return { board };
            },
          },
        },
      }),
    }).port;
    expect(await port.boardUnitSet(SCOPE, { boardId: 'board-1', departmentId: 'unit-1' })).toBe(
      board,
    );
    expect(calls).toEqual([{ orgId: ORG, boardId: 'board-1', body: { departmentId: 'unit-1' } }]);
  });
});
