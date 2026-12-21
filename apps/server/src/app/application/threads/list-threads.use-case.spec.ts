import { describe, expect, test } from 'bun:test';
import type { Principal } from '../../domain/identity/principal.ts';
import type { OrgTransactionPort } from '../../domain/persistence/org-transaction.port.ts';
import type { ThreadReadStateRecord } from '../../domain/thread/thread.ts';
import { ThreadReadStateRepositoryPort } from '../../domain/thread/thread-read-state-repository.port.ts';
import { MemoryActorStore } from '../actors/actor-directory.fixture.ts';
import { ListThreadsUseCase } from './list-threads.use-case.ts';
import {
  MemoryThreadMembers,
  MemoryThreads,
  memoryThread,
  StubThreadParticipants,
} from './thread.fakes.ts';

const ORG = 'org-1';
const PRINCIPAL: Principal = {
  kind: 'user',
  userId: 'user-1',
  orgId: ORG,
  capabilities: ['desk.read'],
};

class StubReadStates extends ThreadReadStateRepositoryPort {
  async find(): Promise<ThreadReadStateRecord | undefined> {
    return undefined;
  }
  async listByThreads(): Promise<ThreadReadStateRecord[]> {
    return [];
  }
  async markRead(): Promise<ThreadReadStateRecord> {
    throw new Error('not used');
  }
  async setMuted(): Promise<ThreadReadStateRecord> {
    throw new Error('not used');
  }
}

const TRANSACTIONS: OrgTransactionPort = {
  runInTransaction: async <T>(_orgId: string, work: () => T | Promise<T>) => work(),
  afterCommit: () => {},
};

function build() {
  const threads = new MemoryThreads();
  threads.seed(memoryThread({ id: 'chat-1', orgId: ORG, kind: 'chat', visibility: 'org' }));
  threads.seed(
    memoryThread({
      id: 'workflow-1',
      orgId: ORG,
      kind: 'workflow',
      visibility: 'org',
      title: 'Workflow step',
    }),
  );
  const actors = new MemoryActorStore();
  actors.rows.set(`${ORG}:user:user-1`, {
    id: 'actor-user-1',
    orgId: ORG,
    kind: 'user',
    refId: 'user-1',
    displayName: 'Viewer',
    handle: 'viewer',
    avatar: null,
    color: null,
    status: 'active',
    listed: true,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  });
  const useCase = new ListThreadsUseCase(
    threads,
    new MemoryThreadMembers(),
    new StubReadStates(),
    new StubThreadParticipants(),
    actors,
    {} as never,
    {} as never,
    TRANSACTIONS,
  );
  return useCase;
}

describe('ListThreadsUseCase workflow threads', () => {
  test('hides workflow threads by default', async () => {
    const useCase = build();
    const result = await useCase.execute({ orgId: ORG, principal: PRINCIPAL });
    expect(result.items.map((item) => item.id)).toEqual(['chat-1']);
  });

  test('returns workflow threads when includeWorkflows is enabled', async () => {
    const useCase = build();
    const result = await useCase.execute({
      orgId: ORG,
      principal: PRINCIPAL,
      includeWorkflows: true,
    });
    const ids = result.items.map((item) => item.id).sort();
    expect(ids).toEqual(['chat-1', 'workflow-1']);
    expect(result.items.find((item) => item.id === 'workflow-1')?.kind).toBe('workflow');
  });

  test('does not return workflow threads to principals without desk.read', async () => {
    const useCase = build();
    const result = await useCase.execute({
      orgId: ORG,
      principal: { ...PRINCIPAL, capabilities: [] },
      includeWorkflows: true,
    });
    expect(result.items).toEqual([]);
  });
});
