import { describe, expect, test } from 'bun:test';
import type { ActorRecord } from '../../domain/actor/actor.ts';
import { MemoryActorStore } from './actor-directory.fixture.ts';
import { ActorPublicAssembler } from './actor-public-assembler.ts';

const NOW = '2026-01-01T00:00:00.000Z';
const ORG = 'org-1';

function actor(
  id: string,
  kind: 'user' | 'agent',
  refId: string,
  displayName: string,
  status: 'active' | 'inactive' | 'departed' = 'active',
): ActorRecord {
  return {
    id,
    orgId: ORG,
    kind,
    refId,
    displayName,
    handle: null,
    avatar: null,
    color: null,
    status,
    listed: true,
    lastSeenAt: null,
    createdAt: NOW,
    updatedAt: NOW,
  };
}

describe('ActorPublicAssembler', () => {
  test('batch loads units and agent owners and leaves open assignments unset', async () => {
    const actors = new MemoryActorStore();
    const owner = actor('actor-owner', 'user', 'user-1', 'Anna Petrova');
    const agent = actor('actor-agent', 'agent', 'agent-1', 'Coder');
    const departed = actor('actor-old', 'agent', 'agent-old', 'Old Coder', 'departed');
    actors.rows.set('owner', owner);
    actors.rows.set('agent', agent);
    actors.rows.set('old', departed);
    actors.unitMemberships.push(
      {
        actorId: agent.id,
        unitId: 'u-1',
        unitName: 'Platform',
        role: 'member',
        isPrimary: false,
      },
      {
        actorId: agent.id,
        unitId: 'u-2',
        unitName: 'Engineering',
        role: 'deputy',
        isPrimary: true,
      },
    );
    actors.agentOwners.set('agent-1', owner);
    const assignments = {
      countOpenAssignments: async () => [{ actorId: agent.id, count: 2 }],
    } as never;
    const presence = {
      snapshot: () => ({ available: true, onlineActorIds: new Set<string>() }),
    };
    const assembler = new ActorPublicAssembler(actors, assignments, presence as never);

    const [assembledAgent, assembledUser, assembledDeparted] = await assembler.assembleMany(ORG, [
      agent,
      owner,
      departed,
    ]);

    expect(assembledAgent?.units.map((unit) => unit.id)).toEqual(['u-2', 'u-1']);
    expect(assembledAgent?.units[0]).toMatchObject({ role: 'deputy', isPrimary: true });
    expect(assembledAgent?.owner?.displayName).toBe('Anna Petrova');
    expect(assembledAgent?.assignable).toBe(true);
    expect(assembledAgent?.openAssignments).toBe(2);
    expect(assembledUser?.openAssignments).toBe(0);
    expect(assembledUser?.owner).toBeNull();
    expect(assembledUser?.units).toEqual([]);
    expect(assembledDeparted?.assignable).toBe(false);
  });
});
