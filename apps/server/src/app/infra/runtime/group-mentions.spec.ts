import { afterAll, describe, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { AgentRecord } from '../../domain/agent/agent.ts';
import type { ThreadRecord } from '../../domain/thread/thread.ts';
import { createTestLayout } from '../issues/board-repository.test-layout.ts';
import { RecordingLogger } from '../persistence/sqlite/persistence-session.fixture.ts';
import { SqlitePersistenceProvider } from '../persistence/sqlite/sqlite-persistence-provider.ts';
import { OrgTransactionStore } from '../persistence/transaction/org-transaction.store.ts';
import { handleAgentMentions, selectMentionTarget } from './group-mentions.ts';
import { MemoryThreadAgents } from './packs/thread-agent.fakes.ts';
import { MemoryAgents, MemoryThreads } from './packs/wire-org-packs.fakes.ts';

describe('selectMentionTarget', () => {
  test('picks the first eligible mentioned agent', () => {
    expect(
      selectMentionTarget(['a1', 'a2'], 'sender', {
        pending: new Set(),
        hasTakenTurn: () => false,
      }),
    ).toBe('a1');
  });

  test('never pings the sender back', () => {
    expect(
      selectMentionTarget(['sender', 'a2'], 'sender', {
        pending: new Set(),
        hasTakenTurn: () => false,
      }),
    ).toBe('a2');
  });

  test('skips agents that already took a turn after the last human message', () => {
    const taken = new Set(['a1', 'a2']);
    expect(
      selectMentionTarget(['a1', 'a2', 'a3'], 'sender', {
        pending: new Set(),
        hasTakenTurn: (agentId) => taken.has(agentId),
      }),
    ).toBe('a3');
  });

  test('skips agents that already have a pending reply and stops when nobody is left', () => {
    expect(
      selectMentionTarget(['a1', 'a2'], 'sender', {
        pending: new Set(['a1', 'a2']),
        hasTakenTurn: () => false,
      }),
    ).toBeUndefined();
    expect(
      selectMentionTarget(['a1'], 'sender', {
        pending: new Set(),
        hasTakenTurn: () => true,
      }),
    ).toBeUndefined();
  });
});

describe('handleAgentMentions', () => {
  const home = mkdtempSync(join(tmpdir(), 'harnesys-mentions-'));
  const provider = new SqlitePersistenceProvider(createTestLayout(home));
  const transactions = new OrgTransactionStore(provider, new RecordingLogger());

  afterAll(() => {
    rmSync(home, { recursive: true, force: true });
  });

  test('queues one follow-up for the first eligible mentioned agent', async () => {
    const orgId = crypto.randomUUID();
    const threadId = crypto.randomUUID();
    const runId = crypto.randomUUID();
    const now = new Date().toISOString();
    const session = await provider.openOrg(orgId);
    await session.kysely
      .insertInto('threads')
      .values({
        id: threadId,
        org_id: orgId,
        title: 'Group',
        kind: 'group',
        created_at: now,
        updated_at: now,
        last_read_at: now,
      })
      .execute();
    const insertAgent = session.sqlite.query(
      'INSERT INTO agents (id, org_id, name, role, instructions, model, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
    );
    insertAgent.run('sender', orgId, 'Sender', 'operator', '', 'model', now, now);
    insertAgent.run('coder', orgId, 'Coder', 'operator', '', 'model', now, now);
    await session.kysely
      .insertInto('runs')
      .values({
        run_id: runId,
        org_id: orgId,
        thread_id: threadId,
        agent_id: 'sender',
        agent_name: 'Sender',
        status: 'completed',
        created_at: now,
        updated_at: now,
      })
      .execute();
    await session.kysely
      .insertInto('run_events')
      .values([
        {
          org_id: orgId,
          thread_id: threadId,
          thread_seq: 1,
          run_id: runId,
          seq: 1,
          type: 'user',
          timestamp: 1,
        },
        {
          org_id: orgId,
          thread_id: threadId,
          thread_seq: 2,
          run_id: runId,
          seq: 2,
          type: 'run.completed',
          timestamp: 2,
        },
      ])
      .execute();

    const threads = new MemoryThreads();
    threads.rows.push(threadRecord(orgId, threadId, now));
    const threadAgents = new MemoryThreadAgents();
    threadAgents.rows.push({ threadId, agentId: 'coder', createdAt: now });
    const agents = new MemoryAgents();
    agents.rows.push(agentRecord(orgId, 'coder', 'Coder'));

    const queued = await handleAgentMentions(
      {
        orgId,
        transactions,
        persistence: provider,
        threads,
        threadAgents,
        agents,
      },
      { runId, threadId },
      [{ type: 'run.completed', runId, threadSeq: 2, text: 'done @Coder' }],
    );
    expect(queued).toBe(true);
    const row = await session.kysely
      .selectFrom('thread_message_queue')
      .select(['target_agent_id', 'origin'])
      .where('org_id', '=', orgId)
      .where('thread_id', '=', threadId)
      .executeTakeFirst();
    expect(row?.target_agent_id).toBe('coder');
    expect(row?.origin).toBe('agent-mention');
  });
});

function threadRecord(orgId: string, id: string, now: string): ThreadRecord {
  return {
    id,
    orgId,
    title: 'Group',
    kind: 'group',
    autoReplyAgentId: null,
    policy: { version: 1 },
    lastThreadSeq: 2,
    conversationCount: 1,
    parentThreadId: null,
    forkAt: null,
    inheritedEventCount: 0,
    metadata: {},
    runProfileId: null,
    runDirectory: null,
    workspaceRef: null,
    createdAt: now,
    updatedAt: now,
    lastReadAt: now,
  };
}

function agentRecord(orgId: string, id: string, name: string): AgentRecord {
  const now = new Date().toISOString();
  return {
    id,
    orgId,
    name,
    role: 'operator',
    instructions: '',
    modelId: 'model',
    budgetUsdDaily: null,
    level: 'top',
    parentId: null,
    departmentId: null,
    executionProfileId: null,
    status: 'active',
    sharedSourceIds: [],
    sourceLevels: {},
    secretNames: [],
    skills: [],
    mcpServers: [],
    enabledPlugins: {},
    defaultModeId: null,
    defaultRunDirectory: null,
    config: {},
    hooks: [],
    createdAt: now,
    updatedAt: now,
  };
}
