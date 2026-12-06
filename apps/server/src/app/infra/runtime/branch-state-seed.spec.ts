import { Database } from 'bun:sqlite';
import { afterAll, describe, expect, test } from 'bun:test';
import type { RunEventStore, RunLifecycleStore, RunRecord, SessionEvent, Snapshot } from 'harnesys';
import { RUNTIME_VERSION } from 'harnesys';
import type { ThreadRecord } from '../../domain/thread/thread.ts';
import { CREATE_RUN_SNAPSHOTS_SQL } from '../org-sqlite/org-sql.ts';
import type { OrgSession } from '../persistence/persistence-provider.ts';
import { PersistenceProvider } from '../persistence/persistence-provider.ts';
import type { OrgDB } from '../persistence/schema/org-db.ts';
import { createBunSqliteKysely } from '../persistence/sqlite/bun-sqlite-dialect.ts';
import { RecordingLogger } from '../persistence/sqlite/persistence-session.fixture.ts';
import { OrgTransactionStore } from '../persistence/transaction/org-transaction.store.ts';
import { createBranchSeed } from './branch-state-seed.ts';
import { immediateCheckpointSinkOf } from './immediate-checkpoint.sink.ts';
import { MemoryThreads } from './prepare-org-target.fakes.ts';
import { RuntimeStateStore } from './runtime-state.adapter.ts';
import type { ThreadSessionRef } from './wait-ticker.ts';

const ORG_ID = 'org-1';
const THREAD_ID = 'thread-1';

class MemoryOrgProvider extends PersistenceProvider {
  readonly dialect = 'sqlite' as const;

  constructor(private readonly session: OrgSession) {
    super();
  }

  override openOrg(): Promise<OrgSession> {
    return Promise.resolve(this.session);
  }
}

class StubLifecycle implements RunLifecycleStore {
  async get(): Promise<RunRecord | null> {
    return null;
  }
  create(): Promise<RunRecord> {
    throw new Error('not used');
  }
  async activeByThread(): Promise<RunRecord | null> {
    return null;
  }
  async listActiveByAgent(): Promise<RunRecord[]> {
    return [];
  }
  async listActiveByThreads(): Promise<RunRecord[]> {
    return [];
  }
  async childrenByParent(): Promise<RunRecord[]> {
    return [];
  }
  async claim(): Promise<RunRecord | null> {
    return null;
  }
  transition(): Promise<RunRecord> {
    throw new Error('not used');
  }
  async renewLease(): Promise<boolean> {
    return false;
  }
  async listClaimable(): Promise<RunRecord[]> {
    return [];
  }
  async listDueTimers(): Promise<RunRecord[]> {
    return [];
  }

  async listWaitingAwait(): Promise<RunRecord[]> {
    return [];
  }

  async listStaleRunning(): Promise<RunRecord[]> {
    return [];
  }
}

class StubEvents implements RunEventStore {
  constructor(private readonly byThread: SessionEvent[] = []) {}
  next(): number {
    return 1;
  }
  async append(): Promise<SessionEvent[]> {
    throw new Error('not used');
  }
  async tail(): Promise<SessionEvent[]> {
    return [];
  }
  async latestSeq(): Promise<number> {
    return 0;
  }
  async listByRun(): Promise<SessionEvent[]> {
    return [];
  }
  async listByThread(): Promise<SessionEvent[]> {
    return this.byThread;
  }
  async eventAt(_threadId: string, threadSeq: number): Promise<SessionEvent | null> {
    return this.byThread.find((event) => event.threadSeq === threadSeq) ?? null;
  }
  async hasRun(): Promise<boolean> {
    return false;
  }
  appendForThread(): SessionEvent[] {
    throw new Error('not used');
  }
  async truncateThreadFrom(): Promise<{
    cutoff: SessionEvent;
    lastThreadSeq: number;
    removedEvents: number;
    removedRunIds: string[];
    remainingUserCount: number;
  }> {
    throw new Error('not used');
  }
  async removeEvent(): Promise<SessionEvent | null> {
    return null;
  }
  async removeEventRange(): Promise<SessionEvent | null> {
    return null;
  }
}

function threadRecord(): ThreadRecord {
  const now = new Date().toISOString();
  return {
    id: THREAD_ID,
    orgId: ORG_ID,
    title: 't',
    kind: 'chat',
    visibility: 'org',
    dmKey: null,
    autoReplyAgentId: null,
    policy: { version: 1 },
    lastThreadSeq: 0,
    conversationCount: 0,
    parentThreadId: null,
    forkAt: null,
    inheritedEventCount: 0,
    metadata: {},
    runProfileId: null,
    runDirectory: null,
    workspaceRef: null,
    createdAt: now,
    updatedAt: now,
  };
}

function persistedSnapshot(runId: string): Snapshot {
  return {
    sessionId: THREAD_ID,
    runId,
    definitionHash: 'h',
    planHash: 'p',
    sequence: 7,
    status: 'needs_input',
    runtimeVersion: RUNTIME_VERSION,
    initialInput: null,
    state: {
      messages: [
        { role: 'user', content: 'hi' },
        { role: 'assistant', content: '', toolCalls: [{ id: 'c1', name: 'sh', args: {} }] },
      ],
    },
    cursor: {
      nodes: { act: { phase: 'executing', nodeExecutionId: `${runId}:act:1` } },
      budget: { steps: 2, tokens: 5, startedAt: 1 },
      interrupt: {
        interruptId: 'perm/1',
        nodeId: 'act',
        source: 'permission',
        reason: 'tool needs approval',
        resumeSchema: { type: 'object', properties: { approved: { type: 'boolean' } } },
      },
    },
  };
}

