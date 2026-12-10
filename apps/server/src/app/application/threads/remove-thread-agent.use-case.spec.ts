import { describe, expect, test } from 'bun:test';
import {
  ThreadNotFoundException,
  ThreadValidationException,
} from '../../domain/thread/thread.error.ts';
import { MemoryActorStore } from '../actors/actor-directory.fixture.ts';
import { MemoryAgents, memoryAgent } from './agent.fakes.ts';
import { RemoveThreadAgentUseCase } from './remove-thread-agent.use-case.ts';
import { MemoryThreadMembers, MemoryThreads, memoryThread } from './thread.fakes.ts';
import { toThreadSummary } from './thread.helpers.ts';
import { ThreadAccessService } from './thread-access.service.ts';
import { ThreadAudienceResolver } from './thread-audience.resolver.ts';
import { ThreadBroadcastNotifier } from './thread-broadcast.notifier.ts';
import { ThreadSummaryAssembler } from './thread-summary.assembler.ts';

function stubAssembler(autoReplyAgentId: string | null): ThreadSummaryAssembler {
  const stub = Object.create(ThreadSummaryAssembler.prototype) as ThreadSummaryAssembler;
  stub.execute = async () =>
    toThreadSummary({
      thread: memoryThread({ id: 'thread-1', kind: 'group', autoReplyAgentId }),
      members: [],
      participants: [],
      active: null,
      unread: false,
    });
  return stub;
}

function stubNotifier(): ThreadBroadcastNotifier {
  const stub = Object.create(ThreadBroadcastNotifier.prototype) as ThreadBroadcastNotifier;
  stub.publishThread = async () => {};
  stub.publishSummary = async () => {};
  stub.publishRemoved = () => {};
  return stub;
}

function build() {
  const threads = new MemoryThreads();
  const members = new MemoryThreadMembers();
  const actors = new MemoryActorStore();
  const agents = new MemoryAgents();
  agents.seed(memoryAgent({ id: 'agent-1' }));
  agents.seed(memoryAgent({ id: 'agent-2' }));
  seedAgentActor(actors, 'agent-1');
  seedAgentActor(actors, 'agent-2');
  const audience = Object.create(ThreadAudienceResolver.prototype) as ThreadAudienceResolver;
  audience.invalidate = () => {};
  return {
    threads,
    members,
    agents,
    useCase: new RemoveThreadAgentUseCase(
      threads,
      members,
      actors,
      stubAssembler('agent-2'),
      Object.create(ThreadAccessService.prototype) as ThreadAccessService,
      audience,
      stubNotifier(),
    ),
  };
}

function actorId(agentId: string): string {
  return `actor-${agentId}`;
}

function seedAgentActor(actors: MemoryActorStore, agentId: string): void {
  const now = new Date().toISOString();
  actors.rows.set(`org-1:agent:${agentId}`, {
    id: actorId(agentId),
    orgId: 'org-1',
    kind: 'agent',
    refId: agentId,
    displayName: agentId,
    handle: null,
    avatar: null,
    color: null,
    status: 'active',
    listed: true,
    createdAt: now,
    updatedAt: now,
  });
}

function ensureMember(
  members: MemoryThreadMembers,
  threadId: string,
  agentId: string,
): Promise<unknown> {
  return members.ensure({
    orgId: 'org-1',
    threadId,
    actorId: actorId(agentId),
    role: 'member',
    joinedAt: new Date().toISOString(),
  });
}

describe('RemoveThreadAgentUseCase', () => {
  test('rejects removing the only agent of a chat thread without touching membership', async () => {
    const { threads, members, useCase } = build();
    threads.seed(memoryThread({ id: 'thread-1', kind: 'chat' }));
    await ensureMember(members, 'thread-1', 'agent-1');

    await expect(
      useCase.execute({ orgId: 'org-1', threadId: 'thread-1', agentId: 'agent-1' }),
    ).rejects.toThrow(ThreadValidationException);
    expect((await members.listByThread('org-1', 'thread-1')).map((row) => row.actorId)).toEqual([
      actorId('agent-1'),
    ]);
  });

  test('rejects removing the last agent of a group thread', async () => {
    const { threads, members, useCase } = build();
    threads.seed(memoryThread({ id: 'thread-1', kind: 'group' }));
    await ensureMember(members, 'thread-1', 'agent-1');

    await expect(
      useCase.execute({ orgId: 'org-1', threadId: 'thread-1', agentId: 'agent-1' }),
    ).rejects.toThrow(ThreadValidationException);
    expect(await members.listByThread('org-1', 'thread-1')).toHaveLength(1);
  });

  test('moves auto-reply to a remaining member before removing the agent', async () => {
    const { threads, members, useCase } = build();
    threads.seed(memoryThread({ id: 'thread-1', kind: 'group', autoReplyAgentId: 'agent-1' }));
    await ensureMember(members, 'thread-1', 'agent-1');
    await ensureMember(members, 'thread-1', 'agent-2');

    const summary = await useCase.execute({
      orgId: 'org-1',
      threadId: 'thread-1',
      agentId: 'agent-1',
    });

    expect(summary.autoReplyAgentId).toBe('agent-2');
    expect((await members.listByThread('org-1', 'thread-1')).map((row) => row.actorId)).toEqual([
      actorId('agent-2'),
    ]);
  });

  test('rejects removing a non-member', async () => {
    const { threads, members, useCase } = build();
    threads.seed(memoryThread({ id: 'thread-1', kind: 'group' }));
    await ensureMember(members, 'thread-1', 'agent-1');

    await expect(
      useCase.execute({ orgId: 'org-1', threadId: 'thread-1', agentId: 'agent-2' }),
    ).rejects.toThrow(ThreadNotFoundException);
    expect(await members.listByThread('org-1', 'thread-1')).toHaveLength(1);
  });
});
