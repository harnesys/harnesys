import type { Database } from 'bun:sqlite';
import { afterEach, beforeEach, describe, expect, spyOn, test } from 'bun:test';
import { findConsolidationCursor } from '../memory/org-memory-consolidation.store.ts';
import { findReflectedAt } from '../memory/org-memory-reflect.store.ts';
import { captureThrown } from '../persistence/transaction/org-transaction.fixture.ts';
import {
  createPassHarness,
  PASS_AGENT_NAME,
  PASS_ORG_ID,
  PASS_STAMP,
  PASS_THREAD_ID,
  type PassHarness,
  passFacts,
  seedPassFact,
} from './agent-memory-pass.fixture.ts';

function commitStatements(sqlite: Database, work: () => Promise<void>): Promise<string[]> {
  const spy = spyOn(sqlite, 'prepare');
  return work()
    .then(() => spy.mock.calls.map((call) => call[0]))
    .finally(() => spy.mockRestore());
}

describe('AgentMemoryPassAdapter.apply', () => {
  let pass: PassHarness;

  beforeEach(async () => {
    pass = await createPassHarness();
  });

  afterEach(() => {
    pass.harness.dispose();
  });

  test('commits facts, vectors and the cursor in one transaction', async () => {
    await seedPassFact(pass.session, 'fact-update', { text: 'old' });
    await seedPassFact(pass.session, 'fact-supersede');
    const committed: number[] = [];
    let afterCommitTransaction = true;

    const statements = await commitStatements(pass.session.sqlite, async () => {
      await pass.adapter.apply({
        orgId: PASS_ORG_ID,
        agentName: PASS_AGENT_NAME,
        threadId: PASS_THREAD_ID,
        facts: [
          {
            action: 'update',
            factId: 'fact-update',
            text: 'new',
            scope: 'long',
            source: 'agent',
            importance: 9,
          },
          { action: 'add', text: 'added fact', scope: 'long', source: 'agent', importance: 7 },
          {
            action: 'supersede',
            supersedes: 'fact-supersede',
            text: 'replacement fact',
            scope: 'long',
            source: 'agent',
            importance: 8,
          },
        ],
        cursor: { lastRunId: 'run-1', lastSeq: 42, updatedAt: PASS_STAMP },
        afterCommit: (wrote) => {
          committed.push(wrote.length);
          afterCommitTransaction = pass.session.sqlite.inTransaction;
        },
      });
    });

    expect(statements.filter((sql) => sql === 'BEGIN IMMEDIATE')).toHaveLength(1);
    expect(statements.filter((sql) => sql === 'COMMIT')).toHaveLength(1);
    expect(committed).toEqual([3]);
    expect(afterCommitTransaction).toBe(false);

    const rows = await passFacts(pass.session);
    expect(rows).toHaveLength(4);
    const updated = rows.find((row) => row.id === 'fact-update');
    expect(updated?.text).toBe('new');
    expect(updated?.importance).toBe(9);
    expect(updated?.embedding).not.toBeNull();
    expect(updated?.embedding_model).toBe('embed');
    const added = rows.find((row) => row.text === 'added fact');
    expect(added?.importance).toBe(7);
    expect(added?.embedding).not.toBeNull();
    const replaced = rows.find((row) => row.text === 'replacement fact');
    expect(replaced?.embedding).not.toBeNull();
    const superseded = rows.find((row) => row.id === 'fact-supersede');
    expect(superseded?.superseded_by).toBe(replaced?.id);

    const cursor = await findConsolidationCursor(
      pass.session.kysely,
      PASS_ORG_ID,
      PASS_AGENT_NAME,
      PASS_THREAD_ID,
    );
    expect(cursor?.lastRunId).toBe('run-1');
    expect(cursor?.lastSeq).toBe(42);
  });

  test('rolls back facts, vectors and the cursor when a write fails', async () => {
    await seedPassFact(pass.session, 'fact-existing', { text: 'keep' });
    let afterCommitCalls = 0;

    const error = await captureThrown(() =>
      pass.adapter.apply({
        orgId: PASS_ORG_ID,
        agentName: PASS_AGENT_NAME,
        threadId: PASS_THREAD_ID,
        facts: [
          { action: 'add', text: 'doomed', scope: 'long', source: 'agent', importance: 9 },
          {
            action: 'update',
            factId: 'missing',
            text: 'nope',
            scope: 'long',
            source: 'agent',
            importance: 9,
          },
        ],
        cursor: { lastRunId: 'run-1', lastSeq: 1, updatedAt: PASS_STAMP },
        afterCommit: () => {
          afterCommitCalls += 1;
        },
      }),
    );

    expect(error).toBeInstanceOf(Error);
    expect(String((error as Error).message)).toContain('memory fact missing not found');
    expect(afterCommitCalls).toBe(0);
    const rows = await passFacts(pass.session);
    expect(rows.map((row) => row.id)).toEqual(['fact-existing']);
    expect(rows[0]?.embedding).toBeNull();
    expect(
      await findConsolidationCursor(
        pass.session.kysely,
        PASS_ORG_ID,
        PASS_AGENT_NAME,
        PASS_THREAD_ID,
      ),
    ).toBeUndefined();
  });

  test('computes embeddings before the write transaction', async () => {
    await seedPassFact(pass.session, 'fact-existing');

    await pass.adapter.apply({
      orgId: PASS_ORG_ID,
      agentName: PASS_AGENT_NAME,
      threadId: PASS_THREAD_ID,
      facts: [{ action: 'add', text: 'fresh', scope: 'long', source: 'agent' }],
      cursor: { lastRunId: 'run-1', lastSeq: 1, updatedAt: PASS_STAMP },
    });

    expect(pass.embeddings.scopes).toEqual([undefined]);
    expect(pass.embeddings.inTransaction).toEqual([false]);
  });

  test('the same run cursor applies once and concurrent passes write one row', async () => {
    const input = {
      orgId: PASS_ORG_ID,
      agentName: PASS_AGENT_NAME,
      threadId: PASS_THREAD_ID,
      facts: [
        { action: 'add' as const, text: 'once', scope: 'long' as const, source: 'agent' as const },
      ],
    };
    const [first, second] = await Promise.all([
      pass.adapter.apply({
        ...input,
        cursor: { lastRunId: 'run-1', lastSeq: 3, updatedAt: PASS_STAMP },
      }),
      pass.adapter.apply({
        ...input,
        cursor: { lastRunId: 'run-1', lastSeq: 3, updatedAt: PASS_STAMP },
      }),
    ]);

    expect(first.length + second.length).toBe(1);
    const rows = await passFacts(pass.session);
    expect(rows.filter((row) => row.text === 'once')).toHaveLength(1);
  });
});

