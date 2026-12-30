// biome-ignore-all lint/style/noExcessiveLinesPerFile: delegation lifecycle coverage in one spec
import { Database } from 'bun:sqlite';
import { afterAll, describe, expect, test } from 'bun:test';
import { drizzle } from 'drizzle-orm/bun-sqlite';
import type { PendingSessionEvent, RunRecord, SessionEvent } from 'harnesys';
import type { ActorRecord, ActorSyncInput } from '../../domain/actor/actor.ts';
import type { AgentRecord } from '../../domain/agent/agent.ts';
import {
  bindOrgTransactions,
  unbindOrgTransactions,
} from '../../domain/persistence/transaction-context.ts';
import type { EnqueueLocalThreadMessageInput } from '../../domain/thread/local-executor.port.ts';
import type { ThreadInsert, ThreadMemberRecord, ThreadRecord } from '../../domain/thread/thread.ts';
import { SUBAGENT_THREAD_KIND, toThreadRecord } from '../../domain/thread/thread.ts';
import { CREATE_THREAD_MESSAGE_QUEUE_SQL } from '../org-sqlite/org-sql.ts';
import { ensureOrgSchema } from '../org-sqlite/org-sql-ensure.ts';
import * as schema from '../org-sqlite/schema/index.ts';
import {
  enqueueThreadMessage,
  listQueuedThreadMessages,
} from '../org-sqlite/thread-message-queue.store.ts';
import type { OrgSession } from '../persistence/persistence-provider.ts';
import type { OrgDB } from '../persistence/schema/org-db.ts';
import { createBunSqliteKysely } from '../persistence/sqlite/bun-sqlite-dialect.ts';
import {
  sessionProvider,
  transactionStoreOf,
} from '../persistence/sqlite/persistence-session.fixture.ts';
import {
  createOrgDelegationControl,
  type DelegationControlDeps,
  delegateReportTextOf,
  delegationOf,
} from './org-runtime-delegate.ts';
import { createPendingThreadReports } from './pending-thread-reports.ts';

const ORG_ID = 'org-1';
const PARENT_THREAD = '11111111-1111-4111-8111-111111111111';
const CHILD_THREAD = '22222222-2222-4222-8222-222222222222';
const PARENT_AGENT = 'agent-parent';
const CHILD_AGENT = 'agent-child';

afterAll(() => {
  unbindOrgTransactions();
});

function agentRecord(id: string, name: string, parentId: string | null = null): AgentRecord {
  return {
    id,
    orgId: ORG_ID,
    name,
    role: 'worker',
    instructions: '',
    budgetUsdDaily: null,
    level: parentId === null ? 'top' : 'delegate',
    parentId,
    departmentId: null,
    ownerActorId: null,
    executionProfileId: null,
    status: 'active',
    sharedSourceIds: [],
    sourceLevels: {},
    secretNames: [],
    skills: [],
    mcpServers: [],
    enabledPlugins: {},
    defaultModeId: null,
    config: {},
    hooks: [],
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  };
}

function threadRecord(threadId: string, input: Partial<ThreadRecord> = {}): ThreadRecord {
  return {
    id: threadId,
    orgId: ORG_ID,
    title: 'Parent',
    kind: 'chat',
    visibility: 'org',
    dmKey: null,
    autoReplyAgentId: PARENT_AGENT,
    policy: { version: 2 },
    lastThreadSeq: 0,
    conversationCount: 0,
    parentThreadId: null,
    forkAt: null,
    inheritedEventCount: 0,
    metadata: {},
    runProfileId: null,
    workspaceRef: null,
    archivedAt: null,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...input,
  };
}

function runRecord(threadId: string, runId: string): RunRecord {
  return {
    runId,
    threadId,
    agentId: CHILD_AGENT,
    agentName: 'Coder',
    status: 'running',
    attempt: 1,
    leaseEpoch: 1,
    lastSeq: 0,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  };
}

function actorRecord(input: ActorSyncInput): ActorRecord {
  return {
    id: 'actor-child',
    kind: input.kind,
    refId: input.refId,
    displayName: input.displayName,
    handle: input.handle,
    avatar: input.avatar,
    color: input.color,
    status: input.status,
    listed: input.listed,
    orgId: input.orgId,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  };
}

