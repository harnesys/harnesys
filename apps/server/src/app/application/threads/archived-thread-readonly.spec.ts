import { describe, expect, test } from 'bun:test';
import type { Principal } from '../../domain/identity/principal.ts';
import type { IssueBoardRecord } from '../../domain/issue/board.ts';
import type { IssueRecord } from '../../domain/issue/issue.ts';
import type { IssueThreadRunGatePort } from '../../domain/issue/issue-thread-run-gate.port.ts';
import { ThreadValidationException } from '../../domain/thread/thread.error.ts';
import type { ThreadRecord } from '../../domain/thread/thread.ts';
import { IssueThreadRunGateService } from './issue-thread-run-gate.service.ts';
import { SendThreadMessageUseCase } from './send-thread-message.use-case.ts';
import { SendThreadRunUseCase } from './send-thread-run.use-case.ts';
import { SetThreadArchiveUseCase } from './set-thread-archive.use-case.ts';
import { MemoryThreads, memoryThread } from './thread.fakes.ts';

const ORG_ID = 'org-archive';
const ARCHIVED_AT = '2026-12-01T10:00:00.000Z';

const OWNER_PRINCIPAL: Principal = {
  kind: 'user',
  userId: 'user-owner',
  isHostAdmin: false,
  orgId: ORG_ID,
  capabilities: [],
};

