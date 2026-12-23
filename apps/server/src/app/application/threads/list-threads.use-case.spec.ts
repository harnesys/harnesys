import { describe, expect, test } from 'bun:test';
import type { Principal } from '../../domain/identity/principal.ts';
import type { OrgTransactionPort } from '../../domain/persistence/org-transaction.port.ts';
import type { ThreadReadStateRecord } from '../../domain/thread/thread.ts';
import { ThreadReadStateRepositoryPort } from '../../domain/thread/thread-read-state-repository.port.ts';
import type { IssueBoardRecord, IssueRecord } from '@harnesys/studio-shared';
import type { ThreadActiveRun } from '../../domain/thread/thread.ts';
import type { IssueBoardRepositoryPort } from '../../domain/issue/board-repository.port.ts';
import type { IssueRepositoryPort } from '../../domain/issue/issue-repository.port.ts';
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

function build(input: {
  issues?: IssueRecord[];
  boards?: IssueBoardRecord[];
  activeRuns?: ThreadActiveRun[];
} = {}) {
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
  if (input.activeRuns !== undefined) {
    threads.listActiveRuns = async () => input.activeRuns ?? [];
  }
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
  const issues = {
    listByOrg: async () => input.issues ?? [],
  } as unknown as IssueRepositoryPort;
  const boards = {
    listByOrg: async () => input.boards ?? [],
  } as unknown as IssueBoardRepositoryPort;
  return new ListThreadsUseCase(
    threads,
    new MemoryThreadMembers(),
    new StubReadStates(),
    new StubThreadParticipants(),
    actors,
    {} as never,
    {} as never,
    TRANSACTIONS,
    issues,
    boards,
  );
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


describe('ListThreadsUseCase filters', () => {
  test('filters threads by sidebar category', async () => {
    const useCase = build();
    const threads = (useCase as unknown as { threads: MemoryThreads }).threads;
    threads.seed(memoryThread({ id: 'run-1', orgId: ORG, kind: 'chat', metadata: { origin: 'automation' } }));
    threads.seed(memoryThread({ id: 'dm-1', orgId: ORG, kind: 'direct' }));
    threads.seed(memoryThread({ id: 'group-1', orgId: ORG, kind: 'group' }));
    threads.seed(memoryThread({ id: 'issue-1', orgId: ORG, kind: 'issue', issueId: 'issue-a' }));
    threads.seed(
      memoryThread({ id: 'eval-1', orgId: ORG, kind: 'chat', metadata: { origin: 'eval' } }),
    );
    const result = await useCase.execute({
      orgId: ORG,
      principal: PRINCIPAL,
      categories: ['agents', 'issues'],
    });
    expect(result.items.map((item) => item.id).sort()).toEqual(['chat-1', 'issue-1']);
  });

  test('filters issue threads by board, status, finished state and activity on the server', async () => {
    const issues: IssueRecord[] = [
      { id: 'issue-a', boardId: 'board-1', statusKey: 'todo' } as IssueRecord,
      { id: 'issue-b', boardId: 'board-1', statusKey: 'done' } as IssueRecord,
      { id: 'issue-c', boardId: 'board-2', statusKey: 'todo' } as IssueRecord,
    ];
    const boards: IssueBoardRecord[] = [
      {
        id: 'board-1',
        statuses: [
          { key: 'todo', label: 'Todo', category: 'started', order: 0 },
          { key: 'done', label: 'Done', category: 'finished', order: 1 },
        ],
      } as IssueBoardRecord,
      {
        id: 'board-2',
        statuses: [{ key: 'todo', label: 'Todo', category: 'started', order: 0 }],
      } as IssueBoardRecord,
    ];
    const useCase = build({
      issues,
      boards,
      activeRuns: [
        {
          orgId: ORG,
          threadId: 'issue-b',
          runId: 'run-b',
          status: 'running',
          jobId: null,
          projectId: 'p1',
          agentId: null,
          startedAt: '2026-01-01T00:00:00.000Z',
          updatedAt: '2026-01-01T00:00:00.000Z',
        } as ThreadActiveRun,
      ],
    });
    const threads = (useCase as unknown as { threads: MemoryThreads }).threads;
    threads.seed(memoryThread({ id: 'issue-a', orgId: ORG, kind: 'issue', issueId: 'issue-a' }));
    threads.seed(memoryThread({ id: 'issue-b', orgId: ORG, kind: 'issue', issueId: 'issue-b' }));
    threads.seed(memoryThread({ id: 'issue-c', orgId: ORG, kind: 'issue', issueId: 'issue-c' }));

    const base = {
      orgId: ORG,
      principal: PRINCIPAL,
      categories: ['issues'] as const,
    };
    const byBoard = await useCase.execute({ ...base, issueBoardId: 'board-1' });
    expect(byBoard.items.map((item) => item.id).sort()).toEqual(['issue-a', 'issue-b']);

    const byStatus = await useCase.execute({ ...base, issueStatusKeys: ['todo'] });
    expect(byStatus.items.map((item) => item.id).sort()).toEqual(['issue-a', 'issue-c']);

    const activeOnly = await useCase.execute({ ...base, onlyActive: true });
    expect(activeOnly.items.map((item) => item.id)).toEqual(['issue-b']);

    const withoutFinished = await useCase.execute({ ...base, excludeFinished: true });
    expect(withoutFinished.items.map((item) => item.id).sort()).toEqual(['issue-a', 'issue-c']);
  });
});
