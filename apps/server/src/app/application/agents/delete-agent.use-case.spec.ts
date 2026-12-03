import { describe, expect, test } from 'bun:test';
import { ForbiddenException } from '@harnesys/brix';
import type { ActorRecord } from '../../domain/actor/actor.ts';
import type { UserPrincipal } from '../../domain/identity/principal.ts';
import { ROLE_PRESETS } from '../../domain/identity/role-presets.ts';
import { MemoryActorStore } from '../actors/actor-directory.fixture.ts';
import { MemoryAgents, memoryAgent } from '../threads/agent.fakes.ts';
import { MemoryThreadMembers, MemoryThreads, memoryThread } from '../threads/thread.fakes.ts';
import { DeleteAgentUseCase } from './delete-agent.use-case.ts';

const ORG = 'org-1';

function actor(id: string): ActorRecord {
  const now = '2026-01-01T00:00:00.000Z';
  return {
    id,
    orgId: ORG,
    kind: 'agent',
    refId: id,
    displayName: id,
    handle: id,
    avatar: null,
    color: null,
    status: 'active',
    listed: true,
    createdAt: now,
    updatedAt: now,
  };
}

function build() {
  const threads = new MemoryThreads();
  const members = new MemoryThreadMembers();
  const actors = new MemoryActorStore();
  actors.rows.set(`${ORG}:agent:agent-1`, actor('agent-1'));
  actors.rows.set(`${ORG}:agent:agent-2`, actor('agent-2'));
  const agents = new MemoryAgents();
  agents.seed(memoryAgent({ id: 'agent-1' }));
  agents.seed(memoryAgent({ id: 'agent-2' }));
  const useCase = new DeleteAgentUseCase(
    agents,
    threads,
    members,
    {
      lifecycle: async () => ({
        activeByThread: async () => undefined,
      }),
      cancel: async () => ({ ok: true }),
    } as never,
    { afterAgentRemoval: async () => {} } as never,
    actors,
    { removeActor: async () => {} } as never,
    {
      runInTransaction: async (_orgId: string, work: () => Promise<void>) => work(),
    } as never,
    {
      departActor: async () => ({ actorId: 'agent-1', issueIds: [] }),
    } as never,
  );
  return { useCase, threads, members, actors, agents };
}

async function addMember(
  members: MemoryThreadMembers,
  threadId: string,
  actorId: string,
): Promise<void> {
  await members.ensure({
    orgId: ORG,
    threadId,
    actorId,
    role: 'member',
    joinedAt: '2026-01-01T00:00:00.000Z',
  });
}

describe('DeleteAgentUseCase thread membership', () => {
  test('keeps a group thread and repoints auto-reply to the next agent member', async () => {
    const { useCase, threads, members } = build();
    threads.seed(
      memoryThread({ id: 'group-1', orgId: ORG, kind: 'group', autoReplyAgentId: 'agent-1' }),
    );
    await addMember(members, 'group-1', 'agent-1');
    await addMember(members, 'group-1', 'agent-2');

    await useCase.execute({ orgId: ORG, agentId: 'agent-1' });

    expect(await threads.findById(ORG, 'group-1')).toMatchObject({
      autoReplyAgentId: 'agent-2',
    });
    expect((await members.listByThread(ORG, 'group-1')).map((row) => row.actorId)).toEqual([
      'agent-2',
    ]);
  });

  test('deletes a personal chat owned by the agent', async () => {
    const { useCase, threads, members } = build();
    threads.seed(memoryThread({ id: 'chat-1', orgId: ORG, kind: 'chat' }));
    await addMember(members, 'chat-1', 'agent-1');

    await useCase.execute({ orgId: ORG, agentId: 'agent-1' });

    expect(await threads.findById(ORG, 'chat-1')).toBeUndefined();
  });

  test('rejects a viewer principal before deleting data', async () => {
    const { useCase, agents } = build();
    const viewer: UserPrincipal = {
      kind: 'user',
      userId: 'viewer-1',
      orgId: ORG,
      capabilities: [...ROLE_PRESETS.viewer],
    };
    await expect(
      useCase.execute({ orgId: ORG, agentId: 'agent-1', principal: viewer }),
    ).rejects.toThrow(ForbiddenException);
    expect(await agents.findById(ORG, 'agent-1')).toBeDefined();
  });
});
