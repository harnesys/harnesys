import type { Database } from 'bun:sqlite';
import { afterEach, beforeEach, describe, expect, spyOn, test } from 'bun:test';
import { and, eq } from 'drizzle-orm';
import type { EmbeddingModelRef, EmbeddingsPort } from '../../domain/knowledge/embeddings.ts';
import type { TransactionScope } from '../../domain/persistence/transaction-context.ts';
import { currentTransactionScope } from '../../domain/persistence/transaction-context.ts';
import { OrgMemoryConsolidationStore } from '../memory/org-memory-consolidation.store.ts';
import { OrgMemoryReflectStore } from '../memory/org-memory-reflect.store.ts';
import type { OrgSqliteDb } from '../org-sqlite/org-sqlite-session.ts';
import { memoryFactsTable } from '../org-sqlite/schema/agent-memory.ts';
import type { SqliteOrgSession } from '../persistence/persistence-provider.ts';
import {
  captureThrown,
  createOrgTransactionHarness,
  type OrgTransactionHarness,
} from '../persistence/transaction/org-transaction.fixture.ts';
import { AgentMemoryPassAdapter } from './agent-memory-pass.adapter.ts';

const ORG_ID = 'org-1';
const AGENT_NAME = 'agent-1';
const THREAD_ID = 'thread-1';
const STAMP = '2026-12-02T00:00:00.000Z';

class RecordingEmbeddings implements EmbeddingsPort {
  readonly scopes: Array<TransactionScope | undefined> = [];
  readonly inTransaction: boolean[] = [];

  constructor(private readonly sqlite: Database) {}

  available(): Promise<boolean> {
    return Promise.resolve(true);
  }

  resolvedModel(): Promise<EmbeddingModelRef> {
    return Promise.resolve({ provider: 'test', model: 'embed' });
  }

  configuredModelRef(): EmbeddingModelRef {
    return { provider: 'test', model: 'embed' };
  }

  embed(texts: string[]): Promise<number[][]> {
    this.scopes.push(currentTransactionScope());
    this.inTransaction.push(this.sqlite.inTransaction);
    return Promise.resolve(texts.map(() => [0.5, 0.25]));
  }
}

interface PassHarness {
  readonly harness: OrgTransactionHarness;
  readonly session: SqliteOrgSession;
  readonly db: OrgSqliteDb;
  readonly embeddings: RecordingEmbeddings;
  readonly adapter: AgentMemoryPassAdapter;
}

function seedFact(
  db: OrgSqliteDb,
  id: string,
  input: {
    scope?: 'session' | 'long';
    text?: string;
    importance?: number;
    key?: string;
    supersededBy?: string;
  } = {},
): void {
  db.insert(memoryFactsTable)
    .values({
      id,
      orgId: ORG_ID,
      agentName: AGENT_NAME,
      scope: input.scope ?? 'long',
      text: input.text ?? `fact ${id}`,
      key: input.key ?? null,
      source: 'agent',
      importance: input.importance ?? 5,
      supersededBy: input.supersededBy ?? null,
      createdAt: STAMP,
      updatedAt: STAMP,
    })
    .run();
}

async function setup(): Promise<PassHarness> {
  const harness = await createOrgTransactionHarness([ORG_ID]);
  const session = harness.sessionOf(ORG_ID);
  const embeddings = new RecordingEmbeddings(session.sqlite);
  return {
    harness,
    session,
    db: session.db,
    embeddings,
    adapter: new AgentMemoryPassAdapter(harness.layout, harness.store, embeddings),
  };
}

function commitStatements(sqlite: Database, work: () => Promise<void>): Promise<string[]> {
  const spy = spyOn(sqlite, 'prepare');
  return work()
    .then(() => spy.mock.calls.map((call) => call[0]))
    .finally(() => spy.mockRestore());
}

