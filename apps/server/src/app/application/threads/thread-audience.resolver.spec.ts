import { describe, expect, test } from 'bun:test';
import { ORG_AUDIENCE } from '../../domain/events-watch/events-watch-audience.ts';
import { NullActorLogger } from '../actors/actor-directory.fixture.ts';
import { MemoryThreadMembers, MemoryThreads, memoryThread } from './thread.fakes.ts';
import { ThreadAudienceResolver } from './thread-audience.resolver.ts';

const ORG = 'org-1';

describe('ThreadAudienceResolver subagent child threads', () => {
  test('child thread inherits an org parent audience', async () => {
    const threads = new MemoryThreads();
    threads.seed(memoryThread({ id: 'parent', orgId: ORG, kind: 'chat', visibility: 'org' }));
    threads.seed(
      memoryThread({
        id: 'child',
        orgId: ORG,
        kind: 'subagent',
        visibility: 'members',
        parentThreadId: 'parent',
      }),
    );
    const resolver = new ThreadAudienceResolver(
      threads,
      new MemoryThreadMembers(),
      new NullActorLogger(),
    );

    await expect(resolver.resolve(ORG, 'child')).resolves.toEqual(ORG_AUDIENCE);
  });

  test('child thread inherits a members parent audience', async () => {
    const threads = new MemoryThreads();
    threads.seed(memoryThread({ id: 'parent', orgId: ORG, kind: 'chat', visibility: 'members' }));
    threads.seed(
      memoryThread({
        id: 'child',
        orgId: ORG,
        kind: 'subagent',
        visibility: 'members',
        parentThreadId: 'parent',
      }),
    );
    const members = new MemoryThreadMembers();
    await members.ensure({
      orgId: ORG,
      threadId: 'parent',
      actorId: 'actor-user',
      role: 'owner',
      joinedAt: '2026-01-01T00:00:00.000Z',
    });
    await members.ensure({
      orgId: ORG,
      threadId: 'child',
      actorId: 'actor-agent',
      role: 'member',
      joinedAt: '2026-01-01T00:00:00.000Z',
    });
    const resolver = new ThreadAudienceResolver(threads, members, new NullActorLogger());

    await expect(resolver.resolve(ORG, 'child')).resolves.toEqual({
      kind: 'actors',
      actorIds: ['actor-user'],
    });
  });

  test('hidden workflow thread is visible to the whole org', async () => {
    const threads = new MemoryThreads();
    threads.seed(
      memoryThread({
        id: 'workflow-thread',
        orgId: ORG,
        kind: 'workflow',
        visibility: 'members',
      }),
    );
    const members = new MemoryThreadMembers();
    await members.ensure({
      orgId: ORG,
      threadId: 'workflow-thread',
      actorId: 'actor-agent',
      role: 'member',
      joinedAt: '2026-01-01T00:00:00.000Z',
    });
    const resolver = new ThreadAudienceResolver(threads, members, new NullActorLogger());

    await expect(resolver.resolve(ORG, 'workflow-thread')).resolves.toEqual(ORG_AUDIENCE);
  });

  test('orphan subagent thread resolves to no audience', async () => {
    const threads = new MemoryThreads();
    threads.seed(
      memoryThread({
        id: 'child',
        orgId: ORG,
        kind: 'subagent',
        visibility: 'members',
        parentThreadId: 'missing',
      }),
    );
    const resolver = new ThreadAudienceResolver(
      threads,
      new MemoryThreadMembers(),
      new NullActorLogger(),
    );

    await expect(resolver.resolve(ORG, 'child')).resolves.toBeNull();
  });
});
