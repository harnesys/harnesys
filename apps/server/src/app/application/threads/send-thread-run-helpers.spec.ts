import { describe, expect, test } from 'bun:test';
import type { ActorRecord } from '../../domain/actor/actor.ts';
import { rosterOf, type ThreadRoster } from '../../domain/thread/thread-roster.ts';
import { MemoryAgents, memoryAgent } from './agent.fakes.ts';
import { resolveThreadResponders } from './send-thread-run-helpers.ts';
import { memoryThread } from './thread.fakes.ts';

const ORG = 'org-1';

function actor(input: {
  id: string;
  kind: 'user' | 'agent';
  status?: 'active' | 'departed';
  displayName?: string;
  refId?: string;
}): ActorRecord {
  const now = '2026-01-01T00:00:00.000Z';
  return {
    id: input.id,
    orgId: ORG,
    kind: input.kind,
    refId: input.refId ?? input.id,
    displayName: input.displayName ?? input.id,
    handle: input.id,
    avatar: null,
    color: null,
    status: input.status ?? 'active',
    listed: true,
    createdAt: now,
    updatedAt: now,
  };
}

function roster(members: Array<{ actor: ActorRecord; role: 'owner' | 'member' }>): ThreadRoster {
  return rosterOf(
    members.map(({ actor: member, role }) => ({
      orgId: ORG,
      threadId: 'thread-1',
      actorId: member.id,
      role,
      joinedAt: '2026-01-01T00:00:00.000Z',
    })),
    members.map((entry) => entry.actor),
  );
}

function agents(): MemoryAgents {
  const registry = new MemoryAgents();
  registry.seed(memoryAgent({ id: 'agent-1', name: 'Atlas' }));
  registry.seed(memoryAgent({ id: 'agent-2', name: 'Beacon' }));
  return registry;
}

