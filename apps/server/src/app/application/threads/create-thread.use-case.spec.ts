import { describe, expect, test } from 'bun:test';
import type { CreateThreadBody } from '@harnesys/contracts';
import type { ActorRecord } from '../../domain/actor/actor.ts';
import type { AgentRecord } from '../../domain/agent/agent.ts';
import type { Principal } from '../../domain/identity/principal.ts';
import { ThreadValidationException } from '../../domain/thread/thread.error.ts';
import type { ThreadRecord } from '../../domain/thread/thread.ts';
import { CreateThreadUseCase } from './create-thread.use-case.ts';
import { MemoryThreads } from './thread.fakes.ts';
import { ThreadCreationService } from './thread-creation.service.ts';

const ORG = 'org-1';
const AGENT_ID = 'agent-1';
const ISSUE_ID = 'issue-1';
const ACTOR_USER_1 = 'actor-user-1';
const ACTOR_USER_2 = 'actor-user-2';
const ACTOR_AGENT = 'actor-agent-1';
const NOW = '2026-01-01T00:00:00.000Z';

const PRINCIPAL: Principal = {
  kind: 'user',
  userId: 'user-1',
  orgId: ORG,
  capabilities: ['desk.read', 'desk.write'],
  isHostAdmin: false,
};

function untrustedCreateThreadBody(value: Record<string, unknown>): CreateThreadBody {
  const body: unknown = value;
  return body as CreateThreadBody;
}

function actor(input: { id: string; kind: 'user' | 'agent'; refId: string }): ActorRecord {
  return {
    id: input.id,
    orgId: ORG,
    kind: input.kind,
    refId: input.refId,
    displayName: input.id,
    handle: input.id,
    avatar: null,
    color: null,
    status: 'active',
    listed: true,
    createdAt: NOW,
    updatedAt: NOW,
  };
}

const AGENT: AgentRecord = {
  id: AGENT_ID,
  orgId: ORG,
  name: 'Coder',
  role: 'agent',
  instructions: '',
  budgetUsdDaily: null,
  level: 'delegate',
  parentId: null,
  departmentId: null,
  ownerActorId: null,
  executionProfileId: null,
  status: 'active',
  sharedSourceIds: [],
  sourceLevels: {},
  secretNames: [],
  skills: [],
  mcpServers: [],
  enabledPlugins: {},
  defaultModeId: null,
  config: {},
  hooks: [],
  createdAt: NOW,
  updatedAt: NOW,
};

function setup() {
  const actors = new Map<string, ActorRecord>([
    [ACTOR_USER_1, actor({ id: ACTOR_USER_1, kind: 'user', refId: 'user-1' })],
    [ACTOR_USER_2, actor({ id: ACTOR_USER_2, kind: 'user', refId: 'user-2' })],
    [ACTOR_AGENT, actor({ id: ACTOR_AGENT, kind: 'agent', refId: AGENT_ID })],
  ]);
  const members: Array<{
    orgId: string;
    threadId: string;
    actorId: string;
    role: 'owner' | 'member';
    joinedAt: string;
  }> = [];
  const threads = new MemoryThreads();
  const inserted: ThreadRecord[] = [];
  const originalInsert = threads.insert.bind(threads);
  threads.insert = async (rec) => {
    const row = await originalInsert(rec);
    inserted.push(row);
    return row;
  };
  const actorDirectory = {
    async ensureAgentActor() {
      const actorAgent = actors.get(ACTOR_AGENT);
      if (actorAgent === undefined) {
        throw new Error('missing agent actor');
      }
      return actorAgent;
    },
  };
  const actorResolver = {
    async resolveRequired() {
      return ACTOR_USER_1;
    },
  };
  const agents = {
    async findById(_orgId: string, id: string) {
      return id === AGENT_ID ? AGENT : undefined;
    },
  };
  const actorPort = {
    async findById(_orgId: string, id: string) {
      return actors.get(id) ?? null;
    },
    async listAll() {
      return [...actors.values()];
    },
  };
  const service = new ThreadCreationService(
    threads,
    {
      async ensure(row: (typeof members)[number]) {
        members.push(row);
      },
      async listByThreads(_orgId: string, ids: string[]) {
        return members.filter((row) => ids.includes(row.threadId));
      },
    } as never,
    {
      async markRead() {},
      async listByThreads() {
        return [];
      },
    } as never,
    {
      async listByThread() {
        return [];
      },
    } as never,
    agents as never,
    actorPort as never,
    actorDirectory as never,
    actorResolver as never,
    { publish() {} } as never,
    {
      async findById(_orgId: string, id: string) {
        return id === ISSUE_ID ? { id: ISSUE_ID } : undefined;
      },
    } as never,
    {
      runInTransaction<T>(_orgId: string, fn: () => Promise<T>) {
        return fn();
      },
    } as never,
    { async assertCreate() {} } as never,
    { async publishSummary() {} } as never,
  );
  const useCase = new CreateThreadUseCase(service, threads, {} as never);
  return { useCase, inserted, members };
}

describe('CreateThreadUseCase public kinds', () => {
  test('creates chat, group and issue threads through the public use case', async () => {
    for (const input of [
      { body: { kind: 'chat' as const, agentId: AGENT_ID }, expected: 'chat' as const },
      {
        body: { kind: 'group' as const, memberActorIds: [ACTOR_USER_2] },
        expected: 'group' as const,
      },
      {
        body: { kind: 'issue' as const, agentId: AGENT_ID, issueId: ISSUE_ID },
        expected: 'issue' as const,
      },
    ]) {
      const { useCase, inserted } = setup();
      const created = await useCase.execute({
        orgId: ORG,
        principal: PRINCIPAL,
        body: input.body,
      });
      expect(created.kind).toBe(input.expected);
      expect(inserted).toHaveLength(1);
      expect(inserted[0]?.kind).toBe(input.expected);
    }
  });

  test('rejects kind "workflow" without inserting any thread', async () => {
    const { useCase, inserted } = setup();
    let caught: unknown;
    try {
      await useCase.execute({
        orgId: ORG,
        principal: PRINCIPAL,
        // Deliberately bypass the public contract type to verify the runtime guard.
        body: untrustedCreateThreadBody({ kind: 'workflow', agentId: AGENT_ID }),
      });
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(ThreadValidationException);
    expect((caught as Error).message).toBe(
      'thread kind "workflow" is internal and cannot be created through the threads API',
    );
    expect(inserted).toEqual([]);
  });

  test('direct threads are still rejected on POST /threads in favor of /threads/dm', async () => {
    const { useCase } = setup();
    await expect(
      useCase.execute({ orgId: ORG, principal: PRINCIPAL, body: { kind: 'direct' } }),
    ).rejects.toThrow('direct threads are created through POST /threads/dm, not POST /threads');
  });
});
