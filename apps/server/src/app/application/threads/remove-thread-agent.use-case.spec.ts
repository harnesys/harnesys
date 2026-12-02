import { describe, expect, test } from 'bun:test';
import {
  ThreadNotFoundException,
  ThreadValidationException,
} from '../../domain/thread/thread.error.ts';
import { MemoryAgents, memoryAgent } from './agent.fakes.ts';
import { RemoveThreadAgentUseCase } from './remove-thread-agent.use-case.ts';
import {
  MemoryThreadMembers,
  MemoryThreads,
  memoryThread,
  StubThreadParticipants,
} from './thread.fakes.ts';

function build() {
  const threads = new MemoryThreads();
  const members = new MemoryThreadMembers();
  const agents = new MemoryAgents();
  agents.seed(memoryAgent({ id: 'agent-1' }));
  agents.seed(memoryAgent({ id: 'agent-2' }));
  return {
    threads,
    members,
    useCase: new RemoveThreadAgentUseCase(threads, members, new StubThreadParticipants(), agents),
  };
}

describe('RemoveThreadAgentUseCase', () => {
  test('rejects removing the only agent of a chat thread without touching membership', async () => {
    const { threads, members, useCase } = build();
    threads.seed(memoryThread({ id: 'thread-1', kind: 'chat' }));
    await members.ensure('org-1', 'thread-1', 'agent-1');

    await expect(
      useCase.execute({ orgId: 'org-1', threadId: 'thread-1', agentId: 'agent-1' }),
    ).rejects.toThrow(ThreadValidationException);
    expect((await members.listByThread('org-1', 'thread-1')).map((row) => row.agentId)).toEqual([
      'agent-1',
    ]);
  });

  test('rejects removing the last agent of a group thread', async () => {
    const { threads, members, useCase } = build();
    threads.seed(memoryThread({ id: 'thread-1', kind: 'group' }));
    await members.ensure('org-1', 'thread-1', 'agent-1');

    await expect(
      useCase.execute({ orgId: 'org-1', threadId: 'thread-1', agentId: 'agent-1' }),
    ).rejects.toThrow(ThreadValidationException);
    expect(await members.listByThread('org-1', 'thread-1')).toHaveLength(1);
  });

  test('moves auto-reply to a remaining member before removing the agent', async () => {
    const { threads, members, useCase } = build();
    threads.seed(memoryThread({ id: 'thread-1', kind: 'group', autoReplyAgentId: 'agent-1' }));
    await members.ensure('org-1', 'thread-1', 'agent-1');
    await members.ensure('org-1', 'thread-1', 'agent-2');

    const summary = await useCase.execute({
      orgId: 'org-1',
      threadId: 'thread-1',
      agentId: 'agent-1',
    });

    expect(summary.autoReplyAgentId).toBe('agent-2');
    expect((await members.listByThread('org-1', 'thread-1')).map((row) => row.agentId)).toEqual([
      'agent-2',
    ]);
  });

  test('rejects removing a non-member', async () => {
    const { threads, members, useCase } = build();
    threads.seed(memoryThread({ id: 'thread-1', kind: 'group' }));
    await members.ensure('org-1', 'thread-1', 'agent-1');

    await expect(
      useCase.execute({ orgId: 'org-1', threadId: 'thread-1', agentId: 'agent-2' }),
    ).rejects.toThrow(ThreadNotFoundException);
    expect(await members.listByThread('org-1', 'thread-1')).toHaveLength(1);
  });
});