function makeHarness() {
  const sqlite = new Database(':memory:');
  ensureOrgSchema((sql) => sqlite.exec(sql));
  sqlite.exec(CREATE_THREAD_MESSAGE_QUEUE_SQL);
  const db = drizzle(sqlite, { schema });
  const kysely = createBunSqliteKysely<OrgDB>(sqlite);
  const session: OrgSession = {
    orgId: ORG_ID,
    dialect: 'sqlite',
    db,
    sqlite,
    kysely,
    kyselyReader: kysely,
  };
  const persistence = sessionProvider(new Map([[ORG_ID, session]]));
  unbindOrgTransactions();
  bindOrgTransactions(transactionStoreOf(session));
  const threadsById = new Map<string, ThreadRecord>([
    [
      PARENT_THREAD,
      threadRecord(PARENT_THREAD, { workspaceRef: { kind: 'folder', path: '/repo' } }),
    ],
  ]);
  const members: ThreadMemberRecord[] = [];
  const actors: ActorRecord[] = [];
  const agents = new Map<string, AgentRecord>([
    [PARENT_AGENT, agentRecord(PARENT_AGENT, 'Parent')],
    [CHILD_AGENT, agentRecord(CHILD_AGENT, 'Coder')],
    ['foreign-child', agentRecord('foreign-child', 'Foreign', 'someone-else')],
  ]);
  const eventsByThread = new Map<string, SessionEvent[]>();
  const markers: PendingSessionEvent[] = [];
  const markerRuns: Array<{ threadId: string; runId: string; event: PendingSessionEvent }> = [];
  const order: string[] = [];
  const sent: Array<{
    threadId: string;
    agentId: string;
    text: string;
    origin: string;
    author?: { provider: string; providerUserId: string; displayName: string };
    mode?: string;
    environment?: unknown;
  }> = [];
  const enqueued: EnqueueLocalThreadMessageInput[] = [];
  const drains: string[] = [];
  const stoppedRuns: Array<{ runId: string; reason?: string }> = [];
  const truncated: Array<{ threadId: string; threadSeq: number }> = [];
  let activeChildRun: string | null = null;
  let workState = {
    activeRunId: null as string | null,
    runningSubagents: 0,
    runningBackgroundJobs: 0,
    queuedMessages: 0,
    pendingReports: 0,
  };
  const deps: DelegationControlDeps = {
    orgId: ORG_ID,
    transactions: transactionStoreOf(session),
    persistence,
    threads: {
      findById: async (_orgId, id) => threadsById.get(id),
      insert: async (rec: ThreadInsert) => {
        const created = toThreadRecord(rec);
        threadsById.set(created.id, created);
        return created;
      },
      patch: async (_orgId, id, patch) => {
        const current = threadsById.get(id);
        if (current === undefined) {
          throw new Error(`missing thread ${id}`);
        }
        const updated = toThreadRecord({ ...current, ...patch });
        threadsById.set(id, updated);
        return updated;
      },
    },
    threadMembers: {
      ensure: async (rec) => {
        const member: ThreadMemberRecord = {
          orgId: rec.orgId,
          threadId: rec.threadId,
          actorId: rec.actorId,
          role: rec.role,
          joinedAt: rec.joinedAt,
        };
        members.push(member);
        return member;
      },
    },
    actors: {
      findByRef: async () => actors[0] ?? null,
      create: async (input) => {
        const created = actorRecord(input);
        actors.push(created);
        return created;
      },
    },
    agents: {
      findById: async (_orgId, id) => agents.get(id),
    },
    events: {
      listByThread: async (threadId) => eventsByThread.get(threadId) ?? [],
      listByRun: async (runId) => {
        for (const events of eventsByThread.values()) {
          const hit = events.filter((event) => event.runId === runId);
          if (hit.length > 0) {
            return hit;
          }
        }
        return [];
      },
      appendForThread: async (threadId, runId, pending) => {
        markers.push(...pending);
        markerRuns.push(...pending.map((event) => ({ threadId, runId, event })));
        order.push(...pending.map((event) => event.type));
        return [];
      },
    },
    lifecycle: {
      activeByThread: async (threadId) =>
        activeChildRun !== null && threadId !== PARENT_THREAD
          ? runRecord(threadId, activeChildRun)
          : null,
      get: async () => null,
    },
    send: async (input) => {
      sent.push(input);
      order.push('send');
      return { runId: `run-${sent.length}` };
    },
    enqueueMessage: async (input) => {
      enqueued.push(input);
      return { threadSeq: null, itemIds: ['item-1'], duplicate: false };
    },
    drain: async (threadId) => {
      drains.push(threadId);
      return { status: 'empty' };
    },
    truncateThread: async (threadId, threadSeq) => {
      truncated.push({ threadId, threadSeq });
      const events = eventsByThread.get(threadId);
      if (events !== undefined) {
        eventsByThread.set(
          threadId,
          events.filter((event) => (event.threadSeq ?? 0) < threadSeq),
        );
      }
      return {};
    },
    stopRun: async (runId, reason) => {
      stoppedRuns.push({ runId, ...(reason === undefined ? {} : { reason }) });
    },
    kick: () => {},
    threadWorkState: async () => workState,
    pendingReports: createPendingThreadReports(),
  };
  return {
    deps,
    threadsById,
    members,
    sent,
    enqueued,
    drains,
    stoppedRuns,
    truncated,
    markers,
    markerRuns,
    order,
    eventsByThread,
    sqlite,
    setActiveChildRun: (runId: string | null) => {
      activeChildRun = runId;
    },
    setWorkState: (next: Partial<typeof workState>) => {
      workState = { ...workState, ...next };
    },
    queryQueue: () =>
      sqlite.query('SELECT * FROM thread_message_queue').all() as Array<Record<string, unknown>>,
  };
}