const sqlite = new Database(':memory:');
sqlite.exec(CREATE_RUN_SNAPSHOTS_SQL);
const session = (() => {
  const kysely = createBunSqliteKysely<OrgDB>(sqlite);
  return { kysely, kyselyReader: kysely };
})();
const transactions = new OrgTransactionStore(
  new MemoryOrgProvider({
    orgId: ORG_ID,
    dialect: 'sqlite',
    kysely: session.kysely,
    kyselyReader: session.kyselyReader,
  }),
  new RecordingLogger(),
);

function seedHarness(events: SessionEvent[], sessions: Map<string, ThreadSessionRef> = new Map()) {
  const threads = new MemoryThreads();
  threads.thread = threadRecord();
  return createBranchSeed({
    orgId: ORG_ID,
    sessions,
    threads,
    events: new StubEvents(events),
    lifecycle: new StubLifecycle(),
    stateFactory: (threadId, runId) =>
      new RuntimeStateStore(
        ORG_ID,
        threadId,
        runId,
        session,
        immediateCheckpointSinkOf(ORG_ID, transactions),
      ),
  });
}

describe('branch-state-seed', () => {
  afterAll(() => sqlite.close());

  test('run seed binds the replayed state to the actual run id', async () => {
    const events: SessionEvent[] = [{ type: 'user', text: 'hi', seq: 1, runId: 'run-1' }];
    const state = await seedHarness(events).seededRunState(THREAD_ID, 'run-1');
    const snap = await state.load();
    expect(snap?.runId).toBe('run-1');
    expect(snap?.state.messages).toEqual([
      { role: 'user', content: 'hi', src: { runId: 'run-1', seq: 1 } },
    ]);
    const row = sqlite.query('SELECT COUNT(*) AS c FROM run_snapshots').get() as { c: number };
    expect(row.c).toBe(0);
  });

  test('run seed hydrates the persisted run snapshot instead of replaying the journal', async () => {
    const writer = new RuntimeStateStore(
      ORG_ID,
      THREAD_ID,
      'run-2',
      session,
      immediateCheckpointSinkOf(ORG_ID, transactions),
    );
    await writer.commit(persistedSnapshot('run-2'), [], {
      kind: 'recorded',
      sequence: persistedSnapshot('run-2').sequence,
    });
    const events: SessionEvent[] = [{ type: 'user', text: 'hi', seq: 1, runId: 'run-2' }];
    const state = await seedHarness(events).seededRunState(THREAD_ID, 'run-2');
    const snap = await state.load();
    expect(snap?.status).toBe('needs_input');
    expect(snap?.sequence).toBe(7);
    expect(snap?.cursor.interrupt?.interruptId).toBe('perm/1');
  });

  test('thread seed without run binding keeps a fresh run id', async () => {
    const events: SessionEvent[] = [{ type: 'user', text: 'hi', seq: 1, runId: 'run-3' }];
    const state = await seedHarness(events).seededThreadState(THREAD_ID);
    const snap = await state.load();
    expect(snap?.runId).not.toBe('run-3');
    expect(snap?.state.messages).toEqual([
      { role: 'user', content: 'hi', src: { runId: 'run-3', seq: 1 } },
    ]);
  });

  test('seeded messages carry the journal coordinates of their source events', async () => {
    const events: SessionEvent[] = [
      { type: 'user', text: 'hi', seq: 1, runId: 'run-5', threadSeq: 10 } as SessionEvent,
      {
        type: 'model.usage',
        text: 'reply',
        usage: {},
        seq: 2,
        runId: 'run-5',
        threadSeq: 11,
      } as SessionEvent,
    ];
    const state = await seedHarness(events).seededThreadState(THREAD_ID);
    const snap = await state.load();
    expect(snap?.state.messages).toEqual([
      { role: 'user', content: 'hi', src: { runId: 'run-5', seq: 1, threadSeq: 10 } },
      {
        role: 'assistant',
        content: 'reply',
        reasoning: undefined,
        toolCalls: undefined,
        finishReason: undefined,
        sources: undefined,
        files: undefined,
        usage: {},
        src: { runId: 'run-5', seq: 2, threadSeq: 11 },
      },
    ]);
  });

  test('a cached empty session is re-seeded once the journal has events', async () => {
    const sessions = new Map<string, ThreadSessionRef>();
    const journal: SessionEvent[] = [];
    const seed = seedHarness(journal, sessions);
    const first = await seed.seededThreadState(THREAD_ID);
    const emptySnap = await first.load();
    expect(emptySnap).toBeNull();
    journal.push({ type: 'user', text: 'hi', seq: 1, runId: 'run-4' });
    const second = await seed.seededThreadState(THREAD_ID);
    expect(second).toBe(first);
    const snap = await second.load();
    expect(snap?.state.messages).toEqual([
      { role: 'user', content: 'hi', src: { runId: 'run-4', seq: 1 } },
    ]);
  });
});
