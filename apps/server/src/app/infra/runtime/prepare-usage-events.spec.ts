import { Database } from 'bun:sqlite';
import { describe, expect, test } from 'bun:test';
import type { PendingSessionEvent } from 'harnesys';
import { ensureOrgSchema } from '../org-sqlite/org-sql-ensure.ts';
import type { OrgDB } from '../persistence/schema/org-db.ts';
import { createBunSqliteKysely } from '../persistence/sqlite/bun-sqlite-dialect.ts';
import { prepareUsageEvents } from './prepare-usage-events.ts';

const NOW = new Date().toISOString();
const ORG_ID = 'org-1';

type OrgExecutor = ReturnType<typeof createBunSqliteKysely<OrgDB>>;

function createDb(): OrgExecutor {
  const sqlite = new Database(':memory:');
  ensureOrgSchema((sql) => sqlite.exec(sql));
  return createBunSqliteKysely<OrgDB>(sqlite);
}

async function seedCatalog(db: OrgExecutor): Promise<{ modelId: string; modelName: string }> {
  await db
    .insertInto('llm_providers')
    .values({
      org_id: ORG_ID,
      id: 'provider-1',
      name: 'openrouter',
      driver: 'openai-compatible',
      enabled: true,
      created_at: NOW,
      updated_at: NOW,
    })
    .execute();
  const modelId = 'model-1';
  await db
    .insertInto('llm_models')
    .values({
      org_id: ORG_ID,
      id: modelId,
      provider_id: 'provider-1',
      name: 'openai/gpt-4o',
      kind: 'chat',
      metadata: JSON.stringify({ pricing: { prompt: '0.0000025', completion: '0.00001' } }),
      created_at: NOW,
      updated_at: NOW,
    })
    .execute();
  return { modelId, modelName: 'openai/gpt-4o' };
}

async function seedThread(db: OrgExecutor, agentId: string): Promise<string> {
  await db
    .insertInto('agents')
    .values({
      org_id: ORG_ID,
      id: agentId,
      name: 'coder',
      role: 'coder',
      instructions: '',
      created_at: NOW,
      updated_at: NOW,
    })
    .execute();
  const threadId = 'thread-1';
  await db
    .insertInto('threads')
    .values({
      id: threadId,
      org_id: ORG_ID,
      title: 'thread',
      created_at: NOW,
      updated_at: NOW,
    })
    .execute();
  await db
    .insertInto('runs')
    .values({
      run_id: 'run-1',
      org_id: ORG_ID,
      thread_id: threadId,
      agent_id: agentId,
      agent_name: 'coder',
      status: 'running',
      created_at: NOW,
      updated_at: NOW,
    })
    .execute();
  return threadId;
}

function usageEvent(
  modelId: string,
  modelName: string,
  agentId?: string,
  images?: number,
): PendingSessionEvent {
  return {
    type: 'model.usage',
    usage: {
      model: modelName,
      modelId,
      promptTokens: 1000,
      generatedTokens: 500,
      ...(images === undefined ? {} : { images }),
    },
    ...(agentId ? { agentId } : {}),
  };
}

