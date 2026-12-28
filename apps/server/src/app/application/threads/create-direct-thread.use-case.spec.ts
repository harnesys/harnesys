import { describe, expect, test } from 'bun:test';
import type { Principal } from '../../domain/identity/principal.ts';
import {
  ThreadConflictException,
  ThreadValidationException,
} from '../../domain/thread/thread.error.ts';
import { mapThreadConstraintError } from '../../infra/thread/thread-constraint-error.ts';
import { MemoryActorStore } from '../actors/actor-directory.fixture.ts';
import { CreateDirectThreadUseCase } from './create-direct-thread.use-case.ts';
import { CreateThreadUseCase } from './create-thread.use-case.ts';
import { MemoryThreads, memoryThread } from './thread.fakes.ts';
import { ThreadAccessService } from './thread-access.service.ts';

const ORG = 'org-1';
const USER = 'user-1';
const AGENT_ACTOR = 'actor-agent-1';

function actor(input: { id: string; kind: 'user' | 'agent'; refId: string }) {
  const now = '2026-01-01T00:00:00.000Z';
  return {
    id: input.id,
    orgId: ORG,
    kind: input.kind,
    refId: input.refId,
    displayName: input.id,
    handle: input.id,
    avatar: null,
    color: null,
    status: 'active' as const,
    listed: true,
    createdAt: now,
    updatedAt: now,
  };
}

describe('CreateDirectThreadUseCase agent chat', () => {
  test('the /threads/dm agent path still creates a chat with the agent', async () => {
    const actors = new MemoryActorStore();
    actors.rows.set(
      `${ORG}:user:${USER}`,
      actor({ id: 'actor-user-1', kind: 'user', refId: USER }),
    );
    actors.rows.set(
      `${ORG}:agent:agent-1`,
      actor({ id: AGENT_ACTOR, kind: 'agent', refId: 'agent-1' }),
    );
    const threads = new MemoryThreads();
    let captured: { body: { agentId?: string; kind?: string } } | undefined;
    const createThread = Object.create(CreateThreadUseCase.prototype) as CreateThreadUseCase;
    createThread.execute = async (request) => {
      captured = request as never;
      return {} as never;
    };
    const access = Object.create(ThreadAccessService.prototype) as ThreadAccessService;
    access.assertCreate = async () => {};
    const useCase = new CreateDirectThreadUseCase(
      threads,
      {} as never,
      {} as never,
      actors,
      { resolveRequired: async () => 'actor-user-1' } as never,
      createThread,
      {} as never,
      {} as never,
      {} as never,
      access,
      { publishThread: async () => {} } as never,
    );
    const principal: Principal = {
      kind: 'user',
      userId: USER,
      orgId: ORG,
      capabilities: ['desk.read', 'desk.write'],
      isHostAdmin: false,
    };

    await useCase.execute({ orgId: ORG, principal, body: { actorId: AGENT_ACTOR } });

    expect(captured).toMatchObject({
      orgId: ORG,
      body: { kind: 'chat', agentId: 'agent-1' },
    });
  });

  test('openPersonDirect catches unique conflict outside transaction and returns winning DM thread', async () => {
    const actors = new MemoryActorStore();
    actors.rows.set(
      `${ORG}:user:${USER}`,
      actor({ id: 'actor-user-1', kind: 'user', refId: USER }),
    );
    actors.rows.set(
      `${ORG}:user:user-2`,
      actor({ id: 'actor-user-2', kind: 'user', refId: 'user-2' }),
    );
    const winning = memoryThread({
      id: 'dm-winner',
      orgId: ORG,
      kind: 'direct',
      dmKey: 'actor-user-1:actor-user-2',
    });
    const threads = new MemoryThreads();
    let dmKeyReads = 0;
    threads.findByDmKey = async () => {
      dmKeyReads += 1;
      return dmKeyReads === 1 ? undefined : winning;
    };
    threads.insert = async () => {
      throw new ThreadConflictException('thread already exists');
    };
    threads.seed(winning);
    const access = Object.create(ThreadAccessService.prototype) as ThreadAccessService;
    access.assertCreate = async () => {};
    let txCalls = 0;
    const useCase = new CreateDirectThreadUseCase(
      threads,
      {} as never,
      {} as never,
      actors,
      { resolveRequired: async () => 'actor-user-1' } as never,
      {} as never,
      {
        execute: async ({ thread }: { thread: { id: string } }) => ({
          id: thread.id,
          kind: 'direct',
        }),
      } as never,
      {
        runInTransaction: async <T>(_orgId: string, work: () => Promise<T>) => {
          txCalls += 1;
          return work();
        },
        afterCommit: () => {},
      } as never,
      { publish: () => {} } as never,
      access,
      { publishThread: async () => {} } as never,
    );
    const principal: Principal = {
      kind: 'user',
      userId: USER,
      orgId: ORG,
      capabilities: ['desk.read', 'desk.write'],
      isHostAdmin: false,
    };

    const result = await useCase.execute({
      orgId: ORG,
      principal,
      body: { actorId: 'actor-user-2' },
    });

    expect(txCalls).toBe(1);
    expect(dmKeyReads).toBe(2);
    expect(result.id).toBe('dm-winner');
  });

  test('mapThreadConstraintError separates unique violations from foreign key violations', () => {
    expect(mapThreadConstraintError({ code: '23505' })).toBeInstanceOf(ThreadConflictException);
    expect(mapThreadConstraintError({ code: 'SQLITE_CONSTRAINT_UNIQUE' })).toBeInstanceOf(
      ThreadConflictException,
    );
    expect(mapThreadConstraintError({ code: '23503' })).toBeInstanceOf(ThreadValidationException);
    expect(mapThreadConstraintError({ code: 'SQLITE_CONSTRAINT_FOREIGNKEY' })).toBeInstanceOf(
      ThreadValidationException,
    );
  });
});
