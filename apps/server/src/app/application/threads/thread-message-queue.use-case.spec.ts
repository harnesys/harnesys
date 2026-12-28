// biome-ignore-all lint/style/noExcessiveLinesPerFile: queue targeting and mention-gating coverage in one spec
import { Database } from 'bun:sqlite';
import { afterAll, describe, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { HttpException } from '@harnesys/brix';
import type { Principal } from '../../domain/identity/principal.ts';
import type { ThreadQueueDrainResult } from '../../domain/thread/local-executor.port.ts';
import { LocalExecutorPort } from '../../domain/thread/local-executor.port.ts';
import { withOrgSqlite } from '../../infra/org-sqlite/org-sqlite-session.ts';
import { enqueueThreadMessage } from '../../infra/org-sqlite/thread-message-queue.store.ts';
import { PersistenceProvider } from '../../infra/persistence/persistence-provider.ts';
import { RecordingLogger } from '../../infra/persistence/sqlite/persistence-session.fixture.ts';
import { SqlitePersistenceProvider } from '../../infra/persistence/sqlite/sqlite-persistence-provider.ts';
import { OrgTransactionStore } from '../../infra/persistence/transaction/org-transaction.store.ts';
import { StubLayout } from '../../infra/runtime/prepare-org-target.fixtures.ts';
import { ThreadMessageQueueAdapter } from '../../infra/thread/thread-message-queue.adapter.ts';
import { MemoryActorStore } from '../actors/actor-directory.fixture.ts';
import { MemoryThreadMembers, MemoryThreads, memoryThread } from './thread.fakes.ts';
import { ThreadAccessService } from './thread-access.service.ts';
import { type ThreadMentionNotice, ThreadMentionNotifier } from './thread-mention.notifier.ts';
import { ThreadMessageQueueUseCase } from './thread-message-queue.use-case.ts';

const PRINCIPAL: Principal = {
  kind: 'user',
  userId: 'user-1',
  orgId: 'org-fifo',
  capabilities: ['desk.read', 'desk.write'],
  isHostAdmin: false,
};

function seedAgentMember(
  members: MemoryThreadMembers,
  actors: MemoryActorStore,
  orgId: string,
  threadId: string,
  agentId: string,
): void {
  const now = new Date().toISOString();
  const actorId = `actor-${agentId}`;
  actors.rows.set(`${orgId}:agent:${agentId}`, {
    id: actorId,
    orgId,
    kind: 'agent',
    refId: agentId,
    displayName: agentId,
    handle: null,
    avatar: null,
    color: null,
    status: 'active',
    listed: true,
    createdAt: now,
    updatedAt: now,
  });
  void members.ensure({ orgId, threadId, actorId, role: 'member', joinedAt: now });
}

interface QueueHarness {
  useCase: ThreadMessageQueueUseCase;
  provider: PersistenceProvider;
  transactions: OrgTransactionStore;
  threads: MemoryThreads;
  members: MemoryThreadMembers;
  actors: MemoryActorStore;
  mentions: ThreadMentionNotice[];
}

function queueUseCase(layout: TempLayout, executor: LocalExecutorPort): QueueHarness {
  const provider = new SqlitePersistenceProvider(layout);
  const threads = new MemoryThreads();
  const members = new MemoryThreadMembers();
  const actors = new MemoryActorStore();
  const transactions = new OrgTransactionStore(provider, new RecordingLogger());
  const access = Object.create(ThreadAccessService.prototype) as ThreadAccessService;
  access.assertWrite = async () => ({
    actor: undefined,
    members: [],
    facts: {
      kind: 'chat',
      visibility: 'org',
      actorId: null,
      capabilities: [],
      memberRoles: new Map(),
      memberActorIds: new Set(),
      hasActiveOwner: false,
      linkedExternalRead: false,
    },
  });
  access.assertRead = access.assertWrite;
  access.assertMentionTargets = async () => {};
  access.resolveUserActor = async () => undefined;
  const mentions: ThreadMentionNotice[] = [];
  const notifier = Object.create(ThreadMentionNotifier.prototype) as ThreadMentionNotifier;
  notifier.notify = async (input) => {
    mentions.push(input);
  };
  const useCase = new ThreadMessageQueueUseCase(
    new ThreadMessageQueueAdapter(transactions, provider),
    executor,
    threads,
    members,
    actors,
    access,
    notifier,
    { canStartRun: async () => true },
  );
  return { useCase, provider, transactions, threads, members, actors, mentions };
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
}

const root = mkdtempSync(join(tmpdir(), 'tmq-'));
const layout = new TempLayout(root);

afterAll(() => {
  rmSync(root, { recursive: true, force: true });
});

describe('thread message queue deliver', () => {
  test('deliver on busy running run keeps the item queued for steering', async () => {
    const stub: ExecutorStub = { drain: { status: 'busy' } };
    const { useCase, provider, transactions, threads } = queueUseCase(
      layout,
      new StubExecutor(stub),
    );
    seedThread(layout, 'org-1', 'thread-1');
    threads.seed(memoryThread({ id: 'thread-1', orgId: 'org-1' }));
    await enqueueThreadMessage(transactions, provider, 'org-1', {
      threadId: 'thread-1',
      text: 'steer me',
    });
    const queued = await useCase.list({
      orgId: 'org-1',
      threadId: 'thread-1',
      principal: PRINCIPAL,
    });
    await useCase.deliver({
      orgId: 'org-1',
      threadId: 'thread-1',
      itemId: queued.items[0]?.itemId ?? '',
      principal: PRINCIPAL,
    });
    const items = await useCase.list({
      orgId: 'org-1',
      threadId: 'thread-1',
      principal: PRINCIPAL,
    });
    expect(items.items).toHaveLength(1);
  });

  test('deliver with unknown item returns 404', async () => {
    const stub: ExecutorStub = { drain: { status: 'busy' } };
    const { useCase, threads } = queueUseCase(layout, new StubExecutor(stub));
    threads.seed(memoryThread({ id: 'thread-1', orgId: 'org-1' }));
    const error = await useCase
      .deliver({ orgId: 'org-1', threadId: 'thread-1', itemId: 'missing', principal: PRINCIPAL })
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(HttpException);
    expect((error as HttpException).errorCode).toBe('QUEUE_ITEM_NOT_FOUND');
  });

  test('needs_input run returns 409 pending_ask', async () => {
    const stub: ExecutorStub = { drain: { status: 'busy', reason: 'pending_ask' } };
    const { useCase, provider, transactions, threads } = queueUseCase(
      layout,
      new StubExecutor(stub),
    );
    seedThread(layout, 'org-1', 'thread-1');
    threads.seed(memoryThread({ id: 'thread-1', orgId: 'org-1' }));
    await enqueueThreadMessage(transactions, provider, 'org-1', {
      threadId: 'thread-1',
      text: 'hold',
    });
    const items = await useCase.list({
      orgId: 'org-1',
      threadId: 'thread-1',
      principal: PRINCIPAL,
    });
    const itemId = items.items[0]?.itemId ?? '';
    const error = await useCase
      .deliver({ orgId: 'org-1', threadId: 'thread-1', itemId, principal: PRINCIPAL })
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(HttpException);
    expect(error as HttpException).toHaveProperty('errorCode', 'pending_ask');
  });
});

describe('thread message queue enqueue', () => {
  test('stores FIFO, dedupes the client event id, and defers while busy', async () => {
    const stub: ExecutorStub = { drain: { status: 'busy' } };
    const { useCase, threads, members, actors } = queueUseCase(layout, new StubExecutor(stub));
    seedThread(layout, 'org-fifo', 'thread-fifo');
    threads.seed(memoryThread({ id: 'thread-fifo', orgId: 'org-fifo' }));
    seedAgentMember(members, actors, 'org-fifo', 'thread-fifo', 'agent-1');

    await useCase.enqueue({
      orgId: 'org-fifo',
      threadId: 'thread-fifo',
      principal: PRINCIPAL,
      body: { text: 'first', clientEventId: 'ce-1' },
    });
    await useCase.enqueue({
      orgId: 'org-fifo',
      threadId: 'thread-fifo',
      principal: PRINCIPAL,
      body: { text: 'second', clientEventId: 'ce-2' },
    });
    await useCase.enqueue({
      orgId: 'org-fifo',
      threadId: 'thread-fifo',
      principal: PRINCIPAL,
      body: { text: 'first', clientEventId: 'ce-1' },
    });

    const queued = await useCase.list({
      orgId: 'org-fifo',
      threadId: 'thread-fifo',
      principal: PRINCIPAL,
    });
    expect(queued.items.map((item) => item.text)).toEqual(['first', 'second']);
    expect(queued.items).toHaveLength(2);
  });

  test('keeps mention ids, targets the mentioned agent, and records the person mention', async () => {
    const stub: ExecutorStub = { drain: { status: 'busy' } };
    const { useCase, threads, members, actors, mentions } = queueUseCase(
      layout,
      new StubExecutor(stub),
    );
    seedThread(layout, 'org-mentions', 'thread-mentions');
    const raw = new Database(layout.orgDbPath('org-mentions'));
    try {
      raw.exec('PRAGMA foreign_keys = OFF;');
      raw
        .query(
          `INSERT INTO agents (id, org_id, name, role, instructions, created_at, updated_at)
           VALUES ('agent-2', 'org-mentions', 'agent-2', 'agent', '', datetime('now'), datetime('now'))`,
        )
        .run();
    } finally {
      raw.close();
    }
    threads.seed(memoryThread({ id: 'thread-mentions', orgId: 'org-mentions' }));
    seedAgentMember(members, actors, 'org-mentions', 'thread-mentions', 'agent-1');
    seedAgentMember(members, actors, 'org-mentions', 'thread-mentions', 'agent-2');

    await useCase.enqueue({
      orgId: 'org-mentions',
      threadId: 'thread-mentions',
      principal: PRINCIPAL,
      body: {
        text: 'handoff',
        mentionedActorIds: ['actor-user-1', 'actor-agent-2'],
      },
    });

    const queued = await useCase.list({
      orgId: 'org-mentions',
      threadId: 'thread-mentions',
      principal: PRINCIPAL,
    });
    expect(queued.items[0]?.targetAgentId).toBe('agent-2');
    expect(queued.items[0]?.mentionedActorIds).toEqual(['actor-user-1', 'actor-agent-2']);
    expect(mentions[0]?.mentionedActorIds).toEqual(['actor-user-1', 'actor-agent-2']);
    expect(mentions[0]?.messageId.startsWith('queue:')).toBe(true);
  });

  test('mention gating ignores queued text mentions when targeting', async () => {
    const stub: ExecutorStub = { drain: { status: 'busy' } };
    const { useCase, threads, members, actors } = queueUseCase(layout, new StubExecutor(stub));
    seedThread(layout, 'org-gating', 'thread-gating');
    const raw = new Database(layout.orgDbPath('org-gating'));
    try {
      raw.exec('PRAGMA foreign_keys = OFF;');
      raw
        .query(
          `INSERT INTO agents (id, org_id, name, role, instructions, created_at, updated_at)
           VALUES ('agent-2', 'org-gating', 'agent-2', 'agent', '', datetime('now'), datetime('now'))`,
        )
        .run();
    } finally {
      raw.close();
    }
    threads.seed(
      memoryThread({
        id: 'thread-gating',
        orgId: 'org-gating',
        policy: { version: 2, mentionGating: true },
      }),
    );
    seedAgentMember(members, actors, 'org-gating', 'thread-gating', 'agent-1');
    seedAgentMember(members, actors, 'org-gating', 'thread-gating', 'agent-2');

    await useCase.enqueue({
      orgId: 'org-gating',
      threadId: 'thread-gating',
      principal: PRINCIPAL,
      body: { text: '@agent-2 hello' },
    });

    const queued = await useCase.list({
      orgId: 'org-gating',
      threadId: 'thread-gating',
      principal: PRINCIPAL,
    });
    expect(queued.items[0]?.targetAgentId).toBe('agent-1');
  });
});
