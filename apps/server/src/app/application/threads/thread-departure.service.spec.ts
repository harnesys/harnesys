import { describe, expect, test } from 'bun:test';
import type { ActorRecord } from '../../domain/actor/actor.ts';
import { MemoryActorStore } from '../actors/actor-directory.fixture.ts';
import { RepairDeparturesUseCase } from '../actors/repair-departures.use-case.ts';
import { MemoryThreadMembers, MemoryThreads, memoryThread } from './thread.fakes.ts';
import { ThreadAudienceResolver } from './thread-audience.resolver.ts';
import { stubThreadBroadcastNotifier } from './thread-broadcast.fakes.ts';
import { ThreadDepartureService } from './thread-departure.service.ts';

const ORG = 'org-1';

function actor(input: {
  id: string;
  kind: 'user' | 'agent';
  status?: 'active' | 'departed';
}): ActorRecord {
  const now = '2026-01-01T00:00:00.000Z';
  return {
    id: input.id,
    orgId: ORG,
    kind: input.kind,
    refId: input.id,
    displayName: input.id,
    handle: input.id,
    avatar: null,
    color: null,
    status: input.status ?? 'active',
    listed: true,
    createdAt: now,
    updatedAt: now,
  };
}

function build() {
  const threads = new MemoryThreads();
  const members = new MemoryThreadMembers();
  const actors = new MemoryActorStore();
  const audience = Object.create(ThreadAudienceResolver.prototype) as ThreadAudienceResolver;
  audience.invalidate = () => {};
  const service = new ThreadDepartureService(
    threads,
    members,
    actors,
    audience,
    stubThreadBroadcastNotifier(),
  );
  return { threads, members, actors, service };
}

async function addMember(
  members: MemoryThreadMembers,
  threadId: string,
  actorId: string,
  role: 'owner' | 'member',
  joinedAt: string,
): Promise<void> {
  await members.ensure({ orgId: ORG, threadId, actorId, role, joinedAt });
}

describe('ThreadDepartureService', () => {
  test('removes the departing person and promotes the oldest active member', async () => {
    const { threads, members, actors, service } = build();
    threads.seed(memoryThread({ id: 'group-1', orgId: ORG, kind: 'group' }));
    actors.rows.set('user-1', actor({ id: 'user-1', kind: 'user' }));
    actors.rows.set('agent-1', actor({ id: 'agent-1', kind: 'agent' }));
    actors.rows.set('user-2', actor({ id: 'user-2', kind: 'user' }));
    await addMember(members, 'group-1', 'user-1', 'owner', '2026-01-01T00:00:00.000Z');
    await addMember(members, 'group-1', 'agent-1', 'member', '2026-01-02T00:00:00.000Z');
    await addMember(members, 'group-1', 'user-2', 'member', '2026-01-03T00:00:00.000Z');

    const result = await service.departActor(ORG, 'user-1');

    expect(result.promotedThreadIds).toEqual(['group-1']);
    const rows = await members.listByThread(ORG, 'group-1');
    expect(rows.find((row) => row.actorId === 'user-1')).toBeUndefined();
    expect(rows.find((row) => row.actorId === 'agent-1')?.role).toBe('owner');
  });

  test('leaves a private thread orphaned when no active member remains', async () => {
    const { threads, members, actors, service } = build();
    threads.seed(memoryThread({ id: 'chat-1', orgId: ORG, kind: 'chat' }));
    actors.rows.set('user-1', actor({ id: 'user-1', kind: 'user' }));
    actors.rows.set('agent-1', actor({ id: 'agent-1', kind: 'agent', status: 'departed' }));
    await addMember(members, 'chat-1', 'user-1', 'owner', '2026-01-01T00:00:00.000Z');
    await addMember(members, 'chat-1', 'agent-1', 'member', '2026-01-02T00:00:00.000Z');

    const result = await service.departActor(ORG, 'user-1');

    expect(result.promotedThreadIds).toEqual([]);
    const rows = await members.listByThread(ORG, 'chat-1');
    expect(rows).toHaveLength(1);
    expect(rows[0]?.role).toBe('member');
  });

  test('does not touch direct threads', async () => {
    const { threads, members, actors, service } = build();
    threads.seed(memoryThread({ id: 'dm-1', orgId: ORG, kind: 'direct' }));
    actors.rows.set('user-1', actor({ id: 'user-1', kind: 'user' }));
    await addMember(members, 'dm-1', 'user-1', 'owner', '2026-01-01T00:00:00.000Z');

    expect((await service.departActor(ORG, 'user-1')).threadIds).toEqual([]);
    expect(await members.listByThread(ORG, 'dm-1')).toHaveLength(1);
  });
});