describe('resolveThreadResponders', () => {
  test('orders explicit agent mentions before replied-to, auto-reply and the single chat agent', async () => {
    const result = await resolveThreadResponders({
      orgId: ORG,
      thread: memoryThread({
        id: 'thread-1',
        orgId: ORG,
        kind: 'chat',
        autoReplyAgentId: 'agent-2',
      }),
      body: {
        text: 'hello',
        mentionedActorIds: ['actor-agent-1'],
        quote: { threadSeq: 3, author: 'Beacon', text: 'earlier' },
      },
      roster: roster([
        { actor: actor({ id: 'actor-user-1', kind: 'user' }), role: 'owner' },
        {
          actor: actor({
            id: 'actor-agent-1',
            kind: 'agent',
            displayName: 'Atlas',
            refId: 'agent-1',
          }),
          role: 'member',
        },
        {
          actor: actor({
            id: 'actor-agent-2',
            kind: 'agent',
            displayName: 'Beacon',
            refId: 'agent-2',
          }),
          role: 'member',
        },
      ]),
      agents: agents(),
    });

    expect(result).toEqual({ agentIds: ['agent-1', 'agent-2'] });
  });

  test('falls back to the auto-reply agent, then to the single agent of a chat', async () => {
    const auto = await resolveThreadResponders({
      orgId: ORG,
      thread: memoryThread({ id: 'thread-1', orgId: ORG, autoReplyAgentId: 'agent-2' }),
      body: { text: 'hello' },
      roster: roster([
        {
          actor: actor({
            id: 'actor-agent-1',
            kind: 'agent',
            displayName: 'Atlas',
            refId: 'agent-1',
          }),
          role: 'member',
        },
        {
          actor: actor({
            id: 'actor-agent-2',
            kind: 'agent',
            displayName: 'Beacon',
            refId: 'agent-2',
          }),
          role: 'member',
        },
      ]),
      agents: agents(),
    });
    expect(auto.agentIds).toEqual(['agent-2']);

    const single = await resolveThreadResponders({
      orgId: ORG,
      thread: memoryThread({ id: 'thread-1', orgId: ORG }),
      body: { text: 'hello' },
      roster: roster([
        { actor: actor({ id: 'actor-agent-1', kind: 'agent', refId: 'agent-1' }), role: 'member' },
      ]),
      agents: agents(),
    });
    expect(single.agentIds).toEqual(['agent-1']);
  });

  test('mention mode never answers unaddressed messages', async () => {
    const result = await resolveThreadResponders({
      orgId: ORG,
      thread: memoryThread({
        id: 'thread-1',
        orgId: ORG,
        kind: 'group',
        autoReplyAgentId: 'agent-1',
        policy: { version: 2, responderMode: 'mention' },
      }),
      body: { text: 'hello' },
      roster: roster([
        { actor: actor({ id: 'actor-agent-1', kind: 'agent', refId: 'agent-1' }), role: 'member' },
      ]),
      agents: agents(),
    });
    expect(result.agentIds).toEqual([]);
  });

  test('parses text mentions for old clients and never treats people as responders', async () => {
    const result = await resolveThreadResponders({
      orgId: ORG,
      thread: memoryThread({ id: 'thread-1', orgId: ORG, kind: 'group' }),
      body: { text: '@Atlas and @Alice' },
      roster: roster([
        {
          actor: actor({
            id: 'actor-agent-1',
            kind: 'agent',
            displayName: 'Atlas',
            refId: 'agent-1',
          }),
          role: 'member',
        },
        {
          actor: actor({ id: 'actor-user-1', kind: 'user', displayName: 'Alice' }),
          role: 'member',
        },
      ]),
      agents: agents(),
    });
    expect(result.agentIds).toEqual(['agent-1']);
  });

  test('mention gating delivers a group message to every agent and ignores mentions', async () => {
    const result = await resolveThreadResponders({
      orgId: ORG,
      thread: memoryThread({
        id: 'thread-1',
        orgId: ORG,
        kind: 'group',
        autoReplyAgentId: 'agent-1',
        policy: { version: 2, mentionGating: true, responderMode: 'mention' },
      }),
      body: {
        text: '@Beacon hello',
        mentionedActorIds: ['actor-agent-2'],
        quote: { threadSeq: 3, author: 'Beacon', text: 'earlier' },
      },
      roster: roster([
        {
          actor: actor({
            id: 'actor-agent-1',
            kind: 'agent',
            displayName: 'Atlas',
            refId: 'agent-1',
          }),
          role: 'member',
        },
        {
          actor: actor({
            id: 'actor-agent-2',
            kind: 'agent',
            displayName: 'Beacon',
            refId: 'agent-2',
          }),
          role: 'member',
        },
      ]),
      agents: agents(),
    });
    expect(result).toEqual({ agentIds: ['agent-1', 'agent-2'] });
  });

  test('returns an actionable reason for an inactive responder', async () => {
    const result = await resolveThreadResponders({
      orgId: ORG,
      thread: memoryThread({ id: 'thread-1', orgId: ORG, autoReplyAgentId: 'agent-1' }),
      body: { text: 'hello' },
      roster: roster([
        {
          actor: actor({
            id: 'actor-agent-1',
            kind: 'agent',
            status: 'departed',
            refId: 'agent-1',
          }),
          role: 'member',
        },
      ]),
      agents: agents(),
    });
    expect(result.agentIds).toEqual(['agent-1']);
    expect(result.message).toContain('departed');
  });

  test('returns no responder when the thread has no agent member', async () => {
    const result = await resolveThreadResponders({
      orgId: ORG,
      thread: memoryThread({ id: 'thread-1', orgId: ORG, kind: 'chat' }),
      body: { text: 'hello' },
      roster: roster([{ actor: actor({ id: 'actor-user-1', kind: 'user' }), role: 'owner' }]),
      agents: agents(),
    });
    expect(result).toEqual({ agentIds: [] });
  });
});