describe('org delegation control', () => {
  test('spawn creates a hidden child thread under the parent and starts its run', async () => {
    const h = makeHarness();
    const control = createOrgDelegationControl(h.deps);
    const out = await control.spawn({
      threadId: PARENT_THREAD,
      runId: 'parent-run-1',
      agentId: PARENT_AGENT,
      targetAgentId: CHILD_AGENT,
      text: 'fix the bug',
      modeId: 'fast',
    });
    expect(out).toMatchObject({
      ok: true,
      runId: 'run-1',
      agentId: CHILD_AGENT,
      agentName: 'Coder',
    });
    if (!out.ok) {
      throw new Error('spawn failed');
    }
    const child = h.threadsById.get(out.threadId);
    expect(child).toMatchObject({
      kind: SUBAGENT_THREAD_KIND,
      parentThreadId: PARENT_THREAD,
      autoReplyAgentId: CHILD_AGENT,
      workspaceRef: { kind: 'folder', path: '/repo' },
      policy: { version: 2, historyMode: 'full', responderMode: 'mention' },
    });
    expect(delegationOf(child as ThreadRecord)).toMatchObject({
      parentThreadId: PARENT_THREAD,
      parentAgentId: PARENT_AGENT,
      agentId: CHILD_AGENT,
      agentName: 'Coder',
    });
    expect((child as ThreadRecord).metadata.runMode).toBe('fast');
    expect(h.members).toHaveLength(1);
    expect(h.members[0]).toMatchObject({ threadId: out.threadId, role: 'member' });
    expect(h.sent).toEqual([
      {
        threadId: out.threadId,
        agentId: CHILD_AGENT,
        text: 'fix the bug',
        origin: 'agent',
        author: {
          provider: 'agent',
          providerUserId: PARENT_AGENT,
          displayName: 'Parent',
        },
        mode: 'fast',
      },
    ]);
    expect(h.markers).toEqual([
      {
        type: 'agent.spawned',
        agentId: CHILD_AGENT,
        agentName: 'Coder',
        spawnId: out.threadId,
        taskInput: 'fix the bug',
        delegated: true,
      },
    ]);
    expect(h.order).toEqual(['agent.spawned', 'send']);
  });

  test('spawn appends a failed marker when starting the child run fails', async () => {
    const h = makeHarness();
    const control = createOrgDelegationControl(h.deps);
    h.deps.send = async () => {
      throw new Error('cannot start run');
    };
    const out = await control.spawn({
      threadId: PARENT_THREAD,
      runId: 'parent-run-fail',
      agentId: PARENT_AGENT,
      targetAgentId: CHILD_AGENT,
      text: 'fix the bug',
    });
    expect(out).toEqual({ ok: false, error: 'cannot start run' });
    expect(h.markers.map((event) => event.type)).toEqual(['agent.spawned', 'agent.failed']);
  });

  test('spawn rejects unknown agents and another agent delegate', async () => {
    const h = makeHarness();
    const control = createOrgDelegationControl(h.deps);
    expect(
      await control.spawn({
        threadId: PARENT_THREAD,
        agentId: PARENT_AGENT,
        targetAgentId: 'missing',
        text: 'go',
      }),
    ).toEqual({ ok: false, error: 'unknown agent: "missing"' });
    expect(
      await control.spawn({
        threadId: PARENT_THREAD,
        agentId: PARENT_AGENT,
        targetAgentId: 'foreign-child',
        text: 'go',
      }),
    ).toMatchObject({ ok: false, error: expect.stringContaining('belongs to another agent') });
  });

  test('send starts a new run when idle and queues when the child thread is active', async () => {
    const h = makeHarness();
    const control = createOrgDelegationControl(h.deps);
    const spawned = await control.spawn({
      threadId: PARENT_THREAD,
      agentId: PARENT_AGENT,
      targetAgentId: CHILD_AGENT,
      text: 'first brief',
    });
    if (!spawned.ok) {
      throw new Error('spawn failed');
    }
    const idle = await control.send({
      threadId: PARENT_THREAD,
      agentId: PARENT_AGENT,
      targetThreadId: spawned.threadId,
      text: 'follow-up',
    });
    expect(idle).toEqual({ ok: true, threadId: spawned.threadId, runId: 'run-2' });
    h.setActiveChildRun('run-2');
    const busy = await control.send({
      threadId: PARENT_THREAD,
      agentId: PARENT_AGENT,
      targetThreadId: spawned.threadId,
      text: 'steer now',
    });
    expect(busy).toEqual({ ok: true, threadId: spawned.threadId, queued: true });
    expect(h.enqueued).toEqual([
      {
        threadId: spawned.threadId,
        text: 'steer now',
        origin: 'agent',
        targetAgentIds: [CHILD_AGENT],
      },
    ]);
  });

  test('stop cancels the active child run and drops queued messages', async () => {
    const h = makeHarness();
    const control = createOrgDelegationControl(h.deps);
    const spawned = await control.spawn({
      threadId: PARENT_THREAD,
      agentId: PARENT_AGENT,
      targetAgentId: CHILD_AGENT,
      text: 'first brief',
    });
    if (!spawned.ok) {
      throw new Error('spawn failed');
    }
    expect(
      await control.stop({
        threadId: PARENT_THREAD,
        agentId: PARENT_AGENT,
        targetThreadId: spawned.threadId,
      }),
    ).toEqual({ ok: false, error: `child thread "${spawned.threadId}" has no active run` });
    await enqueueThreadMessage(h.deps.transactions, h.deps.persistence, ORG_ID, {
      threadId: spawned.threadId,
      text: 'queued steer',
      targetAgentIds: [CHILD_AGENT],
    });
    h.setActiveChildRun('active-run-1');
    const out = await control.stop({
      threadId: PARENT_THREAD,
      agentId: PARENT_AGENT,
      targetThreadId: spawned.threadId,
    });
    expect(out).toEqual({ ok: true, threadId: spawned.threadId, runId: 'active-run-1' });
    expect(h.stoppedRuns).toEqual([
      { runId: 'active-run-1', reason: 'stopped from parent thread' },
    ]);
    expect(await listQueuedThreadMessages(h.deps.persistence, ORG_ID, spawned.threadId)).toEqual(
      [],
    );
  });

  test('retry stops the active run, truncates the last user message and starts a fresh run', async () => {
    const h = makeHarness();
    const control = createOrgDelegationControl(h.deps);
    const spawned = await control.spawn({
      threadId: PARENT_THREAD,
      runId: 'parent-run-1',
      agentId: PARENT_AGENT,
      targetAgentId: CHILD_AGENT,
      text: 'first brief',
    });
    if (!spawned.ok) {
      throw new Error('spawn failed');
    }
    h.eventsByThread.set(spawned.threadId, [
      { type: 'user', text: 'first brief', threadSeq: 1, origin: 'agent', runId: 'old-run' },
      {
        type: 'model.usage',
        usage: { model: 'm', promptTokens: 1, generatedTokens: 1 },
        text: 'old answer',
        threadSeq: 2,
        runId: 'old-run',
      },
      { type: 'user', text: 'second brief', threadSeq: 3, origin: 'agent', runId: 'old-run' },
      {
        type: 'model.usage',
        usage: { model: 'm', promptTokens: 1, generatedTokens: 1 },
        text: 'second answer',
        threadSeq: 4,
        runId: 'old-run',
      },
    ]);
    h.setActiveChildRun('old-run');
    const out = await control.retry({
      threadId: PARENT_THREAD,
      runId: 'parent-run-2',
      agentId: PARENT_AGENT,
      targetThreadId: spawned.threadId,
      text: 'second brief fixed',
    });
    expect(out).toMatchObject({
      ok: true,
      threadId: spawned.threadId,
      replacedThreadSeq: 3,
    });
    expect(h.stoppedRuns).toEqual([
      { runId: 'old-run', reason: 'replaced by parent thread retry' },
    ]);
    expect(h.truncated).toEqual([{ threadId: spawned.threadId, threadSeq: 3 }]);
    const lastSent = h.sent[h.sent.length - 1];
    expect(lastSent).toMatchObject({
      threadId: spawned.threadId,
      agentId: CHILD_AGENT,
      text: 'second brief fixed',
      origin: 'agent',
      author: { provider: 'agent', providerUserId: PARENT_AGENT, displayName: 'Parent' },
    });
    expect((h.eventsByThread.get(spawned.threadId) ?? []).map((event) => event.threadSeq)).toEqual([
      1, 2,
    ]);
    await control.onRunSettled({
      ...runRecord(spawned.threadId, 'old-run'),
      status: 'cancelled',
      agentName: 'Coder',
    });
    expect(h.markers.filter((event) => event.type === 'agent.failed')).toEqual([]);
    expect(h.markers[h.markers.length - 1]).toMatchObject({
      type: 'agent.spawned',
      spawnId: spawned.threadId,
      taskInput: 'second brief fixed',
      delegated: true,
    });
  });

  test('retry fails cleanly when the child thread has no user message', async () => {
    const h = makeHarness();
    const control = createOrgDelegationControl(h.deps);
    const spawned = await control.spawn({
      threadId: PARENT_THREAD,
      agentId: PARENT_AGENT,
      targetAgentId: CHILD_AGENT,
      text: 'first brief',
    });
    if (!spawned.ok) {
      throw new Error('spawn failed');
    }
    expect(
      await control.retry({
        threadId: PARENT_THREAD,
        agentId: PARENT_AGENT,
        targetThreadId: spawned.threadId,
        text: 'replacement',
      }),
    ).toEqual({
      ok: false,
      error: `child thread "${spawned.threadId}" has no user message to replace`,
    });
  });

  test('send and history reject threads that are not children of the caller thread', async () => {
    const h = makeHarness();
    h.threadsById.set(CHILD_THREAD, threadRecord(CHILD_THREAD, { kind: 'chat' }));
    const control = createOrgDelegationControl(h.deps);
    expect(
      await control.send({
        threadId: PARENT_THREAD,
        agentId: PARENT_AGENT,
        targetThreadId: CHILD_THREAD,
        text: 'hi',
      }),
    ).toEqual({
      ok: false,
      error: `thread "${CHILD_THREAD}" is not a child thread of this thread`,
    });
    expect(
      await control.history({
        threadId: PARENT_THREAD,
        agentId: PARENT_AGENT,
        targetThreadId: 'missing',
      }),
    ).toEqual({ ok: false, error: 'unknown child thread: "missing"' });
  });

  test('history returns the newest rebuilt messages and hasMore', async () => {
    const h = makeHarness();
    const control = createOrgDelegationControl(h.deps);
    const spawned = await control.spawn({
      threadId: PARENT_THREAD,
      agentId: PARENT_AGENT,
      targetAgentId: CHILD_AGENT,
      text: 'first brief',
    });
    if (!spawned.ok) {
      throw new Error('spawn failed');
    }
    const events: SessionEvent[] = [
      { type: 'user', text: 'first brief', runId: 'r1' },
      {
        type: 'model.usage',
        usage: { model: 'm', promptTokens: 1, generatedTokens: 1 },
        text: 'working on it',
        runId: 'r1',
      },
      { type: 'run.completed', text: 'finished', runId: 'r1' },
      { type: 'user', text: 'second brief', runId: 'r2' },
      {
        type: 'model.usage',
        usage: { model: 'm', promptTokens: 1, generatedTokens: 1 },
        text: 'final answer',
        runId: 'r2',
      },
    ];
    h.deps.events.listByThread = async () => events;
    const out = await control.history({
      threadId: PARENT_THREAD,
      agentId: PARENT_AGENT,
      targetThreadId: spawned.threadId,
      limit: 2,
    });
    expect(out).toMatchObject({ ok: true, total: 4, hasMore: true });
    if (out.ok) {
      expect(out.messages).toEqual([
        { role: 'user', content: 'second brief' },
        expect.objectContaining({ role: 'assistant', content: 'final answer' }),
      ]);
    }
  });

  test('settled child thread posts a deduped steering report into the parent thread', async () => {
    const h = makeHarness();
    const control = createOrgDelegationControl(h.deps);
    const spawned = await control.spawn({
      threadId: PARENT_THREAD,
      runId: 'parent-run-settle',
      agentId: PARENT_AGENT,
      targetAgentId: CHILD_AGENT,
      text: 'first brief',
    });
    if (!spawned.ok) {
      throw new Error('spawn failed');
    }
    const record = {
      runId: 'child-run-1',
      threadId: spawned.threadId,
      agentId: CHILD_AGENT,
      agentName: 'Coder',
      status: 'completed' as const,
      attempt: 1,
      leaseEpoch: 1,
      lastSeq: 2,
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
    };
    h.deps.events.listByRun = async () => [
      { type: 'run.completed', text: 'all done', runId: 'child-run-1' },
    ];
    await control.onRunSettled(record);
    const rows = h.queryQueue();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      thread_id: PARENT_THREAD,
      target_agent_id: PARENT_AGENT,
      client_event_id: 'delegate-report:child-run-1',
      origin: 'background-agent',
    });
    const text = String(rows[0]?.text ?? '');
    expect(text).toContain('status="finished"');
    expect(text).toContain(`code="${spawned.threadId}"`);
    expect(text).toContain('all done');
    expect(text).toContain(spawned.threadId);
    expect(h.drains).toEqual([PARENT_THREAD]);
    expect(h.markers).toEqual([
      expect.objectContaining({
        type: 'agent.spawned',
        spawnId: spawned.threadId,
        delegated: true,
      }),
      {
        type: 'agent.completed',
        agentId: CHILD_AGENT,
        agentName: 'Coder',
        spawnId: spawned.threadId,
        delegated: true,
      },
    ]);
    await control.onRunSettled(record);
    expect(h.queryQueue()).toHaveLength(1);
    expect(h.markers).toHaveLength(2);
    h.setWorkState({ activeRunId: 'still-running' });
    await control.onRunSettled({ ...record, runId: 'child-run-2' });
    expect(h.queryQueue()).toHaveLength(1);
    expect(h.markers).toHaveLength(2);
  });

  test('completion marker is appended to the run that most recently spawned the child', async () => {
    const h = makeHarness();
    const control = createOrgDelegationControl(h.deps);
    const spawned = await control.spawn({
      threadId: PARENT_THREAD,
      runId: 'parent-run-1',
      agentId: PARENT_AGENT,
      targetAgentId: CHILD_AGENT,
      text: 'first brief',
    });
    if (!spawned.ok) {
      throw new Error('spawn failed');
    }
    await control.send({
      threadId: PARENT_THREAD,
      runId: 'parent-run-2',
      agentId: PARENT_AGENT,
      targetThreadId: spawned.threadId,
      text: 'second brief',
    });
    h.deps.events.listByRun = async () => [
      { type: 'run.completed', text: 'done', runId: 'child-run-2' },
    ];
    await control.onRunSettled({
      ...runRecord(spawned.threadId, 'child-run-2'),
      status: 'completed',
    });
    expect(h.markerRuns.at(-1)).toMatchObject({
      threadId: PARENT_THREAD,
      runId: 'parent-run-2',
      event: { type: 'agent.completed', spawnId: spawned.threadId, delegated: true },
    });
  });

  test('report text carries the child thread id and next actions', () => {
    const text = delegateReportTextOf({
      threadId: CHILD_THREAD,
      agentId: CHILD_AGENT,
      agentName: 'Coder',
      status: 'finished',
      body: 'done',
    });
    expect(text).toContain('<field label="Thread">');
    expect(text).toContain(CHILD_THREAD);
    expect(text).toContain('agents_spawn');
    expect(text).toContain('action "send"');
  });
});
