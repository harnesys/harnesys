import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { RunAcceptedResponse } from '@harnesys/contracts';
import { FireIssueUseCase } from '../../application/issues/fire-issue.use-case.ts';
import { MemoryAgents, memoryAgent } from '../../application/threads/agent.fakes.ts';
import { CreateThreadUseCase } from '../../application/threads/create-thread.use-case.ts';
import type { SendThreadRunUseCase } from '../../application/threads/send-thread-run.use-case.ts';
import type { AgentRegistryPort } from '../../domain/agent/agent-registry.port.ts';
import type { EventBusPort } from '../../domain/events/event-bus.port.ts';
import type { UserRepository } from '../../domain/identity/user-repository.port.ts';
import type { IssueBoardRepositoryPort } from '../../domain/issue/board-repository.port.ts';
import type { IssuePatch, IssueRecord } from '../../domain/issue/issue.ts';
import type { IssueAttachmentRepositoryPort } from '../../domain/issue/issue-attachment-repository.port.ts';
import type { IssueEventsPort } from '../../domain/issue/issue-events.port.ts';
import { IssueRepositoryPort } from '../../domain/issue/issue-repository.port.ts';
import type { IssueLabelRepositoryPort } from '../../domain/issue/label-repository.port.ts';
import type { LocalExecutorPort } from '../../domain/thread/local-executor.port.ts';
import { ThreadAgentRepositoryPort } from '../../domain/thread/thread-agent-repository.port.ts';
import type { ThreadEventsPort } from '../../domain/thread/thread-events.port.ts';
import type { ThreadParticipantRepositoryPort } from '../../domain/thread/thread-participant-repository.port.ts';
import { RecordingLogger } from '../persistence/sqlite/persistence-session.fixture.ts';
import { OrgTransactionStore } from '../persistence/transaction/org-transaction.store.ts';
import { ThreadAgentRepositoryAdapter } from './thread-agent-repository.adapter.ts';
import {
  AGENT_A,
  createThreadRepoHarness,
  ISSUE_ID,
  ORG_1,
  type ThreadRepoHarness,
} from './thread-repository.fixture.ts';

const USER_ID = 'user-1';
const AT = '2026-01-01T00:00:00.000Z';

class FakeIssues extends IssueRepositoryPort {
  record: IssueRecord;
  readonly updates: IssueRecord[] = [];

  constructor(record: IssueRecord) {
    super();
    this.record = record;
  }

  async listByOrg(): Promise<IssueRecord[]> {
    return [this.record];
  }

  async findById(_orgId: string, id: string): Promise<IssueRecord | undefined> {
    return id === this.record.id ? this.record : undefined;
  }

  async listChildren(): Promise<IssueRecord[]> {
    return [];
  }

  insert(): never {
    throw new Error('not used');
  }

  async update(_orgId: string, _id: string, patch: IssuePatch): Promise<IssueRecord> {
    this.record = { ...this.record, ...patch };
    this.updates.push(this.record);
    return this.record;
  }

  async delete(): Promise<void> {}

  async clearLabelFromAll(): Promise<void> {}
}

class FailingThreadAgents extends ThreadAgentRepositoryPort {
  constructor(private readonly inner: ThreadAgentRepositoryAdapter) {
    super();
  }

  async ensure(): Promise<never> {
    throw new Error('membership write failed');
  }

  async listByThread(orgId: string, threadId: string) {
    return this.inner.listByThread(orgId, threadId);
  }

  async listByThreads(orgId: string, threadIds: string[]) {
    return this.inner.listByThreads(orgId, threadIds);
  }

  async remove(orgId: string, threadId: string, agentId: string): Promise<void> {
    await this.inner.remove(orgId, threadId, agentId);
  }

  async listThreadIdsByAgent(orgId: string, agentId: string) {
    return this.inner.listThreadIdsByAgent(orgId, agentId);
  }
}

function issueOf(): IssueRecord {
  return {
    id: ISSUE_ID,
    orgId: ORG_1,
    boardId: 'board-1',
    title: 'Ship it',
    description: '',
    statusKey: 'todo',
    priority: 2,
    type: 'task',
    assigneeAgentId: null,
    labels: [],
    parentIssueId: null,
    dueDate: null,
    closedAt: null,
    fireTrail: [],
    blockedReason: null,
    retryAt: null,
    sourceId: null,
    workspaceSubpath: null,
    branch: null,
    worktreeOnStatus: null,
    archivedAt: null,
    createdAt: AT,
    updatedAt: AT,
  };
}

