import { describe, expect, test } from 'bun:test';
import type { ActorRecord } from '../../domain/actor/actor.ts';
import type { AgentRecord } from '../../domain/agent/agent.ts';
import {
  ThreadMemberInvalid,
  ThreadValidationException,
} from '../../domain/thread/thread.error.ts';
import { validateThreadKind } from './create-thread.helpers.ts';

function userActor(id: string): ActorRecord {
  const now = '2026-01-01T00:00:00.000Z';
  return {
    id,
    orgId: 'org-1',
    kind: 'user',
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

function agent(input: { status: 'active' | 'archived' }): AgentRecord {
  const now = '2026-01-01T00:00:00.000Z';
  return {
    id: 'agent-1',
    orgId: 'org-1',
    name: 'Coder',
    role: 'agent',
    instructions: '',
    budgetUsdDaily: null,
    level: 'delegate',
    parentId: null,
    departmentId: null,
    ownerActorId: null,
    executionProfileId: null,
    status: input.status,
    sharedSourceIds: [],
    sourceLevels: {},
    secretNames: [],
    skills: [],
    mcpServers: [],
    enabledPlugins: {},
    defaultModeId: null,
    config: {},
    hooks: [],
    createdAt: now,
    updatedAt: now,
  };
}

function agentActor(id: string, status: 'active' | 'departed' = 'active'): ActorRecord {
  return {
    ...userActor(id),
    kind: 'agent',
    refId: 'agent-1',
    displayName: 'Coder',
    status,
  };
}

describe('create thread kind validation', () => {
  test('agentless chat is rejected with 422', () => {
    let error: unknown;
    try {
      validateThreadKind({
        kind: 'chat',
        agent: null,
        agentActor: null,
        issueId: null,
        creator: userActor('user-1'),
        memberActors: [],
      });
    } catch (caught) {
      error = caught;
    }
    expect(error).toBeInstanceOf(ThreadMemberInvalid);
    expect((error as ThreadMemberInvalid).status).toBe(422);
    expect((error as Error).message).toContain('a chat thread requires an active agent');
  });

  test('chat with an active agent succeeds', () => {
    expect(
      validateThreadKind({
        kind: 'chat',
        agent: agent({ status: 'active' }),
        agentActor: agentActor('actor-agent-1'),
        issueId: null,
        creator: userActor('user-1'),
        memberActors: [],
      }),
    ).toBe('chat');
  });

  test('an archived agent cannot open a new chat', () => {
    expect(() =>
      validateThreadKind({
        kind: 'chat',
        agent: agent({ status: 'archived' }),
        agentActor: agentActor('actor-agent-1'),
        issueId: null,
        creator: userActor('user-1'),
        memberActors: [],
      }),
    ).toThrow('agent Coder is not active');
  });

  test('group with people only still succeeds', () => {
    expect(
      validateThreadKind({
        kind: 'group',
        agent: null,
        agentActor: null,
        issueId: null,
        creator: userActor('user-1'),
        memberActors: [userActor('user-2')],
      }),
    ).toBe('group');
  });
});

describe('create thread hidden kinds', () => {
  test('workflow threads cannot be created through public validation', () => {
    let error: unknown;
    try {
      validateThreadKind({
        kind: 'workflow',
        agent: null,
        agentActor: null,
        issueId: null,
        creator: userActor('user-1'),
        memberActors: [],
      });
    } catch (caught) {
      error = caught;
    }
    expect(error).toBeInstanceOf(ThreadValidationException);
    expect((error as ThreadValidationException).status).toBeUndefined();
    expect((error as Error).message).toBe(
      'thread kind "workflow" is internal and cannot be created through the threads API',
    );
  });
});