describe('prepareUsageEvents', () => {
  test('catalog price is written to the usage row and to the event', async () => {
    const db = createDb();
    const { modelId, modelName } = await seedCatalog(db);
    const threadId = await seedThread(db, 'agent-1');

    const prepared = await prepareUsageEvents({
      executor: db,
      orgId: ORG_ID,
      runId: 'run-1',
      threadId,
      events: [usageEvent(modelId, modelName)],
    });

    const event = prepared[0];
    expect(event?.type).toBe('model.usage');
    expect(event?.type === 'model.usage' ? event.costUsd : null).toBeCloseTo(0.0075, 10);
    expect(event?.type === 'model.usage' ? event.pricingSource : null).toBe('catalog');

    const row = await db.selectFrom('usage').selectAll().executeTakeFirstOrThrow();
    expect(row.cost_usd).toBeCloseTo(0.0075, 10);
    expect(row.pricing_source).toBe('catalog');
    expect(row.model_id).toBe(modelId);
    expect(row.model).toBe(modelName);
    expect(row.run_id).toBe('run-1');
    expect(row.agent_id).toBe('agent-1');
  });

  test('executing agent wins over the run agent', async () => {
    const db = createDb();
    const { modelId, modelName } = await seedCatalog(db);
    const threadId = await seedThread(db, 'agent-1');

    await prepareUsageEvents({
      executor: db,
      orgId: ORG_ID,
      runId: 'run-1',
      threadId,
      events: [usageEvent(modelId, modelName, 'agent-2')],
    });

    const row = await db.selectFrom('usage').selectAll().executeTakeFirstOrThrow();
    expect(row.agent_id).toBe('agent-2');
  });

  test('manual override wins over the catalog', async () => {
    const db = createDb();
    const { modelId, modelName } = await seedCatalog(db);
    const threadId = await seedThread(db, 'agent-1');
    await db
      .insertInto('price_overrides')
      .values({ org_id: ORG_ID, model_id: modelId, input_per_1m: 3, output_per_1m: 15 })
      .execute();

    await prepareUsageEvents({
      executor: db,
      orgId: ORG_ID,
      runId: 'run-1',
      threadId,
      events: [usageEvent(modelId, modelName)],
    });

    const row = await db.selectFrom('usage').selectAll().executeTakeFirstOrThrow();
    expect(row.pricing_source).toBe('manual');
    expect(row.cost_usd).toBeCloseTo(0.0105, 10);
  });

  test('manual override of another org does not apply', async () => {
    const db = createDb();
    const { modelId, modelName } = await seedCatalog(db);
    const threadId = await seedThread(db, 'agent-1');
    await db
      .insertInto('price_overrides')
      .values({ org_id: 'org-2', model_id: modelId, input_per_1m: 3, output_per_1m: 15 })
      .execute();

    await prepareUsageEvents({
      executor: db,
      orgId: ORG_ID,
      runId: 'run-1',
      threadId,
      events: [usageEvent(modelId, modelName)],
    });

    const row = await db.selectFrom('usage').selectAll().executeTakeFirstOrThrow();
    expect(row.pricing_source).toBe('catalog');
  });

  test('model without a price stays unpriced', async () => {
    const db = createDb();
    const threadId = await seedThread(db, 'agent-1');

    const prepared = await prepareUsageEvents({
      executor: db,
      orgId: ORG_ID,
      runId: 'run-1',
      threadId,
      events: [usageEvent('unknown', 'unknown-model')],
    });

    const row = await db.selectFrom('usage').selectAll().executeTakeFirstOrThrow();
    expect(row.cost_usd).toBe(0);
    expect(row.pricing_source).toBe('none');
    expect(prepared[0]?.type === 'model.usage' ? (prepared[0]?.pricingSource ?? null) : null).toBe(
      'none',
    );
  });

  test('image count is stored and priced per image', async () => {
    const db = createDb();
    const { modelId, modelName } = await seedCatalog(db);
    const threadId = await seedThread(db, 'agent-1');
    await db
      .updateTable('llm_models')
      .set({
        metadata: JSON.stringify({
          pricing: { prompt: '0.0000025', completion: '0.00001', image: '0.003' },
        }),
      })
      .where('id', '=', modelId)
      .execute();

    await prepareUsageEvents({
      executor: db,
      orgId: ORG_ID,
      runId: 'run-1',
      threadId,
      events: [usageEvent(modelId, modelName, undefined, 2)],
    });

    const row = await db.selectFrom('usage').selectAll().executeTakeFirstOrThrow();
    expect(row.images).toBe(2);
    expect(row.cost_usd).toBeCloseTo(0.0075 + 2 * 0.003, 10);
  });
  test('stamps kind and purpose from the event and defaults to a run chat call', async () => {
    const db = createDb();
    const { modelId, modelName } = await seedCatalog(db);
    const threadId = await seedThread(db, 'agent-1');

    await prepareUsageEvents({
      executor: db,
      orgId: ORG_ID,
      runId: 'run-1',
      threadId,
      events: [
        {
          type: 'model.usage',
          usage: { model: modelName, modelId, promptTokens: 1000, generatedTokens: 500 },
          kind: 'decision',
          purpose: 'graph.route',
        },
      ],
    });

    const row = await db.selectFrom('usage').selectAll().executeTakeFirstOrThrow();
    expect(row.kind).toBe('decision');
    expect(row.purpose).toBe('graph.route');
    expect(row.status).toBe('ok');

    const db2 = createDb();
    const second = await seedCatalog(db2);
    const threadId2 = await seedThread(db2, 'agent-1');
    await prepareUsageEvents({
      executor: db2,
      orgId: ORG_ID,
      runId: 'run-1',
      threadId: threadId2,
      events: [usageEvent(second.modelId, second.modelName)],
    });
    const plain = await db2.selectFrom('usage').selectAll().executeTakeFirstOrThrow();
    expect(plain.kind).toBe('chat');
    expect(plain.purpose).toBe('run.chat');
  });
});