describe('thread write atomicity', () => {
  let home: string;
  let h: ThreadRepoHarness;
  let transactions: OrgTransactionStore;

  beforeEach(() => {
    home = mkdtempSync(join(tmpdir(), 'harnesys-thread-atomic-'));
    h = createThreadRepoHarness(home);
    h.seedAgent(AGENT_A, 'alpha');
    h.seedIssue();
    transactions = new OrgTransactionStore(h.provider, new RecordingLogger());
  });

  afterEach(() => {
    h.dispose();
    rmSync(home, { recursive: true, force: true });
  });

  function createUseCase(threadAgents: ThreadAgentRepositoryPort): CreateThreadUseCase {
    const agents = new MemoryAgents();
    agents.seed(memoryAgent({ id: AGENT_A, name: 'alpha', orgId: ORG_1 }));
    const participants: Pick<ThreadParticipantRepositoryPort, 'listByThread'> = {
      listByThread: async () => [],
    };
    const users: Pick<UserRepository, 'findById'> = {
      findById: async () => ({
        id: USER_ID,
        login: 'ada',
        name: 'Ada',
        avatar: null,
        color: null,
        passwordHash: '',
        createdAt: AT,
        updatedAt: AT,
      }),
    };
    const executor: Pick<LocalExecutorPort, 'events'> = {
      events: async () => Promise.reject(new Error('not used')),
    };
    const events: Pick<EventBusPort, 'publish'> = { publish: () => {} };
    const issues: Pick<IssueRepositoryPort, 'findById'> = {
      findById: () => Promise.resolve(undefined),
    };
    return new CreateThreadUseCase(
      h.adapter,
      threadAgents,
      participants as ThreadParticipantRepositoryPort,
      agents as AgentRegistryPort,
      users as UserRepository,
      executor as LocalExecutorPort,
      events as EventBusPort,
      issues as IssueRepositoryPort,
      transactions,
    );
  }

  function fireUseCase(
    threadAgents: ThreadAgentRepositoryPort,
    issues: FakeIssues,
  ): FireIssueUseCase {
    const boards: Pick<IssueBoardRepositoryPort, 'findById'> = {
      findById: () => Promise.resolve(undefined),
    };
    const labels: Pick<IssueLabelRepositoryPort, 'findById'> = {
      findById: () => Promise.resolve(undefined),
    };
    const attachments: Pick<IssueAttachmentRepositoryPort, 'listByIssue'> = {
      listByIssue: () => Promise.resolve([]),
    };
    const issueEvents: Pick<IssueEventsPort, 'emit'> = { emit: () => {} };
    const threadEvents: Pick<ThreadEventsPort, 'emit'> = { emit: () => {} };
    const sendThreadRun: Pick<SendThreadRunUseCase, 'execute'> = {
      execute: async (): Promise<RunAcceptedResponse> => ({
        status: 'queued',
        runId: crypto.randomUUID(),
        threadId: crypto.randomUUID(),
      }),
    };
    return new FireIssueUseCase(
      issues,
      boards as IssueBoardRepositoryPort,
      labels as IssueLabelRepositoryPort,
      attachments as IssueAttachmentRepositoryPort,
      h.adapter,
      threadAgents,
      issueEvents as IssueEventsPort,
      threadEvents as ThreadEventsPort,
      sendThreadRun as SendThreadRunUseCase,
      transactions,
      new RecordingLogger(),
    );
  }

  test('create commits the thread and its membership together', async () => {
    const useCase = createUseCase(new ThreadAgentRepositoryAdapter(h.provider));
    const thread = await useCase.execute({
      orgId: ORG_1,
      body: { agentId: AGENT_A, title: 'Atomic' },
    });

    expect(await h.adapter.findById(ORG_1, thread.id)).toMatchObject({ title: 'Atomic' });
    expect(h.countRows('thread_agents')).toBe(1);
  });

  test('create rolls the thread back when the membership write fails', async () => {
    const useCase = createUseCase(
      new FailingThreadAgents(new ThreadAgentRepositoryAdapter(h.provider)),
    );

    await expect(
      useCase.execute({ orgId: ORG_1, body: { agentId: AGENT_A, title: 'Rollback' } }),
    ).rejects.toThrow('membership write failed');

    expect(await h.adapter.listByOrg(ORG_1)).toEqual([]);
    expect(h.countRows('thread_agents')).toBe(0);
  });

  test('fire rolls the find+insert+membership unit back when membership fails', async () => {
    const issues = new FakeIssues(issueOf());
    const useCase = fireUseCase(
      new FailingThreadAgents(new ThreadAgentRepositoryAdapter(h.provider)),
      issues,
    );

    const result = await useCase.execute({
      orgId: ORG_1,
      issueId: ISSUE_ID,
      agentId: AGENT_A,
      statusKey: 'todo',
      reason: 'rule',
      matchedLabelId: null,
    });

    expect(result.outcome).toBe('failed');
    expect(await h.adapter.findByIssueAndAgent(ORG_1, ISSUE_ID, AGENT_A)).toBeUndefined();
    expect(h.countRows('thread_agents')).toBe(0);
  });

  test('fire persists the issue thread and its membership when the dispatch is accepted', async () => {
    const issues = new FakeIssues(issueOf());
    const useCase = fireUseCase(new ThreadAgentRepositoryAdapter(h.provider), issues);

    const result = await useCase.execute({
      orgId: ORG_1,
      issueId: ISSUE_ID,
      agentId: AGENT_A,
      statusKey: 'todo',
      reason: 'rule',
      matchedLabelId: null,
    });

    expect(result.outcome).toBe('fired');
    const thread = await h.adapter.findByIssueAndAgent(ORG_1, ISSUE_ID, AGENT_A);
    expect(thread?.kind).toBe('issue');
    expect(h.countRows('thread_agents')).toBe(1);
  });

  test('markRead updates the read timestamp in one statement', async () => {
    await h.adapter.insert(h.baseThread('thread-read'));
    const sqlite = (await h.provider.openOrg(ORG_1)).sqlite;
    if (sqlite === undefined) {
      throw new Error('sqlite session expected');
    }
    const statements: string[] = [];
    const original = sqlite.prepare.bind(sqlite);
    sqlite.prepare = ((sql: string) => {
      statements.push(sql);
      return original(sql);
    }) as typeof sqlite.prepare;

    try {
      const read = await h.adapter.markRead(ORG_1, 'thread-read', '2027-01-01T00:00:00.000Z');
      expect(read.lastReadAt).toBe('2027-01-01T00:00:00.000Z');
    } finally {
      sqlite.prepare = original;
    }

    expect(statements.filter((sql) => /^update/i.test(sql.trim()))).toHaveLength(1);
  });
});
