import { afterAll, describe, expect, test } from 'bun:test';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { MemoryScopeId } from 'harnesys';
import { decodeEmbedding } from '../knowledge/embedding-vec.ts';
import { findConsolidationCursor } from '../memory/org-memory-consolidation.store.ts';
import { pendingPromotions } from '../memory/org-memory-promotion.store.ts';
import { findReflectedAt } from '../memory/org-memory-reflect.store.ts';
import { OrgMemorySettingsStore } from '../memory/org-memory-settings.store.ts';
import { listMemoryTraces, recordMemoryTraces } from '../memory/org-memory-trace.store.ts';
import { PostgresPersistenceProvider } from '../persistence/postgres/postgres-persistence-provider.ts';
import {
  DATABASE_URL,
  postgresConfig,
  RUN_POSTGRES,
  uniqueId,
} from '../persistence/postgres/postgres-run-path.fixture.ts';
import { RecordingLogger } from '../persistence/sqlite/persistence-session.fixture.ts';
import { OrgTransactionStore } from '../persistence/transaction/org-transaction.store.ts';
import { FakeEmbeddings } from '../runtime/packs/org-semantic.port.fixture.ts';
import { OrgSemanticPort } from '../runtime/packs/org-semantic.port.ts';
import { AgentMemoryAdapter } from './agent-memory.adapter.ts';
import { AgentMemoryPassAdapter } from './agent-memory-pass.adapter.ts';
import { AgentPromotionAdapter } from './agent-promotion.adapter.ts';

const describePostgres = RUN_POSTGRES ? describe : describe.skip;
const NOW = '2026-12-02T00:00:00.000Z';