describe('RepairDeparturesUseCase', () => {
  test('replays unit membership, assignment and thread cleanup on boot', async () => {
    const { threads, members, actors, service } = build();
    threads.seed(memoryThread({ id: 'group-1', orgId: ORG, kind: 'group' }));
    const departed = actor({ id: 'user-1', kind: 'user', status: 'departed' });
    actors.rows.set('user-1', departed);
    await addMember(members, 'group-1', 'user-1', 'owner', '2026-01-01T00:00:00.000Z');
    const calls: string[] = [];
    const repair = new RepairDeparturesUseCase(
      { list: () => [{ orgId: ORG }] } as never,
      actors,
      {
        listByActor: async () => [{ orgId: ORG, departmentId: 'unit-1', actorId: 'user-1' }],
      } as never,
      {
        removeActor: async () => {
          calls.push('units.remove');
          return 1;
        },
      } as never,
      {
        listByOrg: async () => [{ assigneeActorId: 'user-1', archivedAt: null, closedAt: null }],
      } as never,
      {
        departActor: async () => {
          calls.push('assignments.depart');
          return { actorId: 'user-1', issueIds: ['issue-1'] };
        },
      } as never,
      members,
      service,
      { deleteByActor: async () => 0 } as never,
      { deleteByActor: async () => 0 } as never,
      { deleteByActor: async () => 0 } as never,
      { warn: () => {} } as never,
    );

    const summary = await repair.execute();

    expect(calls).toEqual(['units.remove', 'assignments.depart']);
    expect(summary).toMatchObject({ units: 1, assignments: 1, threads: 1 });
  });

  test('replays a missed thread departure on the next boot', async () => {
    const { threads, members, actors, service } = build();
    threads.seed(memoryThread({ id: 'group-1', orgId: ORG, kind: 'group' }));
    const departed = actor({ id: 'user-1', kind: 'user', status: 'departed' });
    const survivor = actor({ id: 'user-2', kind: 'user' });
    actors.rows.set('user-1', departed);
    actors.rows.set('user-2', survivor);
    await addMember(members, 'group-1', 'user-1', 'owner', '2026-01-01T00:00:00.000Z');
    await addMember(members, 'group-1', 'user-2', 'member', '2026-01-02T00:00:00.000Z');
    const repair = new RepairDeparturesUseCase(
      { list: () => [{ orgId: ORG }] } as never,
      actors,
      { listByActor: async () => [] } as never,
      { removeActor: async () => 0 } as never,
      { listByOrg: async () => [] } as never,
      { departActor: async () => ({ issueIds: [] }) } as never,
      members,
      service,
      { deleteByActor: async () => 0 } as never,
      { deleteByActor: async () => 0 } as never,
      { deleteByActor: async () => 0 } as never,
      { warn: () => {} } as never,
    );

    const summary = await repair.execute();

    expect(summary.threads).toBe(1);
    const rows = await members.listByThread(ORG, 'group-1');
    expect(rows.find((row) => row.actorId === 'user-1')).toBeUndefined();
    expect(rows.find((row) => row.actorId === 'user-2')?.role).toBe('owner');
  });

  test('cleans leftover push subscriptions, preferences, and queued deliveries for departed actors', async () => {
    const { members, actors, service } = build();
    actors.rows.set(
      'user-departed',
      actor({ id: 'user-departed', kind: 'user', status: 'departed' }),
    );
    actors.rows.set('user-active', actor({ id: 'user-active', kind: 'user', status: 'active' }));
    const cleaned: string[] = [];
    const repair = new RepairDeparturesUseCase(
      { list: () => [{ orgId: ORG }] } as never,
      actors,
      { listByActor: async () => [] } as never,
      { removeActor: async () => 0 } as never,
      { listByOrg: async () => [] } as never,
      { departActor: async () => ({ issueIds: [] }) } as never,
      members,
      service,
      {
        deleteByActor: async (orgId: string, actorId: string) => {
          cleaned.push(`push:${orgId}:${actorId}`);
          return 2;
        },
      } as never,
      {
        deleteByActor: async (orgId: string, actorId: string) => {
          cleaned.push(`prefs:${orgId}:${actorId}`);
          return 1;
        },
      } as never,
      {
        deleteByActor: async (orgId: string, actorId: string) => {
          cleaned.push(`queue:${orgId}:${actorId}`);
          return 3;
        },
      } as never,
      { warn: () => {} } as never,
    );

    const summary = await repair.execute();

    expect(cleaned).toEqual([
      `push:${ORG}:user-departed`,
      `prefs:${ORG}:user-departed`,
      `queue:${ORG}:user-departed`,
    ]);
    expect(summary).toMatchObject({
      actors: 1,
      pushSubscriptions: 2,
      notificationPreferences: 1,
      notificationDeliveries: 3,
    });
  });
});
