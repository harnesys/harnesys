import type { Database } from 'bun:sqlite';
import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { sessionProvider } from '../persistence/sqlite/persistence-session.fixture.ts';
import {
  createOrgTransactionHarness,
  type OrgTransactionHarness,
} from '../persistence/transaction/org-transaction.fixture.ts';
import { ThreadSearchAdapter } from './thread-search.adapter.ts';

function seedThread(
  sqlite: Database,
  threadId: string,
  orgId: string,
  kind = 'chat',
  parentThreadId: string | null = null,
): void {
  sqlite.run(
    `INSERT INTO threads (id, org_id, title, kind, parent_thread_id, created_at, updated_at)
     VALUES (?, ?, 't', ?, ?, '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z')`,
    [threadId, orgId, kind, parentThreadId],
  );
}

function seedMessage(
  sqlite: Database,
  input: {
    orgId: string;
    threadId: string;
    threadSeq: number;
    type?: string;
    text: string;
    conversational?: number;
    author?: string;
    agentId?: string;
    timestamp?: number;
  },
): void {
  const metadata = {
    text: input.text,
    ...(input.author === undefined ? {} : { author: { displayName: input.author } }),
    ...(input.agentId === undefined ? {} : { agentId: input.agentId }),
  };
  sqlite.run(
    `INSERT INTO run_events
       (org_id, thread_id, thread_seq, run_id, seq, type, timestamp, metadata, conversational)
     VALUES (?, ?, ?, NULL, NULL, ?, ?, ?, ?)`,
    [
      input.orgId,
      input.threadId,
      input.threadSeq,
      input.type ?? 'user',
      input.timestamp ?? input.threadSeq,
      JSON.stringify(metadata),
      input.conversational ?? 1,
    ],
  );
}