function makeIssue(overrides: Partial<IssueRecord> & Pick<IssueRecord, 'id'>): IssueRecord {
  const now = '2026-12-01T00:00:00.000Z';
  return {
    orgId: ORG_ID,
    boardId: 'board-1',
    title: 'Open issue',
    description: '',
    statusKey: 'started',
    priority: 2,
    type: 'task',
    assigneeAgentId: null,
    assigneeActorId: null,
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
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

function makeBoard(id = 'board-1'): IssueBoardRecord {
  return {
    id,
    orgId: ORG_ID,
    name: 'Board',
    description: '',
    departmentId: null,
    statuses: [
      { key: 'started', label: 'Started', category: 'started', order: 0, isEntry: true },
      { key: 'done', label: 'Done', category: 'finished', order: 1, isEntry: false },
    ],
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-01T00:00:00.000Z',
  } as IssueBoardRecord;
}

function buildGate(threads: MemoryThreads, issues: Map<string, IssueRecord>) {
  const boards = new Map<string, IssueBoardRecord>([['board-1', makeBoard()]]);
  return new IssueThreadRunGateService(
    threads,
    { findById: async (_orgId: string, id: string) => issues.get(id) } as never,
    { findById: async (_orgId: string, id: string) => boards.get(id) } as never,
  );
}

function buildSendRun(threads: MemoryThreads, runGate: IssueThreadRunGatePort) {
  let enqueueCalls = 0;
  const sendMessage = {
    execute: async () => {
      enqueueCalls += 1;
      return { status: 'stored', reason: 'no_responder', threadId: 't', threadSeq: 1 };
    },
  };
  const useCase = new SendThreadRunUseCase(
    threads,
    {} as never,
    { threadDir: () => '/tmp' } as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    { listByThread: async () => [] } as never,
    { findById: async () => undefined } as never,
    sendMessage as never,
    { publish: () => {} } as never,
    { assertWrite: async () => {}, resolveUserActor: async () => null } as never,
    {} as never,
    { upsert: async () => {} } as never,
    {
      findByIds: async () => [],
      findByRef: async () => undefined,
      listAll: async () => [],
    } as never,
    {} as never,
    runGate,
    { publishThread: async () => {} } as never,
  );
  return { useCase, enqueueCalls: () => enqueueCalls };
}

function buildSendMessage(threads: MemoryThreads, runGate: IssueThreadRunGatePort) {
  let enqueued = 0;
  const queue = {
    enqueue: async () => {
      enqueued += 1;
      return {
        result: { threadSeq: enqueued, duplicate: false, itemIds: [] },
        event: undefined,
      };
    },
  };
  const useCase = new SendThreadMessageUseCase(
    queue as never,
    threads,
    { drainMessageQueue: async () => ({ status: 'busy' }) } as never,
    { append: async () => {} } as never,
    { emit: () => {} } as never,
    { notify: async () => {} } as never,
    runGate,
  );
  return { useCase, enqueued: () => enqueued };
}

function buildSetArchive(threads: MemoryThreads) {
  return new SetThreadArchiveUseCase(
    threads,
    {
      execute: async ({ thread }: { thread: ThreadRecord }) => ({
        id: thread.id,
        archivedAt: thread.archivedAt ?? null,
      }),
    } as never,
    { assertArchive: async () => {} } as never,
    { publishSummary: async () => {} } as never,
  );
}

describe('archived threads and archived open issues are read-only', () => {
  test('IssueThreadRunGateService rejects archived threads and archived open issues', async () => {
    const threads = new MemoryThreads();
    threads.seed(memoryThread({ id: 'th-active', orgId: ORG_ID, archivedAt: null }));
    threads.seed(memoryThread({ id: 'th-archived', orgId: ORG_ID, archivedAt: ARCHIVED_AT }));
    threads.seed(
      memoryThread({
        id: 'th-issue-archived',
        orgId: ORG_ID,
        kind: 'issue',
        issueId: 'issue-archived',
        archivedAt: null,
      }),
    );
    threads.seed(
      memoryThread({
        id: 'th-issue-open',
        orgId: ORG_ID,
        kind: 'issue',
        issueId: 'issue-open',
        archivedAt: null,
      }),
    );
    const issues = new Map<string, IssueRecord>([
      ['issue-archived', makeIssue({ id: 'issue-archived', archivedAt: ARCHIVED_AT })],
      ['issue-open', makeIssue({ id: 'issue-open', archivedAt: null })],
    ]);
    const gate = buildGate(threads, issues);

    expect(await gate.canStartRun(ORG_ID, 'th-active')).toBe(true);
    expect(await gate.canStartRun(ORG_ID, 'th-archived')).toBe(false);
    expect(await gate.canStartRun(ORG_ID, 'th-issue-archived')).toBe(false);
    expect(await gate.canStartRun(ORG_ID, 'th-issue-open')).toBe(true);
  });

  test('SendThreadRunUseCase rejects archived threads and archived open issues with ThreadValidationException', async () => {
    const threads = new MemoryThreads();
    threads.seed(
      memoryThread({ id: 'th-archived', orgId: ORG_ID, kind: 'group', archivedAt: ARCHIVED_AT }),
    );
    threads.seed(
      memoryThread({
        id: 'th-issue-archived',
        orgId: ORG_ID,
        kind: 'issue',
        issueId: 'issue-archived',
        archivedAt: null,
      }),
    );
    const issues = new Map<string, IssueRecord>([
      ['issue-archived', makeIssue({ id: 'issue-archived', archivedAt: ARCHIVED_AT })],
    ]);
    const gate = buildGate(threads, issues);

    // Even when runGate is stubbed to allow, archived threads are rejected explicitly
    const stubbedRun = buildSendRun(threads, { canStartRun: async () => true });
    await expect(
      stubbedRun.useCase.executeWithDeferral({
        orgId: ORG_ID,
        threadId: 'th-archived',
        body: { text: 'hello' },
        attribution: { via: 'agent' },
      }),
    ).rejects.toThrow(ThreadValidationException);

    // Archived open issue is rejected via IssueThreadRunGateService
    const gatedRun = buildSendRun(threads, gate);
    await expect(
      gatedRun.useCase.executeWithDeferral({
        orgId: ORG_ID,
        threadId: 'th-issue-archived',
        body: { text: 'hello' },
        attribution: { via: 'agent' },
      }),
    ).rejects.toThrow(ThreadValidationException);
    expect(gatedRun.enqueueCalls()).toBe(0);
  });

  test('SendThreadMessageUseCase rejects archived threads and archived open issues with ThreadValidationException', async () => {
    const threads = new MemoryThreads();
    threads.seed(memoryThread({ id: 'th-archived', orgId: ORG_ID, archivedAt: ARCHIVED_AT }));
    threads.seed(
      memoryThread({
        id: 'th-issue-archived',
        orgId: ORG_ID,
        kind: 'issue',
        issueId: 'issue-archived',
        archivedAt: null,
      }),
    );
    const issues = new Map<string, IssueRecord>([
      ['issue-archived', makeIssue({ id: 'issue-archived', archivedAt: ARCHIVED_AT })],
    ]);
    const gate = buildGate(threads, issues);

    const stubbedSend = buildSendMessage(threads, { canStartRun: async () => true });
    await expect(
      stubbedSend.useCase.execute({
        orgId: ORG_ID,
        threadId: 'th-archived',
        text: 'hello',
        targetAgentIds: [],
        attribution: { via: 'agent' },
      }),
    ).rejects.toThrow(ThreadValidationException);
    expect(stubbedSend.enqueued()).toBe(0);

    const gatedSend = buildSendMessage(threads, gate);
    await expect(
      gatedSend.useCase.execute({
        orgId: ORG_ID,
        threadId: 'th-issue-archived',
        text: 'hello',
        targetAgentIds: [],
        attribution: { via: 'agent' },
      }),
    ).rejects.toThrow(ThreadValidationException);
    expect(gatedSend.enqueued()).toBe(0);
  });

  test('restoring an archived thread via SetThreadArchiveUseCase makes it writable and runnable again', async () => {
    const threads = new MemoryThreads();
    threads.seed(
      memoryThread({ id: 'th-restore', orgId: ORG_ID, kind: 'group', archivedAt: ARCHIVED_AT }),
    );
    const gate = buildGate(threads, new Map());
    const setArchive = buildSetArchive(threads);
    const sendMessage = buildSendMessage(threads, gate);
    const sendRun = buildSendRun(threads, gate);

    expect(await gate.canStartRun(ORG_ID, 'th-restore')).toBe(false);

    const restored = await setArchive.execute({
      orgId: ORG_ID,
      threadId: 'th-restore',
      archived: false,
      principal: OWNER_PRINCIPAL,
    });
    expect(restored.archivedAt).toBeNull();
    expect(await gate.canStartRun(ORG_ID, 'th-restore')).toBe(true);

    const sent = await sendMessage.useCase.execute({
      orgId: ORG_ID,
      threadId: 'th-restore',
      text: 'back online',
      targetAgentIds: [],
      attribution: { via: 'agent' },
    });
    expect(sent).toMatchObject({ status: 'stored', threadId: 'th-restore' });

    const runResult = await sendRun.useCase.executeWithDeferral({
      orgId: ORG_ID,
      threadId: 'th-restore',
      body: { text: 'back online' },
      attribution: { via: 'agent' },
    });
    expect(runResult.accepted).toMatchObject({ status: 'stored' });
  });
});
