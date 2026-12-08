import { describe, expect, test } from 'bun:test';
import { MemoryActorStore } from '../../application/actors/actor-directory.fixture.ts';
import {
  MemoryThreadMembers,
  MemoryThreads,
  memoryThread,
  StubThreadParticipants,
} from '../../application/threads/thread.fakes.ts';
import type { ActorRecord } from '../../domain/actor/actor.ts';
import { ThreadParticipantRepositoryPort } from '../../domain/thread/thread-participant-repository.port.ts';
import { groupMembersOf } from './group-members.ts';

const ORG = 'org-1';
const THREAD = 'thread-1';

function actor(id: string, kind: 'user' | 'agent', displayName: string, refId = id): ActorRecord {
  const now = '2026-01-01T00:00:00.000Z';
  return {
    id,
    orgId: ORG,
    kind,
    refId,
    displayName,
    handle: displayName.toLowerCase(),
    avatar: null,
    color: null,
    status: 'active',
    listed: true,
    lastSeenAt: null,
    createdAt: now,
    updatedAt: now,
  };
}

describe('groupMembersOf', () => {
  test('includes people and agents from thread members plus external participants', async () => {
    const threads = new MemoryThreads();
    threads.seed(memoryThread({ id: THREAD, orgId: ORG, kind: 'group' }));
    const members = new MemoryThreadMembers();
    const actors = new MemoryActorStore();
    const agent = actor('actor-agent', 'agent', 'Coder', 'agent-1');
    const person = actor('actor-user', 'user', 'Alice');
    actors.rows.set('actor-agent', agent);
    actors.rows.set('actor-user', person);
    for (const member of [agent, person]) {
      await members.ensure({
        orgId: ORG,
        threadId: THREAD,
        actorId: member.id,
        role: 'member',
        joinedAt: '2026-01-01T00:00:00.000Z',
      });
    }
    const participants = Object.create(
      ThreadParticipantRepositoryPort.prototype,
    ) as StubThreadParticipants;
    participants.listByThread = async () => [
      {
        id: 'participant-1',
        orgId: ORG,
        threadId: THREAD,
        provider: 'telegram',
        providerUserId: '42',
        displayName: 'External Bob',
        username: 'bob',
        role: 'member',
        firstSeenAt: '2026-01-01T00:00:00.000Z',
        lastSeenAt: null,
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-01T00:00:00.000Z',
      },
    ];

    const roster = await groupMembersOf(
      {
        orgId: ORG,
        threads,
        threadMembers: members,
        actors,
        participants,
      },
      THREAD,
      'agent-1',
    );

    expect(roster?.map((member) => member.name)).toEqual(['Coder', 'Alice', 'External Bob']);
    expect(roster?.find((member) => member.name === 'Coder')?.isSelf).toBe(true);
  });
});
