import { Database } from 'bun:sqlite';
import { afterAll, describe, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { HttpException } from '@harnesys/brix';
import type { ThreadQueueDrainResult } from '../../domain/thread/local-executor.port.ts';
import { LocalExecutorPort } from '../../domain/thread/local-executor.port.ts';
import { withOrgSqlite } from '../../infra/org-sqlite/org-sqlite-session.ts';
import { enqueueThreadMessage } from '../../infra/org-sqlite/thread-message-queue.store.ts';
import { PersistenceProvider } from '../../infra/persistence/persistence-provider.ts';
import { RecordingLogger } from '../../infra/persistence/sqlite/persistence-session.fixture.ts';
import { SqlitePersistenceProvider } from '../../infra/persistence/sqlite/sqlite-persistence-provider.ts';
import { OrgTransactionStore } from '../../infra/persistence/transaction/org-transaction.store.ts';
import { StubLayout } from '../../infra/runtime/prepare-org-target.fixtures.ts';
import { MemoryThreadMembers, MemoryThreads, memoryThread } from './thread.fakes.ts';
import { ThreadMessageQueueUseCase } from './thread-message-queue.use-case.ts';

interface QueueHarness {
  useCase: ThreadMessageQueueUseCase;
  provider: PersistenceProvider;
  transactions: OrgTransactionStore;
  threads: MemoryThreads;
  members: MemoryThreadMembers;
}

function queueUseCase(layout: TempLayout, executor: LocalExecutorPort): QueueHarness {
  const provider = new SqlitePersistenceProvider(layout);
  const threads = new MemoryThreads();
  const members = new MemoryThreadMembers();
  const transactions = new OrgTransactionStore(provider, new RecordingLogger());
  const useCase = new ThreadMessageQueueUseCase(provider, executor, transactions, threads, members);
  return { useCase, provider, transactions, threads, members };
}

function seedThread(layout: TempLayout, orgId: string, threadId: string): void {
  withOrgSqlite(layout, orgId, () => {});
  const raw = new Database(layout.orgDbPath(orgId));
  try {
    raw.exec('PRAGMA foreign_keys = OFF;');
    raw.exec(
      `INSERT OR IGNORE INTO threads (id, org_id, title, kind, metadata, created_at, updated_at, last_read_at)
       VALUES ('${threadId}', '${orgId}', 't', 'chat', '{}', datetime('now'), datetime('now'), datetime('now'))`,
    );
    raw.exec(
      `INSERT OR IGNORE INTO agents (id, org_id, name, role, instructions, model, created_at, updated_at)
       VALUES ('agent-1', '${orgId}', 'agent-1', 'agent', '', 'model', datetime('now'), datetime('now'))`,
    );
  } finally {
    raw.close();
  }
}

class TempLayout extends StubLayout {
  constructor(private readonly dir: string) {
    super(dir);
  }
  override orgDbPath(orgId?: string): string {
    return join(this.dir, `${orgId ?? ''}.db`);
  }
  override ensureOrgDir(): void {}
}

interface ExecutorStub {
  drain: ThreadQueueDrainResult;
}

class StubExecutor extends LocalExecutorPort {
  constructor(private readonly stub: ExecutorStub) {
    super();
  }
  drainMessageQueue(): Promise<ThreadQueueDrainResult> {
    return Promise.resolve(this.stub.drain);
  }
  lifecycle = (): Promise<never> => Promise.reject(new Error('not used'));
  events = (): Promise<never> => Promise.reject(new Error('not used'));
  sessionFor = (): Promise<never> => Promise.reject(new Error('not used'));
  send = (): Promise<never> => Promise.reject(new Error('not used'));
  enqueueThreadMessage = (): Promise<never> => Promise.reject(new Error('not used'));
  compact = (): Promise<never> => Promise.reject(new Error('not used'));
  cancelCompact = (): Promise<never> => Promise.reject(new Error('not used'));
  undoThreadCompact = (): Promise<never> => Promise.reject(new Error('not used'));
  cancel = (): Promise<never> => Promise.reject(new Error('not used'));
  retry = (): Promise<never> => Promise.reject(new Error('not used'));
  truncateThreadFrom = (): Promise<never> => Promise.reject(new Error('not used'));
  removeThreadEvent = (): Promise<never> => Promise.reject(new Error('not used'));
  stream = (): Promise<never> => Promise.reject(new Error('not used'));
  tickWaitTimers = (): Promise<never> => Promise.reject(new Error('not used'));
  wakeRuns = (): Promise<never> => Promise.reject(new Error('not used'));
  countWaitingTimers = (): Promise<never> => Promise.reject(new Error('not used'));
  listMcpServers = (): Promise<never> => Promise.reject(new Error('not used'));
  invalidateRuntime = (): Promise<never> => Promise.reject(new Error('not used'));
}

const root = mkdtempSync(join(tmpdir(), 'tmq-'));
const layout = new TempLayout(root);

afterAll(() => {
  rmSync(root, { recursive: true, force: true });
});

describe('thread message queue deliver', () => {
  test('deliver on busy running run keeps the item queued for steering', async () => {
    const stub: ExecutorStub = { drain: { status: 'busy' } };
    const { useCase, provider, transactions } = queueUseCase(layout, new StubExecutor(stub));
    seedThread(layout, 'org-1', 'thread-1');
    await enqueueThreadMessage(transactions, provider, 'org-1', {
      threadId: 'thread-1',
      text: 'steer me',
    });
    const queued = await useCase.list({ orgId: 'org-1', threadId: 'thread-1' });
    await useCase.deliver({
      orgId: 'org-1',
      threadId: 'thread-1',
      itemId: queued.items[0]?.itemId ?? '',
    });
    const items = await useCase.list({ orgId: 'org-1', threadId: 'thread-1' });
    expect(items.items).toHaveLength(1);
  });

  test('deliver with unknown item returns 404', async () => {
    const stub: ExecutorStub = { drain: { status: 'busy' } };
    const { useCase } = queueUseCase(layout, new StubExecutor(stub));
    const error = await useCase
      .deliver({ orgId: 'org-1', threadId: 'thread-1', itemId: 'missing' })
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(HttpException);
    expect((error as HttpException).errorCode).toBe('QUEUE_ITEM_NOT_FOUND');
  });

  test('needs_input run returns 409 pending_ask', async () => {
    const stub: ExecutorStub = { drain: { status: 'busy', reason: 'pending_ask' } };
    const { useCase, provider, transactions } = queueUseCase(layout, new StubExecutor(stub));
    seedThread(layout, 'org-1', 'thread-1');
    await enqueueThreadMessage(transactions, provider, 'org-1', {
      threadId: 'thread-1',
      text: 'hold',
    });
    const items = await useCase.list({ orgId: 'org-1', threadId: 'thread-1' });
    const itemId = items.items[0]?.itemId ?? '';
    const error = await useCase
      .deliver({ orgId: 'org-1', threadId: 'thread-1', itemId })
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(HttpException);
    expect(error as HttpException).toHaveProperty('errorCode', 'pending_ask');
  });
});

describe('thread message queue enqueue', () => {
  test('stores FIFO, dedupes the client event id, and defers while busy', async () => {
    const stub: ExecutorStub = { drain: { status: 'busy' } };
    const { useCase, threads, members } = queueUseCase(layout, new StubExecutor(stub));
    seedThread(layout, 'org-fifo', 'thread-fifo');
    threads.seed(memoryThread({ id: 'thread-fifo', orgId: 'org-fifo' }));
    await members.ensure('org-fifo', 'thread-fifo', 'agent-1');

    await useCase.enqueue({
      orgId: 'org-fifo',
      threadId: 'thread-fifo',
      body: { text: 'first', clientEventId: 'ce-1' },
    });
    await useCase.enqueue({
      orgId: 'org-fifo',
      threadId: 'thread-fifo',
      body: { text: 'second', clientEventId: 'ce-2' },
    });
    await useCase.enqueue({
      orgId: 'org-fifo',
      threadId: 'thread-fifo',
      body: { text: 'first', clientEventId: 'ce-1' },
    });

    const queued = await useCase.list({ orgId: 'org-fifo', threadId: 'thread-fifo' });
    expect(queued.items.map((item) => item.text)).toEqual(['first', 'second']);
    expect(queued.items).toHaveLength(2);
  });
});