describePostgres('memory adapters on Postgres', () => {
  const provider = new PostgresPersistenceProvider(postgresConfig(DATABASE_URL));
  const transactions = new OrgTransactionStore(provider, new RecordingLogger());
  const pins = new AgentMemoryAdapter(provider);
  const semantic = new OrgSemanticPort(provider);
  const promotions = new AgentPromotionAdapter(provider, transactions);
  const pass = new AgentMemoryPassAdapter(provider, transactions);
  const settings = new OrgMemorySettingsStore(provider);
  const orgIds: string[] = [];
  const home = mkdtempSync(join(tmpdir(), 'harnesys-memory-pg-'));

  async function org(): Promise<string> {
    const orgId = uniqueId('p42-memory');
    orgIds.push(orgId);
    const session = await provider.openOrg(orgId);
    await session.kysely
      .insertInto('orgs')
      .values({ id: orgId, name: `Org ${orgId}`, created_at: NOW, updated_at: NOW })
      .execute();
    return orgId;
  }

  function scopeOf(orgId: string): MemoryScopeId {
    return { orgId, agentName: 'agent-1', threadId: 'thread-1' };
  }

  async function factRow(orgId: string, id: string, text: string): Promise<void> {
    const session = await provider.openOrg(orgId);
    await session.kysely
      .insertInto('memory_facts')
      .values({
        id,
        org_id: orgId,
        agent_name: 'agent-1',
        scope: 'long',
        text,
        key: null,
        thread_id: null,
        source: 'agent',
        created_at: NOW,
        updated_at: NOW,
        importance: 9,
        last_accessed_at: null,
        superseded_by: null,
        archived_at: null,
        embedding: null,
        embedding_model: null,
        embed_error: null,
      })
      .execute();
  }

  afterAll(async () => {
    const session = await provider.openOrg(orgIds[0] ?? 'cleanup');
    await session.kysely.deleteFrom('orgs').where('id', 'in', orgIds).execute();
    await provider.onModuleDestroy();
    rmSync(home, { recursive: true, force: true });
  });

  test('pins upsert and delete idempotently and stay isolated between orgs', async () => {
    const orgA = await org();
    const orgB = await org();
    const scopeA = scopeOf(orgA);
    const scopeB = scopeOf(orgB);

    await pins.upsert(scopeA, { key: 'rule', text: 'first', source: 'agent' });
    const saved = await pins.upsert(scopeA, { key: 'rule', text: 'second', source: 'human' });
    expect(saved.text).toBe('second');
    expect(await pins.list(scopeA)).toHaveLength(1);

    await pins.upsert(scopeB, { key: 'rule', text: 'other org', source: 'agent' });
    expect((await pins.list(scopeB))[0]?.text).toBe('other org');

    await pins.remove(scopeA, 'rule');
    await pins.remove(scopeA, 'rule');
    expect(await pins.list(scopeA)).toEqual([]);
    expect(await pins.list(scopeB)).toHaveLength(1);
  });

  test('facts and traces keep identical ids isolated between orgs', async () => {
    const orgA = await org();
    const orgB = await org();
    await factRow(orgA, 'shared-fact', 'org a fact');
    await factRow(orgB, 'shared-fact', 'org b fact');
    await recordMemoryTraces((await provider.openOrg(orgA)).kysely, orgA, [
      {
        id: 'shared-trace',
        agentName: 'agent-1',
        factId: 'shared-fact',
        text: 'org a fact',
        importance: 9,
        verdict: 'promoted',
        probability: null,
        threshold: 0.5,
        model: null,
        reason: null,
        instructions: null,
        createdAt: NOW,
      },
    ]);

    expect((await semantic.list(scopeOf(orgA), {})).map((row) => row.text)).toEqual(['org a fact']);
    expect((await semantic.list(scopeOf(orgB), {})).map((row) => row.text)).toEqual(['org b fact']);
    const tracesA = await listMemoryTraces(
      (await provider.openOrg(orgA)).kysely,
      orgA,
      'agent-1',
      10,
    );
    const tracesB = await listMemoryTraces(
      (await provider.openOrg(orgB)).kysely,
      orgB,
      'agent-1',
      10,
    );
    expect(tracesA).toHaveLength(1);
    expect(tracesB).toHaveLength(0);
  });

  test('semantic upsert stores and reads vectors through the Postgres bytea column', async () => {
    const orgId = await org();
    const embeddings = new FakeEmbeddings(true);
    const port = new OrgSemanticPort(provider, embeddings);
    const saved = await port.upsert(scopeOf(orgId), {
      scope: 'long',
      text: 'kubernetes in production',
      key: 'deploy',
      source: 'agent',
    });
    expect(saved.embeddingModel).toBe('fake-embed');
    expect(embeddings.embedCalls).toBe(1);

    const session = await provider.openOrg(orgId);
    const row = await session.kysely
      .selectFrom('memory_facts')
      .selectAll()
      .where('org_id', '=', orgId)
      .where('id', '=', saved.id)
      .executeTakeFirstOrThrow();
    expect(decodeEmbedding(row.embedding)).toEqual([1, 0, 0]);
  });

  test('settings upsert by org and keep concurrent writes consistent', async () => {
    const orgA = await org();
    const orgB = await org();
    await Promise.all([
      settings.setEmbedModelId(orgA, 'embed-a'),
      settings.setDecisionModelId(orgA, 'decision-a'),
      settings.setTriageRubric(orgA, 'rubric-a'),
    ]);
    await settings.setEmbedModelId(orgB, 'embed-b');
    await settings.saveCrawlInfo(orgA, { lastCrawlAt: NOW, lastCrawlSummary: 'done' });

    expect(await settings.embedModelId(orgA)).toBe('embed-a');
    expect(await settings.decisionModelId(orgA)).toBe('decision-a');
    expect(await settings.triageRubric(orgA)).toBe('rubric-a');
    expect(await settings.crawlInfo(orgA)).toEqual({ lastCrawlAt: NOW, lastCrawlSummary: 'done' });
    expect(await settings.embedModelId(orgB)).toBe('embed-b');
  });

  test('consolidation applies once per trigger under concurrent passes', async () => {
    const orgId = await org();
    const apply = () =>
      pass.apply({
        orgId,
        agentName: 'agent-1',
        threadId: 'thread-1',
        facts: [{ action: 'add', text: 'once', scope: 'long', source: 'agent' }],
        cursor: { lastRunId: 'run-1', lastSeq: 4, updatedAt: NOW },
      });

    const [first, second] = await Promise.all([apply(), apply()]);
    expect(first.length + second.length).toBe(1);
    const session = await provider.openOrg(orgId);
    const rows = await session.kysely
      .selectFrom('memory_facts')
      .selectAll()
      .where('org_id', '=', orgId)
      .execute();
    expect(rows.filter((row) => row.text === 'once')).toHaveLength(1);
    const cursor = await findConsolidationCursor(session.kysely, orgId, 'agent-1', 'thread-1');
    expect(cursor).toMatchObject({ lastRunId: 'run-1', lastSeq: 4 });
  });

  test('reflection applies once per snapshot under concurrent passes', async () => {
    const orgId = await org();
    let tick = 0;
    const apply = () => {
      tick += 1;
      return pass.applyReflection({
        orgId,
        agentName: 'agent-1',
        facts: [{ action: 'add', text: 'reflect once', scope: 'long', source: 'compaction' }],
        reflectedAt: `2026-12-02T01:00:0${tick}.000Z`,
      });
    };

    const [first, second] = await Promise.all([apply(), apply()]);
    expect(first.length + second.length).toBe(1);
    const session = await provider.openOrg(orgId);
    expect(await findReflectedAt(session.kysely, orgId, 'agent-1')).toBeDefined();
    const rows = await session.kysely
      .selectFrom('memory_facts')
      .selectAll()
      .where('org_id', '=', orgId)
      .execute();
    expect(rows.filter((row) => row.text === 'reflect once')).toHaveLength(1);
  });

  test('the same promotion id in two orgs decides independently', async () => {
    const orgA = await org();
    const orgB = await org();
    for (const orgId of [orgA, orgB]) {
      await factRow(orgId, 'fact-shared', `fact for ${orgId}`);
      await promotions.applyPromotions({
        orgId,
        pending: [
          {
            id: 'promo-shared',
            orgId,
            agentName: 'agent-1',
            factId: 'fact-shared',
            createdAt: NOW,
          },
        ],
        traces: [],
      });
    }

    expect(
      await promotions.setStatus({
        orgId: orgA,
        id: 'promo-shared',
        status: 'approved',
        decidedAt: NOW,
        decidedBy: 'user',
      }),
    ).toBe(true);
    const sessionA = await provider.openOrg(orgA);
    const sessionB = await provider.openOrg(orgB);
    expect(await pendingPromotions(sessionA.kysely, orgA, 'agent-1')).toHaveLength(0);
    expect(await pendingPromotions(sessionB.kysely, orgB, 'agent-1')).toHaveLength(1);
  });

  test('a promotion decision has exactly one winner under concurrency', async () => {
    const orgId = await org();
    await factRow(orgId, 'fact-1', 'durable fact');
    await promotions.applyPromotions({
      orgId,
      pending: [
        {
          id: 'promo-1',
          orgId,
          agentName: 'agent-1',
          factId: 'fact-1',
          createdAt: NOW,
        },
      ],
      traces: [],
    });

    const [approved, rejected] = await Promise.all([
      promotions.setStatus({
        orgId,
        id: 'promo-1',
        status: 'approved',
        decidedAt: NOW,
        decidedBy: 'user',
      }),
      promotions.setStatus({
        orgId,
        id: 'promo-1',
        status: 'rejected',
        decidedAt: NOW,
        decidedBy: 'user',
      }),
    ]);
    expect([approved, rejected].filter(Boolean)).toHaveLength(1);
    const session = await provider.openOrg(orgId);
    expect(await pendingPromotions(session.kysely, orgId, 'agent-1')).toHaveLength(0);
  });

  test('memory writes create no SQLite database under the dev home', async () => {
    const orgId = await org();
    await pins.upsert(scopeOf(orgId), { key: 'rule', text: 'no sqlite', source: 'agent' });
    await pass.apply({
      orgId,
      agentName: 'agent-1',
      threadId: 'thread-1',
      facts: [{ action: 'add', text: 'pg only', scope: 'long', source: 'agent' }],
      cursor: { lastRunId: 'run-pg', lastSeq: 1, updatedAt: NOW },
    });
    expect(existsSync(join(home, 'orgs', orgId, 'org.db'))).toBe(false);
  });
});
