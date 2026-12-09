import { Database } from 'bun:sqlite';
import { afterAll, describe, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { OrgAudit } from '../../domain/fleet/org-audit.port.ts';
import {
  bindOrgTransactions,
  unbindOrgTransactions,
} from '../../domain/persistence/transaction-context.ts';
import type { ThreadQueueDrainResult } from '../../domain/thread/local-executor.port.ts';
import { LocalExecutorPort } from '../../domain/thread/local-executor.port.ts';
import type { ThreadRunEvent } from '../../domain/thread/thread-events.port.ts';
import { ThreadEventsPort } from '../../domain/thread/thread-events.port.ts';
import { withOrgSqlite } from '../../infra/org-sqlite/org-sqlite-session.ts';
import { listQueuedThreadMessages } from '../../infra/org-sqlite/thread-message-queue.store.ts';
import { RecordingLogger } from '../../infra/persistence/sqlite/persistence-session.fixture.ts';
import { SqlitePersistenceProvider } from '../../infra/persistence/sqlite/sqlite-persistence-provider.ts';
import { OrgTransactionStore } from '../../infra/persistence/transaction/org-transaction.store.ts';
import { StubLayout } from '../../infra/runtime/prepare-org-target.fixtures.ts';
import { ThreadMessageQueueAdapter } from '../../infra/thread/thread-message-queue.adapter.ts';
import { SendThreadMessageUseCase } from './send-thread-message.use-case.ts';
import { MemoryThreads, memoryThread } from './thread.fakes.ts';
import { ThreadMentionNotifier } from './thread-mention.notifier.ts';

const THREAD_ID = 'thread-send';

class TempLayout extends StubLayout {
  constructor(private readonly dir: string) {
    super(dir);
  }
  override orgDbPath(orgId?: string): string {
    return join(this.dir, `${orgId ?? ''}.db`);
  }
  override ensureOrgDir(): void {}
  override identityDbPath(): string {
    return join(this.dir, 'identity.db');
  }
}

class RecordingAudit extends OrgAudit {
  readonly rows: string[] = [];
  async append(orgId: string): Promise<void> {
    this.rows.push(orgId);
  }
  async list(): Promise<{ items: []; total: number }> {
    return { items: [], total: 0 };
  }
}

class RecordingEvents extends ThreadEventsPort {
  readonly events: ThreadRunEvent[] = [];
  subscribe(): () => void {
    return () => {};
  }
  emit(_orgId: string, event: ThreadRunEvent): void {
    this.events.push(event);
  }
}

class StubExecutor extends LocalExecutorPort {
  drains = 0;
  constructor(private readonly result: ThreadQueueDrainResult) {
    super();
  }
  drainMessageQueue(): Promise<ThreadQueueDrainResult> {
    this.drains += 1;
    return Promise.resolve(this.result);
  }
  lifecycle = (): Promise<never> => Promise.reject(new Error('not used'));
  events = (): Promise<never> => Promise.reject(new Error('not used'));
  sessionFor = (): Promise<never> => Promise.reject(new Error('not used'));
  send = (): Promise<never> => Promise.reject(new Error('not used'));
  enqueueThreadMessage = (): Promise<never> => Promise.reject(new Error('not used'));
  compact = (): Promise<never> => Promise.reject(new Error('not used'));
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

interface SendHarness {
  send: SendThreadMessageUseCase;
  provider: SqlitePersistenceProvider;
  events: RecordingEvents;
  executor: StubExecutor;
  audit: RecordingAudit;
}

function harness(layout: TempLayout, orgId: string): SendHarness {
  const provider = new SqlitePersistenceProvider(layout);
  const events = new RecordingEvents();
  const audit = new RecordingAudit();
  const executor = new StubExecutor({ status: 'busy' });
  const threads = new MemoryThreads();
  threads.seed(memoryThread({ id: THREAD_ID, orgId }));
  const transactions = new OrgTransactionStore(provider, new RecordingLogger());
  unbindOrgTransactions();
  bindOrgTransactions(transactions);
  const notifier = Object.create(ThreadMentionNotifier.prototype) as ThreadMentionNotifier;
  notifier.notify = async () => {};
  const send = new SendThreadMessageUseCase(
    new ThreadMessageQueueAdapter(transactions, provider),
    threads,
    executor,
    audit,
    events,
    notifier,
    { canStartRun: async () => true },
  );
  return { send, provider, events, executor, audit };
}

function seedThread(layout: TempLayout, orgId: string, threadId: string): void {
  withOrgSqlite(layout, orgId, () => {});
  const raw = new Database(layout.orgDbPath(orgId));
  try {
    raw.exec('PRAGMA foreign_keys = OFF;');
    raw.exec(
      `INSERT OR IGNORE INTO threads (id, org_id, title, kind, metadata, created_at, updated_at)
       VALUES ('${threadId}', '${orgId}', 't', 'chat', '{}', datetime('now'), datetime('now'))`,
    );
    raw.exec(
      `INSERT OR IGNORE INTO agents (id, org_id, name, role, instructions, created_at, updated_at)
       VALUES ('agent-1', '${orgId}', 'agent-1', 'agent', '', datetime('now'), datetime('now'))`,
    );
  } finally {
    raw.close();
  }
}

interface ThreadCounters {
  lastThreadSeq: number;
  conversationCount: number;
  events: number;
  queued: number;
}

function counters(layout: TempLayout, orgId: string, threadId: string): ThreadCounters {
  const raw = new Database(layout.orgDbPath(orgId));
  try {
    const thread = raw
      .query('SELECT last_thread_seq AS seq, conversation_count AS count FROM threads WHERE id = ?')
      .get(threadId) as { seq: number; count: number };
    const event = raw
      .query('SELECT COUNT(*) AS count FROM run_events WHERE org_id = ? AND thread_id = ?')
      .get(orgId, threadId) as { count: number };
    const queued = raw
      .query(
        'SELECT COUNT(*) AS count FROM thread_message_queue WHERE org_id = ? AND thread_id = ?',
      )
      .get(orgId, threadId) as { count: number };
    return {
      lastThreadSeq: thread.seq,
      conversationCount: thread.count,
      events: event.count,
      queued: queued.count,
    };
  } finally {
    raw.close();
  }
}

const root = mkdtempSync(join(tmpdir(), 'send-msg-'));

afterAll(() => {
  unbindOrgTransactions();
  rmSync(root, { recursive: true, force: true });
});

describe('SendThreadMessageUseCase unit of work', () => {
  test('stores thread seq, transcript, and queue rows, then emits after commit', async () => {
    const orgId = 'org-send-a';
    const layout = new TempLayout(root);
    seedThread(layout, orgId, THREAD_ID);
    const h = harness(layout, orgId);

    const response = await h.send.execute({
      orgId: orgId,
      threadId: THREAD_ID,
      text: 'hello',
      clientEventId: 'ce-1',
      targetAgentIds: ['agent-1'],
      mentionedActorIds: ['actor-user'],
      author: {
        provider: 'app',
        providerUserId: 'user-1',
        actorId: 'actor-user',
        displayName: 'Alice',
      },
      attribution: { via: 'agent' },
    });

    expect(response).toEqual({
      status: 'stored',
      reason: 'deferred',
      threadId: THREAD_ID,
      threadSeq: 1,
    });
    expect(counters(layout, orgId, THREAD_ID)).toEqual({
      lastThreadSeq: 1,
      conversationCount: 1,
      events: 1,
      queued: 1,
    });
    expect(h.events.events).toHaveLength(1);
    expect(h.events.events[0]).toMatchObject({
      type: 'events',
      threadId: THREAD_ID,
      events: [{ type: 'user', threadSeq: 1, text: 'hello' }],
    });
    const queued = await listQueuedThreadMessages(h.provider, orgId, THREAD_ID);
    expect(queued.map((item) => item.text)).toEqual(['hello']);
    expect(queued[0]?.mentionedActorIds).toEqual(['actor-user']);
    expect(h.executor.drains).toBe(1);
    const raw = new Database(layout.orgDbPath(orgId));
    try {
      const row = raw
        .query('SELECT metadata FROM run_events WHERE org_id = ? AND thread_id = ?')
        .get(orgId, THREAD_ID) as { metadata: string };
      expect(JSON.parse(row.metadata)).toMatchObject({
        author: {
          provider: 'app',
          providerUserId: 'user-1',
          actorId: 'actor-user',
          displayName: 'Alice',
        },
        mentionedActorIds: ['actor-user'],
      });
    } finally {
      raw.close();
    }
  });

  test('duplicate clientEventId reuses the stored seq without writing a second message', async () => {
    const orgId = 'org-send-b';
    const layout = new TempLayout(root);
    seedThread(layout, orgId, THREAD_ID);
    const h = harness(layout, orgId);

    await h.send.execute({
      orgId: orgId,
      threadId: THREAD_ID,
      text: 'once',
      clientEventId: 'ce-dup',
      targetAgentIds: ['agent-1'],
      attribution: { via: 'agent' },
    });
    const duplicate = await h.send.execute({
      orgId: orgId,
      threadId: THREAD_ID,
      text: 'once',
      clientEventId: 'ce-dup',
      targetAgentIds: ['agent-1'],
      attribution: { via: 'agent' },
    });

    expect(duplicate).toEqual({
      status: 'stored',
      reason: 'duplicate',
      threadId: THREAD_ID,
      threadSeq: 1,
    });
    expect(counters(layout, orgId, THREAD_ID)).toEqual({
      lastThreadSeq: 1,
      conversationCount: 1,
      events: 1,
      queued: 1,
    });
    expect(h.events.events).toHaveLength(2);
    expect(h.events.events[1]).toMatchObject({
      type: 'events',
      threadId: THREAD_ID,
      events: [{ type: 'user', threadSeq: 1, text: 'once' }],
    });
    expect(h.executor.drains).toBe(1);
  });

  test('keeps FIFO order while the thread is busy', async () => {
    const orgId = 'org-send-c';
    const layout = new TempLayout(root);
    seedThread(layout, orgId, THREAD_ID);
    const h = harness(layout, orgId);

    await h.send.execute({
      orgId: orgId,
      threadId: THREAD_ID,
      text: 'first',
      clientEventId: 'ce-first',
      targetAgentIds: ['agent-1'],
      attribution: { via: 'agent' },
    });
    await h.send.execute({
      orgId: orgId,
      threadId: THREAD_ID,
      text: 'second',
      clientEventId: 'ce-second',
      targetAgentIds: ['agent-1'],
      attribution: { via: 'agent' },
    });

    const queued = await listQueuedThreadMessages(h.provider, orgId, THREAD_ID);
    expect(queued.map((item) => item.text)).toEqual(['first', 'second']);
    expect(counters(layout, orgId, THREAD_ID)).toEqual({
      lastThreadSeq: 2,
      conversationCount: 2,
      events: 2,
      queued: 2,
    });
    expect(h.executor.drains).toBe(2);
  });
});