describe('AgentMemoryPassAdapter pipeline dedupe', () => {
  let pass: PassHarness;

  beforeEach(async () => {
    pass = await createPassHarness();
  });

  afterEach(() => {
    pass.harness.dispose();
  });

  test('a near-duplicate insert becomes an update when dedupe is enabled', async () => {
    await pass.adapter.apply({
      orgId: PASS_ORG_ID,
      agentName: PASS_AGENT_NAME,
      threadId: PASS_THREAD_ID,
      facts: [{ action: 'add', text: 'alpha fact', scope: 'long', source: 'agent' }],
      cursor: { lastRunId: 'run-1', lastSeq: 1, updatedAt: PASS_STAMP },
      dedupe: { mode: 'off', threshold: 0.9 },
    });
    const before = await passFacts(pass.session);
    expect(before).toHaveLength(1);
    await pass.adapter.apply({
      orgId: PASS_ORG_ID,
      agentName: PASS_AGENT_NAME,
      threadId: PASS_THREAD_ID,
      facts: [{ action: 'add', text: 'alpha fact refined', scope: 'long', source: 'agent' }],
      cursor: { lastRunId: 'run-2', lastSeq: 2, updatedAt: PASS_STAMP },
      dedupe: { mode: 'warn', threshold: 0.9 },
    });
    const after = await passFacts(pass.session);
    expect(after).toHaveLength(1);
    expect(after[0]?.id).toBe(before[0]?.id);
    expect(after[0]?.text).toBe('alpha fact refined');
  });

  test('snapshotReflection honours the reflectFactsLimit', async () => {
    await seedPassFact(pass.session, 'session-1', { scope: 'session' });
    await seedPassFact(pass.session, 'session-2', { scope: 'session' });
    const snapshot = await pass.adapter.snapshotReflection(PASS_ORG_ID, PASS_AGENT_NAME, 1);
    expect(snapshot.sessionFacts).toHaveLength(1);
  });
});

describe('AgentMemoryPassAdapter.applyReflection', () => {
  let pass: PassHarness;

  beforeEach(async () => {
    pass = await createPassHarness();
  });

  afterEach(() => {
    pass.harness.dispose();
  });

  test('commits facts, vectors and the reflection cursor in one transaction', async () => {
    await seedPassFact(pass.session, 'session-fact', { scope: 'session' });
    await seedPassFact(pass.session, 'long-fact', { scope: 'long', text: 'old long' });
    let afterCommitCalls = 0;

    await pass.adapter.applyReflection({
      orgId: PASS_ORG_ID,
      agentName: PASS_AGENT_NAME,
      facts: [
        {
          action: 'update',
          factId: 'long-fact',
          text: 'new long',
          scope: 'long',
          source: 'compaction',
        },
        { action: 'add', text: 'reflected', scope: 'long', source: 'compaction', importance: 8 },
      ],
      reflectedAt: '2026-12-02T01:00:00.000Z',
      afterCommit: () => {
        afterCommitCalls += 1;
      },
    });

    expect(afterCommitCalls).toBe(1);
    const rows = await passFacts(pass.session);
    expect(rows.find((row) => row.id === 'long-fact')?.text).toBe('new long');
    expect(rows.find((row) => row.text === 'reflected')?.embedding).not.toBeNull();
    expect(await findReflectedAt(pass.session.kysely, PASS_ORG_ID, PASS_AGENT_NAME)).toBe(
      '2026-12-02T01:00:00.000Z',
    );
  });

  test('concurrent reflections with the same snapshot write facts once', async () => {
    const input = {
      orgId: PASS_ORG_ID,
      agentName: PASS_AGENT_NAME,
      facts: [
        {
          action: 'add' as const,
          text: 'reflect once',
          scope: 'long' as const,
          source: 'compaction' as const,
        },
      ],
    };
    const [first, second] = await Promise.all([
      pass.adapter.applyReflection({ ...input, reflectedAt: '2026-12-02T01:00:00.000Z' }),
      pass.adapter.applyReflection({ ...input, reflectedAt: '2026-12-02T01:00:01.000Z' }),
    ]);

    expect(first.length + second.length).toBe(1);
    const rows = (await passFacts(pass.session)).filter((row) => row.text === 'reflect once');
    expect(rows).toHaveLength(1);
  });
});