describe('ThreadSearchAdapter', () => {
  let harness: OrgTransactionHarness;
  let adapter: ThreadSearchAdapter;

  beforeEach(async () => {
    harness = await createOrgTransactionHarness(['org-1', 'org-2']);
    adapter = new ThreadSearchAdapter(sessionProvider(harness.sessions));
    for (const orgId of ['org-1', 'org-2']) {
      seedThread(harness.sessionOf(orgId).sqlite, `${orgId}-thread-1`, orgId);
      seedThread(harness.sessionOf(orgId).sqlite, `${orgId}-thread-2`, orgId);
    }
  });

  afterEach(() => {
    harness.dispose();
  });

  test('matches all terms, prefixes the last one, and returns newest first', async () => {
    const sqlite = harness.sessionOf('org-1').sqlite;
    seedMessage(sqlite, {
      orgId: 'org-1',
      threadId: 'org-1-thread-1',
      threadSeq: 1,
      text: 'the invoice is shipped',
      author: 'Ann',
    });
    seedMessage(sqlite, {
      orgId: 'org-1',
      threadId: 'org-1-thread-1',
      threadSeq: 2,
      type: 'run.completed',
      text: 'another invoice question',
    });
    seedMessage(sqlite, {
      orgId: 'org-1',
      threadId: 'org-1-thread-1',
      threadSeq: 3,
      text: 'invoice only',
    });
    const result = await adapter.search({
      orgId: 'org-1',
      threadId: 'org-1-thread-1',
      query: 'invoice ship',
      conversationalOnly: true,
    });
    expect(result.hits.map((hit) => hit.threadSeq)).toEqual([1]);
    expect(result.hits[0]).toMatchObject({ role: 'user', author: 'Ann' });
    const prefixed = await adapter.search({
      orgId: 'org-1',
      threadId: 'org-1-thread-1',
      query: 'invoi',
      conversationalOnly: true,
    });
    expect(prefixed.hits.map((hit) => hit.threadSeq)).toEqual([3, 2, 1]);
  });

  test('filters by thread, conversational flag, agent and org', async () => {
    const org1 = harness.sessionOf('org-1').sqlite;
    const org2 = harness.sessionOf('org-2').sqlite;
    seedMessage(org1, {
      orgId: 'org-1',
      threadId: 'org-1-thread-1',
      threadSeq: 1,
      text: 'deploy checklist',
      agentId: 'agent-a',
    });
    seedMessage(org1, {
      orgId: 'org-1',
      threadId: 'org-1-thread-2',
      threadSeq: 1,
      text: 'deploy checklist',
      agentId: 'agent-a',
    });
    seedMessage(org1, {
      orgId: 'org-1',
      threadId: 'org-1-thread-1',
      threadSeq: 2,
      type: 'tool',
      text: 'deploy tool output',
      conversational: 0,
    });
    seedMessage(org2, {
      orgId: 'org-2',
      threadId: 'org-2-thread-1',
      threadSeq: 1,
      text: 'deploy checklist',
    });
    const scoped = await adapter.search({
      orgId: 'org-1',
      threadId: 'org-1-thread-1',
      query: 'deploy',
      conversationalOnly: true,
    });
    expect(scoped.hits.map((hit) => hit.threadSeq)).toEqual([1]);
    const orgWide = await adapter.search({
      orgId: 'org-1',
      query: 'deploy',
      conversationalOnly: true,
    });
    expect(orgWide.hits).toHaveLength(2);
    expect(orgWide.hits.every((hit) => hit.threadId.startsWith('org-1-'))).toBe(true);
    const byAgent = await adapter.search({
      orgId: 'org-1',
      query: 'deploy',
      agentId: 'agent-a',
    });
    expect(byAgent.hits).toHaveLength(2);
    const limited = await adapter.search({
      orgId: 'org-1',
      query: 'deploy',
      conversationalOnly: true,
      limit: 1,
    });
    expect(limited.hits).toHaveLength(1);
    expect(limited.hasMore).toBe(true);
  });

  test('keeps the index in sync on update and delete', async () => {
    const sqlite = harness.sessionOf('org-1').sqlite;
    seedMessage(sqlite, {
      orgId: 'org-1',
      threadId: 'org-1-thread-1',
      threadSeq: 1,
      text: 'old needle',
    });
    sqlite.run(`UPDATE run_events SET metadata = ? WHERE thread_id = ? AND thread_seq = 1`, [
      JSON.stringify({ text: 'new haystack' }),
      'org-1-thread-1',
    ]);
    expect((await adapter.search({ orgId: 'org-1', query: 'needle' })).hits).toHaveLength(0);
    expect((await adapter.search({ orgId: 'org-1', query: 'haystack' })).hits).toHaveLength(1);
    sqlite.run(`DELETE FROM run_events WHERE thread_id = ? AND thread_seq = 1`, ['org-1-thread-1']);
    expect((await adapter.search({ orgId: 'org-1', query: 'haystack' })).hits).toHaveLength(0);
  });

  test('excludeHiddenThreads filters before applying the limit and allows visible subagents', async () => {
    const sqlite = harness.sessionOf('org-1').sqlite;
    seedThread(sqlite, 'org-1-hidden', 'org-1', 'workflow');
    seedThread(sqlite, 'org-1-child', 'org-1', 'subagent', 'org-1-thread-2');
    seedThread(sqlite, 'org-1-hidden-child', 'org-1', 'subagent', 'org-1-hidden');
    seedMessage(sqlite, {
      orgId: 'org-1',
      threadId: 'org-1-thread-1',
      threadSeq: 1,
      text: 'wake policy one',
      timestamp: 1,
    });
    seedMessage(sqlite, {
      orgId: 'org-1',
      threadId: 'org-1-thread-2',
      threadSeq: 1,
      text: 'wake policy two',
      timestamp: 2,
    });
    seedMessage(sqlite, {
      orgId: 'org-1',
      threadId: 'org-1-hidden',
      threadSeq: 1,
      text: 'wake policy hidden',
      timestamp: 3,
    });
    seedMessage(sqlite, {
      orgId: 'org-1',
      threadId: 'org-1-child',
      threadSeq: 1,
      text: 'wake policy child',
      timestamp: 4,
    });
    seedMessage(sqlite, {
      orgId: 'org-1',
      threadId: 'org-1-hidden-child',
      threadSeq: 1,
      text: 'wake policy hidden child',
      timestamp: 5,
    });
    const limited = await adapter.search({
      orgId: 'org-1',
      query: 'wake policy',
      limit: 1,
      conversationalOnly: true,
      excludeHiddenThreads: true,
    });
    expect(limited.hits.map((hit) => hit.threadId)).toEqual(['org-1-child']);
    expect(limited.hasMore).toBe(true);
    const all = await adapter.search({
      orgId: 'org-1',
      query: 'wake policy',
      limit: 3,
      conversationalOnly: true,
      excludeHiddenThreads: true,
    });
    expect(all.hits.map((hit) => hit.threadId)).toEqual([
      'org-1-child',
      'org-1-thread-2',
      'org-1-thread-1',
    ]);
    expect(all.hasMore).toBe(false);
  });

  test('blank query returns nothing', async () => {
    expect(await adapter.search({ orgId: 'org-1', query: '  --  ' })).toEqual({
      hits: [],
      hasMore: false,
    });
  });
});