describe('AgentMemoryPassAdapter.apply', () => {
  let pass: PassHarness;

  beforeEach(async () => {
    pass = await setup();
  });

  afterEach(() => {
    pass.harness.dispose();
  });

  test('commits facts, vectors and the cursor in one transaction', async () => {
    seedFact(pass.db, 'fact-update', { text: 'old' });
    seedFact(pass.db, 'fact-supersede');
    const committed: number[] = [];
    let afterCommitTransaction = true;

    const statements = await commitStatements(pass.session.sqlite, async () => {
      await pass.adapter.apply({
        orgId: ORG_ID,
        agentName: AGENT_NAME,
        threadId: THREAD_ID,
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
        cursor: { lastRunId: 'run-1', lastSeq: 42, updatedAt: STAMP },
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

    const rows = pass.db.select().from(memoryFactsTable).all();
    expect(rows).toHaveLength(4);
    const updated = rows.find((row) => row.id === 'fact-update');
    expect(updated?.text).toBe('new');
    expect(updated?.importance).toBe(9);
    expect(updated?.embedding).not.toBeNull();
    expect(updated?.embeddingModel).toBe('embed');
    const added = rows.find((row) => row.text === 'added fact');
    expect(added?.importance).toBe(7);
    expect(added?.embedding).not.toBeNull();
    const replaced = rows.find((row) => row.text === 'replacement fact');
    expect(replaced?.embedding).not.toBeNull();
    const superseded = rows.find((row) => row.id === 'fact-supersede');
    expect(superseded?.supersededBy).toBe(replaced?.id);

    const cursor = new OrgMemoryConsolidationStore(pass.db).find(ORG_ID, AGENT_NAME, THREAD_ID);
    expect(cursor?.lastRunId).toBe('run-1');
    expect(cursor?.lastSeq).toBe(42);
  });

  test('rolls back facts, vectors and the cursor when a write fails', async () => {
    seedFact(pass.db, 'fact-existing', { text: 'keep' });
    let afterCommitCalls = 0;

    const error = await captureThrown(() =>
      pass.adapter.apply({
        orgId: ORG_ID,
        agentName: AGENT_NAME,
        threadId: THREAD_ID,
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
        cursor: { lastRunId: 'run-1', lastSeq: 1, updatedAt: STAMP },
        afterCommit: () => {
          afterCommitCalls += 1;
        },
      }),
    );

    expect(error).toBeInstanceOf(Error);
    expect(String((error as Error).message)).toContain('memory fact missing not found');
    expect(afterCommitCalls).toBe(0);
    const rows = pass.db.select().from(memoryFactsTable).all();
    expect(rows.map((row) => row.id)).toEqual(['fact-existing']);
    expect(rows[0]?.embedding).toBeNull();
    expect(rows[0]?.embeddingModel).toBeNull();
    expect(
      new OrgMemoryConsolidationStore(pass.db).find(ORG_ID, AGENT_NAME, THREAD_ID),
    ).toBeUndefined();
  });

  test('computes embeddings before the write transaction', async () => {
    seedFact(pass.db, 'fact-existing');

    await pass.adapter.apply({
      orgId: ORG_ID,
      agentName: AGENT_NAME,
      threadId: THREAD_ID,
      facts: [{ action: 'add', text: 'fresh', scope: 'long', source: 'agent' }],
      cursor: { lastRunId: 'run-1', lastSeq: 1, updatedAt: STAMP },
    });

    expect(pass.embeddings.scopes).toEqual([undefined]);
    expect(pass.embeddings.inTransaction).toEqual([false]);
  });
});

describe('AgentMemoryPassAdapter.applyReflection', () => {
  let pass: PassHarness;

  beforeEach(async () => {
    pass = await setup();
  });

  afterEach(() => {
    pass.harness.dispose();
  });

  test('commits facts, vectors and the reflection cursor in one transaction', async () => {
    seedFact(pass.db, 'session-fact', { scope: 'session' });
    seedFact(pass.db, 'long-fact', { scope: 'long', text: 'old long' });
    let afterCommitCalls = 0;

    await pass.adapter.applyReflection({
      orgId: ORG_ID,
      agentName: AGENT_NAME,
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
    const rows = pass.db.select().from(memoryFactsTable).all();
    expect(rows.find((row) => row.id === 'long-fact')?.text).toBe('new long');
    expect(rows.find((row) => row.text === 'reflected')?.embedding).not.toBeNull();
    expect(new OrgMemoryReflectStore(pass.db).find(ORG_ID, AGENT_NAME)).toBe(
      '2026-12-02T01:00:00.000Z',
    );
  });

  test('rolls back facts and the reflection cursor when a write fails', async () => {
    seedFact(pass.db, 'session-fact', { scope: 'session' });

    const error = await captureThrown(() =>
      pass.adapter.applyReflection({
        orgId: ORG_ID,
        agentName: AGENT_NAME,
        facts: [
          { action: 'add', text: 'doomed', scope: 'long', source: 'compaction' },
          {
            action: 'update',
            factId: 'missing',
            text: 'nope',
            scope: 'long',
            source: 'compaction',
          },
        ],
        reflectedAt: '2026-12-02T01:00:00.000Z',
      }),
    );

    expect(error).toBeInstanceOf(Error);
    expect(new OrgMemoryReflectStore(pass.db).find(ORG_ID, AGENT_NAME)).toBeUndefined();
    const stored = pass.db
      .select()
      .from(memoryFactsTable)
      .where(and(eq(memoryFactsTable.orgId, ORG_ID), eq(memoryFactsTable.text, 'doomed')))
      .all();
    expect(stored).toHaveLength(0);
  });
});
