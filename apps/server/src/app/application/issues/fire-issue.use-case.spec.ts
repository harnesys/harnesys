import { describe, expect, test } from 'bun:test';
import { Logger } from '@harnesys/brix';
import type { BoardStatus, IssueBoardRecord } from '../../domain/issue/board.ts';
import type { IssueRecord } from '../../domain/issue/issue.ts';
import type { IssueDomainEvent } from '../../domain/issue/issue-events.port.ts';
import { IssueEventsPort } from '../../domain/issue/issue-events.port.ts';
import { OrgTransactionPort } from '../../domain/persistence/org-transaction.port.ts';
import { ConcurrentOrgTransactionException } from '../../domain/persistence/transaction.error.ts';
import type { ThreadRecord } from '../../domain/thread/thread.ts';
import type { ThreadRunEvent } from '../../domain/thread/thread-events.port.ts';
import { ThreadEventsPort } from '../../domain/thread/thread-events.port.ts';
import { MemoryThreadMembers, MemoryThreads, memoryThread } from '../threads/thread.fakes.ts';
import { stubActorDirectory } from './assignment.test-fakes.ts';
import { MemoryBoards, MemoryIssues, MemoryLabels } from './create-issue.use-case.fakes.ts';
import { FireIssueUseCase } from './fire-issue.use-case.ts';

const NOW = new Date(0).toISOString();
const ORG_ID = 'org-1';
const ISSUE_ID = 'issue-1';
const THREAD_ID = 'thread-1';
const RUN_ID = 'run-1';
const AGENT_ID = 'agent-1';

function boardRecord(): IssueBoardRecord {
  const status: BoardStatus = {
    key: 'todo',
    label: 'Todo',
    category: 'started',
    order: 0,
    isEntry: true,
  };
  return {
    id: 'board-1',
    orgId: ORG_ID,
    name: 'Board',
    description: '',
    color: '#000000',
    icon: 'box',
    status: 'active',
    archivedAt: null,
    createdAt: NOW,
    updatedAt: NOW,
    statuses: [status],
    rules: [],
  };
}

function issueRecord(): IssueRecord {
  return {
    id: ISSUE_ID,
    orgId: ORG_ID,
    boardId: 'board-1',
    title: 'Fix the loop',
    description: '',
    statusKey: 'todo',
    priority: 3,
    type: 'task',
    assigneeAgentId: AGENT_ID,
    assigneeActorId: 'actor-agent-1',
    assignee: null,
    assignedByActorId: null,
    assignedBy: null,
    assignedAt: null,
    createdByActorId: null,
    createdBy: null,
    labels: [],
    parentIssueId: null,
    startDate: null,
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
    createdAt: NOW,
    updatedAt: NOW,
  };
}

class IssueThreads extends MemoryThreads {
  constructor(private readonly issueThread: ThreadRecord) {
    super();
    this.seed(issueThread);
  }

  override async findByIssueAndAgent(): Promise<ThreadRecord | undefined> {
    return this.rows.get(this.issueThread.id);
  }
}

class ScriptedTransactions extends OrgTransactionPort {
  calls = 0;

  private readonly pending: Array<Array<() => void | Promise<void>>> = [];

  constructor(private readonly failOnCall: number | null = null) {
    super();
  }

  async runInTransaction<T>(orgId: string, work: () => T | Promise<T>): Promise<T> {
    this.calls += 1;
    if (this.calls === this.failOnCall) {
      throw new ConcurrentOrgTransactionException(orgId);
    }
    const callbacks: Array<() => void | Promise<void>> = [];
    this.pending.push(callbacks);
    try {
      return await work();
    } finally {
      this.pending.pop();
      for (const callback of callbacks) {
        await callback();
      }
    }
  }

  afterCommit(_orgId: string, work: () => void | Promise<void>): void {
    const callbacks = this.pending.at(-1);
    if (callbacks === undefined) {
      throw new Error('afterCommit called outside a transaction');
    }
    callbacks.push(work);
  }
}

class RecordingIssueEvents extends IssueEventsPort {
  readonly emitted: IssueDomainEvent[] = [];

  subscribe(): () => void {
    return () => {};
  }

  override emit(_orgId: string, event: IssueDomainEvent): void {
    this.emitted.push(event);
  }
}

class RecordingThreadEvents extends ThreadEventsPort {
  readonly emitted: ThreadRunEvent[] = [];

  subscribe(): () => void {
    return () => {};
  }

  override emit(_orgId: string, event: ThreadRunEvent): void {
    this.emitted.push(event);
  }
}

class RecordingLogger extends Logger {
  readonly warnings: string[] = [];

  child(): Logger {
    return this;
  }

  info(): void {}

  debug(): void {}

  warn(_obj: object, msg: string): void {
    this.warnings.push(msg);
  }

  error(): void {}
}

describe('FireIssueUseCase bookkeeping after run acceptance', () => {
  test('a bookkeeping transaction failure still reports fired and writes no lastError', async () => {
    const issues = new MemoryIssues();
    await issues.insert(issueRecord());
    const thread: ThreadRecord = memoryThread({
      id: THREAD_ID,
      orgId: ORG_ID,
      kind: 'issue',
      issueId: ISSUE_ID,
      metadata: {},
    });
    const threads = new IssueThreads(thread);
    const transactions = new ScriptedTransactions(2);
    const events = new RecordingIssueEvents();
    const threadEvents = new RecordingThreadEvents();
    const logger = new RecordingLogger();
    const notifier = { publishThread: async () => {} } as never;
    const sendThreadRun = {
      execute: async () => ({ status: 'queued', runId: RUN_ID, threadId: THREAD_ID }),
    } as never;
    const useCase = new FireIssueUseCase(
      issues,
      new MemoryBoards(boardRecord()),
      new MemoryLabels(),
      { listByIssue: async () => [] } as never,
      { findById: async () => null } as never,
      threads,
      new MemoryThreadMembers(),
      stubActorDirectory(),
      events,
      threadEvents,
      sendThreadRun,
      transactions,
      notifier,
      logger,
    );

    const result = await useCase.execute({
      orgId: ORG_ID,
      issueId: ISSUE_ID,
      agentId: AGENT_ID,
      statusKey: 'todo',
      reason: 'rule',
      matchedLabelId: null,
    });

    expect(result).toEqual({ outcome: 'fired', runId: RUN_ID });
    expect(transactions.calls).toBe(2);
    expect(threads.rows.get(THREAD_ID)?.metadata.lastError).toBeUndefined();
    expect((await issues.findById(ORG_ID, ISSUE_ID))?.fireTrail).toEqual([]);
    expect(threadEvents.emitted).toEqual([]);
    expect(events.emitted).toEqual([]);
    expect(logger.warnings).toContain('issue fire bookkeeping failed after run acceptance');
  });
});
